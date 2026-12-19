# Heraclaus Studio — Member Servers & Voucher Scope

## Admin accounts
- Suspended accounts remain in Account Management and can be filtered via `Suspended Accounts`.
- Free/Licensed summary counts include only approved accounts; suspended accounts are tracked separately.
- Admin can reactivate suspended accounts; authentication is denied while a member status is not APPROVED.

## Vouchers
- One code supports `ALL` or `SPECIFIC` addon scope.
- `SPECIFIC` supports multiple active product selections.
- Scope and product prices are revalidated from Supabase by the Edge Function both when applying the voucher and when creating the order.
- Only eligible item subtotals count toward minimum purchase and discount; ineligible cart items do not receive discounts.
- Existing vouchers default to `ALL` to preserve previous behavior.

## Member server directory
- Members add Bedrock server name, address, port, description and community link from Client Portal.
- Public directory: `servers.html`.
- Public API response never returns owner email and only returns port if `is_port_public` is enabled.
- Admin dashboard shows total, online, offline and pending/error status counts, status filter, player data, version and last check.
- Member view only refreshes that member's own server records. Public directory and admins can view all submitted listings.
- Status source: `https://api.mcsrvstat.us/bedrock/3/<address>`; checks use a descriptive User-Agent and database cache for five minutes.
- `ERROR` means the status provider could not confirm the server. It is not mislabeled as OFFLINE.

## Validation performed
- HTML pages: 16.
- Inline JavaScript syntax checks: 20, zero failures.
- Duplicate element IDs: none.
- Missing local references: none.
- Supabase Edge Function TypeScript transpilation: zero syntax diagnostics.

Production database, live server status responses, and browser-hosted interaction still require deployment verification.
