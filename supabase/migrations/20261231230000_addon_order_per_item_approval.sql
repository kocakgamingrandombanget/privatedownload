-- Item-level approval for manual PayPal/SociaBuzz orders.
-- Excluded items remain attached to the order as an audit record and never receive Library access.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS excluded_items jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.approve_addon_order_with_selected_entitlements(
  p_order_id text,
  p_member_id bigint,
  p_admin_note text,
  p_approved_addon_ids text[]
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_order public.addon_orders%ROWTYPE;
  v_original_items jsonb;
  v_selected_items jsonb := '[]'::jsonb;
  v_excluded_items jsonb := '[]'::jsonb;
  v_item jsonb;
  v_addon_id text;
  v_provider text;
  v_all_ids text[] := ARRAY[]::text[];
  v_selected_ids text[] := ARRAY[]::text[];
  v_items_granted integer := 0;
  v_is_partial boolean := false;
BEGIN
  IF NULLIF(btrim(coalesce(p_order_id, '')), '') IS NULL
     OR p_member_id IS NULL OR p_member_id <= 0 THEN
    RAISE EXCEPTION 'Order ID and member ID are required.';
  END IF;

  IF p_approved_addon_ids IS NULL OR cardinality(p_approved_addon_ids) = 0 THEN
    RAISE EXCEPTION 'Select at least one addon for approval.';
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found.';
  END IF;

  IF v_order.status = 'APPROVED' THEN
    RETURN jsonb_build_object(
      'status', 'APPROVED',
      'already_processed', true,
      'order_id', v_order.id,
      'member_id', v_order.member_id
    );
  END IF;

  IF v_order.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Only PENDING orders can be approved. Current status: %.', v_order.status;
  END IF;

  IF v_order.member_id IS NOT NULL AND v_order.member_id <> p_member_id THEN
    RAISE EXCEPTION 'Order is already linked to a different member account.';
  END IF;

  v_provider := lower(coalesce(nullif(btrim(v_order.payment_provider), ''), 'manual'));
  IF NOT (
    (v_provider = 'paypal' AND nullif(btrim(coalesce(v_order.paypal_mode, '')), '') IS NULL)
    OR v_provider = 'sociabuzz'
  ) THEN
    RAISE EXCEPTION 'Per-addon approval is only available for manual PayPal/SociaBuzz orders.';
  END IF;

  IF v_provider = 'paypal' AND (
    lower(coalesce(v_order.manual_payment_status, '')) NOT IN ('submitted', 'verified')
    OR nullif(btrim(coalesce(v_order.receipt_path, '')), '') IS NULL
    OR length(btrim(coalesce(v_order.manual_payment_reference, ''))) < 5
  ) THEN
    RAISE EXCEPTION 'Manual PayPal payment must have an uploaded and verified receipt with a transaction reference.';
  END IF;

  IF v_provider = 'sociabuzz' AND NOT (
    (
      lower(coalesce(v_order.manual_payment_status, '')) IN ('submitted', 'verified')
      AND nullif(btrim(coalesce(v_order.receipt_path, '')), '') IS NOT NULL
      AND length(btrim(coalesce(v_order.manual_payment_reference, ''))) >= 5
      AND lower(coalesce(v_order.sociabuzz_status, '')) = 'verified_manually'
      AND length(btrim(coalesce(v_order.sociabuzz_reference, ''))) >= 5
    )
    OR
    (
      lower(coalesce(v_order.manual_payment_status, 'not_started')) = 'not_started'
      AND lower(coalesce(v_order.sociabuzz_status, '')) = 'verified_manually'
      AND length(btrim(coalesce(v_order.sociabuzz_reference, ''))) >= 5
    )
  ) THEN
    RAISE EXCEPTION 'SociaBuzz payment must be verified with a valid transaction reference before approval.';
  END IF;

  v_original_items := coalesce(v_order.items, '[]'::jsonb);
  IF jsonb_typeof(v_original_items) IS DISTINCT FROM 'array'
     OR jsonb_array_length(v_original_items) = 0 THEN
    RAISE EXCEPTION 'Order has no valid addon items.';
  END IF;

  -- Validate the complete submitted item list before accepting any selection.
  FOR v_item IN
    SELECT e.value FROM jsonb_array_elements(v_original_items) AS e(value)
  LOOP
    v_addon_id := btrim(coalesce(v_item->>'addon_id', ''));
    IF v_addon_id = '' THEN
      RAISE EXCEPTION 'Order contains an empty addon ID.';
    END IF;
    IF v_addon_id = ANY(v_all_ids) THEN
      RAISE EXCEPTION 'Order contains duplicate addon ID: %.', v_addon_id;
    END IF;
    v_all_ids := array_append(v_all_ids, v_addon_id);
  END LOOP;

  SELECT array_agg(btrim(x.addon_id) ORDER BY x.ordinality)
  INTO v_selected_ids
  FROM unnest(p_approved_addon_ids) WITH ORDINALITY AS x(addon_id, ordinality);

  IF coalesce(cardinality(v_selected_ids), 0) = 0
     OR EXISTS (
       SELECT 1 FROM unnest(v_selected_ids) AS x(addon_id)
       WHERE x.addon_id = ''
     ) THEN
    RAISE EXCEPTION 'Selected addon IDs contain an empty value.';
  END IF;

  IF cardinality(v_selected_ids) <> (
    SELECT count(DISTINCT x.addon_id)::integer
    FROM unnest(v_selected_ids) AS x(addon_id)
  ) THEN
    RAISE EXCEPTION 'Selected addon IDs contain duplicates.';
  END IF;

  FOREACH v_addon_id IN ARRAY v_selected_ids
  LOOP
    IF NOT (v_addon_id = ANY(v_all_ids)) THEN
      RAISE EXCEPTION 'Selected addon % does not belong to this order.', v_addon_id;
    END IF;
  END LOOP;

  v_is_partial := cardinality(v_selected_ids) < cardinality(v_all_ids);

  SELECT
    coalesce(
      jsonb_agg(e.value ORDER BY e.ordinality)
        FILTER (WHERE btrim(coalesce(e.value->>'addon_id', '')) = ANY(v_selected_ids)),
      '[]'::jsonb
    ),
    coalesce(
      jsonb_agg(e.value ORDER BY e.ordinality)
        FILTER (WHERE NOT (btrim(coalesce(e.value->>'addon_id', '')) = ANY(v_selected_ids))),
      '[]'::jsonb
    )
  INTO v_selected_items, v_excluded_items
  FROM jsonb_array_elements(v_original_items) WITH ORDINALITY AS e(value, ordinality);

  IF jsonb_array_length(v_selected_items) = 0 THEN
    RAISE EXCEPTION 'No addon was selected for approval.';
  END IF;

  -- Only selected addons receive a Library entitlement or a download counter increment.
  FOR v_item IN
    SELECT e.value FROM jsonb_array_elements(v_selected_items) AS e(value)
  LOOP
    v_addon_id := btrim(coalesce(v_item->>'addon_id', ''));

    PERFORM 1 FROM public.addons WHERE id = v_addon_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected addon % no longer exists; approval was cancelled.', v_addon_id;
    END IF;

    INSERT INTO public.member_library (
      member_id, addon_id, source, order_id, claimed_at,
      revoked_at, revoked_by, revoke_reason
    ) VALUES (
      p_member_id, v_addon_id, 'PURCHASE', v_order.id, now(),
      NULL, NULL, NULL
    )
    ON CONFLICT (member_id, addon_id) DO UPDATE SET
      source = 'PURCHASE',
      order_id = EXCLUDED.order_id,
      claimed_at = now(),
      revoked_at = NULL,
      revoked_by = NULL,
      revoke_reason = NULL;

    UPDATE public.addons
    SET downloads_count = greatest(0, coalesce(downloads_count, 0)) + 1,
        updated_at = now()
    WHERE id = v_addon_id;

    v_items_granted := v_items_granted + 1;
  END LOOP;

  -- Preserve the original transaction total/payment data. items now contains
  -- approved products only; excluded_items preserves unpaid products for audit.
  UPDATE public.addon_orders
  SET status = 'APPROVED',
      member_id = p_member_id,
      admin_note = coalesce(p_admin_note, ''),
      reviewed_at = now(),
      items = v_selected_items,
      excluded_items = v_excluded_items
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'status', 'APPROVED',
    'already_processed', false,
    'order_id', v_order.id,
    'member_id', p_member_id,
    'items_granted', v_items_granted,
    'approved_addon_ids', to_jsonb(v_selected_ids),
    'excluded_addon_ids', coalesce(
      (SELECT jsonb_agg(x.addon_id) FROM unnest(v_all_ids) AS x(addon_id)
       WHERE NOT (x.addon_id = ANY(v_selected_ids))),
      '[]'::jsonb
    ),
    'partial_approval', v_is_partial
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.approve_addon_order_with_selected_entitlements(text, bigint, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_addon_order_with_selected_entitlements(text, bigint, text, text[])
  TO service_role;

NOTIFY pgrst, 'reload schema';
