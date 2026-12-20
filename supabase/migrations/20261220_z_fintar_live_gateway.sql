-- Heraclaus Studio: Fintar dual-mode checkout (Sandbox + Live).
-- Safe to run after 20261220_fintar_sandbox_gateway.sql and
-- 20261220_addon_voucher_currency_integrity.sql.
-- Existing Sandbox orders are backfilled as livemode=false. No orders are deleted.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS fintar_livemode boolean;

-- The previous implementation only created Sandbox payments. Preserve that identity.
UPDATE public.addon_orders
SET fintar_livemode = false
WHERE lower(coalesce(payment_provider, '')) = 'fintar'
  AND fintar_livemode IS NULL;

-- Keep the voucher-use reservation and order insert in one transaction, now also
-- persisting the immutable Fintar mode for each order.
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
  IF v_provider NOT IN ('manual', 'fintar') THEN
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
    currency, payment_method, payment_provider, fintar_livemode, receipt_path, status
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
    coalesce(p_order->>'payment_method', 'QRIS'),
    v_provider,
    v_livemode,
    coalesce(p_order->>'receipt_path', ''),
    coalesce(p_order->>'status', 'PENDING')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_addon_order_with_voucher(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_addon_order_with_voucher(jsonb) TO service_role;

-- Verified webhook events can now come from either mode. The Edge Function
-- verifies the raw-body signature with the corresponding mode-specific secret.
-- This function also binds the event's livemode to the order created in that mode.
CREATE OR REPLACE FUNCTION public.process_fintar_webhook_event(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id text := coalesce(p_event->>'id', '');
  v_event_type text := coalesce(p_event->>'type', '');
  v_livemode boolean;
  v_data jsonb := coalesce(p_event->'data', '{}'::jsonb);
  v_order_id text := coalesce(p_event->'data'->>'external_id', '');
  v_payment_id text := coalesce(p_event->'data'->>'payment_request_id', '');
  v_order public.addon_orders%ROWTYPE;
  v_inserted integer := 0;
  v_amount bigint;
  v_currency text;
  v_status text;
  v_fee bigint;
  v_net bigint;
BEGIN
  IF jsonb_typeof(p_event) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid Fintar event payload.';
  END IF;
  IF jsonb_typeof(p_event->'livemode') IS DISTINCT FROM 'boolean' THEN
    RAISE EXCEPTION 'Fintar event is missing a valid livemode flag.';
  END IF;
  v_livemode := (p_event->>'livemode')::boolean;

  IF v_event_id = '' OR v_order_id = '' OR v_payment_id = '' THEN
    RAISE EXCEPTION 'Fintar event is missing its id, external_id, or payment_request_id.';
  END IF;
  IF v_event_type NOT IN ('payment.paid', 'payment.expired', 'payment.failed') THEN
    RETURN jsonb_build_object('ignored', true, 'event_id', v_event_id);
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = v_order_id AND lower(coalesce(payment_provider, '')) = 'fintar'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Fintar order matches external_id %.', v_order_id;
  END IF;
  IF v_order.currency <> 'IDR' THEN
    RAISE EXCEPTION 'Fintar order currency mismatch; this integration accepts IDR only.';
  END IF;
  IF v_order.fintar_livemode IS DISTINCT FROM v_livemode THEN
    RAISE EXCEPTION 'Fintar event mode does not match the order mode.';
  END IF;
  IF v_order.fintar_payment_request_id IS NOT NULL
     AND v_order.fintar_payment_request_id <> v_payment_id THEN
    RAISE EXCEPTION 'Fintar payment request ID does not match the saved order.';
  END IF;

  IF coalesce(v_data->>'amount', '') !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Fintar event amount is missing or invalid.';
  END IF;
  v_amount := (v_data->>'amount')::bigint;
  v_currency := upper(coalesce(v_data->>'currency', ''));
  v_status := lower(coalesce(v_data->>'status', ''));
  IF v_currency <> 'IDR' OR v_amount IS DISTINCT FROM v_order.total_idr::bigint THEN
    RAISE EXCEPTION 'Fintar payment amount/currency does not match the order.';
  END IF;
  IF v_event_type = 'payment.paid' AND v_status <> 'succeeded' THEN
    RAISE EXCEPTION 'payment.paid event does not contain succeeded status.';
  END IF;

  INSERT INTO public.fintar_webhook_events (
    event_id, event_type, payment_request_id, external_id, livemode, payload
  ) VALUES (
    v_event_id, v_event_type, v_payment_id, v_order_id, v_livemode, p_event
  ) ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN jsonb_build_object('duplicate', true, 'event_id', v_event_id, 'order_id', v_order_id);
  END IF;

  v_fee := CASE WHEN coalesce(v_data->>'fee', '') ~ '^[0-9]+$' THEN (v_data->>'fee')::bigint ELSE 0 END;
  v_net := CASE WHEN coalesce(v_data->>'net', '') ~ '^[0-9]+$' THEN (v_data->>'net')::bigint ELSE 0 END;

  IF v_event_type = 'payment.paid' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_status = 'succeeded',
        fintar_livemode = v_livemode,
        fintar_fee = least(2147483647, greatest(0, v_fee))::integer,
        fintar_net = least(2147483647, greatest(0, v_net))::integer,
        fintar_paid_at = coalesce(nullif(v_data->>'paid_at', '')::timestamptz, now()),
        fintar_error = ''
    WHERE id = v_order_id;
  ELSIF v_event_type = 'payment.expired' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_livemode = v_livemode,
        fintar_status = CASE WHEN fintar_status = 'succeeded' THEN 'succeeded' ELSE 'expired' END
    WHERE id = v_order_id;
  ELSIF v_event_type = 'payment.failed' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_livemode = v_livemode,
        fintar_status = CASE WHEN fintar_status = 'succeeded' THEN 'succeeded' ELSE 'failed' END
    WHERE id = v_order_id;
  END IF;

  RETURN jsonb_build_object(
    'processed', true,
    'event_id', v_event_id,
    'event_type', v_event_type,
    'order_id', v_order_id,
    'livemode', v_livemode
  );
END;
$$;

REVOKE ALL ON FUNCTION public.process_fintar_webhook_event(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_fintar_webhook_event(jsonb) TO service_role;

-- The same definitive create-failure rollback applies to Live and Sandbox.
CREATE OR REPLACE FUNCTION public.fail_fintar_order_creation(p_order_id text, p_error text DEFAULT '')
RETURNS boolean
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
    AND payment_provider = 'fintar'
    AND status = 'PENDING'
    AND fintar_payment_request_id IS NULL
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF v_order.voucher_code IS NOT NULL AND btrim(v_order.voucher_code) <> '' THEN
    UPDATE public.vouchers
    SET used_count = greatest(0, used_count - 1)
    WHERE code = v_order.voucher_code;
  END IF;

  UPDATE public.addon_orders
  SET status = 'REJECTED',
      fintar_status = 'create_failed',
      fintar_error = left(coalesce(p_error, ''), 500),
      admin_note = 'Fintar could not create a payment request.'
  WHERE id = p_order_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fail_fintar_order_creation(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_fintar_order_creation(text, text) TO service_role;

COMMENT ON COLUMN public.addon_orders.fintar_livemode IS
  'Immutable payment environment for this Fintar order: false=Sandbox, true=Live.';
