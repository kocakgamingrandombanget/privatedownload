-- USD manual checkout: PayPal recipient transfer or SociaBuzz TRIBE + mandatory receipt upload.
-- Fintar IDR is unchanged. Legacy PayPal API orders remain supported by paypal_mode.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS manual_payment_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS manual_payment_reference text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'addon_orders_manual_payment_status_check'
      AND conrelid = 'public.addon_orders'::regclass
  ) THEN
    ALTER TABLE public.addon_orders
      ADD CONSTRAINT addon_orders_manual_payment_status_check
      CHECK (manual_payment_status IN ('not_started', 'awaiting_payment', 'submitted', 'verified', 'rejected'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_addon_orders_manual_payment_status
  ON public.addon_orders (payment_provider, manual_payment_status, created_at DESC);

CREATE OR REPLACE FUNCTION public.create_addon_order_with_voucher(p_order jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text := upper(btrim(coalesce(p_order->>'voucher_code', '')));
  v_provider text := lower(coalesce(p_order->>'payment_provider', 'manual'));
  v_currency text := CASE WHEN upper(coalesce(p_order->>'currency', 'IDR')) = 'USD' THEN 'USD' ELSE 'IDR' END;
  v_livemode boolean;
BEGIN
  IF jsonb_typeof(p_order) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid order payload.';
  END IF;
  IF nullif(btrim(coalesce(p_order->>'id', '')), '') IS NULL THEN
    RAISE EXCEPTION 'Order ID is required.';
  END IF;
  IF v_provider NOT IN ('manual', 'fintar', 'paypal', 'sociabuzz') THEN
    RAISE EXCEPTION 'Unsupported payment provider.';
  END IF;

  IF v_provider = 'fintar' THEN
    IF v_currency <> 'IDR' THEN
      RAISE EXCEPTION 'Fintar checkout only supports IDR.';
    END IF;
    IF jsonb_typeof(p_order->'fintar_livemode') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Fintar order must include a boolean livemode flag.';
    END IF;
    v_livemode := (p_order->>'fintar_livemode')::boolean;
  ELSE
    v_livemode := NULL;
  END IF;

  IF v_provider IN ('paypal', 'sociabuzz') AND v_currency <> 'USD' THEN
    RAISE EXCEPTION 'PayPal and SociaBuzz checkout only support USD.';
  END IF;

  IF v_code <> '' THEN
    UPDATE public.vouchers
    SET used_count = used_count + 1
    WHERE code = v_code
      AND is_active = true
      AND (expires_at IS NULL OR expires_at > statement_timestamp())
      AND (max_uses <= 0 OR used_count < max_uses);
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Voucher is no longer valid or has reached its usage limit.';
    END IF;
  END IF;

  INSERT INTO public.addon_orders (
    id, member_id, buyer_email, buyer_gamertag, buyer_discord, buyer_meta, items,
    total_idr, total_usd, voucher_code, discount_amount_idr, discount_amount_usd,
    currency, payment_method, payment_provider, fintar_livemode, paypal_mode,
    manual_payment_status, manual_payment_reference,
    sociabuzz_status, sociabuzz_checkout_url, receipt_path, status
  ) VALUES (
    p_order->>'id',
    nullif(p_order->>'member_id', '')::bigint,
    coalesce(p_order->>'buyer_email', ''),
    coalesce(p_order->>'buyer_gamertag', ''),
    coalesce(p_order->>'buyer_discord', '-'),
    coalesce(p_order->'buyer_meta', '{}'::jsonb),
    coalesce(p_order->'items', '[]'::jsonb),
    coalesce(nullif(p_order->>'total_idr', '')::integer, 0),
    coalesce(nullif(p_order->>'total_usd', '')::numeric(10,2), 0),
    v_code,
    coalesce(nullif(p_order->>'discount_amount_idr', '')::integer, 0),
    coalesce(nullif(p_order->>'discount_amount_usd', '')::numeric(12,2), 0),
    v_currency,
    coalesce(p_order->>'payment_method', 'Checkout'),
    v_provider,
    v_livemode,
    NULL,
    CASE WHEN v_provider IN ('paypal', 'sociabuzz') THEN 'awaiting_payment' ELSE 'not_started' END,
    '',
    CASE WHEN v_provider = 'sociabuzz' THEN 'awaiting_manual_verification' ELSE 'not_started' END,
    CASE WHEN v_provider = 'sociabuzz' THEN coalesce(p_order->>'sociabuzz_checkout_url', '') ELSE '' END,
    coalesce(p_order->>'receipt_path', ''),
    coalesce(p_order->>'status', 'PENDING')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_addon_order_with_voucher(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_addon_order_with_voucher(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.reject_addon_order_and_release_voucher(
  p_order_id text,
  p_admin_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.addon_orders%ROWTYPE;
BEGIN
  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.status = 'REJECTED' THEN
    RETURN jsonb_build_object('already_processed', true, 'order_id', v_order.id);
  END IF;
  IF v_order.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Only PENDING orders can be rejected. Current status: %.', v_order.status;
  END IF;
  IF lower(coalesce(v_order.payment_provider, 'manual')) = 'fintar'
     OR (lower(coalesce(v_order.payment_provider, 'manual')) = 'paypal' AND v_order.paypal_mode IS NOT NULL) THEN
    RAISE EXCEPTION 'Fintar and legacy PayPal API orders require provider-side reconciliation before rejection.';
  END IF;

  IF nullif(btrim(coalesce(v_order.voucher_code, '')), '') IS NOT NULL THEN
    UPDATE public.vouchers
    SET used_count = greatest(0, used_count - 1)
    WHERE code = v_order.voucher_code;
  END IF;

  UPDATE public.addon_orders
  SET status = 'REJECTED',
      admin_note = left(coalesce(p_admin_note, ''), 2000),
      reviewed_at = now(),
      manual_payment_status = CASE
        WHEN lower(coalesce(v_order.payment_provider, '')) IN ('paypal', 'sociabuzz') THEN 'rejected'
        ELSE manual_payment_status
      END,
      sociabuzz_status = CASE
        WHEN lower(coalesce(v_order.payment_provider, '')) = 'sociabuzz' THEN 'rejected'
        ELSE sociabuzz_status
      END
  WHERE id = p_order_id;

  RETURN jsonb_build_object(
    'already_processed', false,
    'order_id', v_order.id,
    'status', 'REJECTED',
    'voucher_use_released', nullif(btrim(coalesce(v_order.voucher_code, '')), '') IS NOT NULL
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reject_addon_order_and_release_voucher(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reject_addon_order_and_release_voucher(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.guard_addon_order_payment_before_approval()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'APPROVED' AND OLD.status IS DISTINCT FROM 'APPROVED' THEN
    IF lower(coalesce(NEW.payment_provider, '')) = 'fintar'
       AND (lower(coalesce(NEW.fintar_status, '')) <> 'succeeded' OR NEW.fintar_livemode IS NULL) THEN
      RAISE EXCEPTION 'Fintar payment has not been confirmed by a signed webhook.';
    END IF;
    IF lower(coalesce(NEW.payment_provider, '')) = 'paypal' THEN
      IF NEW.paypal_mode IS NOT NULL THEN
        IF lower(coalesce(NEW.paypal_status, '')) <> 'completed' THEN
          RAISE EXCEPTION 'Legacy PayPal API payment has not been captured and confirmed.';
        END IF;
      ELSIF lower(coalesce(NEW.manual_payment_status, '')) <> 'verified'
         OR length(btrim(coalesce(NEW.receipt_path, ''))) = 0
         OR length(btrim(coalesce(NEW.manual_payment_reference, ''))) < 5 THEN
        RAISE EXCEPTION 'Manual PayPal payment requires an uploaded receipt and admin verification.';
      END IF;
    END IF;
    IF lower(coalesce(NEW.payment_provider, '')) = 'sociabuzz'
       AND NOT (
         (lower(coalesce(NEW.manual_payment_status, '')) = 'verified'
          AND length(btrim(coalesce(NEW.receipt_path, ''))) > 0
          AND length(btrim(coalesce(NEW.manual_payment_reference, ''))) >= 5
          AND lower(coalesce(NEW.sociabuzz_status, '')) = 'verified_manually'
          AND length(btrim(coalesce(NEW.sociabuzz_reference, ''))) >= 5)
         OR
         (lower(coalesce(NEW.manual_payment_status, 'not_started')) = 'not_started'
          AND lower(coalesce(NEW.sociabuzz_status, '')) = 'verified_manually'
          AND length(btrim(coalesce(NEW.sociabuzz_reference, ''))) >= 5)
       ) THEN
      RAISE EXCEPTION 'SociaBuzz payment requires an uploaded receipt and admin-verified transaction reference.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_addon_order_payment_before_approval ON public.addon_orders;
CREATE TRIGGER trg_guard_addon_order_payment_before_approval
BEFORE UPDATE OF status ON public.addon_orders
FOR EACH ROW
EXECUTE FUNCTION public.guard_addon_order_payment_before_approval();

COMMENT ON COLUMN public.addon_orders.manual_payment_status IS
  'Manual USD payment lifecycle: awaiting_payment, submitted, verified, rejected. Applies to new PayPal/SociaBuzz orders.';
COMMENT ON COLUMN public.addon_orders.manual_payment_reference IS
  'Transaction reference checked by admin for manual PayPal/SociaBuzz payment.';
