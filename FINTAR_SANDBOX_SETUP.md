# Fintar Sandbox — Heraclaus Studio

This integration uses the existing Supabase Edge Function `api` and the current multi-addon checkout/order workflow. It is deliberately locked to Fintar Sandbox; it does not enable live payments.

## Important currency limitation

Fintar's current API accepts whole Rupiah amounts (IDR). The website therefore offers **Fintar Sandbox only when the checkout currency is IDR**. USD orders continue to use the existing manual-payment flow. No exchange rate is guessed or applied.

## What the integration does

- Creates a Fintar hosted checkout from the Supabase Edge Function, never from browser code.
- Requires `FINTAR_SECRET_KEY` to begin with `ft_test_`. A live key is rejected by the API integration.
- Sends one aggregate order line whose amount equals the server-calculated IDR total after addon sale prices and voucher allocation.
- Sends an idempotency key derived from the Heraclaus order ID so safe retries do not create a second Fintar payment request.
- Stores the Fintar payment request ID, checkout URL, test-mode flag, fee, net and expiry on `addon_orders`.
- Verifies the raw webhook body using `Fintar-Signature-V1` HMAC-SHA256 and a five-minute timestamp tolerance.
- Rejects any webhook with `livemode: true`.
- Deduplicates webhook deliveries by event ID in `fintar_webhook_events`.
- Updates Fintar payment status after `payment.paid`, `payment.expired` or `payment.failed`.
- Keeps the existing admin approval workflow: a Fintar order can only be approved into Library after a valid Sandbox `payment.paid` webhook. The browser return URL is never treated as payment proof.
- Hides the Reject action for Fintar orders. Fintar documents that `payment.expired` and `payment.failed` can still be followed by `payment.paid`; only reconcile/close such an order after checking its final status in the Fintar Sandbox dashboard.
- Keeps the existing manual receipt-upload checkout available.

## 1. Apply the database migration

In Supabase Dashboard → SQL Editor, run the complete file:

`supabase/migrations/20261220_fintar_sandbox_gateway.sql`

It adds Fintar metadata to existing orders, a webhook idempotency table, and two service-role-only database functions. It does not delete or rewrite old orders, voucher records, member records, or library entitlements.

## 2. Create a Sandbox API key in Fintar

1. Sign in to Fintar.
2. Switch the dashboard environment to **Sandbox**.
3. Open the Developer/API key settings.
4. Create or copy the test key. It must begin with `ft_test_`.

Do not put this secret in `payment.html`, `config.js`, or any public repository file.

## 3. Store the Fintar secrets in Supabase

Add these two Edge Function secrets:

- `FINTAR_SECRET_KEY` = the Fintar Sandbox API key (`ft_test_...`)
- `FINTAR_WEBHOOK_SECRET` = the signing secret for the Sandbox webhook endpoint created in the next step

You can add them in Supabase Dashboard → Edge Functions → Secrets, or with the Supabase CLI:

```bash
supabase secrets set \
  FINTAR_SECRET_KEY="ft_test_REPLACE_WITH_YOUR_TEST_KEY" \
  FINTAR_WEBHOOK_SECRET="REPLACE_WITH_SANDBOX_WEBHOOK_SIGNING_SECRET" \
  --project-ref rjapsznwuyklxezfufea
```

Never use a key beginning with `ft_live_` for this Sandbox deployment.

## 4. Configure the Sandbox webhook in Fintar

In Fintar Dashboard, keep the environment on **Sandbox**, then open Developer → Webhooks and add this HTTPS endpoint:

```text
https://rjapsznwuyklxezfufea.supabase.co/functions/v1/api
```

Subscribe to:

- `payment.paid`
- `payment.expired`
- `payment.failed`

Copy the webhook signing secret and save it in Supabase as `FINTAR_WEBHOOK_SECRET`.

The existing `supabase/config.toml` sets `verify_jwt = false` for the `api` function, which is necessary because Fintar calls the webhook without a Supabase user JWT. The webhook is protected by Fintar's HMAC signature verification instead.

## 5. Deploy the updated Edge Function and website

Deploy the updated `supabase/functions/api/index.ts`. The repository includes a GitHub Actions workflow that deploys the `api` function when files under `supabase/` change on `main`, provided the existing deployment secrets are configured. You can also deploy it with:

```bash
supabase functions deploy api --project-ref rjapsznwuyklxezfufea --no-verify-jwt
```

