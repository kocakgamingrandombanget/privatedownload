-- Heraclaus Studio checkout routing:
-- IDR -> Fintar (mode is selected privately by Supabase Secrets)
-- USD -> PayPal or SociaBuzz.
-- Existing orders, payment evidence, Sandbox history, and Library rows are preserved.

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS paypal_order_id text,
  ADD COLUMN IF NOT EXISTS paypal_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS paypal_capture_id text,
  ADD COLUMN IF NOT EXISTS paypal_mode text,
  ADD COLUMN IF NOT EXISTS paypal_paid_at timestamptz,
  ADD COLUMN IF NOT EXISTS paypal_error text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sociabuzz_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS sociabuzz_reference text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS sociabuzz_checkout_url text NOT NULL DEFAULT '';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'addon_orders_paypal_status_check'
      AND conrelid = 'public.addon_orders'::regclass
  ) THEN
    ALTER TABLE public.addon_orders
      ADD CONSTRAINT addon_orders_paypal_status_check
      CHECK (paypal_status IN ('not_started', 'created', 'completed', 'capture_pending', 'capture_failed', 'cancelled', 'create_failed', 'unknown'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'addon_orders_paypal_mode_check'
      AND conrelid = 'public.addon_orders'::regclass
  ) THEN
    ALTER TABLE public.addon_orders
      ADD CONSTRAINT addon_orders_paypal_mode_check
      CHECK (paypal_mode IS NULL OR paypal_mode IN ('sandbox', 'live'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'addon_orders_sociabuzz_status_check'
      AND conrelid = 'public.addon_orders'::regclass
  ) THEN
    ALTER TABLE public.addon_orders
      ADD CONSTRAINT addon_orders_sociabuzz_status_check
      CHECK (sociabuzz_status IN ('not_started', 'awaiting_manual_verification', 'verified_manually', 'rejected'));
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_addon_orders_paypal_order_id
  ON public.addon_orders (paypal_order_id)
  WHERE paypal_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_addon_orders_paypal_status
  ON public.addon_orders (payment_provider, paypal_status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_addon_orders_sociabuzz_status
  ON public.addon_orders (payment_provider, sociabuzz_status, created_at DESC);

CREATE TABLE IF NOT EXISTS public.paypal_webhook_events (
  event_id text PRIMARY KEY,
  event_type text NOT NULL,
  paypal_order_id text NOT NULL DEFAULT '',
  capture_id text NOT NULL DEFAULT '',
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  received_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_paypal_webhook_events_order
  ON public.paypal_webhook_events (paypal_order_id, received_at DESC);

ALTER TABLE public.paypal_webhook_events ENABLE ROW LEVEL SECURITY;

-- The order insert and voucher quota reservation remain in one transaction.
-- Provider/currency routing is checked again in PostgreSQL, not trusted from the browser.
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
  v_paypal_mode text;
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

  v_paypal_mode := nullif(lower(btrim(coalesce(p_order->>'paypal_mode', ''))), '');
  IF v_provider = 'paypal' AND v_paypal_mode NOT IN ('sandbox', 'live') THEN
    RAISE EXCEPTION 'PayPal order must include a valid payment mode.';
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
    CASE WHEN v_provider = 'paypal' THEN v_paypal_mode ELSE NULL END,
    CASE WHEN v_provider = 'sociabuzz' THEN 'awaiting_manual_verification' ELSE 'not_started' END,
    CASE WHEN v_provider = 'sociabuzz' THEN coalesce(p_order->>'sociabuzz_checkout_url', '') ELSE '' END,
    coalesce(p_order->>'receipt_path', ''),
    coalesce(p_order->>'status', 'PENDING')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_addon_order_with_voucher(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_addon_order_with_voucher(jsonb) TO service_role;

-- Confirm only exact USD amount, correct PayPal environment, correct order ID,
-- and a completed capture. Event IDs are unique for webhook idempotency.
CREATE OR REPLACE FUNCTION public.confirm_paypal_order_payment(
  p_paypal_order_id text,
  p_capture_id text,
  p_amount numeric,
  p_currency text,
  p_mode text,
  p_event_id text DEFAULT '',
  p_event jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.addon_orders%ROWTYPE;
  v_inserted integer := 0;
BEGIN
  IF nullif(btrim(coalesce(p_paypal_order_id, '')), '') IS NULL
     OR nullif(btrim(coalesce(p_capture_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'PayPal order ID and capture ID are required.';
  END IF;

  SELECT * INTO v_order
  FROM public.addon_orders
  WHERE paypal_order_id = p_paypal_order_id
    AND lower(coalesce(payment_provider, '')) = 'paypal'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Heraclaus PayPal order matches this PayPal order ID.';
  END IF;

  IF v_order.currency <> 'USD'
     OR upper(coalesce(p_currency, '')) <> 'USD'
     OR round(coalesce(p_amount, 0), 2) <> round(coalesce(v_order.total_usd, 0), 2) THEN
    RAISE EXCEPTION 'PayPal capture amount/currency does not match the stored USD order.';
  END IF;
  IF lower(coalesce(v_order.paypal_mode, '')) <> lower(coalesce(p_mode, '')) THEN
    RAISE EXCEPTION 'PayPal capture environment does not match the saved order.';
  END IF;

  IF nullif(btrim(coalesce(p_event_id, '')), '') IS NOT NULL THEN
    INSERT INTO public.paypal_webhook_events (
      event_id, event_type, paypal_order_id, capture_id, payload
    ) VALUES (
      p_event_id,
      coalesce(p_event->>'event_type', 'PAYMENT.CAPTURE.COMPLETED'),
      p_paypal_order_id,
      p_capture_id,
      coalesce(p_event, '{}'::jsonb)
    ) ON CONFLICT (event_id) DO NOTHING;
    GET DIAGNOSTICS v_inserted = ROW_COUNT;
    IF v_inserted = 0 THEN
      RETURN jsonb_build_object('duplicate', true, 'order_id', v_order.id, 'paypal_order_id', p_paypal_order_id);
    END IF;
  END IF;

  IF lower(coalesce(v_order.paypal_status, '')) = 'completed' THEN
    IF coalesce(v_order.paypal_capture_id, '') <> p_capture_id THEN
      RAISE EXCEPTION 'A different PayPal capture ID is already recorded for this order.';
    END IF;
    RETURN jsonb_build_object('already_paid', true, 'order_id', v_order.id, 'paypal_order_id', p_paypal_order_id);
  END IF;

  -- A late provider event must never grant an entitlement to a cancelled/rejected
  -- local order. Record the money movement for manual reconciliation instead.
  IF upper(coalesce(v_order.status, '')) NOT IN ('PENDING', 'APPROVED') THEN
    UPDATE public.addon_orders
    SET paypal_status = 'completed',
        paypal_capture_id = p_capture_id,
        paypal_paid_at = coalesce(paypal_paid_at, now()),
        paypal_error = 'PayPal confirmed payment after the Heraclaus order was cancelled/rejected. Manual reconciliation/refund is required; do not approve this order.'
    WHERE id = v_order.id;

    RETURN jsonb_build_object(
      'late_payment', true,
      'manual_reconciliation_required', true,
      'order_id', v_order.id,
      'paypal_order_id', p_paypal_order_id,
      'capture_id', p_capture_id
    );
  END IF;

  UPDATE public.addon_orders
  SET paypal_status = 'completed',
      paypal_capture_id = p_capture_id,
      paypal_paid_at = coalesce(paypal_paid_at, now()),
      paypal_error = ''
  WHERE id = v_order.id;

  RETURN jsonb_build_object(
    'confirmed', true,
    'order_id', v_order.id,
    'paypal_order_id', p_paypal_order_id,
    'capture_id', p_capture_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_paypal_order_payment(text, text, numeric, text, text, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_paypal_order_payment(text, text, numeric, text, text, text, jsonb)
  TO service_role;

-- Release the reserved voucher exactly once if the PayPal API definitively fails to create an order.
CREATE OR REPLACE FUNCTION public.fail_paypal_order_creation(p_order_id text, p_error text DEFAULT '')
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
    AND payment_provider = 'paypal'
    AND status = 'PENDING'
    AND paypal_order_id IS NULL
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
      paypal_status = 'create_failed',
      paypal_error = left(coalesce(p_error, ''), 500),
      admin_note = 'PayPal could not create a checkout order.'
  WHERE id = p_order_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.fail_paypal_order_creation(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fail_paypal_order_creation(text, text) TO service_role;

-- Buyer may abandon an uncompleted PayPal redirect. Cancel the pending Heraclaus order
-- and release its voucher reservation without deleting the audit record.
CREATE OR REPLACE FUNCTION public.cancel_paypal_checkout_order(p_order_id text, p_paypal_order_id text)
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
    AND paypal_order_id = p_paypal_order_id
    AND payment_provider = 'paypal'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'PayPal checkout order was not found.';
  END IF;
  IF v_order.status = 'CANCELLED' THEN
    RETURN false;
  END IF;
  IF v_order.status <> 'PENDING' OR lower(coalesce(v_order.paypal_status, '')) = 'completed' THEN
    RAISE EXCEPTION 'A completed or processed PayPal order cannot be cancelled.';
  END IF;

  IF v_order.voucher_code IS NOT NULL AND btrim(v_order.voucher_code) <> '' THEN
    UPDATE public.vouchers
    SET used_count = greatest(0, used_count - 1)
    WHERE code = v_order.voucher_code;
  END IF;

  UPDATE public.addon_orders
  SET status = 'CANCELLED',
      paypal_status = 'cancelled',
      paypal_error = 'Buyer cancelled PayPal checkout.'
  WHERE id = p_order_id;
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.cancel_paypal_checkout_order(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_paypal_checkout_order(text, text) TO service_role;


-- Reject a pending manual/SociaBuzz order and release its voucher reservation
-- in the same transaction. Fintar and PayPal rejections require provider-side
-- reconciliation and are intentionally not allowed through this generic path.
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
  IF lower(coalesce(v_order.payment_provider, 'manual')) IN ('fintar', 'paypal') THEN
    RAISE EXCEPTION 'Fintar and PayPal orders require provider-side reconciliation before rejection.';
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

-- Defense in depth: approval cannot grant entitlements before payment confirmation.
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
    IF lower(coalesce(NEW.payment_provider, '')) = 'paypal'
       AND lower(coalesce(NEW.paypal_status, '')) <> 'completed' THEN
      RAISE EXCEPTION 'PayPal payment has not been captured and confirmed.';
    END IF;
    IF lower(coalesce(NEW.payment_provider, '')) = 'sociabuzz'
       AND (lower(coalesce(NEW.sociabuzz_status, '')) <> 'verified_manually'
            OR length(btrim(coalesce(NEW.sociabuzz_reference, ''))) < 5) THEN
      RAISE EXCEPTION 'SociaBuzz payment requires an admin-verified transaction reference.';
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

COMMENT ON COLUMN public.addon_orders.paypal_mode IS
  'Immutable PayPal environment used when the order was created: sandbox or live.';
COMMENT ON COLUMN public.addon_orders.sociabuzz_reference IS
  'Transaction reference manually checked by an admin in SociaBuzz dashboard before approval.';
