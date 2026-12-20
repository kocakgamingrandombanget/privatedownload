-- Heraclaus Studio: per-addon vouchers, dual-currency prices, and atomic order creation.
-- Safe to run repeatedly. Existing product, voucher, and order rows are preserved.

ALTER TABLE public.addons
  ADD COLUMN IF NOT EXISTS discount_price_idr integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_price_usd numeric(10,2) NOT NULL DEFAULT 0;

ALTER TABLE public.vouchers
  ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'IDR',
  ADD COLUMN IF NOT EXISTS discount_value numeric(12,2) NOT NULL DEFAULT 10,
  ADD COLUMN IF NOT EXISTS discount_value_idr numeric(12,2),
  ADD COLUMN IF NOT EXISTS discount_value_usd numeric(12,2),
  ADD COLUMN IF NOT EXISTS min_purchase_value numeric(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_purchase_idr integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS min_purchase_usd numeric(12,2),
  ADD COLUMN IF NOT EXISTS scope_type text NOT NULL DEFAULT 'ALL',
  ADD COLUMN IF NOT EXISTS addon_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS max_uses integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS used_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS description_en text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS description_id text NOT NULL DEFAULT '';

-- Backfill only missing currency-specific values. Existing non-null values stay untouched.
UPDATE public.vouchers
SET discount_value_idr = CASE
  WHEN discount_type = 'PERCENT' THEN COALESCE(discount_value, 0)
  WHEN COALESCE(currency, 'IDR') = 'IDR' THEN COALESCE(discount_value, 0)
  ELSE 0
END
WHERE discount_value_idr IS NULL;

UPDATE public.vouchers
SET discount_value_usd = CASE
  WHEN discount_type = 'PERCENT' THEN COALESCE(discount_value, 0)
  WHEN COALESCE(currency, 'IDR') = 'USD' THEN COALESCE(discount_value, 0)
  ELSE 0
END
WHERE discount_value_usd IS NULL;

UPDATE public.vouchers
SET min_purchase_usd = CASE
  WHEN COALESCE(currency, 'IDR') = 'USD'
    THEN COALESCE(NULLIF(min_purchase_value, 0), min_purchase_idr, 0)
  ELSE 0
END
WHERE min_purchase_usd IS NULL;

UPDATE public.vouchers
SET min_purchase_idr = ROUND(COALESCE(min_purchase_value, 0))::integer
WHERE COALESCE(currency, 'IDR') = 'IDR'
  AND COALESCE(min_purchase_idr, 0) = 0
  AND COALESCE(min_purchase_value, 0) > 0;

UPDATE public.vouchers
SET min_purchase_idr = 0
WHERE min_purchase_idr IS NULL;

UPDATE public.vouchers
SET max_uses = 0
WHERE max_uses IS NULL OR max_uses < 0;

UPDATE public.vouchers
SET used_count = 0
WHERE used_count IS NULL OR used_count < 0;

UPDATE public.vouchers
SET scope_type = 'ALL'
WHERE scope_type IS NULL OR scope_type NOT IN ('ALL', 'SPECIFIC');

UPDATE public.vouchers
SET addon_ids = '[]'::jsonb
WHERE addon_ids IS NULL OR jsonb_typeof(addon_ids) <> 'array';

ALTER TABLE public.vouchers
  ALTER COLUMN discount_value_idr SET DEFAULT 0,
  ALTER COLUMN discount_value_idr SET NOT NULL,
  ALTER COLUMN discount_value_usd SET DEFAULT 0,
  ALTER COLUMN discount_value_usd SET NOT NULL,
  ALTER COLUMN min_purchase_usd SET DEFAULT 0,
  ALTER COLUMN min_purchase_usd SET NOT NULL,
  ALTER COLUMN min_purchase_idr SET DEFAULT 0,
  ALTER COLUMN min_purchase_idr SET NOT NULL,
  ALTER COLUMN max_uses SET DEFAULT 0,
  ALTER COLUMN max_uses SET NOT NULL,
  ALTER COLUMN used_count SET DEFAULT 0,
  ALTER COLUMN used_count SET NOT NULL,
  ALTER COLUMN scope_type SET DEFAULT 'ALL',
  ALTER COLUMN scope_type SET NOT NULL,
  ALTER COLUMN addon_ids SET DEFAULT '[]'::jsonb,
  ALTER COLUMN addon_ids SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'vouchers_scope_type_check'
      AND conrelid = 'public.vouchers'::regclass
  ) THEN
    ALTER TABLE public.vouchers
      ADD CONSTRAINT vouchers_scope_type_check CHECK (scope_type IN ('ALL', 'SPECIFIC'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'vouchers_addon_ids_array_check'
      AND conrelid = 'public.vouchers'::regclass
  ) THEN
    ALTER TABLE public.vouchers
      ADD CONSTRAINT vouchers_addon_ids_array_check CHECK (jsonb_typeof(addon_ids) = 'array');
  END IF;
END $$;

ALTER TABLE public.addon_orders
  ADD COLUMN IF NOT EXISTS voucher_code text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS discount_amount_idr integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS discount_amount_usd numeric(12,2) NOT NULL DEFAULT 0;

-- A single transaction updates voucher usage and inserts the order. If either fails,
-- PostgreSQL rolls both operations back, preventing lost voucher quota and overuse.
CREATE OR REPLACE FUNCTION public.create_addon_order_with_voucher(p_order jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text := upper(btrim(coalesce(p_order->>'voucher_code', '')));
BEGIN
  IF jsonb_typeof(p_order) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid order payload.';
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
    currency, payment_method, payment_provider, receipt_path, status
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
    CASE WHEN upper(coalesce(p_order->>'currency', 'IDR')) = 'USD' THEN 'USD' ELSE 'IDR' END,
    coalesce(p_order->>'payment_method', 'QRIS'),
    coalesce(p_order->>'payment_provider', 'manual'),
    coalesce(p_order->>'receipt_path', ''),
    coalesce(p_order->>'status', 'PENDING')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_addon_order_with_voucher(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_addon_order_with_voucher(jsonb) TO service_role;

CREATE INDEX IF NOT EXISTS idx_vouchers_scope_type ON public.vouchers(scope_type);
CREATE INDEX IF NOT EXISTS idx_vouchers_active_expiry ON public.vouchers(is_active, expires_at, created_at DESC);