Publish the updated website files, especially:

- `payment.html`
- `client.html`
- `supabase/functions/api/index.ts`
- `supabase/migrations/20261220_fintar_sandbox_gateway.sql`
- `supabase/schema.sql`

## 6. Test a Sandbox checkout

1. Open the store, add a paid addon to the cart and go to checkout.
2. Set the checkout currency to **IDR**.
3. Select **Fintar Sandbox**. This hides the manual receipt upload because Fintar hosts its checkout page.
4. Submit the order. The browser should redirect to Fintar's `checkout_url`.
5. In Fintar Sandbox, take the token from the last part of the checkout URL (the portion after `/p/`).
6. Simulate a successful test payment:

```bash
curl -X POST "https://api.fintar.id/api/v1/checkout/PASTE_CHECKOUT_TOKEN_HERE/simulate-payment" \
  -H "Content-Type: application/json" \
  -d '{"outcome":"succeeded"}'
```

To test expiry instead:

```bash
curl -X POST "https://api.fintar.id/api/v1/checkout/PASTE_CHECKOUT_TOKEN_HERE/simulate-payment" \
  -H "Content-Type: application/json" \
  -d '{"outcome":"expired"}'
```

The simulation endpoint uses the checkout token as its authorization; do not add a live key. Fintar sends a signed test webhook after simulation.

## 7. Verify the result

In Supabase, inspect the `addon_orders` row:

- `payment_provider` should be `fintar`.
- `currency` should be `IDR`.
- `fintar_livemode` should be `false`.
- `fintar_status` should become `succeeded` after the `payment.paid` webhook.
- `fintar_payment_request_id` should contain Fintar's `payreq_...` ID.

In the admin Client Portal → Addon Orders, the order should show **Fintar Sandbox · SUCCEEDED**. The admin can then use **Approve & Add to Library**. An unpaid or expired Fintar order cannot be approved. A paid Fintar order cannot be rejected from this panel.

## Safety notes

- Do not mark an order paid from `return_url` query parameters. Redirects are not proof of payment.
- Do not set `FINTAR_SECRET_KEY` to an `ft_live_` key; the code intentionally rejects it.
- The webhook handler rejects `livemode: true`, even if a live webhook were accidentally pointed to this endpoint.
- USD checkout is not converted to IDR. Use the existing manual USD flow until a verified currency conversion and pricing policy is implemented.
- Sandbox QR/Virtual Account values are intentionally non-payable. Use Fintar's simulate-payment endpoint to test success/expiry.


## Product access controls and Sandbox test cleanup

The Admin → Addon Orders panel keeps two separate actions. They are deliberately not interchangeable:

### Revoke access / Cabut akses

This is the regular product-access control for an approved paid addon. It:

- hides only the selected purchased addon from the member's active Library;
- keeps the order, payment record, voucher usage, and download counters unchanged;
- records the reason, admin actor, and timestamp in an access-event history;
- offers **Restore access / Pulihkan akses** later without creating a new order.

It is available for approved manual orders and confirmed Fintar Sandbox orders. It does not delete the order. Because revoked entitlements are excluded from active ownership, the member can check out the addon again if that is appropriate.

### Clear Sandbox Test / Hapus Data Uji Sandbox

This is the stronger test-reset action, available only for an approved Fintar order when `fintar_status = succeeded` and `fintar_livemode = false`. Use it when you want to clean up a successful test checkout and repeat the checkout flow. It:

- removes the `PURCHASE` Library entitlement tied to that exact test order;
- returns the voucher usage reserved by the test order;
- reverses the addon download counter increments from that test order;
- marks the order `CANCELLED` and retains its Fintar/payment/audit record for admins;
- hides the cleared test order from the member-facing order history and allows checkout again.

Manual orders and live payments are never eligible for **Clear Sandbox Test**. Admin Suite/legacy license orders are excluded from both ordinary addon access revocation and Sandbox product cleanup because their entitlements are account-level and require the dedicated license-management workflow.

### Apply the additional access migrations

If the Fintar Sandbox gateway migration was already applied in the previous installation, run these two new migrations in this order:

1. `supabase/migrations/20261220_member_library_access_revocation.sql`
2. `supabase/migrations/20261220_z_fintar_sandbox_order_reset.sql`

The second migration extends the shared access-event table created by the first one. Do not run the second migration before the first. After both complete, deploy the updated `api` Edge Function and publish the updated `client.html`.
