import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const api = read("../supabase/functions/api/index.ts");
const browser = read("../npc-preview.js");
const bundle = read("../npc-preview.bundle.js");
const client = read("../client.html");
const clientMirror = read("../client/index.html");

test("NPC source uploads use private GitHub Release Assets, never Supabase Storage", () => {
  const start = api.indexOf("async function uploadNpcPreviewSourceAsset");
  const end = api.indexOf("async function handleNpcProcessingCallback", start);
  assert.ok(start >= 0 && end > start, "NPC source upload helper exists");
  const upload = api.slice(start, end);
  assert.match(upload, /getNpcAssetsGitHubConfig\(\)/);
  assert.match(upload, /npcAssetsGitHubHeaders\(\)/);
  assert.match(upload, /api\.github\.com\/repos/);
  assert.match(upload, /\/releases/);
  assert.match(api, /Deno\.env\.get\("NPC_ASSETS_GITHUB_TOKEN"\)/);
  assert.doesNotMatch(upload, /supabase\.storage|\.storage\.from\(/);
});

test("upload preflights the workflow on the private repository default branch before creating a source release", () => {
  const start = api.indexOf("async function uploadNpcPreviewSourceAsset");
  const reader = api.indexOf("const reader = req.body.getReader()", start);
  const preflight = api.indexOf("/actions/workflows/process-npc-addon.yml", start);
  const releaseCreate = api.indexOf("/releases", start);
  assert.ok(start >= 0 && preflight > start && reader > preflight && releaseCreate > preflight);
  assert.match(api.slice(preflight, reader), /workflowInfo\.state.*active/);
  assert.match(api.slice(preflight, reader), /workflowInfo\.path/);
});

test("member showroom returns published entities without source identifiers", () => {
  const start = api.indexOf('if (action === "member_get_npc_showroom")');
  const end = api.indexOf('if (action === "member_get_npc_preview_download")', start);
  assert.ok(start >= 0 && end > start, "member showroom action exists");
  const action = api.slice(start, end);
  assert.match(action, /eq\("status",\s*"PUBLISHED"\)/);
  assert.match(action, /select\("id,package_id,entity_key,display_name,category,sort_order"\)/);
  assert.doesNotMatch(action, /entity_id|default_animation|default_selection|source_sha256|preview_asset_id/);
});

test("private asset downloads require a signed URL and matching active portal session", () => {
  assert.match(api, /signNpcPreviewDownload\(/);
  assert.ok(api.includes("const bearer = /^Bearer\\s+([a-f0-9]{64})$/i.exec(authorization)"));
  assert.match(api, /requireMemberLogin\(\{ memberToken: bearer \}\)/);
  assert.match(api, /Number\(member\.id\) !== memberId/);
  assert.match(api, /requireAdminLogin\(\{ adminToken: bearer \}\)/);
  assert.match(api, /const expires = Math\.floor\(Date\.now\(\) \/ 1000\) \+ 300/);
});

test("worker callback is authenticated and verifies preview asset integrity", () => {
  assert.match(api, /x-npc-signature/);
  assert.match(api, /NPC_PROCESSING_CALLBACK_SECRET/);
  assert.match(api, /sourceSha256/);
  assert.match(api, /previewAssetId/);
  assert.match(api, /previewSha256/);
});

test("both portal mirrors load the local bundle and bind downloads to the current session", () => {
  for (const html of [client, clientMirror]) {
    assert.match(html, /src="\/npc-preview\.bundle\.js"/);
    assert.match(html, /loadPackage\(packageId, freshLink\.previewUrl, accessToken\)/);
    assert.match(html, /openNpcPreview\(packageId, role, entity, manifestEntity\)/);
    assert.match(html, /function translateNpcAnimationLabel\(label\)/);
    assert.match(html, /t\(translations\[label\]\[0\], translations\[label\]\[1\]\)/);
  }
});

test("browser viewer has no remote CDN, source entity IDs, or dynamic code execution", () => {
  assert.match(browser, /from "three"/);
  assert.match(browser, /from "fflate"/);
  assert.doesNotMatch(browser, /https?:\/\//);
  assert.doesNotMatch(browser, /\beval\s*\(|\bnew Function\s*\(/);
  assert.match(browser, /selection\.materialMode/);
  assert.match(browser, /bone\.neverRender === true/);
  assert.match(bundle, /neverRender/);
  assert.match(bundle, /materialMode/);
  assert.doesNotMatch(bundle, /esm\.sh|unpkg\.com|cdn\.jsdelivr\.net/);
});

test("NPC callback consumer enforces the producer payload and raw-body HMAC contract", () => {
  const start = api.indexOf("async function handleNpcProcessingCallback");
  const end = api.indexOf("function constantTimeSecretEqual", start);
  assert.ok(start >= 0 && end > start, "NPC callback handler exists");
  const callback = api.slice(start, end);
  for (const field of [
    "processingJobId", "sourceReleaseTag", "sourceAssetName", "sourceSha256",
    "previewReady", "entityCount", "entities", "issues", "parserVersion",
    "rendererCompatibilityVersion", "previewReleaseTag", "previewReleaseId",
    "previewAssetId", "previewAssetName", "artifact",
  ]) assert.ok(callback.includes("data." + field) || callback.includes(field + " ??"), "callback consumes " + field);
  assert.match(callback, /hmacSha256Hex\(NPC_PROCESSING_CALLBACK_SECRET, rawBody\)/);
  assert.match(callback, /x-npc-signature/);
  assert.match(callback, /sourceSha256 && sourceSha256 !== String\(packageRow\.source_sha256\)/);
  assert.match(callback, /data\.previewReady === true && !\/\^\[a-f0-9\]\{64\}\$\//);
  assert.match(callback, /previewReleaseTag !== expectedPreviewTag/);
  assert.match(callback, /verifiedAsset\.digest.*previewSha256/);
});

test("NPC callback rejects invalid success payloads and accepts explicit failed-job reports", () => {
  const start = api.indexOf("async function handleNpcProcessingCallback");
  const end = api.indexOf("function constantTimeSecretEqual", start);
  const callback = api.slice(start, end);
  assert.match(callback, /if \(data\.previewReady !== true\)/);
  assert.match(callback, /NPC_SOURCE_SHA256_MISSING/);
  assert.match(callback, /NPC_CALLBACK_COUNTS_INVALID/);
  assert.match(callback, /NPC_ENTITY_METADATA_INVALID/);
  assert.match(callback, /NPC_PREVIEW_ARTIFACT_METADATA_INVALID/);
  assert.match(callback, /NPC_PREVIEW_ASSET_DIGEST_MISMATCH/);
  assert.match(callback, /status: packageRow\.addon_id \? "PUBLISHED" : "DRAFT"/);
  assert.match(callback, /published_by: "automatic_addon_pipeline"/);
  assert.match(callback, /status: "FAILED"/);
});

test("NPC callback route verifies the exact raw request body before processing", () => {
  const route = api.indexOf('if (action === "internal_npc_preview_processing_callback")');
  assert.ok(route >= 0, "NPC callback route exists");
  assert.match(api.slice(route, route + 220), /handleNpcProcessingCallback\(req, data, rawBody, origin\)/);
  assert.match(api, /const rawBody = await req\.text\(\)/);
});

test("published previews are linked to the existing addon detail product", () => {
  assert.match(api, /addon_id: addonId \|\| null/);
  assert.match(api, /action === "get_addon_model_preview"/);
  assert.match(api, /createNpcPreviewDownloadLink\(String\(packageRow\.id\), "public", 0\)/);
  assert.match(client, /admin_upload_npc_preview_source/);
  assert.match(client, /modelPreviewQueued/);
  assert.match(read("../index.html"), /addon-model-preview-section/);
  assert.doesNotMatch(client, /id="nav-admin-npcpreview"|id="nav-user-npcshowroom"/);
});

test("addon release admin UI can inspect processing and strict validation failures", () => {
  assert.match(api, /action === "admin_get_addon_model_preview_status"/);
  assert.match(api, /validation_issues/);
  assert.match(client, /watchAddonModelPreviewStatus/);
  assert.match(client, /3D preview rejected/);
  assert.match(client, /admin_get_addon_model_preview_status/);
  assert.match(client, /id="addon-model-preview-admin-status"/);
});
