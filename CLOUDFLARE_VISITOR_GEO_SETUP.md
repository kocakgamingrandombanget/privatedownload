# Visitor country attribution with Cloudflare Workers

Heraclaus Studio uses a Cloudflare Worker to resolve visitor country at the edge. It reads `request.cf.country` (ISO 3166-1 alpha-2) and forwards only that country code to Supabase. Raw visitor IP addresses are not stored by this implementation.

Cloudflare documents `request.cf.country` as the country of the incoming visitor request. A Worker can be deployed to a `workers.dev` subdomain without moving the website DNS zone to Cloudflare. Sources: https://developers.cloudflare.com/workers/runtime-apis/request/ and https://developers.cloudflare.com/workers/configuration/routing/workers-dev/.

## 1. Deploy the Worker

Open a terminal in `cloudflare/visitor-geo/` and run:

```bash
npx wrangler login
npx wrangler deploy
```

This project has `workers_dev = true`; Wrangler will print an endpoint similar to:

```text
https://heraclaus-visitor-geo.<YOUR_ACCOUNT_SUBDOMAIN>.workers.dev
```

The tracking endpoint is the URL above plus `/api/visitor-track`.

## 2. Set the shared secret

Generate a long random secret. Set the same secret in Cloudflare and Supabase:

```bash
npx wrangler secret put VISITOR_GEO_PROXY_SECRET
supabase secrets set VISITOR_GEO_PROXY_SECRET='PASTE_THE_SAME_RANDOM_SECRET'
supabase functions deploy api
```

The Worker forwards the country code using a header authenticated with that secret. The browser never receives the secret.

## 3. Configure the website

Open `config.js` and set `VISITOR_GEO_URL` to the complete Worker endpoint, for example:

```js
VISITOR_GEO_URL: "https://heraclaus-visitor-geo.<YOUR_ACCOUNT_SUBDOMAIN>.workers.dev/api/visitor-track",
```

Replace `<YOUR_ACCOUNT_SUBDOMAIN>` with the subdomain shown by `wrangler deploy`, then redeploy the website.

## 4. Country display and historical data

- New visits sent through the Worker receive the country code from Cloudflare edge geolocation and are shown with a country flag.
- Visitor totals and the 30-day line chart include all visits, including ones that do not have a valid country code.
- The country breakdown excludes unresolvable historical codes instead of displaying an `Unknown` row or guessing based on browser language/timezone.
- Old rows that were stored as `ZZ` cannot be accurately backfilled because the old tracker did not retain raw IP addresses. Their visits remain counted in totals and the trend.

If the Worker endpoint is not configured or unavailable, direct Supabase tracking still records the visit, but it does not invent a country. The country list only displays verified country codes.
