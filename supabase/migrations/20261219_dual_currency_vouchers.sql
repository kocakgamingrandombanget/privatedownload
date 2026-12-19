-- One voucher code with independent IDR and USD discount settings.
-- Safe to run more than once. Legacy fields remain for backward compatibility.

ALTER TABLE public.vouchers
    ADD COLUMN IF NOT EXISTS discount_value_idr numeric(12,2),
    ADD COLUMN IF NOT EXISTS discount_value_usd numeric(12,2),
    ADD COLUMN IF NOT EXISTS min_purchase_usd numeric(12,2);

-- Migrate existing vouchers without inventing exchange rates.
-- Percentage discounts are currency-neutral, so preserve the percentage in both currencies.
-- Fixed discounts are copied only to their existing currency; admins can enter the other amount later.
UPDATE public.vouchers
SET
    discount_value_idr = CASE
        WHEN discount_type = 'PERCENT' THEN COALESCE(discount_value, 0)
        WHEN COALESCE(currency, 'IDR') = 'IDR' THEN COALESCE(discount_value, 0)
        ELSE 0
    END
WHERE discount_value_idr IS NULL;

UPDATE public.vouchers
SET
    discount_value_usd = CASE
        WHEN discount_type = 'PERCENT' THEN COALESCE(discount_value, 0)
        WHEN COALESCE(currency, 'IDR') = 'USD' THEN COALESCE(discount_value, 0)
        ELSE 0
    END
WHERE discount_value_usd IS NULL;

UPDATE public.vouchers
SET min_purchase_usd = CASE
    WHEN COALESCE(currency, 'IDR') = 'USD' THEN COALESCE(NULLIF(min_purchase_value, 0), min_purchase_idr, 0)
    ELSE 0
END
WHERE min_purchase_usd IS NULL;

ALTER TABLE public.vouchers
    ALTER COLUMN discount_value_idr SET DEFAULT 0,
    ALTER COLUMN discount_value_idr SET NOT NULL,
    ALTER COLUMN discount_value_usd SET DEFAULT 0,
    ALTER COLUMN discount_value_usd SET NOT NULL,
    ALTER COLUMN min_purchase_usd SET DEFAULT 0,
    ALTER COLUMN min_purchase_usd SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_vouchers_active_expiry
    ON public.vouchers (is_active, expires_at, created_at DESC);
