# Private Addon Release Assets

Regular addon packages (`.mcpack` and `.mcaddon`) are stored as binary assets in the private repository:

`kocakgamingrandombanget/heraclaus-addon-assets`

Package binaries must never be committed into Git history or uploaded to Supabase Storage. Supabase stores release metadata, GitHub repository/release/asset identifiers, byte size, and SHA-256 only.

## Supabase Edge Function secrets

Configure these secrets for the `api` Edge Function:

| Secret | Required | Value |
|---|---:|---|
| `ADDON_RELEASE_GITHUB_TOKEN` | Yes | Fine-grained GitHub token restricted to the private asset repository |
| `ADDON_RELEASE_ASSETS_REPOSITORY` | Recommended | `kocakgamingrandombanget/heraclaus-addon-assets` |
| `ADDON_RELEASE_DOWNLOAD_SECRET` | Recommended | Independent random secret with at least 32 bytes of entropy |

The GitHub token needs repository access to the private asset repository and **Contents: Read and write** permission. It must not be sent to the browser. Do not reuse a token with wider repository access unless its scope has been reviewed. The code defaults the repository name to the private repository above, and falls back to `ADMIN_SUITE_BUILD_CALLBACK_SECRET` for download-link signing only when `ADDON_RELEASE_DOWNLOAD_SECRET` is not configured.

Do not commit token values, private keys, or secret values to this repository.

## Upload and download behavior

1. The admin browser sends the raw package bytes to the Supabase Edge Function with the existing admin session token in the Authorization header.
2. The Edge Function validates the admin session, addon, declared size, actual streamed size, ZIP signature, and private repository visibility.
3. The Edge Function streams the bytes to a new GitHub Release in the private repository. It verifies GitHub's uploaded state, returned filename, byte size, and SHA-256 digest.
4. The publish action independently reads the GitHub Release metadata and verifies the exact release tag, asset ID, asset name, size, and digest before saving release metadata to Supabase.
5. The member-facing history API returns a 15-minute HMAC-signed download URL. The Edge Function revalidates the signature and serves a redirect only to GitHub's HTTPS asset CDN.
6. Existing rows with `download_file_path` continue to use their legacy Supabase Storage URLs. No legacy object or changelog row is removed by this feature.

The legacy `admin_prepare_addon_release_upload` action returns HTTP 410 and cannot create new package objects in Supabase Storage.

## Operational checks before production rollout

- Add the secrets above to the Supabase project's Edge Function secrets.
- Confirm the GitHub token can create Releases and upload assets in the private repository.
- Test a small valid `.mcpack`, a `.mcaddon`, a file with spaces/non-ASCII characters in its original name, and a package close to the 100 MiB limit.
- Confirm an invalid ZIP, mismatched declared size, missing token, or public repository is rejected.
- Confirm the created GitHub Release asset's digest and size match the database row.
- Confirm a new download returns a temporary GitHub CDN redirect and that expired/modified signatures are rejected.
- Confirm the existing legacy Supabase release package still downloads during the migration period.

Supabase Edge Functions have runtime memory and request-time limits. The implementation forwards the binary body as a stream instead of buffering the complete package, but the 100 MiB boundary still requires a real end-to-end upload test under the project's plan and network conditions.
