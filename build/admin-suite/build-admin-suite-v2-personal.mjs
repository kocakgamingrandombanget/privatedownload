import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promises as fs } from 'node:fs';

const require = createRequire(import.meta.url);
const { zipSync, strToU8, strFromU8 } = require('fflate');
const { binaryBuild } = require('./protection/binary.cjs');

const API_URL = requiredEnv('HERADIGITAL_API_URL');
const BUILD_SECRET = requiredEnv('ADMIN_SUITE_BUILD_CALLBACK_SECRET');
const GITHUB_TOKEN = requiredEnv('ADMIN_SUITE_GITHUB_TOKEN');
const GITHUB_REPOSITORY = requiredEnv('ADMIN_SUITE_ARTIFACTS_REPOSITORY');
const BUILD_ID = requiredEnv('ADMIN_SUITE_BUILD_ID');
const SOURCE_ROOT = path.resolve(requiredEnv('ADMIN_SUITE_SOURCE_DIR'));
const BUILD_TIMEOUT_MS = 120_000;

// Re-check exact Stable or Beta Script API package versions stored by the compatibility scan.
// The build must never silently substitute a different API dependency version.
async function resolveScriptApis(targetVersion, apiTrack, expected) {
  const server = String(expected?.server || '').trim();
  const serverUi = String(expected?.serverUi || '').trim();
  const track = String(apiTrack || '').toLowerCase();
  if (!targetVersion || !server || !serverUi || !['stable','beta'].includes(track)) throw new Error('Compatibility matrix metadata is incomplete.');
  if (track === 'stable') {
    if (!/^\d+\.\d+\.\d+$/.test(server) || !/^\d+\.\d+\.\d+$/.test(serverUi)) throw new Error('Stable API track contains non-stable module versions.');
  } else {
    const targetPattern = String(targetVersion).replaceAll('.', '\\.');
    const paired = new RegExp('-beta\\.' + targetPattern + '-stable$');
    if (!server.includes('-beta.') || !serverUi.includes('-beta.') || !paired.test(server) || !paired.test(serverUi)) {
      throw new Error('Beta Script API packages do not match the selected Minecraft target.');
    }
  }
  const requestText = async (moduleName, version) => {
    const url = 'https://unpkg.com/' + moduleName + '@' + version + '/index.d.ts';
    const response = await fetch(url, { headers: { 'User-Agent': 'Heradigital-AdminSuite-v2-Builder/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('Verified Script API package is unavailable (' + response.status + '): ' + url);
    const text = await response.text();
    if (!text.includes('export')) throw new Error('Script API type declarations are empty: ' + url);
    return text;
  };
  await Promise.all([requestText('@minecraft/server', server), requestText('@minecraft/server-ui', serverUi)]);
  return { targetVersion: String(targetVersion), apiTrack: track, server, serverUi, verifiedAt: new Date().toISOString() };
}

function applyMinecraftCompatibility(files, compatibility, includeScriptDependencies = true, platform = 'BDS') {
  let manifest;
  try { manifest = JSON.parse(strFromU8(files['manifest.json'])); }
  catch { throw new Error('Could not parse manifest.json while applying Minecraft compatibility.'); }
  if (!manifest.header || typeof manifest.header !== 'object') throw new Error('manifest.json header is missing.');
  const target = String(compatibility.targetVersion || '');
  if (!/^\d+\.\d+\.\d+(?:-preview\.\d+)?$/.test(target)) throw new Error('Invalid verified Minecraft target.');
  manifest.header.min_engine_version = target.match(/^\d+\.\d+\.\d+/)[0].split('.').map(Number);
  if (includeScriptDependencies) {
    const dependencies = (manifest.dependencies || []).filter(dep =>
      dep && (dep.uuid || !['@minecraft/server-net', '@minecraft/server-admin'].includes(dep.module_name))
    );
    const retained = dependencies.filter(dep => !['@minecraft/server', '@minecraft/server-ui'].includes(dep.module_name));
    manifest.dependencies = [...retained,
      { module_name: '@minecraft/server', version: compatibility.server },
      { module_name: '@minecraft/server-ui', version: compatibility.serverUi }];
  }
  const apiVersions = [compatibility.server, compatibility.serverUi];
  if (compatibility.apiTrack === 'stable' && apiVersions.some(version => /-(?:beta|preview|internal)/i.test(version))) {
    throw new Error('Stable build cannot contain prerelease Script API package versions.');
  }
  if (compatibility.apiTrack === 'beta' && apiVersions.some(version => !/-beta\./i.test(version))) {
    throw new Error('Beta build requires the selected Beta Script API package versions.');
  }
  if (platform === 'REALMS' && compatibility.apiTrack === 'beta') throw new Error('Realms cannot use Beta Script API compatibility targets.');
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function api(action, values = {}) {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ action, buildId: BUILD_ID, buildSecret: BUILD_SECRET, ...values }),
    signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.status !== 'success') {
    throw new Error(body.message || `${action} failed with HTTP ${response.status}`);
  }
  return body;
}

async function locatePack(relativePath, fallbackName) {
  if (relativePath) {
    const candidate = path.resolve(SOURCE_ROOT, relativePath);
    if (!candidate.startsWith(SOURCE_ROOT + path.sep)) throw new Error(`Invalid pack path: ${relativePath}`);
    await fs.access(path.join(candidate, 'manifest.json'));
    return candidate;
  }

  const candidateRoots = [SOURCE_ROOT, path.join(SOURCE_ROOT, 'addon'), path.join(SOURCE_ROOT, 'packs')];
  for (const candidateRoot of candidateRoots) {
    const candidate = path.join(candidateRoot, fallbackName);
    try { await fs.access(path.join(candidate, 'manifest.json')); return candidate; } catch {}
  }

  const matches = [];
  async function walk(directory, depth) {
    if (depth > 4 || matches.length > 5) return;
    let entries = [];
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory() || ['.git', 'node_modules', '.github'].includes(entry.name)) continue;
      const child = path.join(directory, entry.name);
      if (entry.name === fallbackName) {
        try { await fs.access(path.join(child, 'manifest.json')); matches.push(child); } catch {}
      } else await walk(child, depth + 1);
    }
  }
  await walk(SOURCE_ROOT, 0);
  if (matches.length !== 1) throw new Error(`Could not uniquely locate ${fallbackName}. Configure the repository variable for its path.`);
  return matches[0];
}

async function readPack(directory, { requirePersonalScripts = true } = {}) {
  const output = Object.create(null);
  async function walk(current, relative = '') {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (['.git', 'node_modules', '.DS_Store', 'Thumbs.db'].includes(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      const relPath = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(fullPath, relPath);
      else if (entry.isFile()) {
        if (/\.(?:rar|7z|zip|mcpack|mcaddon)$/i.test(entry.name)) continue;
        if (relPath.includes('\\') || relPath.split('/').some(part => part === '.' || part === '..')) {
          throw new Error(`Unsafe path in source pack: ${relPath}`);
        }
        output[relPath] = new Uint8Array(await fs.readFile(fullPath));
      }
    }
  }
  await walk(directory);
  if (!output['manifest.json']) throw new Error(`manifest.json missing in ${directory}`);
  if (requirePersonalScripts) {
    if (!output['scripts/.core.js']) throw new Error(`scripts/.core.js missing in ${directory}`);
    if (!output['scripts/validation.js'] || !output['scripts/license_embedded.js'] ||
        !output['scripts/main.js'] || !output['scripts/permissions.js']) {
      throw new Error('Admin Suite source is not prepared for personal builds. Update the private source repo with the full owner-bound personal-license patch first.');
    }
    const validation = strFromU8(output['scripts/validation.js']);
    const core = strFromU8(output['scripts/.core.js']);
    const main = strFromU8(output['scripts/main.js']);
    const permissions = strFromU8(output['scripts/permissions.js']);
    if (!validation.includes('tryAutoActivateEmbeddedLicense') ||
        !core.includes('tryAutoActivateEmbeddedLicense') ||
        !core.includes('async function refreshPersonalLicenseState') ||
        !core.includes('await refreshPersonalLicenseState(player)') ||
        !core.includes('world.afterEvents.playerSpawn.subscribe')) {
      throw new Error('Automatic license activation is not wired into the join and admin-menu flows in this source ref. Update the release source_ref to a commit containing the automatic activation patch.');
    }
    if (!validation.includes('LICENSE_OWNER_LOCK_DB') || !main.includes('LICENSE_OWNER_LOCK_DB') ||
        !permissions.includes('LICENSE_OWNER_LOCK_DB') || !permissions.includes('playerHasPermission')) {
      throw new Error('Owner-lock and role-independent permission checks are missing from the private source repository. Refusing to publish a package that could rebind a copied world.');
    }
    for (const [fileName, bytes] of Object.entries(output)) {
      if (/\.m?js$/i.test(fileName) && strFromU8(bytes).includes('@minecraft/server-net')) {
        throw new Error(`Runtime network activation is not allowed in Admin Suite source: ${fileName}`);
      }
    }
  }
  return output;
}

function injectLicense(files, token, platform, expectedOwner) {
  if (!/^HERA2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length > 2048) {
    throw new Error('The member license token is not a valid HERA2 token.');
  }

  const [prefix, encodedPayload, encodedSignature] = token.split('.');
  const publicKeySource = strFromU8(files['scripts/license_public_key.js'] || new Uint8Array());
  const modulusMatch = publicKeySource.match(/LICENSE_PUBLIC_MODULUS_HEX\s*=\s*["']([a-fA-F0-9]{512})["']/);
  const exponentMatch = publicKeySource.match(/LICENSE_PUBLIC_EXPONENT\s*=\s*(\d+)/);
  if (!modulusMatch || Number(exponentMatch?.[1]) !== 65537) {
    throw new Error('Could not read the expected RSA-2048 public key from the private source repository.');
  }
  const modulus = Buffer.from(modulusMatch[1], 'hex').toString('base64url');
  const publicKey = createPublicKey({
    key: { kty: 'RSA', n: modulus, e: 'AQAB', alg: 'RS256', ext: true },
    format: 'jwk',
  });
  const signature = Buffer.from(encodedSignature, 'base64url');
  if (signature.length !== 256 || !verifySignature('RSA-SHA256', Buffer.from(`${prefix}.${encodedPayload}`, 'utf8'), publicKey, signature)) {
    throw new Error('The HERA2 signature does not match the public key bundled with this Admin Suite source.');
  }

  let licensePayload;
  try {
    licensePayload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('The member license payload could not be decoded.');
  }
  if (licensePayload?.v !== 2 ||
      typeof licensePayload.owner !== 'string' ||
      !licensePayload.owner.trim() ||
      licensePayload.owner.length > 32 ||
      licensePayload.owner.trim().toLowerCase() !== String(expectedOwner || '').trim().toLowerCase() ||
      !Number.isSafeInteger(licensePayload.issuedAt) ||
      !Number.isSafeInteger(licensePayload.expiresAt) ||
      licensePayload.expiresAt <= licensePayload.issuedAt ||
      licensePayload.expiresAt <= Date.now() ||
      licensePayload.issuedAt > Date.now() + 300000) {
    throw new Error('The signed license owner or validity does not match the requested member build.');
  }

  files['scripts/license_embedded.js'] = strToU8(
    `// Generated for one approved Heradigital member. Do not commit this file to source.\n` +
    `export const EMBEDDED_LICENSE_TOKEN = ${JSON.stringify(token)};\n` +
    `export const LOCAL_TEST_GAMERTAG = "";\n`
  );

  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  manifest.dependencies = (manifest.dependencies || []).filter(dep => dep.module_name !== '@minecraft/server-net');
  if (platform === 'REALMS') {
    manifest.dependencies = manifest.dependencies.filter(dep => dep.module_name !== '@minecraft/server-admin');
    manifest.header.description = `${String(manifest.header.description || 'Admin Suite')} | Realms-compatible personal build`;
  }
  // The supplied Protection Builder's Hybrid loader uses eval() to reconstruct
  // the bundled program. Its original UI explicitly requires this capability.
  manifest.capabilities = [...new Set([...(manifest.capabilities || []), 'script_eval'])];
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}

function parseReleaseVersion(value) {
  const raw = String(value ?? '').trim();
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(raw);
  if (!match) throw new Error('Invalid Admin Suite release version "' + raw + '". Use semantic version X.Y.Z, for example 1.69.14.');
  const tuple = match.slice(1).map(Number);
  if (tuple.some(part => !Number.isSafeInteger(part) || part < 0 || part > 65535)) {
    throw new Error('Admin Suite release version "' + raw + '" contains an out-of-range component.');
  }
  return { normalized: tuple.join('.'), tuple };
}

function applyReleaseVersionToManifest(files, releaseVersion) {
  let manifest;
  try {
    manifest = JSON.parse(strFromU8(files['manifest.json']));
  } catch {
    throw new Error('Could not parse manifest.json while applying the published release version.');
  }
  if (!manifest.header || typeof manifest.header !== 'object') {
    throw new Error('manifest.json is missing its header object.');
  }

  const replaceVersion = (value, replacement, fallbackSuffix) => {
    const current = String(value ?? '').trim();
    const pattern = /\bv?\d+\.\d+\.\d+\b/gi;
    return /\bv?\d+\.\d+\.\d+\b/i.test(current)
      ? current.replace(pattern, replacement)
      : (current + (current ? fallbackSuffix : '')).trim();
  };

  manifest.header.name = replaceVersion(
    manifest.header.name,
    'v' + releaseVersion.normalized,
    ' v' + releaseVersion.normalized,
  );
  manifest.header.description = replaceVersion(
    manifest.header.description,
    releaseVersion.normalized,
    ' | ' + releaseVersion.normalized,
  );
  manifest.header.version = [...releaseVersion.tuple];

  if (!Array.isArray(manifest.modules)) {
    throw new Error('manifest.json modules must be an array.');
  }
  for (const module of manifest.modules) {
    module.version = [...releaseVersion.tuple];
  }

  for (const dependency of manifest.dependencies || []) {
    // UUID dependencies link the BP and RP packs to one another. Keep those
    // versions in lockstep with this release; module_name dependencies such
    // as @minecraft/server keep their independent API versions.
    if (dependency && typeof dependency.uuid === 'string' && dependency.uuid.trim()) {
      dependency.version = [...releaseVersion.tuple];
    }
  }

  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}


function parseBedrockJsonUi(source, fileName) {
  // Minecraft Bedrock JSON UI files are JSONC: comments and trailing commas
  // are commonly used. Strip only syntax outside quoted strings so URLs,
  // expressions, and text values remain byte-for-byte intact.
  const input = String(source).replace(/^\uFEFF/, '');
  let withoutComments = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    const next = input[i + 1];

    if (inString) {
      withoutComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      withoutComments += char;
      continue;
    }

    if (char === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n' && input[i] !== '\r') i++;
      if (i < input.length) withoutComments += input[i];
      continue;
    }

    if (char === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i < input.length) {
        if (input[i] === '*' && input[i + 1] === '/') {
          i++;
          closed = true;
          break;
        }
        if (input[i] === '\n' || input[i] === '\r') withoutComments += input[i];
        i++;
      }
      if (!closed) throw new Error('Unterminated block comment.');
      continue;
    }

    withoutComments += char;
  }

  if (inString) throw new Error('Unterminated JSON string.');

  // Remove trailing commas before } or ] while respecting quoted strings.
  let normalized = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < withoutComments.length; i++) {
    const char = withoutComments[i];
    if (inString) {
      normalized += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      normalized += char;
      continue;
    }
    if (char === ',') {
      let lookahead = i + 1;
      while (lookahead < withoutComments.length && /\s/.test(withoutComments[lookahead])) lookahead++;
      if (withoutComments[lookahead] === '}' || withoutComments[lookahead] === ']') continue;
    }
    normalized += char;
  }

  try {
    return JSON.parse(normalized);
  } catch (error) {
    throw new Error('Could not parse JSON UI file ' + fileName + ': ' + (error?.message || error));
  }
}

