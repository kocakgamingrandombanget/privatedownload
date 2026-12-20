# Update Summary — Checkout currency routing

- Replaced checkout gateway choice for IDR with automatic Fintar routing; Fintar Live/Sandbox mode remains an internal Supabase secret setting and is not exposed in checkout UI.
- USD checkout now offers PayPal and SociaBuzz.
- Enforced the currency/provider mapping in the Edge Function and in PostgreSQL order-creation RPC.
- Added PayPal Orders v2 server-side create and capture flow with saved PayPal mode, checkout token binding, exact amount checks, idempotency keys, and webhook signature verification against the correct PayPal app/webhook ID.
- Added SociaBuzz order reference flow with explicit manual admin transaction verification because the public docs reviewed do not document dynamic per-cart invoice creation.
- Preserved Fintar, voucher per addon, multi-currency prices/discounts, existing Sandbox order/reset workflows, member Library approval, access revoke/restore, and historical manual order visibility.
- Added protections for late PayPal capture arriving after local order cancellation/rejection: payment is recorded for reconciliation, but no Library entitlement is granted.
- Updated `payment.html` and `client.html` checkout/admin UI.

Required migration: `supabase/migrations/20261220_zz_checkout_currency_routing_paypal_sociabuzz.sql`.
See `HERACLAUS_CHECKOUT_CURRENCY_ROUTING_SETUP.md` for secrets, webhooks, deployment and testing.
