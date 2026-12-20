# Update Summary — Manual USD Payment Proof

- Removed PayPal REST Orders API from **new** USD PayPal checkout creation.
- PayPal recipient shown to buyers: `jhayyan009@gmail.com`.
- SociaBuzz destination: `https://sociabuzz.com/heraclausid/tribe`.
- Both USD providers now create a local order first and require PNG/JPG/WEBP proof upload (max 3 MB) before admin approval.
- Added one-time proof-upload token hash in order metadata and server validation of order/provider/currency/status, file size, MIME, and magic bytes.
- Admin order list now exposes uploaded proof for PayPal/SociaBuzz, gates Approve until proof submission, and records an admin-checked transaction reference.
- Manual PayPal/SociaBuzz approval is guarded in PostgreSQL; manual rejection remains available and releases voucher usage.
- Existing PayPal API orders and prior verified SociaBuzz orders retain compatibility.
- IDR/Fintar automatic checkout is unchanged.

See `HERACLAUS_MANUAL_USD_CHECKOUT_SETUP.md` for installation.
