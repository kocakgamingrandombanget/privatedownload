-- Add USD discounted price to the addon catalog.
-- Existing products remain unchanged because the default 0 means no USD discount.
alter table public.addons
    add column if not exists discount_price_usd numeric(10,2) not null default 0;

comment on column public.addons.discount_price_usd is
    'Optional discounted USD price. A value of 0 or a value greater than/equal to price_usd means no discount.';