function applyReleaseVersionToJsonUi(files, releaseVersion) {
  const adminFormPath = 'ui/admin_form.json';
  if (!files[adminFormPath]) {
    throw new Error('Admin Suite Resource Pack is missing ui/admin_form.json. JSON UI version update cannot be verified.');
  }

  const versionLabelPattern = /^(\s*version\s*:?\s*)(v?)(\d+(?:\.\d+){1,2})(\s*)$/i;
  let updatedTextEntries = 0;
  let updatedUiFiles = 0;
  let adminFormUpdatedEntries = 0;

  for (const [fileName, bytes] of Object.entries(files)) {
    if (!/^ui\/.*\.json$/i.test(fileName)) continue;

    const document = parseBedrockJsonUi(strFromU8(bytes), fileName);

    let localUpdates = 0;
    function updateTextLabels(value) {
      if (Array.isArray(value)) {
        for (const entry of value) updateTextLabels(entry);
        return;
      }
      if (!value || typeof value !== 'object') return;

      for (const [key, child] of Object.entries(value)) {
        if (key === 'text' && typeof child === 'string') {
          const match = versionLabelPattern.exec(child);
          if (match) {
            value[key] = match[1] + match[2] + releaseVersion.normalized + match[4];
            localUpdates++;
          }
        } else if (child && typeof child === 'object') {
          updateTextLabels(child);
        }
      }
    }

    updateTextLabels(document);
    if (localUpdates > 0) {
      files[fileName] = strToU8(JSON.stringify(document, null, '\t') + '\n');
      updatedTextEntries += localUpdates;
      updatedUiFiles++;
    }
    if (fileName === adminFormPath) adminFormUpdatedEntries = localUpdates;
  }

  if (adminFormUpdatedEntries < 1) {
    throw new Error('No static Version X.Y label was found in ui/admin_form.json. Refusing to build a package with a stale admin-form version label.');
  }

  return { updatedTextEntries, updatedUiFiles, adminFormUpdatedEntries };
}

