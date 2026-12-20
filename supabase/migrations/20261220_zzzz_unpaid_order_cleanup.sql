-- Heraclaus Studio: cleanup of unpaid addon orders.
-- Manual PayPal/SociaBuzz/legacy manual orders with no uploaded proof are deleted.
-- Fintar orders are provider-reconciled first, then archived as CANCELLED so a
-- delayed webhook can still match the order and cannot grant Library access.
-- Voucher reservation is released exactly once in the same DB transaction.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS unpaid_order_cleared_at timestamptz,
  ADD COLUMN IF NOT EXISTS unpaid_order_cleared_by text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS unpaid_order_clear_reason text NOT NULL DEFAULT '';

ALTER TABLE public.addon_orders
  DROP CONSTRAINT IF EXISTS addon_orders_fintar_status_check;
ALTER TABLE public.addon_orders
  ADD CONSTRAINT addon_orders_fintar_status_check
  CHECK (fintar_status IN ('not_started', 'pending', 'succeeded', 'expired', 'canceled', 'failed', 'create_failed', 'unknown'));

CREATE INDEX IF NOT EXISTS idx_addon_orders_unpaid_cleanup
  ON public.addon_orders (status, unpaid_order_cleared_at, created_at DESC);

CREATE TABLE IF NOT EXISTS public.addon_order_cleanup_logs (
  id bigserial PRIMARY KEY,
  order_id text NOT NULL UNIQUE,
  buyer_email text NOT NULL DEFAULT '',
  buyer_gamertag text NOT NULL DEFAULT '',
  payment_provider text NOT NULL DEFAULT '',
  currency text NOT NULL DEFAULT 'IDR',
  total_idr bigint NOT NULL DEFAULT 0,
  total_usd numeric(12,2) NOT NULL DEFAULT 0,
  voucher_code text NOT NULL DEFAULT '',
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  original_status text NOT NULL DEFAULT 'PENDING',
  provider_payment_status text NOT NULL DEFAULT '',
  cleanup_mode text NOT NULL CHECK (cleanup_mode IN ('DELETED', 'CANCELLED')),
  reason text NOT NULL,
  actor text NOT NULL DEFAULT 'admin',
  deleted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_addon_order_cleanup_logs_deleted_at
  ON public.addon_order_cleanup_logs (deleted_at DESC);

ALTER TABLE public.addon_order_cleanup_logs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.addon_order_cleanup_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.addon_order_cleanup_logs TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.addon_order_cleanup_logs_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.clear_unpaid_addon_order(
  p_order_id text,
  p_reason text,
  p_actor text DEFAULT 'admin',
  p_fintar_reconciled_status text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.addon_orders%ROWTYPE;
  v_provider text;
  v_manual_status text;
  v_fintar_status text;
  v_paypal_status text;
  v_sociabuzz_status text;
  v_receipt_path text;
  v_reconciled text := lower(btrim(coalesce(p_fintar_reconciled_status, '')));
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
  v_actor text := left(coalesce(nullif(btrim(p_actor), ''), 'admin'), 80);
  v_voucher_released boolean := false;
  v_cleanup_mode text;
  v_removed integer := 0;
BEGIN
  IF nullif(btrim(coalesce(p_order_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Order ID wajib diisi.';
  END IF;
  IF length(v_reason) < 5 THEN
    RAISE EXCEPTION 'Alasan penghapusan minimal 5 karakter.';
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order tidak ditemukan atau sudah pernah dibersihkan.';
  END IF;
  IF upper(coalesce(v_order.status, '')) NOT IN ('PENDING', 'REJECTED') THEN
    RAISE EXCEPTION 'Hanya order PENDING/REJECTED yang belum dibayar yang dapat dibersihkan. Status saat ini: %.', v_order.status;
  END IF;
  IF v_order.unpaid_order_cleared_at IS NOT NULL THEN
    RAISE EXCEPTION 'Order ini sudah pernah dibersihkan.';
  END IF;

  v_provider := lower(coalesce(nullif(btrim(v_order.payment_provider), ''), 'manual'));
  v_manual_status := lower(coalesce(v_order.manual_payment_status, 'not_started'));
  v_fintar_status := lower(coalesce(v_order.fintar_status, 'not_started'));
  v_paypal_status := lower(coalesce(v_order.paypal_status, 'not_started'));
  v_sociabuzz_status := lower(coalesce(v_order.sociabuzz_status, 'not_started'));
  v_receipt_path := nullif(btrim(coalesce(v_order.receipt_path, '')), '');

  IF v_receipt_path IS NOT NULL THEN
    RAISE EXCEPTION 'Order sudah memiliki bukti pembayaran. Verifikasi atau tolak bukti tersebut terlebih dahulu.';
  END IF;
  IF v_manual_status = 'verified'
     OR v_paypal_status IN ('completed', 'capture_pending')
     OR v_sociabuzz_status = 'verified_manually'
     OR v_fintar_status = 'succeeded' THEN
    RAISE EXCEPTION 'Order memiliki status pembayaran terkonfirmasi dan tidak dapat dihapus sebagai order belum dibayar.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.member_library WHERE order_id = v_order.id) THEN
    RAISE EXCEPTION 'Order ini sudah memiliki entitlement Library. Penghapusan order dibatalkan.';
  END IF;

  v_cleanup_mode := 'DELETED';
  IF v_provider = 'fintar' THEN
    -- The API layer retrieves GET /v1/transactions/{id} from Fintar using the
    -- exact Live/Sandbox key saved for this order. Never trust the browser status.
    IF v_order.fintar_payment_request_id IS NULL THEN
      IF v_fintar_status <> 'create_failed' OR v_reconciled <> 'create_failed' THEN
        RAISE EXCEPTION 'Order Fintar tanpa payment request hanya bisa dibersihkan jika pembuatan transaksinya gagal secara pasti.';
      END IF;
    ELSE
      IF v_reconciled NOT IN ('expired', 'failed', 'canceled')
         OR v_fintar_status <> v_reconciled
         OR v_order.fintar_livemode IS NULL THEN
        RAISE EXCEPTION 'Status Fintar belum direkonsiliasi sebagai expired/failed/canceled. Order tidak dihapus.';
      END IF;
    END IF;
    -- Keep the Fintar row as a cancelled tombstone so a late/retried webhook
    -- can still be matched. CANCELLED is excluded from the member's pending state.
    v_cleanup_mode := 'CANCELLED';
  ELSIF v_provider = 'paypal' THEN
    IF v_order.paypal_mode IS NOT NULL
       OR v_order.paypal_order_id IS NOT NULL
       OR v_paypal_status <> 'not_started' THEN
      RAISE EXCEPTION 'Order PayPal API lama harus direkonsiliasi melalui PayPal terlebih dahulu.';
    END IF;
    IF v_manual_status NOT IN ('not_started', 'awaiting_payment', 'rejected') THEN
      RAISE EXCEPTION 'Status pembayaran manual PayPal tidak memenuhi syarat penghapusan.';
    END IF;
  ELSIF v_provider = 'sociabuzz' THEN
    IF v_sociabuzz_status NOT IN ('not_started', 'awaiting_manual_verification', 'rejected')
       OR v_manual_status NOT IN ('not_started', 'awaiting_payment', 'rejected')
       OR nullif(btrim(coalesce(v_order.sociabuzz_reference, '')), '') IS NOT NULL THEN
      RAISE EXCEPTION 'Order SociaBuzz sudah diverifikasi atau memiliki referensi pembayaran; tidak dapat dihapus.';
    END IF;
  ELSIF v_provider = 'manual' THEN
    IF v_order.paypal_mode IS NOT NULL
       OR v_order.paypal_order_id IS NOT NULL
       OR v_paypal_status <> 'not_started'
       OR v_sociabuzz_status = 'verified_manually' THEN
      RAISE EXCEPTION 'Order manual ini memiliki metadata pembayaran eksternal dan tidak aman dihapus.';
    END IF;
  ELSE
    RAISE EXCEPTION 'Provider % tidak didukung untuk penghapusan order belum dibayar.', v_provider;
  END IF;

  INSERT INTO public.addon_order_cleanup_logs (
    order_id, buyer_email, buyer_gamertag, payment_provider, currency,
    total_idr, total_usd, voucher_code, items, original_status,
    provider_payment_status, cleanup_mode, reason, actor
  ) VALUES (
    v_order.id,
    coalesce(v_order.buyer_email, ''),
    coalesce(v_order.buyer_gamertag, ''),
    v_provider,
    upper(coalesce(v_order.currency, 'IDR')),
    coalesce(v_order.total_idr, 0),
    coalesce(v_order.total_usd, 0),
    coalesce(v_order.voucher_code, ''),
    coalesce(v_order.items, '[]'::jsonb),
    v_order.status,
    CASE WHEN v_provider = 'fintar' THEN coalesce(v_reconciled, v_fintar_status) ELSE v_manual_status END,
    v_cleanup_mode,
    v_reason,
    v_actor
  );

  -- PENDING orders still hold a reserved voucher use. REJECTED orders already
  -- released their reservation through reject_addon_order_and_release_voucher.
  IF upper(coalesce(v_order.status, '')) = 'PENDING'
     AND nullif(btrim(coalesce(v_order.voucher_code, '')), '') IS NOT NULL THEN
    UPDATE public.vouchers
    SET used_count = greatest(0, coalesce(used_count, 0) - 1)
    WHERE code = v_order.voucher_code;
    v_voucher_released := FOUND;
  END IF;

  IF v_cleanup_mode = 'CANCELLED' THEN
    UPDATE public.addon_orders
    SET status = 'CANCELLED',
        unpaid_order_cleared_at = now(),
        unpaid_order_cleared_by = v_actor,
        unpaid_order_clear_reason = v_reason,
        admin_note = concat_ws(E'\n', nullif(btrim(coalesce(admin_note, '')), ''),
          '[UNPAID ORDER CLEARED] ' || v_reason),
        reviewed_at = coalesce(reviewed_at, now())
    WHERE id = v_order.id AND status IN ('PENDING', 'REJECTED');
    GET DIAGNOSTICS v_removed = ROW_COUNT;
  ELSE
    DELETE FROM public.addon_orders WHERE id = v_order.id AND status IN ('PENDING', 'REJECTED');
    GET DIAGNOSTICS v_removed = ROW_COUNT;
  END IF;

  IF v_removed <> 1 THEN
    RAISE EXCEPTION 'Order cleanup did not affect exactly one row.';
  END IF;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'status', CASE WHEN v_cleanup_mode = 'CANCELLED' THEN 'CANCELLED' ELSE 'DELETED' END,
    'cleanup_mode', v_cleanup_mode,
    'voucher_use_released', v_voucher_released,
    'pending_product_status_cleared', true,
    'checkout_allowed_again', true,
    'audit_retained', true,
    'fintar_webhook_tombstone_retained', v_cleanup_mode = 'CANCELLED'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.clear_unpaid_addon_order(text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_unpaid_addon_order(text, text, text, text)
  TO service_role;

COMMENT ON TABLE public.addon_order_cleanup_logs IS
  'Minimal audit of cleaned unpaid addon orders. buyer_meta and uploaded proof are not copied.';
COMMENT ON COLUMN public.addon_orders.unpaid_order_cleared_at IS
  'When an unpaid Fintar order was safely cancelled/archived after provider reconciliation.';
