# Email Notification Policy Update

## Active email categories
Only these transactional emails remain enabled:
- Payment approval for an approved Admin Suite/member payment.
- Payment approval for an approved addon order.
- Account activation after payment approval.

## Temporarily disabled
- Admin Suite release/update emails.
- Free-version release emails.
- General announcement emails.
- Bulk emails to members or newsletter subscribers.

Discord notifications for release and general announcements remain unchanged. The frontend no longer exposes email-send checkboxes for these broadcast actions, and the Edge Function ignores any legacy `sendEmail` request field.

## Backend enforcement
The Resend helper requires an explicit allowlisted purpose: `account_activation` or `payment_approval`. There is no remaining bulk-email helper or broadcast send path.

## Deployment
1. Replace the website files with this archive.
2. Deploy the updated Supabase Edge Function `api`.
3. Keep the existing `RESEND_API_KEY` and `RESEND_FROM` secrets; they are still used for the two permitted transactional categories.
4. No SQL migration is required.

## Verification performed
- Only two transactional send call sites remain: account activation and payment approval.
- Bulk email helper and release/announcement email call sites removed.
- Client-side email broadcast checkboxes removed.
- JavaScript syntax and TypeScript transpilation checked.
