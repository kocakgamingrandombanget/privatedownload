# Update Summary — Unpaid Order Cleanup

- Added Admin action `admin_delete_unpaid_addon_order`.
- Added PostgreSQL RPC `clear_unpaid_addon_order` and minimal cleanup audit table.
- Added unpaid order eligibility to Addon Orders UI for PENDING/REJECTED orders with no payment proof.
- Manual PayPal/SociaBuzz and legacy manual unpaid orders are physically deleted after checks.
- Fintar status is reconciled directly against the matching Sandbox/Live transaction endpoint; only terminal unpaid states are eligible. Fintar rows are marked CANCELLED and hidden rather than physically deleted so delayed webhooks still resolve safely.
- Voucher reservations are released once only; previously REJECTED orders are not decremented twice.
- `get_my_library` already excludes CANCELLED orders, so the pending product state resets and checkout becomes available again.
- Paid, approved, proof-uploaded, and Library-owned orders are protected.