async function buildPlatform(bpDirectory, rpDirectory, token, expectedOwner, platform, releaseVersion, compatibility) {
  const [bpFiles, rpFiles] = await Promise.all([readPack(bpDirectory), readPack(rpDirectory, { requirePersonalScripts: false })]);
  applyReleaseVersionToManifest(bpFiles, releaseVersion);
  applyReleaseVersionToManifest(rpFiles, releaseVersion);
  const uiVersionUpdate = applyReleaseVersionToJsonUi(rpFiles, releaseVersion);
  applyMinecraftCompatibility(bpFiles, compatibility, true, platform);
  applyMinecraftCompatibility(rpFiles, compatibility, false, platform);
  const allScriptSources = Object.entries(bpFiles).filter(([name]) => /\.m?js$/i.test(name)).map(([name, bytes]) => [name, strFromU8(bytes)]);
  if (allScriptSources.some(([name, source]) => /from\s+["']@minecraft\/server-admin["']|import\s*\(["']@minecraft\/server-admin["']/.test(source))) {
    throw new Error('Source uses an unsupported Script API module and cannot be built for this compatibility target.');
  }
  const manifest = injectLicense(bpFiles, token, platform, expectedOwner);
  const protectionResult = await binaryBuild(
    bpFiles,
    'scripts/.core.js',
    undefined,
    manifest.dependencies || [],
  );

  // A .mcaddon is a container for individual .mcpack archives.
  // Keep each pack's manifest.json at the root of its own .mcpack.
  const bpMcpack = zipSync(bpFiles, { level: 6 });
  const rpMcpack = zipSync(rpFiles, { level: 6 });
  const mcaddon = zipSync({
    'AdminSuiteBP Pro.mcpack': bpMcpack,
    'AdminSuiteRP Pro.mcpack': rpMcpack,
  }, { level: 6 });
  console.log('[' + platform + '] Updated ' + uiVersionUpdate.updatedTextEntries + ' JSON UI version label(s) across ' + uiVersionUpdate.updatedUiFiles + ' file(s), including admin_form.json.');
  return {
    bytes: mcaddon,
    protection: protectionResult,
    sha256: createHash('sha256').update(mcaddon).digest('hex'),
  };
}

async function uploadReleaseAssets(bytesByName) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(GITHUB_REPOSITORY)) {
    throw new Error('ADMIN_SUITE_ARTIFACTS_REPOSITORY must be owner/repository.');
  }
  const headers = {
    'Authorization': `Bearer ${GITHUB_TOKEN}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Heradigital-AdminSuite-PersonalBuilder',
  };
  const sourceCommit = String(process.env.ADMIN_SUITE_SOURCE_COMMIT || "").trim().toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(sourceCommit)) {
    throw new Error("The builder requires the exact 40-character pinned Admin Suite source commit.");
  }
  // Keep artifacts from the previous source revision intact while a newer
  // personal package is being built or retried.
  let tagName = `personal-build-${BUILD_ID}-${sourceCommit.slice(0, 12)}`;
  const releaseEndpoint = `https://api.github.com/repos/${GITHUB_REPOSITORY}/releases`;
  const createRelease = async (tag) => {
    const response = await fetch(releaseEndpoint, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tag_name: tag,
        name: `Admin Suite Personal Build ${BUILD_ID}`,
        body: 'Private, member-bound Admin Suite build artifact. Managed automatically by Heradigital.',
        draft: false,
        prerelease: true,
        make_latest: 'false',
      }),
      signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    return { response, body: await response.json().catch(() => ({})) };
  };
  let { response: create, body: release } = await createRelease(tagName);
  if (create.status === 422) {
    const existingResponse = await fetch(`${releaseEndpoint}/tags/${encodeURIComponent(tagName)}`, {
      headers, signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    const existing = await existingResponse.json().catch(() => ({}));
    if (existingResponse.ok && existing.tag_name === tagName && existing.upload_url) {
      release = existing;
      for (const asset of release.assets || []) {
        const removed = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/releases/assets/${asset.id}`, {
          method: 'DELETE', headers, signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
        });
        if (!removed.ok && removed.status !== 404) {
          throw new Error(`Could not clear previous release asset ${asset.name} (${removed.status}).`);
        }
      }
    } else if (existingResponse.status === 404) {
      // A stale Git tag can remain even when its GitHub Release was deleted.
      // Use an attempt-specific tag rather than failing the member's build.
      const attempt = String(process.env.GITHUB_RUN_ATTEMPT || '1').replace(/[^0-9]/g, '') || '1';
      tagName = `${tagName}-retry-${attempt}`;
      const fallback = await createRelease(tagName);
      create = fallback.response;
      release = fallback.body;
      if (!create.ok || !Number.isSafeInteger(release.id) || !release.upload_url) {
        throw new Error(`GitHub Release creation failed for recovery tag ${tagName} (${create.status}): ${JSON.stringify(release).slice(0, 500)}`);
      }
    } else {
      throw new Error(`Could not inspect existing GitHub Release tag (${existingResponse.status}): ${JSON.stringify(existing).slice(0, 400)}`);
    }
  } else if (!create.ok || !Number.isSafeInteger(release.id) || !release.upload_url) {
    throw new Error(`GitHub Release creation failed (${create.status}): ${JSON.stringify(release).slice(0, 500)}`);
  }

  const assets = {};
  for (const [name, bytes] of Object.entries(bytesByName)) {
    const uploadUrl = String(release.upload_url).replace(/\{\?name,label\}$/, '') + `?name=${encodeURIComponent(name)}`;
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/zip' },
      body: bytes,
      signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    const asset = await response.json().catch(() => ({}));
    if (!response.ok || !Number.isSafeInteger(asset.id)) {
      throw new Error(`GitHub Release asset upload failed for ${name} (${response.status}): ${JSON.stringify(asset).slice(0, 500)}`);
    }
    assets[name] = { id: asset.id, size: asset.size, name: asset.name };
  }
  return { releaseId: release.id, tagName, assets };
}

try {
  const job = await api('internal_admin_suite_v2_build_get');
  const token = String(job.licenseToken || '');
  const releaseVersion = parseReleaseVersion(job.versionName);
  const targetMinecraftVersion = String(job.targetMinecraftVersion || '').trim();
  const apiTrack = String(job.apiTrack || '').toLowerCase();
  const platform = String(job.platform || '').toUpperCase();
  if (!['BDS','REALMS'].includes(platform)) throw new Error('Invalid build platform.');
  if (platform === 'REALMS' && apiTrack === 'beta') throw new Error('Realms does not support Beta Script API builds.');
  const compatibility = await resolveScriptApis(targetMinecraftVersion, apiTrack, {
    server: job.scriptServerVersion,
    serverUi: job.scriptServerUiVersion,
  });
  const bpDirectory = await locatePack(process.env.ADMIN_SUITE_BP_PATH || '', 'AdminSuiteBP Pro');
  const rpDirectory = await locatePack(process.env.ADMIN_SUITE_RP_PATH || '', 'AdminSuiteRP Pro');
  const result = await buildPlatform(bpDirectory, rpDirectory, token, job.gamertag, platform, releaseVersion, compatibility);
  const assetName = 'AdminSuite-v' + releaseVersion.normalized + '-r' + Number(job.revisionNumber || 1) +
    '-MC-' + targetMinecraftVersion + '-' + apiTrack + '-' + platform + '.mcaddon';
  const artifactRelease = await uploadReleaseAssets({ [assetName]: result.bytes });
  const uploaded = artifactRelease.assets[assetName];
  if (!uploaded || !Number.isSafeInteger(Number(uploaded.id))) throw new Error('GitHub did not return a valid personal artifact asset ID.');
  await api('internal_admin_suite_v2_build_finish', {
    githubReleaseTag: artifactRelease.tagName, assetId: uploaded.id,
    artifactSize: uploaded.size, artifactSha256: result.sha256,
    sourceCommit: process.env.ADMIN_SUITE_SOURCE_COMMIT || '',
    protection: {
      payloadParts: result.protection.payloadParts, sourceBytes: result.protection.sourceBytes,
      apiTrack, platform, targetMinecraftVersion,
      scriptServerVersion: compatibility.server, scriptServerUiVersion: compatibility.serverUi,
    },
  });
  console.log('Admin Suite v2 build ' + BUILD_ID + ' completed: ' + assetName);
} catch (error) {
  const message = String(error?.stack || error?.message || error).slice(0, 1500);
  console.error(message);
  try { await api('internal_admin_suite_v2_build_fail', { errorMessage: message }); }
  catch (callbackError) { console.error('Could not report v2 build failure:', callbackError?.message || callbackError); }
  process.exitCode = 1;
}
);
    if (!server.includes('-beta.') || !serverUi.includes('-beta.') || !paired.test(server) || !paired.test(serverUi)) {
      throw new Error('Beta Script API packages do not match the selected Minecraft target.');
    }
  }
  const requestText = async (moduleName, version) => {
    const url = 'https://unpkg.com/' + moduleName + '@' + version + '/index.d.ts';
    const response = await fetch(url, { headers: { 'User-Agent': 'Heradigital-AdminSuite-v2-Builder/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('Verified Script API package is unavailable (' + response.status + '): ' + url);
    const text = await response.text();
    if (!text.includes('export')) throw new Error('Script API type declarations are empty: ' + url);
    return text;
  };
  await Promise.all([requestText('@minecraft/server', server), requestText('@minecraft/server-ui', serverUi)]);
  return { targetVersion: String(targetVersion), apiTrack: track, server, serverUi, verifiedAt: new Date().toISOString() };
}

function applyMinecraftCompatibility(files, compatibility, includeScriptDependencies = true, platform = 'BDS') {
  let manifest;
  try { manifest = JSON.parse(strFromU8(files['manifest.json'])); }
  catch { throw new Error('Could not parse manifest.json while applying Minecraft compatibility.'); }
  if (!manifest.header || typeof manifest.header !== 'object') throw new Error('manifest.json header is missing.');
  const target = String(compatibility.targetVersion || '');
  if (!/^\d+\.\d+\.\d+(?:-preview\.\d+)?$/.test(target)) throw new Error('Invalid verified Minecraft target.');
  manifest.header.min_engine_version = target.match(/^\d+\.\d+\.\d+/)[0].split('.').map(Number);
  if (includeScriptDependencies) {
    const dependencies = (manifest.dependencies || []).filter(dep =>
      dep && (dep.uuid || !['@minecraft/server-net', '@minecraft/server-admin'].includes(dep.module_name))
    );
    const retained = dependencies.filter(dep => !['@minecraft/server', '@minecraft/server-ui'].includes(dep.module_name));
    manifest.dependencies = [...retained,
      { module_name: '@minecraft/server', version: compatibility.server },
      { module_name: '@minecraft/server-ui', version: compatibility.serverUi }];
  }
  const apiVersions = [compatibility.server, compatibility.serverUi];
  if (compatibility.apiTrack === 'stable' && apiVersions.some(version => /-(?:beta|preview|internal)/i.test(version))) {
    throw new Error('Stable build cannot contain prerelease Script API package versions.');
  }
  if (compatibility.apiTrack === 'beta' && apiVersions.some(version => !/-beta\./i.test(version))) {
    throw new Error('Beta build requires the selected Beta Script API package versions.');
  }
  if (platform === 'REALMS' && compatibility.apiTrack === 'beta') throw new Error('Realms cannot use Beta Script API compatibility targets.');
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function api(action, values = {}) {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ action, buildId: BUILD_ID, buildSecret: BUILD_SECRET, ...values }),
    signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.status !== 'success') {
    throw new Error(body.message || `${action} failed with HTTP ${response.status}`);
  }
  return body;
}

async function locatePack(relativePath, fallbackName) {
  if (relativePath) {
    const candidate = path.resolve(SOURCE_ROOT, relativePath);
    if (!candidate.startsWith(SOURCE_ROOT + path.sep)) throw new Error(`Invalid pack path: ${relativePath}`);
    await fs.access(path.join(candidate, 'manifest.json'));
    return candidate;
  }

  const candidateRoots = [SOURCE_ROOT, path.join(SOURCE_ROOT, 'addon'), path.join(SOURCE_ROOT, 'packs')];
  for (const candidateRoot of candidateRoots) {
    const candidate = path.join(candidateRoot, fallbackName);
    try { await fs.access(path.join(candidate, 'manifest.json')); return candidate; } catch {}
  }

  const matches = [];
  async function walk(directory, depth) {
    if (depth > 4 || matches.length > 5) return;
    let entries = [];
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory() || ['.git', 'node_modules', '.github'].includes(entry.name)) continue;
      const child = path.join(directory, entry.name);
      if (entry.name === fallbackName) {
        try { await fs.access(path.join(child, 'manifest.json')); matches.push(child); } catch {}
      } else await walk(child, depth + 1);
    }
  }
  await walk(SOURCE_ROOT, 0);
  if (matches.length !== 1) throw new Error(`Could not uniquely locate ${fallbackName}. Configure the repository variable for its path.`);
  return matches[0];
}

async function readPack(directory, { requirePersonalScripts = true } = {}) {
  const output = Object.create(null);
  async function walk(current, relative = '') {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (['.git', 'node_modules', '.DS_Store', 'Thumbs.db'].includes(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      const relPath = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(fullPath, relPath);
      else if (entry.isFile()) {
        if (/\.(?:rar|7z|zip|mcpack|mcaddon)$/i.test(entry.name)) continue;
        if (relPath.includes('\\') || relPath.split('/').some(part => part === '.' || part === '..')) {
          throw new Error(`Unsafe path in source pack: ${relPath}`);
        }
        output[relPath] = new Uint8Array(await fs.readFile(fullPath));
      }
    }
  }
  await walk(directory);
  if (!output['manifest.json']) throw new Error(`manifest.json missing in ${directory}`);
  if (requirePersonalScripts) {
    if (!output['scripts/.core.js']) throw new Error(`scripts/.core.js missing in ${directory}`);
    if (!output['scripts/validation.js'] || !output['scripts/license_embedded.js'] ||
        !output['scripts/main.js'] || !output['scripts/permissions.js']) {
      throw new Error('Admin Suite source is not prepared for personal builds. Update the private source repo with the full owner-bound personal-license patch first.');
    }
    const validation = strFromU8(output['scripts/validation.js']);
    const core = strFromU8(output['scripts/.core.js']);
    const main = strFromU8(output['scripts/main.js']);
    const permissions = strFromU8(output['scripts/permissions.js']);
    if (!validation.includes('tryAutoActivateEmbeddedLicense') ||
        !core.includes('tryAutoActivateEmbeddedLicense') ||
        !core.includes('async function refreshPersonalLicenseState') ||
        !core.includes('await refreshPersonalLicenseState(player)') ||
        !core.includes('world.afterEvents.playerSpawn.subscribe')) {
      throw new Error('Automatic license activation is not wired into the join and admin-menu flows in this source ref. Update the release source_ref to a commit containing the automatic activation patch.');
    }
    if (!validation.includes('LICENSE_OWNER_LOCK_DB') || !main.includes('LICENSE_OWNER_LOCK_DB') ||
        !permissions.includes('LICENSE_OWNER_LOCK_DB') || !permissions.includes('playerHasPermission')) {
      throw new Error('Owner-lock and role-independent permission checks are missing from the private source repository. Refusing to publish a package that could rebind a copied world.');
    }
    for (const [fileName, bytes] of Object.entries(output)) {
      if (/\.m?js$/i.test(fileName) && strFromU8(bytes).includes('@minecraft/server-net')) {
        throw new Error(`Runtime network activation is not allowed in Admin Suite source: ${fileName}`);
      }
    }
  }
  return output;
}

function injectLicense(files, token, platform, expectedOwner) {
  if (!/^HERA2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length > 2048) {
    throw new Error('The member license token is not a valid HERA2 token.');
  }

  const [prefix, encodedPayload, encodedSignature] = token.split('.');
  const publicKeySource = strFromU8(files['scripts/license_public_key.js'] || new Uint8Array());
  const modulusMatch = publicKeySource.match(/LICENSE_PUBLIC_MODULUS_HEX\s*=\s*["']([a-fA-F0-9]{512})["']/);
  const exponentMatch = publicKeySource.match(/LICENSE_PUBLIC_EXPONENT\s*=\s*(\d+)/);
  if (!modulusMatch || Number(exponentMatch?.[1]) !== 65537) {
    throw new Error('Could not read the expected RSA-2048 public key from the private source repository.');
  }
  const modulus = Buffer.from(modulusMatch[1], 'hex').toString('base64url');
  const publicKey = createPublicKey({
    key: { kty: 'RSA', n: modulus, e: 'AQAB', alg: 'RS256', ext: true },
    format: 'jwk',
  });
  const signature = Buffer.from(encodedSignature, 'base64url');
  if (signature.length !== 256 || !verifySignature('RSA-SHA256', Buffer.from(`${prefix}.${encodedPayload}`, 'utf8'), publicKey, signature)) {
    throw new Error('The HERA2 signature does not match the public key bundled with this Admin Suite source.');
  }

  let licensePayload;
  try {
    licensePayload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('The member license payload could not be decoded.');
  }
  if (licensePayload?.v !== 2 ||
      typeof licensePayload.owner !== 'string' ||
      !licensePayload.owner.trim() ||
      licensePayload.owner.length > 32 ||
      licensePayload.owner.trim().toLowerCase() !== String(expectedOwner || '').trim().toLowerCase() ||
      !Number.isSafeInteger(licensePayload.issuedAt) ||
      !Number.isSafeInteger(licensePayload.expiresAt) ||
      licensePayload.expiresAt <= licensePayload.issuedAt ||
      licensePayload.expiresAt <= Date.now() ||
      licensePayload.issuedAt > Date.now() + 300000) {
    throw new Error('The signed license owner or validity does not match the requested member build.');
  }

  files['scripts/license_embedded.js'] = strToU8(
    `// Generated for one approved Heradigital member. Do not commit this file to source.\n` +
    `export const EMBEDDED_LICENSE_TOKEN = ${JSON.stringify(token)};\n` +
    `export const LOCAL_TEST_GAMERTAG = "";\n`
  );

  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  manifest.dependencies = (manifest.dependencies || []).filter(dep => dep.module_name !== '@minecraft/server-net');
  if (platform === 'REALMS') {
    manifest.dependencies = manifest.dependencies.filter(dep => dep.module_name !== '@minecraft/server-admin');
    manifest.header.description = `${String(manifest.header.description || 'Admin Suite')} | Realms-compatible personal build`;
  }
  // The supplied Protection Builder's Hybrid loader uses eval() to reconstruct
  // the bundled program. Its original UI explicitly requires this capability.
  manifest.capabilities = [...new Set([...(manifest.capabilities || []), 'script_eval'])];
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}

function parseReleaseVersion(value) {
  const raw = String(value ?? '').trim();
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(raw);
  if (!match) throw new Error('Invalid Admin Suite release version "' + raw + '". Use semantic version X.Y.Z, for example 1.69.14.');
  const tuple = match.slice(1).map(Number);
  if (tuple.some(part => !Number.isSafeInteger(part) || part < 0 || part > 65535)) {
    throw new Error('Admin Suite release version "' + raw + '" contains an out-of-range component.');
  }
  return { normalized: tuple.join('.'), tuple };
}

function applyReleaseVersionToManifest(files, releaseVersion) {
  let manifest;
  try {
    manifest = JSON.parse(strFromU8(files['manifest.json']));
  } catch {
    throw new Error('Could not parse manifest.json while applying the published release version.');
  }
  if (!manifest.header || typeof manifest.header !== 'object') {
    throw new Error('manifest.json is missing its header object.');
  }

  const replaceVersion = (value, replacement, fallbackSuffix) => {
    const current = String(value ?? '').trim();
    const pattern = /\bv?\d+\.\d+\.\d+\b/gi;
    return /\bv?\d+\.\d+\.\d+\b/i.test(current)
      ? current.replace(pattern, replacement)
      : (current + (current ? fallbackSuffix : '')).trim();
  };

  manifest.header.name = replaceVersion(
    manifest.header.name,
    'v' + releaseVersion.normalized,
    ' v' + releaseVersion.normalized,
  );
  manifest.header.description = replaceVersion(
    manifest.header.description,
    releaseVersion.normalized,
    ' | ' + releaseVersion.normalized,
  );
  manifest.header.version = [...releaseVersion.tuple];

  if (!Array.isArray(manifest.modules)) {
    throw new Error('manifest.json modules must be an array.');
  }
  for (const module of manifest.modules) {
    module.version = [...releaseVersion.tuple];
  }

  for (const dependency of manifest.dependencies || []) {
    // UUID dependencies link the BP and RP packs to one another. Keep those
    // versions in lockstep with this release; module_name dependencies such
    // as @minecraft/server keep their independent API versions.
    if (dependency && typeof dependency.uuid === 'string' && dependency.uuid.trim()) {
      dependency.version = [...releaseVersion.tuple];
    }
  }

  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}


function parseBedrockJsonUi(source, fileName) {
  // Minecraft Bedrock JSON UI files are JSONC: comments and trailing commas
  // are commonly used. Strip only syntax outside quoted strings so URLs,
  // expressions, and text values remain byte-for-byte intact.
  const input = String(source).replace(/^\uFEFF/, '');
  let withoutComments = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    const next = input[i + 1];

    if (inString) {
      withoutComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      withoutComments += char;
      continue;
    }

    if (char === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n' && input[i] !== '\r') i++;
      if (i < input.length) withoutComments += input[i];
      continue;
    }

    if (char === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i < input.length) {
        if (input[i] === '*' && input[i + 1] === '/') {
          i++;
          closed = true;
          break;
        }
        if (input[i] === '\n' || input[i] === '\r') withoutComments += input[i];
        i++;
      }
      if (!closed) throw new Error('Unterminated block comment.');
      continue;
    }

    withoutComments += char;
  }

  if (inString) throw new Error('Unterminated JSON string.');

  // Remove trailing commas before } or ] while respecting quoted strings.
  let normalized = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < withoutComments.length; i++) {
    const char = withoutComments[i];
    if (inString) {
      normalized += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      normalized += char;
      continue;
    }
    if (char === ',') {
      let lookahead = i + 1;
      while (lookahead < withoutComments.length && /\s/.test(withoutComments[lookahead])) lookahead++;
      if (withoutComments[lookahead] === '}' || withoutComments[lookahead] === ']') continue;
    }
    normalized += char;
  }

  try {
    return JSON.parse(normalized);
  } catch (error) {
    throw new Error('Could not parse JSON UI file ' + fileName + ': ' + (error?.message || error));
  }
}

function applyReleaseVersionToJsonUi(files, releaseVersion) {
  const adminFormPath = 'ui/admin_form.json';
  if (!files[adminFormPath]) {
    throw new Error('Admin Suite Resource Pack is missing ui/admin_form.json. JSON UI version update cannot be verified.');
  }

  const versionLabelPattern = /^(\s*version\s*:?\s*)(v?)(\d+(?:\.\d+){1,2})(\s*)$/i;
  let updatedTextEntries = 0;
  let updatedUiFiles = 0;
  let adminFormUpdatedEntries = 0;

  for (const [fileName, bytes] of Object.entries(files)) {
    if (!/^ui\/.*\.json$/i.test(fileName)) continue;

    const document = parseBedrockJsonUi(strFromU8(bytes), fileName);

    let localUpdates = 0;
    function updateTextLabels(value) {
      if (Array.isArray(value)) {
        for (const entry of value) updateTextLabels(entry);
        return;
      }
      if (!value || typeof value !== 'object') return;

      for (const [key, child] of Object.entries(value)) {
        if (key === 'text' && typeof child === 'string') {
          const match = versionLabelPattern.exec(child);
          if (match) {
            value[key] = match[1] + match[2] + releaseVersion.normalized + match[4];
            localUpdates++;
          }
        } else if (child && typeof child === 'object') {
          updateTextLabels(child);
        }
      }
    }

    updateTextLabels(document);
    if (localUpdates > 0) {
      files[fileName] = strToU8(JSON.stringify(document, null, '\t') + '\n');
      updatedTextEntries += localUpdates;
      updatedUiFiles++;
    }
    if (fileName === adminFormPath) adminFormUpdatedEntries = localUpdates;
  }

  if (adminFormUpdatedEntries < 1) {
    throw new Error('No static Version X.Y label was found in ui/admin_form.json. Refusing to build a package with a stale admin-form version label.');
  }

  return { updatedTextEntries, updatedUiFiles, adminFormUpdatedEntries };
}

async function buildPlatform(bpDirectory, rpDirectory, token, expectedOwner, platform, releaseVersion, compatibility) {
  const [bpFiles, rpFiles] = await Promise.all([readPack(bpDirectory), readPack(rpDirectory, { requirePersonalScripts: false })]);
  applyReleaseVersionToManifest(bpFiles, releaseVersion);
  applyReleaseVersionToManifest(rpFiles, releaseVersion);
  const uiVersionUpdate = applyReleaseVersionToJsonUi(rpFiles, releaseVersion);
  applyMinecraftCompatibility(bpFiles, compatibility, true, platform);
  applyMinecraftCompatibility(rpFiles, compatibility, false, platform);
  const allScriptSources = Object.entries(bpFiles).filter(([name]) => /\.m?js$/i.test(name)).map(([name, bytes]) => [name, strFromU8(bytes)]);
  if (allScriptSources.some(([name, source]) => /from\s+["']@minecraft\/server-admin["']|import\s*\(["']@minecraft\/server-admin["']/.test(source))) {
    throw new Error('Source uses an unsupported Script API module and cannot be built for this compatibility target.');
  }
  const manifest = injectLicense(bpFiles, token, platform, expectedOwner);
  const protectionResult = await binaryBuild(
    bpFiles,
    'scripts/.core.js',
    undefined,
    manifest.dependencies || [],
  );

  // A .mcaddon is a container for individual .mcpack archives.
  // Keep each pack's manifest.json at the root of its own .mcpack.
  const bpMcpack = zipSync(bpFiles, { level: 6 });
  const rpMcpack = zipSync(rpFiles, { level: 6 });
  const mcaddon = zipSync({
    'AdminSuiteBP Pro.mcpack': bpMcpack,
    'AdminSuiteRP Pro.mcpack': rpMcpack,
  }, { level: 6 });
  console.log('[' + platform + '] Updated ' + uiVersionUpdate.updatedTextEntries + ' JSON UI version label(s) across ' + uiVersionUpdate.updatedUiFiles + ' file(s), including admin_form.json.');
  return {
    bytes: mcaddon,
    protection: protectionResult,
    sha256: createHash('sha256').update(mcaddon).digest('hex'),
  };
}

async function uploadReleaseAssets(bytesByName) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(GITHUB_REPOSITORY)) {
    throw new Error('ADMIN_SUITE_ARTIFACTS_REPOSITORY must be owner/repository.');
  }
  const headers = {
    'Authorization': `Bearer ${GITHUB_TOKEN}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Heradigital-AdminSuite-PersonalBuilder',
  };
  const sourceCommit = String(process.env.ADMIN_SUITE_SOURCE_COMMIT || "").trim().toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(sourceCommit)) {
    throw new Error("The builder requires the exact 40-character pinned Admin Suite source commit.");
  }
  // Keep artifacts from the previous source revision intact while a newer
  // personal package is being built or retried.
  let tagName = `personal-build-${BUILD_ID}-${sourceCommit.slice(0, 12)}`;
  const releaseEndpoint = `https://api.github.com/repos/${GITHUB_REPOSITORY}/releases`;
  const createRelease = async (tag) => {
    const response = await fetch(releaseEndpoint, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tag_name: tag,
        name: `Admin Suite Personal Build ${BUILD_ID}`,
        body: 'Private, member-bound Admin Suite build artifact. Managed automatically by Heradigital.',
        draft: false,
        prerelease: true,
        make_latest: 'false',
      }),
      signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    return { response, body: await response.json().catch(() => ({})) };
  };
  let { response: create, body: release } = await createRelease(tagName);
  if (create.status === 422) {
    const existingResponse = await fetch(`${releaseEndpoint}/tags/${encodeURIComponent(tagName)}`, {
      headers, signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    const existing = await existingResponse.json().catch(() => ({}));
    if (existingResponse.ok && existing.tag_name === tagName && existing.upload_url) {
      release = existing;
      for (const asset of release.assets || []) {
        const removed = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/releases/assets/${asset.id}`, {
          method: 'DELETE', headers, signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
        });
        if (!removed.ok && removed.status !== 404) {
          throw new Error(`Could not clear previous release asset ${asset.name} (${removed.status}).`);
        }
      }
    } else if (existingResponse.status === 404) {
      // A stale Git tag can remain even when its GitHub Release was deleted.
      // Use an attempt-specific tag rather than failing the member's build.
      const attempt = String(process.env.GITHUB_RUN_ATTEMPT || '1').replace(/[^0-9]/g, '') || '1';
      tagName = `${tagName}-retry-${attempt}`;
      const fallback = await createRelease(tagName);
      create = fallback.response;
      release = fallback.body;
      if (!create.ok || !Number.isSafeInteger(release.id) || !release.upload_url) {
        throw new Error(`GitHub Release creation failed for recovery tag ${tagName} (${create.status}): ${JSON.stringify(release).slice(0, 500)}`);
      }
    } else {
      throw new Error(`Could not inspect existing GitHub Release tag (${existingResponse.status}): ${JSON.stringify(existing).slice(0, 400)}`);
    }
  } else if (!create.ok || !Number.isSafeInteger(release.id) || !release.upload_url) {
    throw new Error(`GitHub Release creation failed (${create.status}): ${JSON.stringify(release).slice(0, 500)}`);
  }

  const assets = {};
  for (const [name, bytes] of Object.entries(bytesByName)) {
    const uploadUrl = String(release.upload_url).replace(/\{\?name,label\}$/, '') + `?name=${encodeURIComponent(name)}`;
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/zip' },
      body: bytes,
      signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    const asset = await response.json().catch(() => ({}));
    if (!response.ok || !Number.isSafeInteger(asset.id)) {
      throw new Error(`GitHub Release asset upload failed for ${name} (${response.status}): ${JSON.stringify(asset).slice(0, 500)}`);
    }
    assets[name] = { id: asset.id, size: asset.size, name: asset.name };
  }
  return { releaseId: release.id, tagName, assets };
}

try {
  const job = await api('internal_admin_suite_v2_build_get');
  const token = String(job.licenseToken || '');
  const releaseVersion = parseReleaseVersion(job.versionName);
  const targetMinecraftVersion = String(job.targetMinecraftVersion || '').trim();
  const apiTrack = String(job.apiTrack || '').toLowerCase();
  const platform = String(job.platform || '').toUpperCase();
  if (!['BDS','REALMS'].includes(platform)) throw new Error('Invalid build platform.');
  if (platform === 'REALMS' && apiTrack === 'beta') throw new Error('Realms does not support Beta Script API builds.');
  const compatibility = await resolveScriptApis(targetMinecraftVersion, apiTrack, {
    server: job.scriptServerVersion,
    serverUi: job.scriptServerUiVersion,
  });
  const bpDirectory = await locatePack(process.env.ADMIN_SUITE_BP_PATH || '', 'AdminSuiteBP Pro');
  const rpDirectory = await locatePack(process.env.ADMIN_SUITE_RP_PATH || '', 'AdminSuiteRP Pro');
  const result = await buildPlatform(bpDirectory, rpDirectory, token, job.gamertag, platform, releaseVersion, compatibility);
  const assetName = 'AdminSuite-v' + releaseVersion.normalized + '-r' + Number(job.revisionNumber || 1) +
    '-MC-' + targetMinecraftVersion + '-' + apiTrack + '-' + platform + '.mcaddon';
  const artifactRelease = await uploadReleaseAssets({ [assetName]: result.bytes });
  const uploaded = artifactRelease.assets[assetName];
  if (!uploaded || !Number.isSafeInteger(Number(uploaded.id))) throw new Error('GitHub did not return a valid personal artifact asset ID.');
  await api('internal_admin_suite_v2_build_finish', {
    githubReleaseTag: artifactRelease.tagName, assetId: uploaded.id,
    artifactSize: uploaded.size, artifactSha256: result.sha256,
    sourceCommit: process.env.ADMIN_SUITE_SOURCE_COMMIT || '',
    protection: {
      payloadParts: result.protection.payloadParts, sourceBytes: result.protection.sourceBytes,
      apiTrack, platform, targetMinecraftVersion,
      scriptServerVersion: compatibility.server, scriptServerUiVersion: compatibility.serverUi,
    },
  });
  console.log('Admin Suite v2 build ' + BUILD_ID + ' completed: ' + assetName);
} catch (error) {
  const message = String(error?.stack || error?.message || error).slice(0, 1500);
  console.error(message);
  try { await api('internal_admin_suite_v2_build_fail', { errorMessage: message }); }
  catch (callbackError) { console.error('Could not report v2 build failure:', callbackError?.message || callbackError); }
  process.exitCode = 1;
}
);
    if (!server.includes('-beta.') || !serverUi.includes('-beta.') || !paired.test(server) || !paired.test(serverUi)) {
      throw new Error('Beta Script API packages do not match the selected Minecraft target.');
    }
  }
  const requestText = async (moduleName, version) => {
    const url = 'https://unpkg.com/' + moduleName + '@' + version + '/index.d.ts';
    const response = await fetch(url, { headers: { 'User-Agent': 'Heradigital-AdminSuite-v2-Builder/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('Verified Script API package is unavailable (' + response.status + '): ' + url);
    const text = await response.text();
    if (!text.includes('export')) throw new Error('Script API type declarations are empty: ' + url);
    return text;
  };
  await Promise.all([requestText('@minecraft/server', server), requestText('@minecraft/server-ui', serverUi)]);
  return { targetVersion: String(targetVersion), apiTrack: track, server, serverUi, verifiedAt: new Date().toISOString() };
}

function applyMinecraftCompatibility(files, compatibility, includeScriptDependencies = true, platform = 'BDS') {
  let manifest;
  try { manifest = JSON.parse(strFromU8(files['manifest.json'])); }
  catch { throw new Error('Could not parse manifest.json while applying Minecraft compatibility.'); }
  if (!manifest.header || typeof manifest.header !== 'object') throw new Error('manifest.json header is missing.');
  const target = String(compatibility.targetVersion || '');
  if (!/^\d+\.\d+\.\d+(?:-preview\.\d+)?$/.test(target)) throw new Error('Invalid verified Minecraft target.');
  manifest.header.min_engine_version = target.match(/^\d+\.\d+\.\d+/)[0].split('.').map(Number);
  if (includeScriptDependencies) {
    const dependencies = (manifest.dependencies || []).filter(dep =>
      dep && (dep.uuid || !['@minecraft/server-net', '@minecraft/server-admin'].includes(dep.module_name))
    );
    const retained = dependencies.filter(dep => !['@minecraft/server', '@minecraft/server-ui'].includes(dep.module_name));
    manifest.dependencies = [...retained,
      { module_name: '@minecraft/server', version: compatibility.server },
      { module_name: '@minecraft/server-ui', version: compatibility.serverUi }];
  }
  const apiVersions = [compatibility.server, compatibility.serverUi];
  if (compatibility.apiTrack === 'stable' && apiVersions.some(version => /-(?:beta|preview|internal)/i.test(version))) {
    throw new Error('Stable build cannot contain prerelease Script API package versions.');
  }
  if (compatibility.apiTrack === 'beta' && apiVersions.some(version => !/-beta\./i.test(version))) {
    throw new Error('Beta build requires the selected Beta Script API package versions.');
  }
  if (platform === 'REALMS' && compatibility.apiTrack === 'beta') throw new Error('Realms cannot use Beta Script API compatibility targets.');
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function api(action, values = {}) {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ action, buildId: BUILD_ID, buildSecret: BUILD_SECRET, ...values }),
    signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.status !== 'success') {
    throw new Error(body.message || `${action} failed with HTTP ${response.status}`);
  }
  return body;
}

async function locatePack(relativePath, fallbackName) {
  if (relativePath) {
    const candidate = path.resolve(SOURCE_ROOT, relativePath);
    if (!candidate.startsWith(SOURCE_ROOT + path.sep)) throw new Error(`Invalid pack path: ${relativePath}`);
    await fs.access(path.join(candidate, 'manifest.json'));
    return candidate;
  }

  const candidateRoots = [SOURCE_ROOT, path.join(SOURCE_ROOT, 'addon'), path.join(SOURCE_ROOT, 'packs')];
  for (const candidateRoot of candidateRoots) {
    const candidate = path.join(candidateRoot, fallbackName);
    try { await fs.access(path.join(candidate, 'manifest.json')); return candidate; } catch {}
  }

  const matches = [];
  async function walk(directory, depth) {
    if (depth > 4 || matches.length > 5) return;
    let entries = [];
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory() || ['.git', 'node_modules', '.github'].includes(entry.name)) continue;
      const child = path.join(directory, entry.name);
      if (entry.name === fallbackName) {
        try { await fs.access(path.join(child, 'manifest.json')); matches.push(child); } catch {}
      } else await walk(child, depth + 1);
    }
  }
  await walk(SOURCE_ROOT, 0);
  if (matches.length !== 1) throw new Error(`Could not uniquely locate ${fallbackName}. Configure the repository variable for its path.`);
  return matches[0];
}

async function readPack(directory, { requirePersonalScripts = true } = {}) {
  const output = Object.create(null);
  async function walk(current, relative = '') {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (['.git', 'node_modules', '.DS_Store', 'Thumbs.db'].includes(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      const relPath = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(fullPath, relPath);
      else if (entry.isFile()) {
        if (/\.(?:rar|7z|zip|mcpack|mcaddon)$/i.test(entry.name)) continue;
        if (relPath.includes('\\') || relPath.split('/').some(part => part === '.' || part === '..')) {
          throw new Error(`Unsafe path in source pack: ${relPath}`);
        }
        output[relPath] = new Uint8Array(await fs.readFile(fullPath));
      }
    }
  }
  await walk(directory);
  if (!output['manifest.json']) throw new Error(`manifest.json missing in ${directory}`);
  if (requirePersonalScripts) {
    if (!output['scripts/.core.js']) throw new Error(`scripts/.core.js missing in ${directory}`);
    if (!output['scripts/validation.js'] || !output['scripts/license_embedded.js'] ||
        !output['scripts/main.js'] || !output['scripts/permissions.js']) {
      throw new Error('Admin Suite source is not prepared for personal builds. Update the private source repo with the full owner-bound personal-license patch first.');
    }
    const validation = strFromU8(output['scripts/validation.js']);
    const core = strFromU8(output['scripts/.core.js']);
    const main = strFromU8(output['scripts/main.js']);
    const permissions = strFromU8(output['scripts/permissions.js']);
    if (!validation.includes('tryAutoActivateEmbeddedLicense') ||
        !core.includes('tryAutoActivateEmbeddedLicense') ||
        !core.includes('async function refreshPersonalLicenseState') ||
        !core.includes('await refreshPersonalLicenseState(player)') ||
        !core.includes('world.afterEvents.playerSpawn.subscribe')) {
      throw new Error('Automatic license activation is not wired into the join and admin-menu flows in this source ref. Update the release source_ref to a commit containing the automatic activation patch.');
    }
    if (!validation.includes('LICENSE_OWNER_LOCK_DB') || !main.includes('LICENSE_OWNER_LOCK_DB') ||
        !permissions.includes('LICENSE_OWNER_LOCK_DB') || !permissions.includes('playerHasPermission')) {
      throw new Error('Owner-lock and role-independent permission checks are missing from the private source repository. Refusing to publish a package that could rebind a copied world.');
    }
    for (const [fileName, bytes] of Object.entries(output)) {
      if (/\.m?js$/i.test(fileName) && strFromU8(bytes).includes('@minecraft/server-net')) {
        throw new Error(`Runtime network activation is not allowed in Admin Suite source: ${fileName}`);
      }
    }
  }
  return output;
}

function injectLicense(files, token, platform, expectedOwner) {
  if (!/^HERA2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length > 2048) {
    throw new Error('The member license token is not a valid HERA2 token.');
  }

  const [prefix, encodedPayload, encodedSignature] = token.split('.');
  const publicKeySource = strFromU8(files['scripts/license_public_key.js'] || new Uint8Array());
  const modulusMatch = publicKeySource.match(/LICENSE_PUBLIC_MODULUS_HEX\s*=\s*["']([a-fA-F0-9]{512})["']/);
  const exponentMatch = publicKeySource.match(/LICENSE_PUBLIC_EXPONENT\s*=\s*(\d+)/);
  if (!modulusMatch || Number(exponentMatch?.[1]) !== 65537) {
    throw new Error('Could not read the expected RSA-2048 public key from the private source repository.');
  }
  const modulus = Buffer.from(modulusMatch[1], 'hex').toString('base64url');
  const publicKey = createPublicKey({
    key: { kty: 'RSA', n: modulus, e: 'AQAB', alg: 'RS256', ext: true },
    format: 'jwk',
  });
  const signature = Buffer.from(encodedSignature, 'base64url');
  if (signature.length !== 256 || !verifySignature('RSA-SHA256', Buffer.from(`${prefix}.${encodedPayload}`, 'utf8'), publicKey, signature)) {
    throw new Error('The HERA2 signature does not match the public key bundled with this Admin Suite source.');
  }

  let licensePayload;
  try {
    licensePayload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('The member license payload could not be decoded.');
  }
  if (licensePayload?.v !== 2 ||
      typeof licensePayload.owner !== 'string' ||
      !licensePayload.owner.trim() ||
      licensePayload.owner.length > 32 ||
      licensePayload.owner.trim().toLowerCase() !== String(expectedOwner || '').trim().toLowerCase() ||
      !Number.isSafeInteger(licensePayload.issuedAt) ||
      !Number.isSafeInteger(licensePayload.expiresAt) ||
      licensePayload.expiresAt <= licensePayload.issuedAt ||
      licensePayload.expiresAt <= Date.now() ||
      licensePayload.issuedAt > Date.now() + 300000) {
    throw new Error('The signed license owner or validity does not match the requested member build.');
  }

  files['scripts/license_embedded.js'] = strToU8(
    `// Generated for one approved Heradigital member. Do not commit this file to source.\n` +
    `export const EMBEDDED_LICENSE_TOKEN = ${JSON.stringify(token)};\n` +
    `export const LOCAL_TEST_GAMERTAG = "";\n`
  );

  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  manifest.dependencies = (manifest.dependencies || []).filter(dep => dep.module_name !== '@minecraft/server-net');
  if (platform === 'REALMS') {
    manifest.dependencies = manifest.dependencies.filter(dep => dep.module_name !== '@minecraft/server-admin');
    manifest.header.description = `${String(manifest.header.description || 'Admin Suite')} | Realms-compatible personal build`;
  }
  // The supplied Protection Builder's Hybrid loader uses eval() to reconstruct
  // the bundled program. Its original UI explicitly requires this capability.
  manifest.capabilities = [...new Set([...(manifest.capabilities || []), 'script_eval'])];
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}

function parseReleaseVersion(value) {
  const raw = String(value ?? '').trim();
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(raw);
  if (!match) throw new Error('Invalid Admin Suite release version "' + raw + '". Use semantic version X.Y.Z, for example 1.69.14.');
  const tuple = match.slice(1).map(Number);
  if (tuple.some(part => !Number.isSafeInteger(part) || part < 0 || part > 65535)) {
    throw new Error('Admin Suite release version "' + raw + '" contains an out-of-range component.');
  }
  return { normalized: tuple.join('.'), tuple };
}

function applyReleaseVersionToManifest(files, releaseVersion) {
  let manifest;
  try {
    manifest = JSON.parse(strFromU8(files['manifest.json']));
  } catch {
    throw new Error('Could not parse manifest.json while applying the published release version.');
  }
  if (!manifest.header || typeof manifest.header !== 'object') {
    throw new Error('manifest.json is missing its header object.');
  }

  const replaceVersion = (value, replacement, fallbackSuffix) => {
    const current = String(value ?? '').trim();
    const pattern = /\bv?\d+\.\d+\.\d+\b/gi;
    return /\bv?\d+\.\d+\.\d+\b/i.test(current)
      ? current.replace(pattern, replacement)
      : (current + (current ? fallbackSuffix : '')).trim();
  };

  manifest.header.name = replaceVersion(
    manifest.header.name,
    'v' + releaseVersion.normalized,
    ' v' + releaseVersion.normalized,
  );
  manifest.header.description = replaceVersion(
    manifest.header.description,
    releaseVersion.normalized,
    ' | ' + releaseVersion.normalized,
  );
  manifest.header.version = [...releaseVersion.tuple];

  if (!Array.isArray(manifest.modules)) {
    throw new Error('manifest.json modules must be an array.');
  }
  for (const module of manifest.modules) {
    module.version = [...releaseVersion.tuple];
  }

  for (const dependency of manifest.dependencies || []) {
    // UUID dependencies link the BP and RP packs to one another. Keep those
    // versions in lockstep with this release; module_name dependencies such
    // as @minecraft/server keep their independent API versions.
    if (dependency && typeof dependency.uuid === 'string' && dependency.uuid.trim()) {
      dependency.version = [...releaseVersion.tuple];
    }
  }

  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}


function parseBedrockJsonUi(source, fileName) {
  // Minecraft Bedrock JSON UI files are JSONC: comments and trailing commas
  // are commonly used. Strip only syntax outside quoted strings so URLs,
  // expressions, and text values remain byte-for-byte intact.
  const input = String(source).replace(/^\uFEFF/, '');
  let withoutComments = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    const next = input[i + 1];

    if (inString) {
      withoutComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      withoutComments += char;
      continue;
    }

    if (char === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n' && input[i] !== '\r') i++;
      if (i < input.length) withoutComments += input[i];
      continue;
    }

    if (char === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i < input.length) {
        if (input[i] === '*' && input[i + 1] === '/') {
          i++;
          closed = true;
          break;
        }
        if (input[i] === '\n' || input[i] === '\r') withoutComments += input[i];
        i++;
      }
      if (!closed) throw new Error('Unterminated block comment.');
      continue;
    }

    withoutComments += char;
  }

  if (inString) throw new Error('Unterminated JSON string.');

  // Remove trailing commas before } or ] while respecting quoted strings.
  let normalized = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < withoutComments.length; i++) {
    const char = withoutComments[i];
    if (inString) {
      normalized += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      normalized += char;
      continue;
    }
    if (char === ',') {
      let lookahead = i + 1;
      while (lookahead < withoutComments.length && /\s/.test(withoutComments[lookahead])) lookahead++;
      if (withoutComments[lookahead] === '}' || withoutComments[lookahead] === ']') continue;
    }
    normalized += char;
  }

  try {
    return JSON.parse(normalized);
  } catch (error) {
    throw new Error('Could not parse JSON UI file ' + fileName + ': ' + (error?.message || error));
  }
}

function applyReleaseVersionToJsonUi(files, releaseVersion) {
  const adminFormPath = 'ui/admin_form.json';
  if (!files[adminFormPath]) {
    throw new Error('Admin Suite Resource Pack is missing ui/admin_form.json. JSON UI version update cannot be verified.');
  }

  const versionLabelPattern = /^(\s*version\s*:?\s*)(v?)(\d+(?:\.\d+){1,2})(\s*)$/i;
  let updatedTextEntries = 0;
  let updatedUiFiles = 0;
  let adminFormUpdatedEntries = 0;

  for (const [fileName, bytes] of Object.entries(files)) {
    if (!/^ui\/.*\.json$/i.test(fileName)) continue;

    const document = parseBedrockJsonUi(strFromU8(bytes), fileName);

    let localUpdates = 0;
    function updateTextLabels(value) {
      if (Array.isArray(value)) {
        for (const entry of value) updateTextLabels(entry);
        return;
      }
      if (!value || typeof value !== 'object') return;

      for (const [key, child] of Object.entries(value)) {
        if (key === 'text' && typeof child === 'string') {
          const match = versionLabelPattern.exec(child);
          if (match) {
            value[key] = match[1] + match[2] + releaseVersion.normalized + match[4];
            localUpdates++;
          }
        } else if (child && typeof child === 'object') {
          updateTextLabels(child);
        }
      }
    }

    updateTextLabels(document);
    if (localUpdates > 0) {
      files[fileName] = strToU8(JSON.stringify(document, null, '\t') + '\n');
      updatedTextEntries += localUpdates;
      updatedUiFiles++;
    }
    if (fileName === adminFormPath) adminFormUpdatedEntries = localUpdates;
  }

  if (adminFormUpdatedEntries < 1) {
    throw new Error('No static Version X.Y label was found in ui/admin_form.json. Refusing to build a package with a stale admin-form version label.');
  }

  return { updatedTextEntries, updatedUiFiles, adminFormUpdatedEntries };
}

async function buildPlatform(bpDirectory, rpDirectory, token, expectedOwner, platform, releaseVersion, compatibility) {
  const [bpFiles, rpFiles] = await Promise.all([readPack(bpDirectory), readPack(rpDirectory, { requirePersonalScripts: false })]);
  applyReleaseVersionToManifest(bpFiles, releaseVersion);
  applyReleaseVersionToManifest(rpFiles, releaseVersion);
  const uiVersionUpdate = applyReleaseVersionToJsonUi(rpFiles, releaseVersion);
  applyMinecraftCompatibility(bpFiles, compatibility, true, platform);
  applyMinecraftCompatibility(rpFiles, compatibility, false, platform);
  const allScriptSources = Object.entries(bpFiles).filter(([name]) => /\.m?js$/i.test(name)).map(([name, bytes]) => [name, strFromU8(bytes)]);
  if (allScriptSources.some(([name, source]) => /from\s+["']@minecraft\/server-admin["']|import\s*\(["']@minecraft\/server-admin["']/.test(source))) {
    throw new Error('Source uses an unsupported Script API module and cannot be built for this compatibility target.');
  }
  const manifest = injectLicense(bpFiles, token, platform, expectedOwner);
  const protectionResult = await binaryBuild(
    bpFiles,
    'scripts/.core.js',
    undefined,
    manifest.dependencies || [],
  );

  // A .mcaddon is a container for individual .mcpack archives.
  // Keep each pack's manifest.json at the root of its own .mcpack.
  const bpMcpack = zipSync(bpFiles, { level: 6 });
  const rpMcpack = zipSync(rpFiles, { level: 6 });
  const mcaddon = zipSync({
    'AdminSuiteBP Pro.mcpack': bpMcpack,
    'AdminSuiteRP Pro.mcpack': rpMcpack,
  }, { level: 6 });
  console.log('[' + platform + '] Updated ' + uiVersionUpdate.updatedTextEntries + ' JSON UI version label(s) across ' + uiVersionUpdate.updatedUiFiles + ' file(s), including admin_form.json.');
  return {
    bytes: mcaddon,
    protection: protectionResult,
    sha256: createHash('sha256').update(mcaddon).digest('hex'),
  };
}

async function uploadReleaseAssets(bytesByName) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(GITHUB_REPOSITORY)) {
    throw new Error('ADMIN_SUITE_ARTIFACTS_REPOSITORY must be owner/repository.');
  }
  const headers = {
    'Authorization': `Bearer ${GITHUB_TOKEN}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Heradigital-AdminSuite-PersonalBuilder',
  };
  const sourceCommit = String(process.env.ADMIN_SUITE_SOURCE_COMMIT || "").trim().toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(sourceCommit)) {
    throw new Error("The builder requires the exact 40-character pinned Admin Suite source commit.");
  }
  // Keep artifacts from the previous source revision intact while a newer
  // personal package is being built or retried.
  let tagName = `personal-build-${BUILD_ID}-${sourceCommit.slice(0, 12)}`;
  const releaseEndpoint = `https://api.github.com/repos/${GITHUB_REPOSITORY}/releases`;
  const createRelease = async (tag) => {
    const response = await fetch(releaseEndpoint, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tag_name: tag,
        name: `Admin Suite Personal Build ${BUILD_ID}`,
        body: 'Private, member-bound Admin Suite build artifact. Managed automatically by Heradigital.',
        draft: false,
        prerelease: true,
        make_latest: 'false',
      }),
      signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    return { response, body: await response.json().catch(() => ({})) };
  };
  let { response: create, body: release } = await createRelease(tagName);
  if (create.status === 422) {
    const existingResponse = await fetch(`${releaseEndpoint}/tags/${encodeURIComponent(tagName)}`, {
      headers, signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    const existing = await existingResponse.json().catch(() => ({}));
    if (existingResponse.ok && existing.tag_name === tagName && existing.upload_url) {
      release = existing;
      for (const asset of release.assets || []) {
        const removed = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/releases/assets/${asset.id}`, {
          method: 'DELETE', headers, signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
        });
        if (!removed.ok && removed.status !== 404) {
          throw new Error(`Could not clear previous release asset ${asset.name} (${removed.status}).`);
        }
      }
    } else if (existingResponse.status === 404) {
      // A stale Git tag can remain even when its GitHub Release was deleted.
      // Use an attempt-specific tag rather than failing the member's build.
      const attempt = String(process.env.GITHUB_RUN_ATTEMPT || '1').replace(/[^0-9]/g, '') || '1';
      tagName = `${tagName}-retry-${attempt}`;
      const fallback = await createRelease(tagName);
      create = fallback.response;
      release = fallback.body;
      if (!create.ok || !Number.isSafeInteger(release.id) || !release.upload_url) {
        throw new Error(`GitHub Release creation failed for recovery tag ${tagName} (${create.status}): ${JSON.stringify(release).slice(0, 500)}`);
      }
    } else {
      throw new Error(`Could not inspect existing GitHub Release tag (${existingResponse.status}): ${JSON.stringify(existing).slice(0, 400)}`);
    }
  } else if (!create.ok || !Number.isSafeInteger(release.id) || !release.upload_url) {
    throw new Error(`GitHub Release creation failed (${create.status}): ${JSON.stringify(release).slice(0, 500)}`);
  }

  const assets = {};
  for (const [name, bytes] of Object.entries(bytesByName)) {
    const uploadUrl = String(release.upload_url).replace(/\{\?name,label\}$/, '') + `?name=${encodeURIComponent(name)}`;
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/zip' },
      body: bytes,
      signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    const asset = await response.json().catch(() => ({}));
    if (!response.ok || !Number.isSafeInteger(asset.id)) {
      throw new Error(`GitHub Release asset upload failed for ${name} (${response.status}): ${JSON.stringify(asset).slice(0, 500)}`);
    }
    assets[name] = { id: asset.id, size: asset.size, name: asset.name };
  }
  return { releaseId: release.id, tagName, assets };
}

try {
  const job = await api('internal_admin_suite_v2_build_get');
  const token = String(job.licenseToken || '');
  const releaseVersion = parseReleaseVersion(job.versionName);
  const targetMinecraftVersion = String(job.targetMinecraftVersion || '').trim();
  const apiTrack = String(job.apiTrack || '').toLowerCase();
  const platform = String(job.platform || '').toUpperCase();
  if (!['BDS','REALMS'].includes(platform)) throw new Error('Invalid build platform.');
  if (platform === 'REALMS' && apiTrack === 'beta') throw new Error('Realms does not support Beta Script API builds.');
  const compatibility = await resolveScriptApis(targetMinecraftVersion, apiTrack, {
    server: job.scriptServerVersion,
    serverUi: job.scriptServerUiVersion,
  });
  const bpDirectory = await locatePack(process.env.ADMIN_SUITE_BP_PATH || '', 'AdminSuiteBP Pro');
  const rpDirectory = await locatePack(process.env.ADMIN_SUITE_RP_PATH || '', 'AdminSuiteRP Pro');
  const result = await buildPlatform(bpDirectory, rpDirectory, token, job.gamertag, platform, releaseVersion, compatibility);
  const assetName = 'AdminSuite-v' + releaseVersion.normalized + '-r' + Number(job.revisionNumber || 1) +
    '-MC-' + targetMinecraftVersion + '-' + apiTrack + '-' + platform + '.mcaddon';
  const artifactRelease = await uploadReleaseAssets({ [assetName]: result.bytes });
  const uploaded = artifactRelease.assets[assetName];
  if (!uploaded || !Number.isSafeInteger(Number(uploaded.id))) throw new Error('GitHub did not return a valid personal artifact asset ID.');
  await api('internal_admin_suite_v2_build_finish', {
    githubReleaseTag: artifactRelease.tagName, assetId: uploaded.id,
    artifactSize: uploaded.size, artifactSha256: result.sha256,
    sourceCommit: process.env.ADMIN_SUITE_SOURCE_COMMIT || '',
    protection: {
      payloadParts: result.protection.payloadParts, sourceBytes: result.protection.sourceBytes,
      apiTrack, platform, targetMinecraftVersion,
      scriptServerVersion: compatibility.server, scriptServerUiVersion: compatibility.serverUi,
    },
  });
  console.log('Admin Suite v2 build ' + BUILD_ID + ' completed: ' + assetName);
} catch (error) {
  const message = String(error?.stack || error?.message || error).slice(0, 1500);
  console.error(message);
  try { await api('internal_admin_suite_v2_build_fail', { errorMessage: message }); }
  catch (callbackError) { console.error('Could not report v2 build failure:', callbackError?.message || callbackError); }
  process.exitCode = 1;
}
);
    if (!server.includes('-beta.') || !serverUi.includes('-beta.') || !paired.test(server) || !paired.test(serverUi)) {
      throw new Error('Beta Script API packages do not match the selected Minecraft target.');
    }
  }
  const requestText = async (moduleName, version) => {
    const url = 'https://unpkg.com/' + moduleName + '@' + version + '/index.d.ts';
    const response = await fetch(url, { headers: { 'User-Agent': 'Heradigital-AdminSuite-v2-Builder/1.0' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error('Verified Script API package is unavailable (' + response.status + '): ' + url);
    const text = await response.text();
    if (!text.includes('export')) throw new Error('Script API type declarations are empty: ' + url);
    return text;
  };
  await Promise.all([requestText('@minecraft/server', server), requestText('@minecraft/server-ui', serverUi)]);
  return { targetVersion: String(targetVersion), apiTrack: track, server, serverUi, verifiedAt: new Date().toISOString() };
}

function applyMinecraftCompatibility(files, compatibility, includeScriptDependencies = true, platform = 'BDS') {
  let manifest;
  try { manifest = JSON.parse(strFromU8(files['manifest.json'])); }
  catch { throw new Error('Could not parse manifest.json while applying Minecraft compatibility.'); }
  if (!manifest.header || typeof manifest.header !== 'object') throw new Error('manifest.json header is missing.');
  const target = String(compatibility.targetVersion || '');
  if (!/^\d+\.\d+\.\d+(?:-preview\.\d+)?$/.test(target)) throw new Error('Invalid verified Minecraft target.');
  manifest.header.min_engine_version = target.match(/^\d+\.\d+\.\d+/)[0].split('.').map(Number);
  if (includeScriptDependencies) {
    const dependencies = (manifest.dependencies || []).filter(dep =>
      dep && (dep.uuid || !['@minecraft/server-net', '@minecraft/server-admin'].includes(dep.module_name))
    );
    const retained = dependencies.filter(dep => !['@minecraft/server', '@minecraft/server-ui'].includes(dep.module_name));
    manifest.dependencies = [...retained,
      { module_name: '@minecraft/server', version: compatibility.server },
      { module_name: '@minecraft/server-ui', version: compatibility.serverUi }];
  }
  const apiVersions = [compatibility.server, compatibility.serverUi];
  if (compatibility.apiTrack === 'stable' && apiVersions.some(version => /-(?:beta|preview|internal)/i.test(version))) {
    throw new Error('Stable build cannot contain prerelease Script API package versions.');
  }
  if (compatibility.apiTrack === 'beta' && apiVersions.some(version => !/-beta\./i.test(version))) {
    throw new Error('Beta build requires the selected Beta Script API package versions.');
  }
  if (platform === 'REALMS' && compatibility.apiTrack === 'beta') throw new Error('Realms cannot use Beta Script API compatibility targets.');
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}

function requiredEnv(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function api(action, values = {}) {
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({ action, buildId: BUILD_ID, buildSecret: BUILD_SECRET, ...values }),
    signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.status !== 'success') {
    throw new Error(body.message || `${action} failed with HTTP ${response.status}`);
  }
  return body;
}

async function locatePack(relativePath, fallbackName) {
  if (relativePath) {
    const candidate = path.resolve(SOURCE_ROOT, relativePath);
    if (!candidate.startsWith(SOURCE_ROOT + path.sep)) throw new Error(`Invalid pack path: ${relativePath}`);
    await fs.access(path.join(candidate, 'manifest.json'));
    return candidate;
  }

  const candidateRoots = [SOURCE_ROOT, path.join(SOURCE_ROOT, 'addon'), path.join(SOURCE_ROOT, 'packs')];
  for (const candidateRoot of candidateRoots) {
    const candidate = path.join(candidateRoot, fallbackName);
    try { await fs.access(path.join(candidate, 'manifest.json')); return candidate; } catch {}
  }

  const matches = [];
  async function walk(directory, depth) {
    if (depth > 4 || matches.length > 5) return;
    let entries = [];
    try { entries = await fs.readdir(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory() || ['.git', 'node_modules', '.github'].includes(entry.name)) continue;
      const child = path.join(directory, entry.name);
      if (entry.name === fallbackName) {
        try { await fs.access(path.join(child, 'manifest.json')); matches.push(child); } catch {}
      } else await walk(child, depth + 1);
    }
  }
  await walk(SOURCE_ROOT, 0);
  if (matches.length !== 1) throw new Error(`Could not uniquely locate ${fallbackName}. Configure the repository variable for its path.`);
  return matches[0];
}

async function readPack(directory, { requirePersonalScripts = true } = {}) {
  const output = Object.create(null);
  async function walk(current, relative = '') {
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      if (['.git', 'node_modules', '.DS_Store', 'Thumbs.db'].includes(entry.name)) continue;
      const fullPath = path.join(current, entry.name);
      const relPath = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) await walk(fullPath, relPath);
      else if (entry.isFile()) {
        if (/\.(?:rar|7z|zip|mcpack|mcaddon)$/i.test(entry.name)) continue;
        if (relPath.includes('\\') || relPath.split('/').some(part => part === '.' || part === '..')) {
          throw new Error(`Unsafe path in source pack: ${relPath}`);
        }
        output[relPath] = new Uint8Array(await fs.readFile(fullPath));
      }
    }
  }
  await walk(directory);
  if (!output['manifest.json']) throw new Error(`manifest.json missing in ${directory}`);
  if (requirePersonalScripts) {
    if (!output['scripts/.core.js']) throw new Error(`scripts/.core.js missing in ${directory}`);
    if (!output['scripts/validation.js'] || !output['scripts/license_embedded.js'] ||
        !output['scripts/main.js'] || !output['scripts/permissions.js']) {
      throw new Error('Admin Suite source is not prepared for personal builds. Update the private source repo with the full owner-bound personal-license patch first.');
    }
    const validation = strFromU8(output['scripts/validation.js']);
    const core = strFromU8(output['scripts/.core.js']);
    const main = strFromU8(output['scripts/main.js']);
    const permissions = strFromU8(output['scripts/permissions.js']);
    if (!validation.includes('tryAutoActivateEmbeddedLicense') ||
        !core.includes('tryAutoActivateEmbeddedLicense') ||
        !core.includes('async function refreshPersonalLicenseState') ||
        !core.includes('await refreshPersonalLicenseState(player)') ||
        !core.includes('world.afterEvents.playerSpawn.subscribe')) {
      throw new Error('Automatic license activation is not wired into the join and admin-menu flows in this source ref. Update the release source_ref to a commit containing the automatic activation patch.');
    }
    if (!validation.includes('LICENSE_OWNER_LOCK_DB') || !main.includes('LICENSE_OWNER_LOCK_DB') ||
        !permissions.includes('LICENSE_OWNER_LOCK_DB') || !permissions.includes('playerHasPermission')) {
      throw new Error('Owner-lock and role-independent permission checks are missing from the private source repository. Refusing to publish a package that could rebind a copied world.');
    }
    for (const [fileName, bytes] of Object.entries(output)) {
      if (/\.m?js$/i.test(fileName) && strFromU8(bytes).includes('@minecraft/server-net')) {
        throw new Error(`Runtime network activation is not allowed in Admin Suite source: ${fileName}`);
      }
    }
  }
  return output;
}

function injectLicense(files, token, platform, expectedOwner) {
  if (!/^HERA2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || token.length > 2048) {
    throw new Error('The member license token is not a valid HERA2 token.');
  }

  const [prefix, encodedPayload, encodedSignature] = token.split('.');
  const publicKeySource = strFromU8(files['scripts/license_public_key.js'] || new Uint8Array());
  const modulusMatch = publicKeySource.match(/LICENSE_PUBLIC_MODULUS_HEX\s*=\s*["']([a-fA-F0-9]{512})["']/);
  const exponentMatch = publicKeySource.match(/LICENSE_PUBLIC_EXPONENT\s*=\s*(\d+)/);
  if (!modulusMatch || Number(exponentMatch?.[1]) !== 65537) {
    throw new Error('Could not read the expected RSA-2048 public key from the private source repository.');
  }
  const modulus = Buffer.from(modulusMatch[1], 'hex').toString('base64url');
  const publicKey = createPublicKey({
    key: { kty: 'RSA', n: modulus, e: 'AQAB', alg: 'RS256', ext: true },
    format: 'jwk',
  });
  const signature = Buffer.from(encodedSignature, 'base64url');
  if (signature.length !== 256 || !verifySignature('RSA-SHA256', Buffer.from(`${prefix}.${encodedPayload}`, 'utf8'), publicKey, signature)) {
    throw new Error('The HERA2 signature does not match the public key bundled with this Admin Suite source.');
  }

  let licensePayload;
  try {
    licensePayload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    throw new Error('The member license payload could not be decoded.');
  }
  if (licensePayload?.v !== 2 ||
      typeof licensePayload.owner !== 'string' ||
      !licensePayload.owner.trim() ||
      licensePayload.owner.length > 32 ||
      licensePayload.owner.trim().toLowerCase() !== String(expectedOwner || '').trim().toLowerCase() ||
      !Number.isSafeInteger(licensePayload.issuedAt) ||
      !Number.isSafeInteger(licensePayload.expiresAt) ||
      licensePayload.expiresAt <= licensePayload.issuedAt ||
      licensePayload.expiresAt <= Date.now() ||
      licensePayload.issuedAt > Date.now() + 300000) {
    throw new Error('The signed license owner or validity does not match the requested member build.');
  }

  files['scripts/license_embedded.js'] = strToU8(
    `// Generated for one approved Heradigital member. Do not commit this file to source.\n` +
    `export const EMBEDDED_LICENSE_TOKEN = ${JSON.stringify(token)};\n` +
    `export const LOCAL_TEST_GAMERTAG = "";\n`
  );

  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  manifest.dependencies = (manifest.dependencies || []).filter(dep => dep.module_name !== '@minecraft/server-net');
  if (platform === 'REALMS') {
    manifest.dependencies = manifest.dependencies.filter(dep => dep.module_name !== '@minecraft/server-admin');
    manifest.header.description = `${String(manifest.header.description || 'Admin Suite')} | Realms-compatible personal build`;
  }
  // The supplied Protection Builder's Hybrid loader uses eval() to reconstruct
  // the bundled program. Its original UI explicitly requires this capability.
  manifest.capabilities = [...new Set([...(manifest.capabilities || []), 'script_eval'])];
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}

function parseReleaseVersion(value) {
  const raw = String(value ?? '').trim();
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/i.exec(raw);
  if (!match) throw new Error('Invalid Admin Suite release version "' + raw + '". Use semantic version X.Y.Z, for example 1.69.14.');
  const tuple = match.slice(1).map(Number);
  if (tuple.some(part => !Number.isSafeInteger(part) || part < 0 || part > 65535)) {
    throw new Error('Admin Suite release version "' + raw + '" contains an out-of-range component.');
  }
  return { normalized: tuple.join('.'), tuple };
}

function applyReleaseVersionToManifest(files, releaseVersion) {
  let manifest;
  try {
    manifest = JSON.parse(strFromU8(files['manifest.json']));
  } catch {
    throw new Error('Could not parse manifest.json while applying the published release version.');
  }
  if (!manifest.header || typeof manifest.header !== 'object') {
    throw new Error('manifest.json is missing its header object.');
  }

  const replaceVersion = (value, replacement, fallbackSuffix) => {
    const current = String(value ?? '').trim();
    const pattern = /\bv?\d+\.\d+\.\d+\b/gi;
    return /\bv?\d+\.\d+\.\d+\b/i.test(current)
      ? current.replace(pattern, replacement)
      : (current + (current ? fallbackSuffix : '')).trim();
  };

  manifest.header.name = replaceVersion(
    manifest.header.name,
    'v' + releaseVersion.normalized,
    ' v' + releaseVersion.normalized,
  );
  manifest.header.description = replaceVersion(
    manifest.header.description,
    releaseVersion.normalized,
    ' | ' + releaseVersion.normalized,
  );
  manifest.header.version = [...releaseVersion.tuple];

  if (!Array.isArray(manifest.modules)) {
    throw new Error('manifest.json modules must be an array.');
  }
  for (const module of manifest.modules) {
    module.version = [...releaseVersion.tuple];
  }

  for (const dependency of manifest.dependencies || []) {
    // UUID dependencies link the BP and RP packs to one another. Keep those
    // versions in lockstep with this release; module_name dependencies such
    // as @minecraft/server keep their independent API versions.
    if (dependency && typeof dependency.uuid === 'string' && dependency.uuid.trim()) {
      dependency.version = [...releaseVersion.tuple];
    }
  }

  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  return manifest;
}


function parseBedrockJsonUi(source, fileName) {
  // Minecraft Bedrock JSON UI files are JSONC: comments and trailing commas
  // are commonly used. Strip only syntax outside quoted strings so URLs,
  // expressions, and text values remain byte-for-byte intact.
  const input = String(source).replace(/^\uFEFF/, '');
  let withoutComments = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    const next = input[i + 1];

    if (inString) {
      withoutComments += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      withoutComments += char;
      continue;
    }

    if (char === '/' && next === '/') {
      i += 2;
      while (i < input.length && input[i] !== '\n' && input[i] !== '\r') i++;
      if (i < input.length) withoutComments += input[i];
      continue;
    }

    if (char === '/' && next === '*') {
      i += 2;
      let closed = false;
      while (i < input.length) {
        if (input[i] === '*' && input[i + 1] === '/') {
          i++;
          closed = true;
          break;
        }
        if (input[i] === '\n' || input[i] === '\r') withoutComments += input[i];
        i++;
      }
      if (!closed) throw new Error('Unterminated block comment.');
      continue;
    }

    withoutComments += char;
  }

  if (inString) throw new Error('Unterminated JSON string.');

  // Remove trailing commas before } or ] while respecting quoted strings.
  let normalized = '';
  inString = false;
  escaped = false;
  for (let i = 0; i < withoutComments.length; i++) {
    const char = withoutComments[i];
    if (inString) {
      normalized += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      normalized += char;
      continue;
    }
    if (char === ',') {
      let lookahead = i + 1;
      while (lookahead < withoutComments.length && /\s/.test(withoutComments[lookahead])) lookahead++;
      if (withoutComments[lookahead] === '}' || withoutComments[lookahead] === ']') continue;
    }
    normalized += char;
  }

  try {
    return JSON.parse(normalized);
  } catch (error) {
    throw new Error('Could not parse JSON UI file ' + fileName + ': ' + (error?.message || error));
  }
}

function applyReleaseVersionToJsonUi(files, releaseVersion) {
  const adminFormPath = 'ui/admin_form.json';
  if (!files[adminFormPath]) {
    throw new Error('Admin Suite Resource Pack is missing ui/admin_form.json. JSON UI version update cannot be verified.');
  }

  const versionLabelPattern = /^(\s*version\s*:?\s*)(v?)(\d+(?:\.\d+){1,2})(\s*)$/i;
  let updatedTextEntries = 0;
  let updatedUiFiles = 0;
  let adminFormUpdatedEntries = 0;

  for (const [fileName, bytes] of Object.entries(files)) {
    if (!/^ui\/.*\.json$/i.test(fileName)) continue;

    const document = parseBedrockJsonUi(strFromU8(bytes), fileName);

    let localUpdates = 0;
    function updateTextLabels(value) {
      if (Array.isArray(value)) {
        for (const entry of value) updateTextLabels(entry);
        return;
      }
      if (!value || typeof value !== 'object') return;

      for (const [key, child] of Object.entries(value)) {
        if (key === 'text' && typeof child === 'string') {
          const match = versionLabelPattern.exec(child);
          if (match) {
            value[key] = match[1] + match[2] + releaseVersion.normalized + match[4];
            localUpdates++;
          }
        } else if (child && typeof child === 'object') {
          updateTextLabels(child);
        }
      }
    }

    updateTextLabels(document);
    if (localUpdates > 0) {
      files[fileName] = strToU8(JSON.stringify(document, null, '\t') + '\n');
      updatedTextEntries += localUpdates;
      updatedUiFiles++;
    }
    if (fileName === adminFormPath) adminFormUpdatedEntries = localUpdates;
  }

  if (adminFormUpdatedEntries < 1) {
    throw new Error('No static Version X.Y label was found in ui/admin_form.json. Refusing to build a package with a stale admin-form version label.');
  }

  return { updatedTextEntries, updatedUiFiles, adminFormUpdatedEntries };
}

async function buildPlatform(bpDirectory, rpDirectory, token, expectedOwner, platform, releaseVersion, compatibility) {
  const [bpFiles, rpFiles] = await Promise.all([readPack(bpDirectory), readPack(rpDirectory, { requirePersonalScripts: false })]);
  applyReleaseVersionToManifest(bpFiles, releaseVersion);
  applyReleaseVersionToManifest(rpFiles, releaseVersion);
  const uiVersionUpdate = applyReleaseVersionToJsonUi(rpFiles, releaseVersion);
  applyMinecraftCompatibility(bpFiles, compatibility, true, platform);
  applyMinecraftCompatibility(rpFiles, compatibility, false, platform);
  const allScriptSources = Object.entries(bpFiles).filter(([name]) => /\.m?js$/i.test(name)).map(([name, bytes]) => [name, strFromU8(bytes)]);
  if (allScriptSources.some(([name, source]) => /from\s+["']@minecraft\/server-admin["']|import\s*\(["']@minecraft\/server-admin["']/.test(source))) {
    throw new Error('Source uses an unsupported Script API module and cannot be built for this compatibility target.');
  }
  const manifest = injectLicense(bpFiles, token, platform, expectedOwner);
  const protectionResult = await binaryBuild(
    bpFiles,
    'scripts/.core.js',
    undefined,
    manifest.dependencies || [],
  );

  // A .mcaddon is a container for individual .mcpack archives.
  // Keep each pack's manifest.json at the root of its own .mcpack.
  const bpMcpack = zipSync(bpFiles, { level: 6 });
  const rpMcpack = zipSync(rpFiles, { level: 6 });
  const mcaddon = zipSync({
    'AdminSuiteBP Pro.mcpack': bpMcpack,
    'AdminSuiteRP Pro.mcpack': rpMcpack,
  }, { level: 6 });
  console.log('[' + platform + '] Updated ' + uiVersionUpdate.updatedTextEntries + ' JSON UI version label(s) across ' + uiVersionUpdate.updatedUiFiles + ' file(s), including admin_form.json.');
  return {
    bytes: mcaddon,
    protection: protectionResult,
    sha256: createHash('sha256').update(mcaddon).digest('hex'),
  };
}

async function uploadReleaseAssets(bytesByName) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(GITHUB_REPOSITORY)) {
    throw new Error('ADMIN_SUITE_ARTIFACTS_REPOSITORY must be owner/repository.');
  }
  const headers = {
    'Authorization': `Bearer ${GITHUB_TOKEN}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'Heradigital-AdminSuite-PersonalBuilder',
  };
  const sourceCommit = String(process.env.ADMIN_SUITE_SOURCE_COMMIT || "").trim().toLowerCase();
  if (!/^[a-f0-9]{40}$/.test(sourceCommit)) {
    throw new Error("The builder requires the exact 40-character pinned Admin Suite source commit.");
  }
  // Keep artifacts from the previous source revision intact while a newer
  // personal package is being built or retried.
  let tagName = `personal-build-${BUILD_ID}-${sourceCommit.slice(0, 12)}`;
  const releaseEndpoint = `https://api.github.com/repos/${GITHUB_REPOSITORY}/releases`;
  const createRelease = async (tag) => {
    const response = await fetch(releaseEndpoint, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tag_name: tag,
        name: `Admin Suite Personal Build ${BUILD_ID}`,
        body: 'Private, member-bound Admin Suite build artifact. Managed automatically by Heradigital.',
        draft: false,
        prerelease: true,
        make_latest: 'false',
      }),
      signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    return { response, body: await response.json().catch(() => ({})) };
  };
  let { response: create, body: release } = await createRelease(tagName);
  if (create.status === 422) {
    const existingResponse = await fetch(`${releaseEndpoint}/tags/${encodeURIComponent(tagName)}`, {
      headers, signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    const existing = await existingResponse.json().catch(() => ({}));
    if (existingResponse.ok && existing.tag_name === tagName && existing.upload_url) {
      release = existing;
      for (const asset of release.assets || []) {
        const removed = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/releases/assets/${asset.id}`, {
          method: 'DELETE', headers, signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
        });
        if (!removed.ok && removed.status !== 404) {
          throw new Error(`Could not clear previous release asset ${asset.name} (${removed.status}).`);
        }
      }
    } else if (existingResponse.status === 404) {
      // A stale Git tag can remain even when its GitHub Release was deleted.
      // Use an attempt-specific tag rather than failing the member's build.
      const attempt = String(process.env.GITHUB_RUN_ATTEMPT || '1').replace(/[^0-9]/g, '') || '1';
      tagName = `${tagName}-retry-${attempt}`;
      const fallback = await createRelease(tagName);
      create = fallback.response;
      release = fallback.body;
      if (!create.ok || !Number.isSafeInteger(release.id) || !release.upload_url) {
        throw new Error(`GitHub Release creation failed for recovery tag ${tagName} (${create.status}): ${JSON.stringify(release).slice(0, 500)}`);
      }
    } else {
      throw new Error(`Could not inspect existing GitHub Release tag (${existingResponse.status}): ${JSON.stringify(existing).slice(0, 400)}`);
    }
  } else if (!create.ok || !Number.isSafeInteger(release.id) || !release.upload_url) {
    throw new Error(`GitHub Release creation failed (${create.status}): ${JSON.stringify(release).slice(0, 500)}`);
  }

  const assets = {};
  for (const [name, bytes] of Object.entries(bytesByName)) {
    const uploadUrl = String(release.upload_url).replace(/\{\?name,label\}$/, '') + `?name=${encodeURIComponent(name)}`;
    const response = await fetch(uploadUrl, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/zip' },
      body: bytes,
      signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
    });
    const asset = await response.json().catch(() => ({}));
    if (!response.ok || !Number.isSafeInteger(asset.id)) {
      throw new Error(`GitHub Release asset upload failed for ${name} (${response.status}): ${JSON.stringify(asset).slice(0, 500)}`);
    }
    assets[name] = { id: asset.id, size: asset.size, name: asset.name };
  }
  return { releaseId: release.id, tagName, assets };
}

try {
  const job = await api('internal_admin_suite_v2_build_get');
  const token = String(job.licenseToken || '');
  const releaseVersion = parseReleaseVersion(job.versionName);
  const targetMinecraftVersion = String(job.targetMinecraftVersion || '').trim();
  const apiTrack = String(job.apiTrack || '').toLowerCase();
  const platform = String(job.platform || '').toUpperCase();
  if (!['BDS','REALMS'].includes(platform)) throw new Error('Invalid build platform.');
  if (platform === 'REALMS' && apiTrack === 'beta') throw new Error('Realms does not support Beta Script API builds.');
  const compatibility = await resolveScriptApis(targetMinecraftVersion, apiTrack, {
    server: job.scriptServerVersion,
    serverUi: job.scriptServerUiVersion,
  });
  const bpDirectory = await locatePack(process.env.ADMIN_SUITE_BP_PATH || '', 'AdminSuiteBP Pro');
  const rpDirectory = await locatePack(process.env.ADMIN_SUITE_RP_PATH || '', 'AdminSuiteRP Pro');
  const result = await buildPlatform(bpDirectory, rpDirectory, token, job.gamertag, platform, releaseVersion, compatibility);
  const assetName = 'AdminSuite-v' + releaseVersion.normalized + '-r' + Number(job.revisionNumber || 1) +
    '-MC-' + targetMinecraftVersion + '-' + apiTrack + '-' + platform + '.mcaddon';
  const artifactRelease = await uploadReleaseAssets({ [assetName]: result.bytes });
  const uploaded = artifactRelease.assets[assetName];
  if (!uploaded || !Number.isSafeInteger(Number(uploaded.id))) throw new Error('GitHub did not return a valid personal artifact asset ID.');
  await api('internal_admin_suite_v2_build_finish', {
    githubReleaseTag: artifactRelease.tagName, assetId: uploaded.id,
    artifactSize: uploaded.size, artifactSha256: result.sha256,
    sourceCommit: process.env.ADMIN_SUITE_SOURCE_COMMIT || '',
    protection: {
      payloadParts: result.protection.payloadParts, sourceBytes: result.protection.sourceBytes,
      apiTrack, platform, targetMinecraftVersion,
      scriptServerVersion: compatibility.server, scriptServerUiVersion: compatibility.serverUi,
    },
  });
  console.log('Admin Suite v2 build ' + BUILD_ID + ' completed: ' + assetName);
} catch (error) {
  const message = String(error?.stack || error?.message || error).slice(0, 1500);
  console.error(message);
  try { await api('internal_admin_suite_v2_build_fail', { errorMessage: message }); }
  catch (callbackError) { console.error('Could not report v2 build failure:', callbackError?.message || callbackError); }
  process.exitCode = 1;
}
