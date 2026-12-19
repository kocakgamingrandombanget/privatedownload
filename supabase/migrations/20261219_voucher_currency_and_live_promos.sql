-- Voucher currency support (IDR/USD), checkout totals, and live public promotions.
-- Safe to run more than once.

ALTER TABLE public.vouchers
    ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'IDR',
    ADD COLUMN IF NOT EXISTS min_purchase_value numeric(12,2) NOT NULL DEFAULT 0;

ALTER TABLE public.vouchers
    ALTER COLUMN discount_value TYPE numeric(12,2)
    USING discount_value::numeric(12,2);

-- Preserve all existing voucher thresholds as IDR values.
UPDATE public.vouchers
SET currency = 'IDR'
WHERE currency IS NULL OR currency NOT IN ('IDR', 'USD');

UPDATE public.vouchers
SET min_purchase_value = COALESCE(min_purchase_idr, 0)
WHERE COALESCE(min_purchase_value, 0) = 0
  AND COALESCE(min_purchase_idr, 0) > 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'vouchers_currency_check'
          AND conrelid = 'public.vouchers'::regclass
    ) THEN
        ALTER TABLE public.vouchers
            ADD CONSTRAINT vouchers_currency_check CHECK (currency IN ('IDR', 'USD'));
    END IF;
END $$;

ALTER TABLE public.addon_orders
    ADD COLUMN IF NOT EXISTS discount_amount_usd numeric(12,2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_vouchers_active_expiry
    ON public.vouchers (is_active, expires_at, created_at DESC);
