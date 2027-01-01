import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const api = readFileSync("supabase/functions/api/index.ts", "utf8");
const client = readFileSync("client.html", "utf8");
const clientMirror = readFileSync("client/index.html", "utf8");

function section(source, start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `Missing source anchor: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `Missing end anchor: ${end}`);
  return source.slice(from, to);
}

test("public addon history never mints private GitHub download URLs", () => {
  const history = section(api, "async function getAddonHistory(", "async function getDocs(");
  assert.doesNotMatch(history, /createAddonReleaseDownloadLink\s*\(/);
  assert.match(history, /hasPrivatePackage:\s*storageProvider\s*===\s*"github_release"/);
  assert.match(history, /downloadFileUrl,/);
});

test("member URL issuance requires a valid login and the exact addon entitlement", () => {
  const action = section(api, 'if (action === "member_get_addon_release_download")', 'if (action === "get_my_library")');
  assert.match(action, /requireMemberLogin\(data\)/);
  assert.match(action, /\.eq\("member_id",\s*member\.id\)/);
  assert.match(action, /\.eq\("addon_id",\s*String\(releaseRow\.addon_id\)\)/);
  assert.match(action, /\.is\("revoked_at",\s*null\)/);
  assert.match(action, /createAddonReleaseDownloadLink\([^;]*Number\(member\.id\)\)/);
});

test("download signatures bind the release, member, and short expiry", () => {
  const signer = section(api, "async function signAddonReleaseDownload(", "function normalizeAddonGitHubAssetName(");
  assert.match(signer, /REGULAR_ADDON_RELEASE\|.*releaseId.*memberId.*expires/);
  assert.match(signer, /\+\s*300/);
});

test("download endpoint validates signature, active account, and current exact entitlement", () => {
  const endpoint = section(api, 'if (action === "download_addon_release_file")', 'if (action === "download_admin_suite_v2_build")');
  assert.match(endpoint, /Number\.isSafeInteger\(memberId\)/);
  assert.match(endpoint, /expires\s*>\s*now\s*\+\s*360/);
  assert.match(endpoint, /signAddonReleaseDownload\(releaseId,\s*memberId,\s*expires\)/);
  assert.match(endpoint, /members"[\s\S]*?\.eq\("id",\s*memberId\)/);
  assert.match(endpoint, /member\.status\s*!==\s*"APPROVED"/);
  assert.match(endpoint, /member_library"[\s\S]*?\.eq\("member_id",\s*memberId\)[\s\S]*?\.eq\("addon_id",\s*String\(releaseRow\.addon_id\)\)[\s\S]*?\.is\("revoked_at",\s*null\)/);
});

test("both client pages request member-authorized links and never link private package URLs directly", () => {
  for (const [name, source] of [["client.html", client], ["client/index.html", clientMirror]]) {
    assert.ok(source.includes('action: "member_get_addon_release_download"'), name + " lacks authorized download action");
    const privateBranch = source.match(/if \(r\.hasPrivatePackage === true\) \{([\s\S]*?)\} else if \(packageUrl\)/);
    assert.ok(privateBranch, name + " lacks the private-package button branch");
    assert.match(privateBranch[1], /window\.downloadAddonReleasePackage/);
    assert.doesNotMatch(privateBranch[1], /href\s*=/);
  }
});
