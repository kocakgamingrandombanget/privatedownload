# Heraclaus Studio — Currency-based checkout routing

## Checkout behavior

- IDR: automatically routed to Fintar Hosted Checkout. The buyer does not choose a gateway, and the storefront does not display the Fintar Live/Sandbox mode. The active Fintar mode is selected only by Supabase Edge Function secrets.
- USD: the buyer chooses PayPal or SociaBuzz.
- PayPal: order creation and capture happen server-side. The browser return URL is not proof of payment. A PayPal webhook is independently verified using the webhook ID and credentials for the matching PayPal environment.
- SociaBuzz: the site creates a Heraclaus order and sends the buyer to the configured SociaBuzz page. The buyer must pay the exact USD total and include the Heraclaus order ID in the payment message. An administrator checks the transaction in SociaBuzz and enters its transaction reference before approving the order. The public SociaBuzz documentation reviewed for this integration does not document a dynamic per-cart invoice creation API, so the integration deliberately does not auto-confirm SociaBuzz based on a return URL.
- Existing manual orders remain in the admin order history. New checkout no longer offers manual receipt upload.

## Required database migration

This project already contains the previous Fintar, Sandbox reset, access-control, voucher/currency, and data-integrity migrations. Apply the new migration after those existing migrations:

`supabase/migrations/20261220_zz_checkout_currency_routing_paypal_sociabuzz.sql`

If applying via Supabase SQL Editor, run the entire file once. Do not remove previous migrations; they contain the prior Fintar and voucher workflow.

## Supabase Edge Function Secrets

### Fintar — IDR only

Keep the Fintar settings already used by the project. For example:

- `FINTAR_ACTIVE_MODE=live` or `sandbox`
- `FINTAR_LIVE_SECRET_KEY`
- `FINTAR_LIVE_WEBHOOK_SECRET`
- `FINTAR_SANDBOX_SECRET_KEY`
- `FINTAR_SANDBOX_WEBHOOK_SECRET`

The active mode is not shown in the checkout UI. Do not put any secret key in `config.js`, HTML, or a public repository.

### PayPal — USD

To activate PayPal Live, configure all three values:

- `PAYPAL_ACTIVE_MODE=live`
- `PAYPAL_LIVE_CLIENT_ID`
- `PAYPAL_LIVE_CLIENT_SECRET`
- `PAYPAL_LIVE_WEBHOOK_ID`

To retain PayPal Sandbox order support, keep:

- `PAYPAL_SANDBOX_CLIENT_ID`
- `PAYPAL_SANDBOX_CLIENT_SECRET`
- `PAYPAL_SANDBOX_WEBHOOK_ID`

To test without charging real money, set `PAYPAL_ACTIVE_MODE=sandbox` and supply the Sandbox credentials and webhook ID. To accept real USD payments, set `PAYPAL_ACTIVE_MODE=live` only after the Live app and Live webhook have been created in PayPal Developer Dashboard.

Register a PayPal webhook for each configured environment using this same URL:

`https://rjapsznwuyklxezfufea.supabase.co/functions/v1/api`

Subscribe to `PAYMENT.CAPTURE.COMPLETED`. Copy the webhook ID (not its signing secret) from each PayPal app into the corresponding `PAYPAL_*_WEBHOOK_ID` secret. PayPal webhook verification is performed against the matching PayPal environment.

### SociaBuzz — USD

Set:

- `SOCIABUZZ_CHECKOUT_URL=https://sociabuzz.com/<your-shop-or-tribe-page>`

Use the actual public SociaBuzz SHOP/TRIBE destination for your account. This URL is only opened after the Heraclaus order has been created. The buyer must pay the exact order total and include the Heraclaus order ID in the payment note/message. Admin checks the payment in SociaBuzz and approves with the transaction reference in the admin prompt.

SociaBuzz page URL is validated server-side to ensure HTTPS and a `sociabuzz.com` host. Do not use a URL from another provider.

## Deploy

1. Apply `20261220_zz_checkout_currency_routing_paypal_sociabuzz.sql` after the existing project migrations.
2. Set the required secrets above in Supabase → Edge Functions → Secrets.
3. Deploy the `api` Edge Function from `supabase/functions/api/index.ts`.
4. Publish the website files, including `payment.html` and `client.html`.
5. Confirm `GET /functions/v1/api?action=get_checkout_config` returns `fintar.enabled=true` for IDR and the configured USD providers as enabled.

## Expected checkout UX

- IDR selected: no gateway selector; the button proceeds to secure Fintar checkout. The page never labels it as Fintar Live or Sandbox.
- USD selected: PayPal and SociaBuzz buttons appear. If only one is configured, only that choice is usable.
- The server independently enforces the mapping. A browser cannot send PayPal/SociaBuzz for IDR or Fintar for USD.

## Order approval rules

- Fintar: requires a valid signed `payment.paid` webhook with the correct `livemode` value.
- PayPal: requires a server-side capture and/or verified `PAYMENT.CAPTURE.COMPLETED` webhook for the saved PayPal mode, exact USD total, and matching order.
- SociaBuzz: requires a manual admin verification reference.
- In every case the existing admin approval is still required before purchased addons are added to the member Library.

## Verification checklist

1. IDR cart: checkout contains no gateway picker and redirects to Fintar.
2. USD cart: choose PayPal; approve in PayPal; confirm the server captures the exact USD amount and admin order shows PayPal `COMPLETED`.
3. USD cart: choose SociaBuzz; verify exact total and Heraclaus order ID appear; admin must enter a transaction reference before approval.
4. Confirm a PayPal Sandbox webhook is not accepted as Live and vice versa.
5. Confirm a Fintar order stays IDR-only.
6. Confirm order is still `PENDING` until admin approval, then addon appears in Library.
7. Confirm old Sandbox orders and Fintar webhook handling remain available.

## Important operational note

A PayPal capture that arrives after a Heraclaus order was cancelled/rejected is recorded as paid with a manual-reconciliation warning; it does not reactivate the cancelled order or grant Library access automatically. Check the PayPal Dashboard and reconcile/refund manually as appropriate.
