import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { evaluateTransformMolang } from "../npc-preview-molang.js";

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

test("member showroom is retired", () => {
  const start = api.indexOf('if (action === "member_get_npc_showroom")');
  const end = api.indexOf('if (action === "member_get_npc_preview_download")', start);
  assert.ok(start >= 0 && end > start);
  assert.match(api.slice(start, end), /showroom: \[\]/);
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

test("product-card preview is opt-in, linked to a validated tester package, and member-only", () => {
  assert.match(api, /has_model_preview: hasModelPreview/);
  assert.match(api, /preview_package_id: hasModelPreview \? previewPackageId : null/);
  assert.match(api, /Pilih ID paket Preview Tester yang valid/);
  assert.match(api, /req\.headers\.get\("authorization"\)/);
  assert.match(api, /createNpcPreviewDownloadLink\(String\(packageRow\.id\), "member", Number\(member\.id\)\)/);
  assert.match(client, /adm-addon-has-model-preview/);
  assert.match(client, /adm-addon-preview-package/);
  assert.doesNotMatch(client, /packageInfo\.modelPreviewQueued/);
  assert.match(read("../index.html"), /Explore 3D Preview/);
  assert.match(read("../index.html"), /Create a free account or log in to interact with this 3D preview/);
});

test("normal addon release does not queue preview parsing", () => {
  assert.doesNotMatch(client, /packageInfo\.modelPreviewQueued/);
  assert.doesNotMatch(client, /watchAddonModelPreviewStatus/);
  assert.match(client, /npc-preview-upload-form/);
  assert.match(client, /admin_upload_npc_preview_source/);
});


test("browser Molang runtime supports Bedrock facial blink and mouth expressions", () => {
  const blink = "math.mod(q.life_time + 0.05, 3.9) < 0.14 ? 1.0 : 0.0";
  const mouth = "q.property('mv_desa:talking') && math.mod(q.life_time, 0.3) < 0.16 ? 1.0 : 0.0";
  assert.equal(evaluateTransformMolang(blink, { lifeTime: 0.05 }), 1);
  assert.equal(evaluateTransformMolang(blink, { lifeTime: 0.5 }), 0);
  assert.equal(evaluateTransformMolang(mouth, { lifeTime: 0.05, properties: { "mv_desa:talking": true } }), 1);
  assert.equal(evaluateTransformMolang(mouth, { lifeTime: 0.05, properties: {} }), 0);
  assert.equal(evaluateTransformMolang("q.target_x_rotation + 2", { targetXRotation: 12 }), 14);
  assert.throws(() => evaluateTransformMolang("q.random_unsupported"), /Unsupported Molang/);
});


test("all ten Desa NPC facial blink offsets evaluate in the browser runtime", () => {
  const offsets = [2.05, 3.69, 0, 1.23, 2.46, 0.82, 3.28, 2.87, 0.41, 1.64];
  for (const offset of offsets) {
    const lifeTime = 3.9 - offset + 0.05;
    assert.equal(evaluateTransformMolang(
      "math.mod(q.life_time + " + offset.toFixed(2) + ", 3.9) < 0.14 ? 1.0 : 0.0",
      { lifeTime },
    ), 1);
  }
});
