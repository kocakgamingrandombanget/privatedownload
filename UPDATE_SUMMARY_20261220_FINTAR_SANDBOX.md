# Heraclaus Studio — Fintar Sandbox Integration

## Included

- Fintar hosted Checkout integration in `payment.html`.
- Fintar payment creation in Supabase Edge Function `api`.
- Server-only `ft_test_` key enforcement; no live-mode option is exposed.
- Signed `Fintar-Signature-V1` webhook verification with timestamp tolerance.
- Database-backed webhook event deduplication and payment state tracking.
- Admin order UI displays Fintar Sandbox status and only allows approval after a signed `payment.paid` Sandbox event; Fintar orders cannot be rejected from this panel because expiry/failure events can be followed by payment confirmation.
- Validates the created payment response against the saved order ID, exact IDR amount, Sandbox flag and hosted-checkout URL.
- Fixes the checkout provider UI button update so the Manual path does not recurse during page initialization.
- Existing manual payment/receipt flow preserved.
- Fintar Sandbox checkout is restricted to IDR because the current Fintar API uses whole Rupiah amounts. USD checkout remains manual; no implicit exchange-rate conversion is performed.

## Required deployment

1. Run `supabase/migrations/20261220_fintar_sandbox_gateway.sql`.
2. Set `FINTAR_SECRET_KEY` (`ft_test_...`) and `FINTAR_WEBHOOK_SECRET` as Supabase Edge Function secrets.
3. Register the Sandbox webhook at `https://rjapsznwuyklxezfufea.supabase.co/functions/v1/api`.
4. Deploy the `api` Edge Function and publish the website files.
5. Test by creating an IDR checkout and using Fintar's Sandbox `simulate-payment` endpoint.

See `FINTAR_SANDBOX_SETUP.md` for the full setup and test procedure.
