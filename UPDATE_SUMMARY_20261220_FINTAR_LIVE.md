# Update Heraclaus Studio — Fintar Live Checkout

- Added configurable Fintar Sandbox/Live mode controlled only by Supabase Secrets.
- Added separate Live and Sandbox API keys and webhook signing secrets; legacy secrets remain Sandbox-only fallbacks.
- Checkout only becomes enabled when the selected mode's API key and webhook secret are configured.
- Verified webhook signatures against the mode-specific secret and bound `livemode` to the order.
- Added dual-mode database webhook processing and persisted mode in the order-create RPC.
- Preserved existing Sandbox orders, Sandbox reset restrictions, manual payments, IDR/USD pricing and addon vouchers.
- Fintar payment remains IDR-only; USD continues through manual payment with no implicit FX.
- Kept webhook confirmation as the sole payment proof; admin approval remains required before Library entitlement.
- Added compliance display for next-day WIB fulfilment on Fintar orders above Rp1,000,000.

Migration required: `supabase/migrations/20261220_z_fintar_live_gateway.sql`.
Secrets required for Live: `FINTAR_ACTIVE_MODE=live`, `FINTAR_LIVE_SECRET_KEY`, `FINTAR_LIVE_WEBHOOK_SECRET`.
