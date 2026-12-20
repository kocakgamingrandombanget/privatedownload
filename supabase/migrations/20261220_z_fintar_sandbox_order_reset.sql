-- Heraclaus Studio: reset an approved Fintar Sandbox test order.
-- Only confirmed Sandbox payments can be cleared. Manual/live orders are never eligible.
-- The order remains as CANCELLED for admin audit; member-facing history hides it.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS fintar_sandbox_cleared_at timestamptz,
  ADD COLUMN IF NOT EXISTS fintar_sandbox_cleared_by text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fintar_sandbox_clear_reason text NOT NULL DEFAULT '';

-- Add a terminal state without weakening the existing order-state validation.
ALTER TABLE public.addon_orders
  DROP CONSTRAINT IF EXISTS addon_orders_status_check;
ALTER TABLE public.addon_orders
  ADD CONSTRAINT addon_orders_status_check
  CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'));

-- Keep an explicit audit event for each sandbox entitlement removed.
CREATE TABLE IF NOT EXISTS public.member_library_access_events (
  id bigserial PRIMARY KEY,
  member_id bigint NOT NULL,
  addon_id text NOT NULL,
  order_id text NOT NULL,
  action text NOT NULL,
  reason text NOT NULL,
  actor text NOT NULL DEFAULT 'admin',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.member_library_access_events
  DROP CONSTRAINT IF EXISTS member_library_access_events_action_check;
ALTER TABLE public.member_library_access_events
  ADD CONSTRAINT member_library_access_events_action_check
  CHECK (action IN ('REVOKED', 'RESTORED', 'SANDBOX_CLEARED'));

CREATE INDEX IF NOT EXISTS idx_member_library_access_events_order
  ON public.member_library_access_events (order_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.clear_fintar_sandbox_order(
  p_order_id text,
  p_reason text,
  p_actor text DEFAULT 'admin'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.addon_orders%ROWTYPE;
  v_item jsonb;
  v_addon_id text;
  v_addon_type text;
  v_is_suite_legacy boolean;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor text := coalesce(nullif(btrim(p_actor), ''), 'admin');
  v_removed_items integer := 0;
  v_deleted_entitlements integer := 0;
  v_rows integer := 0;
BEGIN
  IF btrim(coalesce(p_order_id, '')) = '' THEN
    RAISE EXCEPTION 'Order ID wajib diisi.';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Reason must contain 5 to 500 characters.';
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order tidak ditemukan.';
  END IF;
  IF lower(coalesce(v_order.payment_provider, '')) <> 'fintar'
     OR v_order.fintar_livemode IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Hanya order Fintar Sandbox yang dapat dibersihkan. Pembayaran manual/live tidak dapat dihapus dengan fitur ini.';
  END IF;
  IF lower(coalesce(v_order.fintar_status, '')) <> 'succeeded' THEN
    RAISE EXCEPTION 'Hanya pembayaran Fintar Sandbox yang sudah succeeded yang dapat dibersihkan.';
  END IF;
  IF v_order.status <> 'APPROVED' THEN
    RAISE EXCEPTION 'Hanya order Sandbox yang sudah di-ACC yang dapat dibersihkan.';
  END IF;
  IF v_order.fintar_sandbox_cleared_at IS NOT NULL THEN
    RAISE EXCEPTION 'Order Sandbox ini sudah pernah dibersihkan.';
  END IF;
  IF v_order.member_id IS NULL THEN
    RAISE EXCEPTION 'Order belum terhubung ke akun member.';
  END IF;
  IF jsonb_typeof(coalesce(v_order.items, '[]'::jsonb)) IS DISTINCT FROM 'array'
     OR jsonb_array_length(coalesce(v_order.items, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'Order tidak memiliki daftar addon yang valid.';
  END IF;

  -- Pre-validate every item before changing anything. Admin Suite licenses are
  -- account-level entitlements and must not be cleared by this product-order action.
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items)
  LOOP
    v_addon_id := btrim(coalesce(v_item->>'addon_id', ''));
    IF v_addon_id = '' THEN
      RAISE EXCEPTION 'Order berisi addon ID kosong; cleanup dibatalkan.';
    END IF;
    IF v_addon_id = 'heraclaus-suite'
       OR coalesce((v_item->>'is_suite_legacy')::boolean, false) THEN
      RAISE EXCEPTION 'Order ini berisi Admin Suite/produk legacy. Gunakan pengelolaan lisensi khusus, bukan Sandbox product cleanup.';
    END IF;
    SELECT upper(coalesce(addon_type, '')), coalesce(is_suite_legacy, false)
      INTO v_addon_type, v_is_suite_legacy
    FROM public.addons
    WHERE id = v_addon_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Addon % tidak ditemukan; cleanup dibatalkan.', v_addon_id;
    END IF;
    IF v_addon_type <> 'PAID' OR v_is_suite_legacy THEN
      RAISE EXCEPTION 'Cleanup ini hanya untuk addon berbayar biasa. Item % tidak memenuhi syarat.', v_addon_id;
    END IF;
  END LOOP;

  -- Remove only entitlements created by this exact order. Do not touch a newer
  -- purchase/claim of the same addon belonging to a different order.
  FOR v_item IN SELECT value FROM jsonb_array_elements(v_order.items)
  LOOP
    v_addon_id := btrim(v_item->>'addon_id');

    DELETE FROM public.member_library
    WHERE member_id = v_order.member_id
      AND addon_id = v_addon_id
      AND order_id = v_order.id
      AND source = 'PURCHASE';
    GET DIAGNOSTICS v_rows = ROW_COUNT;
    v_deleted_entitlements := v_deleted_entitlements + v_rows;

    INSERT INTO public.member_library_access_events (
      member_id, addon_id, order_id, action, reason, actor
    ) VALUES (
      v_order.member_id, v_addon_id, v_order.id, 'SANDBOX_CLEARED', v_reason, v_actor
    );

    -- Each approved order increments this counter once per item. Reverse only
    -- that Sandbox test increment; clamp at zero to protect existing totals.
    UPDATE public.addons
    SET downloads_count = greatest(0, coalesce(downloads_count, 0) - 1)
    WHERE id = v_addon_id;

    v_removed_items := v_removed_items + 1;
  END LOOP;

  -- The order-creation transaction reserved one voucher use. Return that use
  -- when the order is explicitly cleared as a non-production Sandbox test.
  IF btrim(coalesce(v_order.voucher_code, '')) <> '' THEN
    UPDATE public.vouchers
    SET used_count = greatest(0, coalesce(used_count, 0) - 1)
    WHERE code = v_order.voucher_code;
  END IF;

  UPDATE public.addon_orders
  SET status = 'CANCELLED',
      fintar_sandbox_cleared_at = now(),
      fintar_sandbox_cleared_by = v_actor,
      fintar_sandbox_clear_reason = v_reason,
      admin_note = concat_ws(E'\n', nullif(btrim(coalesce(admin_note, '')), ''),
        '[SANDBOX CLEARED] ' || v_reason),
      reviewed_at = coalesce(reviewed_at, now())
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'order_id', v_order.id,
    'member_id', v_order.member_id,
    'status', 'CANCELLED',
    'removed_items', v_removed_items,
    'deleted_library_entitlements', v_deleted_entitlements,
    'voucher_use_released', (btrim(coalesce(v_order.voucher_code, '')) <> ''),
    'checkout_allowed_again', true,
    'cleared_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.clear_fintar_sandbox_order(text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.clear_fintar_sandbox_order(text, text, text)
  TO service_role;
