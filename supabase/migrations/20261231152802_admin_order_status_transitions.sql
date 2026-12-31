-- Admin-controlled order status transitions with atomic entitlement synchronization.
-- Cleared unpaid orders stay immutable so provider tombstones cannot be reopened accidentally.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS admin_status_override_at timestamptz,
  ADD COLUMN IF NOT EXISTS admin_status_override_by text,
  ADD COLUMN IF NOT EXISTS admin_status_override_reason text;

CREATE TABLE IF NOT EXISTS public.addon_order_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id text NOT NULL,
  old_status text NOT NULL,
  new_status text NOT NULL,
  actor text NOT NULL DEFAULT 'admin',
  reason text NOT NULL,
  payment_provider text,
  approved_addon_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  excluded_addon_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_addon_order_status_history_order_created
  ON public.addon_order_status_history (order_id, created_at DESC);
ALTER TABLE public.addon_order_status_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.addon_order_status_history FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.addon_order_status_history TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.addon_order_status_history_id_seq TO service_role;

CREATE OR REPLACE FUNCTION public.admin_change_addon_order_status(
  p_order_id text,
  p_new_status text,
  p_reason text,
  p_actor text DEFAULT 'admin',
  p_member_id bigint DEFAULT NULL,
  p_approved_addon_ids text[] DEFAULT NULL,
  p_payment_reference text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.addon_orders%ROWTYPE;
  v_old_status text;
  v_new_status text := upper(btrim(coalesce(p_new_status, '')));
  v_provider text;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor text := coalesce(nullif(btrim(p_actor), ''), 'admin');
  v_member_id bigint;
  v_payment_reference text := btrim(coalesce(p_payment_reference, ''));
  v_all_items jsonb := '[]'::jsonb;
  v_selected_items jsonb := '[]'::jsonb;
  v_excluded_items jsonb := '[]'::jsonb;
  v_item jsonb;
  v_addon_id text;
  v_all_ids text[] := ARRAY[]::text[];
  v_selected_ids text[] := ARRAY[]::text[];
  v_is_manual_per_item boolean := false;
  v_sociabuzz_legacy boolean := false;
  v_library public.member_library%ROWTYPE;
  v_existing_same_order boolean;
  v_items_granted integer := 0;
  v_access_revoked integer := 0;
  v_old_active boolean;
  v_new_active boolean;
BEGIN
  IF nullif(btrim(coalesce(p_order_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Order ID wajib diisi.';
  END IF;
  IF v_new_status NOT IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED') THEN
    RAISE EXCEPTION 'Status order tidak valid.';
  END IF;
  IF length(v_reason) < 5 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'Alasan perubahan status harus berisi 5 sampai 500 karakter.';
  END IF;

  SELECT * INTO v_order FROM public.addon_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Order tidak ditemukan.'; END IF;

  v_old_status := upper(coalesce(v_order.status, 'PENDING'));
  v_provider := lower(coalesce(nullif(btrim(v_order.payment_provider), ''), 'manual'));

  IF v_order.unpaid_order_cleared_at IS NOT NULL THEN
    RAISE EXCEPTION 'Order ini sudah dibersihkan sebagai order belum dibayar dan tidak dapat dibuka kembali.';
  END IF;
  IF v_old_status = v_new_status THEN
    RETURN jsonb_build_object('status','success','order_id',v_order.id,'old_status',v_old_status,'new_status',v_new_status,'unchanged',true);
  END IF;

  v_old_active := v_old_status IN ('PENDING', 'APPROVED');
  v_new_active := v_new_status IN ('PENDING', 'APPROVED');

  IF v_new_status = 'APPROVED' THEN
    v_member_id := coalesce(p_member_id, v_order.member_id);
    IF v_member_id IS NULL OR v_member_id <= 0 THEN RAISE EXCEPTION 'Akun member pembeli belum berhasil ditemukan.'; END IF;
    IF v_order.member_id IS NOT NULL AND v_order.member_id <> v_member_id THEN
      RAISE EXCEPTION 'Order sudah terhubung ke akun member yang berbeda.';
    END IF;
    PERFORM 1 FROM public.members WHERE id = v_member_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Akun member pembeli tidak ditemukan.'; END IF;

    IF v_provider = 'fintar' THEN
      IF lower(coalesce(v_order.fintar_status, '')) <> 'succeeded' OR v_order.fintar_livemode IS NULL THEN
        RAISE EXCEPTION 'Fintar harus berstatus succeeded dan memiliki mode Live/Sandbox yang terkonfirmasi.';
      END IF;
    ELSIF v_provider = 'paypal' AND nullif(btrim(coalesce(v_order.paypal_mode, '')), '') IS NOT NULL THEN
      IF lower(coalesce(v_order.paypal_status, '')) <> 'completed' THEN
        RAISE EXCEPTION 'PayPal API order harus berstatus COMPLETED dari server-side capture.';
      END IF;
    ELSIF v_provider = 'paypal' THEN
      IF nullif(btrim(coalesce(v_order.receipt_path, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Bukti pembayaran manual PayPal belum diunggah.';
      END IF;
      IF length(v_payment_reference) < 5 THEN
        RAISE EXCEPTION 'Referensi transaksi PayPal wajib diisi (minimal 5 karakter).';
      END IF;
      v_is_manual_per_item := true;
    ELSIF v_provider = 'sociabuzz' THEN
      v_sociabuzz_legacy :=
        lower(coalesce(v_order.manual_payment_status, 'not_started')) = 'not_started'
        AND lower(coalesce(v_order.sociabuzz_status, '')) = 'verified_manually'
        AND length(btrim(coalesce(v_order.sociabuzz_reference, ''))) >= 5;
      IF nullif(btrim(coalesce(v_order.receipt_path, '')), '') IS NULL AND NOT v_sociabuzz_legacy THEN
        RAISE EXCEPTION 'Bukti pembayaran SociaBuzz belum diunggah.';
      END IF;
      IF length(v_payment_reference) < 5 THEN
        RAISE EXCEPTION 'Referensi transaksi SociaBuzz wajib diisi (minimal 5 karakter).';
      END IF;
      v_is_manual_per_item := true;
    END IF;

    IF jsonb_typeof(coalesce(v_order.items, '[]'::jsonb)) IS DISTINCT FROM 'array'
       OR jsonb_typeof(coalesce(v_order.excluded_items, '[]'::jsonb)) IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'Daftar item order tidak valid.';
    END IF;
    v_all_items := coalesce(v_order.items, '[]'::jsonb) || coalesce(v_order.excluded_items, '[]'::jsonb);
    IF jsonb_array_length(v_all_items) = 0 THEN RAISE EXCEPTION 'Order tidak memiliki addon yang valid.'; END IF;

    FOR v_item IN SELECT e.value FROM jsonb_array_elements(v_all_items) AS e(value)
    LOOP
      v_addon_id := btrim(coalesce(v_item->>'addon_id', ''));
      IF v_addon_id = '' THEN RAISE EXCEPTION 'Order memiliki addon ID kosong.'; END IF;
      IF v_addon_id = ANY(v_all_ids) THEN RAISE EXCEPTION 'Order memiliki addon duplikat: %.', v_addon_id; END IF;
      v_all_ids := array_append(v_all_ids, v_addon_id);
    END LOOP;

    IF v_is_manual_per_item THEN
      IF p_approved_addon_ids IS NULL OR cardinality(p_approved_addon_ids) = 0 THEN
        RAISE EXCEPTION 'Pilih minimal satu addon yang benar-benar dibayar.';
      END IF;
      SELECT array_agg(btrim(x.addon_id) ORDER BY x.ordinality)
        INTO v_selected_ids
      FROM unnest(p_approved_addon_ids) WITH ORDINALITY AS x(addon_id, ordinality);
    ELSE
      IF p_approved_addon_ids IS NOT NULL AND (
        cardinality(p_approved_addon_ids) <> cardinality(v_all_ids)
        OR EXISTS (SELECT 1 FROM unnest(v_all_ids) AS x(addon_id) WHERE NOT (x.addon_id = ANY(p_approved_addon_ids)))
      ) THEN
        RAISE EXCEPTION 'Persetujuan per-addon hanya tersedia untuk pembayaran manual PayPal/SociaBuzz.';
      END IF;
      v_selected_ids := v_all_ids;
    END IF;

    IF coalesce(cardinality(v_selected_ids), 0) = 0
       OR EXISTS (SELECT 1 FROM unnest(v_selected_ids) AS x(addon_id) WHERE x.addon_id = '') THEN
      RAISE EXCEPTION 'Pilihan addon tidak valid.';
    END IF;
    IF cardinality(v_selected_ids) <> (
      SELECT count(DISTINCT x.addon_id)::integer FROM unnest(v_selected_ids) AS x(addon_id)
    ) THEN RAISE EXCEPTION 'Pilihan addon mengandung ID duplikat.'; END IF;

    FOREACH v_addon_id IN ARRAY v_selected_ids
    LOOP
      IF NOT (v_addon_id = ANY(v_all_ids)) THEN
        RAISE EXCEPTION 'Addon % tidak termasuk dalam order ini.', v_addon_id;
      END IF;
    END LOOP;

    SELECT
      coalesce(jsonb_agg(e.value ORDER BY e.ordinality)
        FILTER (WHERE btrim(coalesce(e.value->>'addon_id', '')) = ANY(v_selected_ids)), '[]'::jsonb),
      coalesce(jsonb_agg(e.value ORDER BY e.ordinality)
        FILTER (WHERE NOT (btrim(coalesce(e.value->>'addon_id', '')) = ANY(v_selected_ids))), '[]'::jsonb)
    INTO v_selected_items, v_excluded_items
    FROM jsonb_array_elements(v_all_items) WITH ORDINALITY AS e(value, ordinality);

    WITH revoked AS (
      UPDATE public.member_library
      SET revoked_at = now(), revoked_by = v_actor, revoke_reason = v_reason
      WHERE member_id = v_member_id AND order_id = v_order.id AND source = 'PURCHASE'
        AND revoked_at IS NULL AND NOT (addon_id = ANY(v_selected_ids))
      RETURNING member_id, addon_id, order_id
    )
    INSERT INTO public.member_library_access_events (member_id, addon_id, order_id, action, reason, actor)
    SELECT member_id, addon_id, order_id, 'REVOKED', v_reason, v_actor FROM revoked;
    GET DIAGNOSTICS v_access_revoked = ROW_COUNT;

    FOR v_item IN SELECT e.value FROM jsonb_array_elements(v_selected_items) AS e(value)
    LOOP
      v_addon_id := btrim(coalesce(v_item->>'addon_id', ''));
      PERFORM 1 FROM public.addons WHERE id = v_addon_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'Addon % tidak ditemukan; perubahan status dibatalkan.', v_addon_id; END IF;

      SELECT * INTO v_library
      FROM public.member_library
      WHERE member_id = v_member_id AND addon_id = v_addon_id
      FOR UPDATE;
      v_existing_same_order := FOUND AND v_library.source = 'PURCHASE' AND v_library.order_id = v_order.id;

      IF v_existing_same_order THEN
        IF v_library.revoked_at IS NOT NULL THEN
          UPDATE public.member_library
          SET revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL, claimed_at = now()
          WHERE id = v_library.id;
          INSERT INTO public.member_library_access_events (member_id, addon_id, order_id, action, reason, actor)
          VALUES (v_member_id, v_addon_id, v_order.id, 'RESTORED', v_reason, v_actor);
        END IF;
      ELSE
        INSERT INTO public.member_library (member_id, addon_id, source, order_id, claimed_at, revoked_at, revoked_by, revoke_reason)
        VALUES (v_member_id, v_addon_id, 'PURCHASE', v_order.id, now(), NULL, NULL, NULL)
        ON CONFLICT (member_id, addon_id) DO UPDATE SET
          source = 'PURCHASE', order_id = EXCLUDED.order_id, claimed_at = now(),
          revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL;
        UPDATE public.addons
        SET downloads_count = greatest(0, coalesce(downloads_count, 0)) + 1, updated_at = now()
        WHERE id = v_addon_id;
      END IF;
      v_items_granted := v_items_granted + 1;
    END LOOP;

    UPDATE public.addon_orders
    SET status = 'APPROVED',
        member_id = v_member_id,
        items = v_selected_items,
        excluded_items = v_excluded_items,
        admin_note = left(concat_ws(E'\n', nullif(btrim(coalesce(admin_note, '')), ''), '[ADMIN STATUS CHANGE] ' || v_reason), 2000),
        reviewed_at = now(),
        admin_status_override_at = now(),
        admin_status_override_by = v_actor,
        admin_status_override_reason = v_reason,
        manual_payment_status = CASE
          WHEN v_provider = 'paypal' AND nullif(btrim(coalesce(paypal_mode, '')), '') IS NULL THEN 'verified'
          WHEN v_provider = 'sociabuzz' AND nullif(btrim(coalesce(receipt_path, '')), '') IS NOT NULL THEN 'verified'
          ELSE manual_payment_status
        END,
        manual_payment_reference = CASE
          WHEN v_provider IN ('paypal', 'sociabuzz') AND length(v_payment_reference) >= 5 THEN left(v_payment_reference, 180)
          ELSE manual_payment_reference
        END,
        sociabuzz_status = CASE WHEN v_provider = 'sociabuzz' THEN 'verified_manually' ELSE sociabuzz_status END,
        sociabuzz_reference = CASE WHEN v_provider = 'sociabuzz' THEN left(v_payment_reference, 180) ELSE sociabuzz_reference END
    WHERE id = v_order.id;

    IF NOT v_old_active AND v_new_active AND nullif(btrim(coalesce(v_order.voucher_code, '')), '') IS NOT NULL THEN
      UPDATE public.vouchers SET used_count = coalesce(used_count, 0) + 1 WHERE code = v_order.voucher_code;
    END IF;
  ELSE
    IF v_old_status = 'APPROVED' THEN
      WITH revoked AS (
        UPDATE public.member_library
        SET revoked_at = now(), revoked_by = v_actor, revoke_reason = v_reason
        WHERE order_id = v_order.id AND source = 'PURCHASE' AND revoked_at IS NULL
        RETURNING member_id, addon_id, order_id
      )
      INSERT INTO public.member_library_access_events (member_id, addon_id, order_id, action, reason, actor)
      SELECT member_id, addon_id, order_id, 'REVOKED', v_reason, v_actor FROM revoked;
      GET DIAGNOSTICS v_access_revoked = ROW_COUNT;
    END IF;

    IF v_old_active AND NOT v_new_active AND nullif(btrim(coalesce(v_order.voucher_code, '')), '') IS NOT NULL THEN
      UPDATE public.vouchers SET used_count = greatest(0, coalesce(used_count, 0) - 1) WHERE code = v_order.voucher_code;
    ELSIF NOT v_old_active AND v_new_active AND nullif(btrim(coalesce(v_order.voucher_code, '')), '') IS NOT NULL THEN
      UPDATE public.vouchers SET used_count = coalesce(used_count, 0) + 1 WHERE code = v_order.voucher_code;
    END IF;

    UPDATE public.addon_orders
    SET status = v_new_status,
        admin_note = left(concat_ws(E'\n', nullif(btrim(coalesce(admin_note, '')), ''), '[ADMIN STATUS CHANGE] ' || v_reason), 2000),
        reviewed_at = now(),
        admin_status_override_at = now(),
        admin_status_override_by = v_actor,
        admin_status_override_reason = v_reason,
        manual_payment_status = CASE
          WHEN v_new_status = 'REJECTED' AND v_provider IN ('paypal', 'sociabuzz') THEN 'rejected'
          WHEN v_new_status = 'PENDING' AND v_provider = 'paypal'
               AND nullif(btrim(coalesce(paypal_mode, '')), '') IS NULL
            THEN CASE WHEN nullif(btrim(coalesce(receipt_path, '')), '') IS NOT NULL THEN 'submitted' ELSE 'not_started' END
          WHEN v_new_status = 'PENDING' AND v_provider = 'sociabuzz'
               AND nullif(btrim(coalesce(receipt_path, '')), '') IS NOT NULL THEN 'submitted'
          ELSE manual_payment_status
        END,
        sociabuzz_status = CASE
          WHEN v_new_status = 'REJECTED' AND v_provider = 'sociabuzz' THEN 'rejected'
          WHEN v_new_status = 'PENDING' AND v_provider = 'sociabuzz'
               AND nullif(btrim(coalesce(receipt_path, '')), '') IS NOT NULL THEN 'awaiting_manual_verification'
          ELSE sociabuzz_status
        END
    WHERE id = v_order.id;
  END IF;

  INSERT INTO public.addon_order_status_history (
    order_id, old_status, new_status, actor, reason, payment_provider, approved_addon_ids, excluded_addon_ids
  ) VALUES (
    v_order.id, v_old_status, v_new_status, v_actor, v_reason, v_provider,
    to_jsonb(v_selected_ids),
    coalesce((SELECT jsonb_agg(x.addon_id) FROM unnest(v_all_ids) AS x(addon_id)
      WHERE NOT (x.addon_id = ANY(v_selected_ids))), '[]'::jsonb)
  );

  RETURN jsonb_build_object(
    'status', 'success',
    'order_id', v_order.id,
    'old_status', v_old_status,
    'new_status', v_new_status,
    'member_id', CASE WHEN v_new_status = 'APPROVED' THEN v_member_id ELSE v_order.member_id END,
    'approved_addon_ids', to_jsonb(v_selected_ids),
    'excluded_addon_ids', CASE
      WHEN v_new_status = 'APPROVED' THEN coalesce((SELECT jsonb_agg(x.addon_id) FROM unnest(v_all_ids) AS x(addon_id)
        WHERE NOT (x.addon_id = ANY(v_selected_ids))), '[]'::jsonb)
      ELSE coalesce((SELECT jsonb_agg(e.value->>'addon_id') FROM jsonb_array_elements(coalesce(v_order.excluded_items, '[]'::jsonb)) AS e(value)), '[]'::jsonb)
    END,
    'items_granted', v_items_granted,
    'access_revoked', v_access_revoked
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_change_addon_order_status(text, text, text, text, bigint, text[], text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_change_addon_order_status(text, text, text, text, bigint, text[], text)
  TO service_role;
NOTIFY pgrst, 'reload schema';
