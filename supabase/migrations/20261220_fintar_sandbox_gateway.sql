-- Heraclaus Studio: Fintar Sandbox checkout and signed webhook processing.
-- Safe to run repeatedly. Existing orders, vouchers, and entitlements are preserved.
-- Fintar payment requests currently use whole IDR amounts; USD checkout stays manual.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS fintar_payment_request_id text,
  ADD COLUMN IF NOT EXISTS fintar_checkout_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS fintar_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS fintar_livemode boolean,
  ADD COLUMN IF NOT EXISTS fintar_fee integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fintar_net integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fintar_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS fintar_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS fintar_error text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'addon_orders_fintar_status_check'
      AND conrelid = 'public.addon_orders'::regclass
  ) THEN
    ALTER TABLE public.addon_orders
      ADD CONSTRAINT addon_orders_fintar_status_check
      CHECK (fintar_status IN ('not_started', 'pending', 'succeeded', 'expired', 'failed', 'create_failed', 'unknown'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_addon_orders_fintar_payment_request
  ON public.addon_orders (fintar_payment_request_id)
  WHERE fintar_payment_request_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_addon_orders_fintar_status
  ON public.addon_orders (payment_provider, fintar_status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.fintar_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  payment_request_id text NOT NULL DEFAULT '',
  external_id text NOT NULL DEFAULT '',
  livemode boolean NOT NULL DEFAULT false,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fintar_webhook_events_external_id
  ON public.fintar_webhook_events (external_id, received_at DESC);

ALTER TABLE public.fintar_webhook_events ENABLE ROW LEVEL SECURITY;

-- Accepts only verified Sandbox event payloads from the Edge Function's service role.
-- Event idempotency and order state changes occur in one database transaction.
CREATE OR REPLACE FUNCTION public.process_fintar_webhook_event(p_event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id text := coalesce(p_event->>'id', '');
  v_event_type text := coalesce(p_event->>'type', '');
  v_livemode boolean := coalesce((p_event->>'livemode')::boolean, true);
  v_data jsonb := coalesce(p_event->'data', '{}'::jsonb);
  v_order_id text := coalesce(p_event->'data'->>'external_id', '');
  v_payment_id text := coalesce(p_event->'data'->>'payment_request_id', '');
  v_order public.addon_orders%ROWTYPE;
  v_inserted integer := 0;
  v_amount bigint;
  v_currency text;
BEGIN
  IF jsonb_typeof(p_event) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid Fintar event payload.';
  END IF;
  IF v_event_id = '' OR v_order_id = '' OR v_payment_id = '' THEN
    RAISE EXCEPTION 'Fintar event is missing its id, external_id, or payment_request_id.';
  END IF;
  IF v_livemode IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'Live Fintar events are disabled for this Sandbox integration.';
  END IF;
  IF v_event_type NOT IN ('payment.paid', 'payment.expired', 'payment.failed') THEN
    RETURN jsonb_build_object('ignored', true, 'event_id', v_event_id);
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE id = v_order_id AND payment_provider = 'fintar'
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Fintar order matches external_id %.', v_order_id;
  END IF;
  IF v_order.currency <> 'IDR' THEN
    RAISE EXCEPTION 'Fintar order currency mismatch; this integration accepts IDR only.';
  END IF;
  IF v_order.fintar_payment_request_id IS NOT NULL
     AND v_order.fintar_payment_request_id <> v_payment_id THEN
    RAISE EXCEPTION 'Fintar payment request ID does not match the saved order.';
  END IF;

  IF v_event_type = 'payment.paid' THEN
    v_amount := nullif(v_data->>'amount', '')::bigint;
    v_currency := upper(coalesce(v_data->>'currency', ''));
    IF v_currency <> 'IDR' OR v_amount IS DISTINCT FROM v_order.total_idr::bigint THEN
      RAISE EXCEPTION 'Fintar payment amount/currency does not match the order.';
    END IF;
  END IF;

  INSERT INTO public.fintar_webhook_events (
    event_id, event_type, payment_request_id, external_id, livemode, payload
  ) VALUES (
    v_event_id, v_event_type, v_payment_id, v_order_id, false, p_event
  ) ON CONFLICT (event_id) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted = 0 THEN
    RETURN jsonb_build_object('duplicate', true, 'event_id', v_event_id, 'order_id', v_order_id);
  END IF;

  IF v_event_type = 'payment.paid' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_status = 'succeeded',
        fintar_livemode = false,
        fintar_fee = greatest(0, coalesce(nullif(v_data->>'fee', '')::integer, 0)),
        fintar_net = greatest(0, coalesce(nullif(v_data->>'net', '')::integer, 0)),
        fintar_paid_at = coalesce(nullif(v_data->>'paid_at', '')::timestamptz, now()),
        fintar_error = ''
    WHERE id = v_order_id;
  ELSIF v_event_type = 'payment.expired' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_status = CASE WHEN fintar_status = 'succeeded' THEN 'succeeded' ELSE 'expired' END
    WHERE id = v_order_id;
  ELSIF v_event_type = 'payment.failed' THEN
    UPDATE public.addon_orders
    SET fintar_payment_request_id = v_payment_id,
        fintar_status = CASE WHEN fintar_status = 'succeeded' THEN 'succeeded' ELSE 'failed' END
    WHERE id = v_order_id;
  END IF;

  RETURN jsonb_build_object(
    'processed', true,
    'event_id', v_event_id,
    'event_type', v_event_type,
    'order_id', v_order_id
  );
END;
$$;

-- A definitive 4xx create failure means Fintar did not create the payment.
-- Mark the attempted order rejected and release its reserved voucher use atomically.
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
      admin_note = 'Fintar Sandbox could not create a payment request.'
  WHERE id = p_order_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.process_fintar_webhook_event(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_fintar_order_creation(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.process_fintar_webhook_event(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_fintar_order_creation(text, text) TO service_role;
