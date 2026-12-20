# Fintar Sandbox test-order cleanup

- Added an admin-only `admin_clear_fintar_sandbox_order` API action.
- The SQL function only accepts an approved, succeeded Fintar Sandbox order (`payment_provider=fintar`, `fintar_livemode=false`).
- It removes the exact order-linked purchased Library entitlement, restores voucher usage, reverses the purchase download counters, and appends an audit event.
- The order itself is retained as `CANCELLED` for admin audit; it is hidden from the member-facing order history.
- The cleared addon can be checked out again because it no longer appears in active Library ownership or pending orders.
- Manual payments, live payments, and Admin Suite/legacy license orders are not affected / not eligible.

Migration: `supabase/migrations/20261220_z_fintar_sandbox_order_reset.sql`.

- Kept the separate ordinary **Revoke access / Restore access** controls for approved paid add-ons; these preserve payment/order history and do not reverse counters or voucher usage. The controls are visible for manual payments and confirmed Fintar Sandbox orders.
- **Clear Sandbox Test** remains a distinct cleanup action that cancels only the approved Fintar Sandbox test order, removes its exact entitlement, restores test voucher usage and download counters, and makes the product eligible for checkout again.

- Admin UI now shows both **Revoke access / Cabut akses** and **Clear Sandbox Test / Hapus Data Uji Sandbox** for an approved, paid Fintar Sandbox order. Revoke is a soft access-only change; Sandbox Clear is a full test-order reset.
- Approved manual paid orders retain the ordinary revoke/restore workflow. Live Fintar orders are not enabled in this Sandbox-only deployment.
