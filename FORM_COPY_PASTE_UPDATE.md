# Heraclaus Studio — Universal Form Copy & Paste

## What changed

- Added shared `form-clipboard.js` and `form-clipboard.css` to all 16 website HTML pages.
- Every eligible text input, textarea, select, and rich-text editor receives compact **Copy/Salin** and **Paste/Tempel** controls.
- Multi-field forms receive a **Copy Form/Salin Form** action that copies labelled values together.
- Dynamic forms and fields inserted after page load are handled by a MutationObserver.
- Rich-text editor controls copy formatted HTML plus plain text where the browser Clipboard API supports it; paste inserts clipboard text into the current editor selection.
- The admin Store Orders cards now include **Copy order details/Salin detail order**, including order ID, buyer, currency, provider status, totals, voucher, and purchased items. This is useful before ACC and when checking payment references.
- Native keyboard shortcuts remain available: Ctrl+C/Ctrl+V on Windows/Linux and Cmd+C/Cmd+V on macOS.
- The page styles that previously prevented text selection now explicitly allow text selection in fields and rich-text editors.

## Safety and compatibility

- Password, secret, token, API-key, file, hidden, checkbox, and radio fields do not receive individual clipboard buttons. Passwords and secrets are intentionally excluded from the Copy Form output.
- Native browser paste remains unchanged for these excluded fields.
- Read-only fields can be copied but their Paste button is disabled.
- Select paste matches an existing option by its value or visible label; it does not create new options.
- Clipboard buttons use the browser Clipboard API on HTTPS and a copy fallback when available. If browser permission blocks clipboard access, Ctrl+C/Ctrl+V can still be used normally.
- No Supabase schema or SQL migration is required. This is a frontend-only update.

## Deployment

Publish the complete project files. Ensure both `form-clipboard.js` and `form-clipboard.css` are deployed at the website root alongside the HTML pages. No Edge Function redeploy or SQL migration is required for this update.
