# NPC Preview / Showroom architecture

## Storage boundary

The NPC Preview system is separate from regular addon releases.

- Original `.mcaddon` / `.zip` source packages are uploaded directly to private GitHub Release Assets in `kocakgamingrandombanget/heraclaus-npc-assets`.
- The isolated GitHub Actions worker inspects and validates every NPC dependency. A package is rejected as a whole if any required model, texture, animation, controller, or supported expression is missing or unsupported.
- Only a sanitized `preview.zip` is produced. It contains allowlisted geometry data, parsed animation data, and re-encoded PNG textures; it does not contain behavior packs, scripts, original manifests, or unrelated source files.
- Sanitized preview ZIPs also remain in private GitHub Release Assets. They are delivered through short-lived signed API URLs only to admins reviewing drafts or approved members viewing published NPCs. Asset requests also require the matching active portal session in the Authorization header, so a copied URL alone is insufficient.
- Supabase stores package/entity metadata, checksums, status, and private GitHub release/asset IDs only. **No original or processed addon binary is stored in Supabase Storage.**

The sanitized manifest uses opaque entity/geometry/texture/animation keys and does not expose original client-entity, geometry, texture, or animation identifiers. Bone names and transform data remain in the derivative because the browser needs them to render the model. The browser viewer bundles pinned Three.js and fflate dependencies locally; it does not load JavaScript from an external CDN. Browser-delivered geometry and textures can still be copied by a member; this is inherent to interactive 3D previews. The original source archive remains private and is never exposed by the showroom.

## Admin and member lifecycle

1. Admin uploads one `.mcaddon` or `.zip` through the admin NPC Preview tab.
2. Before accepting bytes, the API verifies that `.github/workflows/process-npc-addon.yml` exists and is active on the private asset repository's default branch. This is required by GitHub's `workflow_dispatch` event. Only then does the API stream the source to a private Release Asset, create a processing row, and dispatch the workflow against `main`. Until PR #1 is merged (or the workflow is otherwise installed on the default branch), upload is deliberately blocked before creating a source release or database row.
3. The worker validates the archive, discovers every client entity, resolves dependencies, validates geometry/textures/animations, and generates a sanitized preview ZIP only when the entire package passes.
4. A signed HMAC callback is verified by the API. The API checks the source SHA-256 and the preview Release asset ID, size, and SHA-256 before storing draft metadata.
5. Admin reviews every NPC in the package with 3D thumbnails and detail previews. Publishing is package-level: all NPCs are published together.
6. Approved members see published packages in the separate NPC Showroom. Each NPC card opens a larger animated preview; animation loops automatically and can be changed. Rotation is horizontal only.

There is no legacy NPC file migration because no NPC package had previously been uploaded. The migration creates only new metadata tables.

## Secrets and token scope

Set secrets directly in Supabase Edge Function secrets and GitHub repository secrets. Never commit or paste secret values into chat.

### Supabase Edge Function secrets

- `NPC_ASSETS_GITHUB_TOKEN`: fine-grained token restricted to `kocakgamingrandombanget/heraclaus-npc-assets`, with Contents read/write, Actions write, and Metadata read.
- `NPC_ASSETS_REPOSITORY`: `kocakgamingrandombanget/heraclaus-npc-assets`.
- `NPC_PROCESSING_CALLBACK_SECRET`: random secret of at least 32 bytes, also configured in GitHub Actions.
- `NPC_PREVIEW_DOWNLOAD_SECRET`: a separate random secret of at least 32 bytes for 5-minute signed preview links.

### GitHub Actions repository secrets

- `NPC_PROCESSING_CALLBACK_URL`: `https://rjapsznwuyklxezfufea.supabase.co/functions/v1/api`.
- `NPC_PROCESSING_CALLBACK_SECRET`: exactly the same value as the Supabase callback secret.

The worker uses its repository-scoped `GITHUB_TOKEN` to download source assets and upload sanitized preview assets. Do not reuse `ADDON_RELEASE_GITHUB_TOKEN`; it is scoped to the separate regular-addon asset repository.

## Relevant API actions

- `admin_upload_npc_preview_source` — raw binary upload; admin session required.
- `internal_npc_preview_processing_callback` — HMAC-authenticated worker callback.
- `admin_get_npc_preview_packages`, `admin_get_npc_preview_package` — private draft queue and diagnostics.
- `admin_get_npc_preview_download` — short-lived admin review URL.
- `admin_publish_npc_preview_package`, `admin_archive_npc_preview_package` — package-level lifecycle.
- `member_get_npc_showroom`, `member_get_npc_preview_download` — approved-member access to published previews.
- `download_npc_preview_asset` — signed, expiring, status-checked private asset delivery.

## Deployment gate

The worker's `workflow_dispatch` file must exist on the private asset repository's default branch before the website upload endpoint can accept an addon. The API checks this prerequisite at runtime and fails closed while the worker PR remains unmerged.

The feature branch is not production. Do not merge/deploy until all required secrets are configured, the private worker workflow is manually exercised with a representative real addon, the callback and signed download have passed end-to-end checks, and desktop/mobile browser QA is complete.
