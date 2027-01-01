# Addon Product Model Preview

The 3D model preview is a capability of an ordinary addon product, not a separate product catalog, NPC studio, or member showroom.

## Admin workflow

1. Admin creates or selects the normal Library addon.
2. Admin publishes a release through the existing Addon Releases form and uploads its .mcaddon or .mcpack package as usual.
3. The upload flow sends the same package to the private model-analysis worker in the background.
4. Normal addon release publication does not wait for or depend on preview success. Unsupported or incomplete preview dependencies only disable the preview for that product.
5. When the complete package passes strict validation, the sanitized preview is automatically associated with the addon product.

## Storefront workflow

The existing addon detail modal requests the product's latest fully validated preview. If one exists, the modal displays the 3D entity grid and viewer. If no valid preview exists, no preview section is shown. There is no separate NPC Showroom page.

## Processing and storage

- The worker remains an internal pipeline. It discovers client entities and their required geometry, texture, animation, and controller dependencies.
- Preview generation is all-or-nothing for the analyzed package. A required missing, ambiguous, malformed, unsupported, or unfaithfully representable dependency rejects the entire preview package. Optional non-transform effects are not treated as required model dependencies.
- Original addon binaries and sanitized preview artifacts remain in the private GitHub asset repository.
- Supabase stores only product association, processing state, entity metadata, version information, and verified private asset references. No addon binaries are stored in Supabase.
- Only sanitized preview artifacts are served to the storefront through short-lived signed URLs. Original addon source files and worker internals are never exposed to the storefront.

## Runtime limits

The viewer is a model/animation preview renderer, not a full Minecraft Bedrock runtime. It implements only the validated subset of Bedrock geometry, texture, animation, and Molang behavior. Unsupported required semantics fail the preview closed; they are not approximated with generalized proportions or silently dropped.
