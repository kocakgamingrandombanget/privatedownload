import { createHash, createPublicKey, verify as verifySignature } from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { promises as fs } from 'node:fs';

const require = createRequire(import.meta.url);
const { zipSync, strToU8, strFromU8 } = require('fflate');
const { binaryBuild } = require('./protection/binary.cjs');
const { pruneServerAdminFilesForRealms } = require('./protection/platform-source.cjs');

const API_URL = requiredEnv('HERADIGITAL_API_URL');
const BUILD_SECRET = requiredEnv('ADMIN_SUITE_BUILD_CALLBACK_SECRET');
const GITHUB_TOKEN = requiredEnv('ADMIN_SUITE_GITHUB_TOKEN');
const GITHUB_REPOSITORY = requiredEnv('ADMIN_SUITE_ARTIFACTS_REPOSITORY');
const BUILD_ID = requiredEnv('ADMIN_SUITE_BUILD_ID');
const SOURCE_ROOT = path.resolve(requiredEnv('ADMIN_SUITE_SOURCE_DIR'));
const BUILD_TIMEOUT_MS = 120_000;

// Minecraft Bedrock remains on Stable. Script API dependencies use Mojang's
// Beta package versions tagged for that exact Stable client (the suffix ends
// in "-stable"). Preview/RC package tags are intentionally rejected.
function parseBedrockStableBetaPackageVersion(value) {
  const match = String(value || '').trim().match(/^(\d+\.\d+\.\d+)-beta\.\d+\.(\d+\.\d+(?:\.\d+)?)-stable$/i);
  return match ? { apiVersion: match[1], minecraftVersion: match[2] } : null;
}

function isValidBedrockVersion(value) {
  return /^\d+\.\d+(?:\.\d+)?$/.test(String(value || '').trim());
}

async function fetchLatestBetaPackageVersion(packageName) {
  const url = 'https://registry.npmjs.org/' + encodeURIComponent(packageName) + '?fields=dist-tags';
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(BUILD_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error('Could not read npm Beta metadata for ' + packageName + ' (' + response.status + ').');
  const metadata = await response.json();
  const version = String(metadata?.['dist-tags']?.beta || '').trim();
  if (!version) throw new Error('The npm Beta tag is missing for ' + packageName + '.');
  return version;
}

async function applyBetaScriptApiDependencies(files, targetMinecraftVersion, pinnedBeta = {}) {
  let manifest;
  try { manifest = JSON.parse(strFromU8(files['manifest.json'])); }
  catch { throw new Error('Could not parse Behavior Pack manifest.json before updating Script API Beta dependencies.'); }
  if (!manifest.header || typeof manifest.header !== 'object') throw new Error('Behavior Pack manifest header is missing.');
  if (!Array.isArray(manifest.dependencies)) throw new Error('Behavior Pack manifest dependencies must be an array.');
  const target = String(targetMinecraftVersion || '').trim();
  if (!isValidBedrockVersion(target)) throw new Error('The Bedrock Stable target must use X.Y or X.Y.Z format.');

  const pinnedServer = String(pinnedBeta?.serverVersion || '').trim();
  const pinnedServerUi = String(pinnedBeta?.serverUiVersion || '').trim();
  const serverVersion = pinnedServer || await fetchLatestBetaPackageVersion('@minecraft/server');
  const serverUiVersion = pinnedServerUi || await fetchLatestBetaPackageVersion('@minecraft/server-ui');
  const parsedServer = parseBedrockStableBetaPackageVersion(serverVersion);
  const parsedServerUi = parseBedrockStableBetaPackageVersion(serverUiVersion);
  if (!parsedServer || !parsedServerUi) {
    throw new Error('Script API dependency tags must be Beta builds for Minecraft Stable; Preview/RC package tags are not accepted.');
  }
  if (parsedServer.minecraftVersion !== target || parsedServerUi.minecraftVersion !== target) {
    throw new Error('The selected Script API Beta packages target Minecraft Stable ' +
      parsedServer.minecraftVersion + ' / ' + parsedServerUi.minecraftVersion +
      ', not the assigned target ' + target + '. Patch this Admin Suite version to the latest Stable release first.');
  }

  const applied = Object.create(null);
  const betaDependencies = [];
  for (const dependency of manifest.dependencies) {
    if (!dependency || typeof dependency !== 'object' || typeof dependency.module_name !== 'string') continue;
    const moduleName = dependency.module_name.trim();
    if (moduleName === '@minecraft/server') {
      // The npm dist-tag includes the Bedrock target suffix for compatibility
      // detection, but manifest module dependencies must use the plain Beta
      // module version (for example 2.13.0-beta).
      const moduleVersion = parsedServer.apiVersion + '-beta';
      dependency.version = moduleVersion;
      applied[moduleName] = moduleVersion;
      betaDependencies.push(moduleName);
    } else if (moduleName === '@minecraft/server-ui') {
      const moduleVersion = parsedServerUi.apiVersion + '-beta';
      dependency.version = moduleVersion;
      applied[moduleName] = moduleVersion;
      betaDependencies.push(moduleName);
    }
    // Leave BDS-only @minecraft/server-admin and @minecraft/server-net exactly
    // as uploaded. They have independent/pre-release version streams and do
    // not publish a matching Stable-target Beta package for every Bedrock
    // client update. Realms pruning still removes its unsupported BDS modules.
  }

  if (!applied['@minecraft/server']) {
    throw new Error('Behavior Pack manifest is missing the required @minecraft/server dependency.');
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest, null, '\t') + '\n');
  console.log('[SCRIPT API BETA] Minecraft Stable ' + target + ': ' +
    betaDependencies.map(name => name + '=' + applied[name]).join(', '));
  return {
    // Keep the full npm tags for server-side target verification and diagnostics.
    // The actual manifest dependency values are the simplified entries in packages.
    server: serverVersion,
    serverUi: serverUiVersion,
    packages: applied,
    targetMinecraftVersion: target,
  };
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
  // The v1.69 protected loader reconstructs its encoded bundle with eval().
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

function captureMinEngineVersion(files, packLabel) {
  let manifest;
  try { manifest = JSON.parse(strFromU8(files['manifest.json'])); }
  catch { throw new Error('Could not read ' + packLabel + ' manifest.json to verify min_engine_version preservation.'); }
  return JSON.stringify(manifest?.header?.min_engine_version);
}

function assertMinEngineVersionUnchanged(files, expected, packLabel) {
  const actual = captureMinEngineVersion(files, packLabel);
  if (actual !== expected) {
    throw new Error(packLabel + ' min_engine_version changed during personal build. The source value must remain untouched.');
  }
}

function serializeRealmsManifestWithInlineVersions(manifest, packLabel) {
  // Keep the manifest as valid JSON but compact numeric version tuples for
  // Realms. Bedrock expects the version tuple to remain an array; only its
  // whitespace/layout changes (for example: [1, 70, 0]).
  const serialized = JSON.stringify(manifest, null, '\\t').replace(
    /("version"\\s*:\\s*)\\[\\s*((?:-?\\d+\\s*,\\s*)*-?\\d+\\s*)\\]/g,
    (_match, property, values) => property + '[' + values.replace(/\\s+/g, ' ').trim() + ']',
  );
  if (/"version"\\s*:\\s*\\[\\s*\\n/.test(serialized)) {
    throw new Error(packLabel + ' manifest version arrays must be serialized on one line for Realms.');
  }
  return serialized + '\\n';
}

async function buildPlatform(bpDirectory, rpDirectory, token, expectedOwner, platform, releaseVersion, targetMinecraftVersion, pinnedBeta = {}) {
  const [bpFiles, rpFiles] = await Promise.all([readPack(bpDirectory), readPack(rpDirectory, { requirePersonalScripts: false })]);
  const originalMinEngineVersion = {
    bp: captureMinEngineVersion(bpFiles, 'Behavior Pack'),
    rp: captureMinEngineVersion(rpFiles, 'Resource Pack'),
  };
  applyReleaseVersionToManifest(bpFiles, releaseVersion);
  applyReleaseVersionToManifest(rpFiles, releaseVersion);
  const uiVersionUpdate = applyReleaseVersionToJsonUi(rpFiles, releaseVersion);
  const allScriptSources = Object.entries(bpFiles)
    .filter(([name]) => /\.m?js$/i.test(name))
    .map(([name, bytes]) => [name, strFromU8(bytes)]);
  injectLicense(bpFiles, token, platform, expectedOwner);

  let realmsPrunedFiles = [];
  if (platform === 'REALMS') {
    const sourceJs = Object.fromEntries(allScriptSources);
    const pruned = pruneServerAdminFilesForRealms(sourceJs, { entry: 'scripts/.core.js' });
    const retainedPaths = new Set(Object.keys(pruned.files));
    for (const [name] of allScriptSources) {
      if (!retainedPaths.has(name)) delete bpFiles[name];
      else if (pruned.files[name] !== sourceJs[name]) bpFiles[name] = strToU8(pruned.files[name]);
    }
    realmsPrunedFiles = pruned.removedFiles;

    const realmsManifest = JSON.parse(strFromU8(bpFiles['manifest.json']));
    realmsManifest.dependencies = (realmsManifest.dependencies || []).filter(dep =>
      dep.module_name !== '@minecraft/server-admin' && dep.module_name !== '@minecraft/server-net'
    );
    bpFiles['manifest.json'] = strToU8(JSON.stringify(realmsManifest, null, '\t') + '\n');
    const remainingAdminImports = Object.entries(bpFiles)
      .filter(([name]) => /\.m?js$/i.test(name))
      .some(([, bytes]) => /(?:from\s*|import\s*\(\s*)["']@minecraft\/server-admin["']/.test(strFromU8(bytes)));
    if (remainingAdminImports || realmsManifest.dependencies.some(dep => dep.module_name === '@minecraft/server-admin')) {
      throw new Error('Realms build still references @minecraft/server-admin after platform pruning.');
    }
  }

  // Only Behavior Pack Script API module dependencies are refreshed. The BP/RP
  // min_engine_version values remain exactly as supplied in the uploaded source.
  const scriptApiVersions = await applyBetaScriptApiDependencies(bpFiles, targetMinecraftVersion, pinnedBeta);

  // Realms requires addon/module version tuples to stay on one line in both
  // pack manifests. Apply this after every manifest mutation so later build
  // steps cannot re-expand the arrays into pretty-printed multi-line values.
  if (platform === 'REALMS') {
    for (const [files, packLabel] of [[bpFiles, 'Behavior Pack'], [rpFiles, 'Resource Pack']]) {
      let manifest;
      try { manifest = JSON.parse(strFromU8(files['manifest.json'])); }
      catch { throw new Error('Could not parse ' + packLabel + ' manifest before Realms version formatting.'); }
      files['manifest.json'] = strToU8(serializeRealmsManifestWithInlineVersions(manifest, packLabel));
    }
  }

  // plugin2 is intentionally out of scope for Admin Suite v2 personal packages.
  // Remove the whole directory before static ESM processing so no stale plugin2
  // source file can be shipped or become a required dynamic module.
  for (const fileName of Object.keys(bpFiles)) {
    if (fileName === 'scripts/modules/plugin2' || fileName.startsWith('scripts/modules/plugin2/')) {
      delete bpFiles[fileName];
    }
  }

  // Restore the v1.69 binary protection pipeline.
  const finalManifest = JSON.parse(strFromU8(bpFiles['manifest.json']));
  const protectionResult = await binaryBuild(
    bpFiles,
    'scripts/.core.js',
    undefined,
    finalManifest.dependencies || [],
  );

  // Fail the build if any packaging step ever changes source engine requirements.
  assertMinEngineVersionUnchanged(bpFiles, originalMinEngineVersion.bp, 'Behavior Pack');
  assertMinEngineVersionUnchanged(rpFiles, originalMinEngineVersion.rp, 'Resource Pack');

  // A .mcaddon is a container for individual .mcpack archives.
  // Keep each pack's manifest.json at the root of its own .mcpack.
  const bpMcpack = zipSync(bpFiles, { level: 6 });
  const rpMcpack = zipSync(rpFiles, { level: 6 });
  const mcaddon = zipSync({
    'AdminSuiteBP Pro.mcpack': bpMcpack,
    'AdminSuiteRP Pro.mcpack': rpMcpack,
  }, { level: 6 });
  console.log('[' + platform + '] Updated ' + uiVersionUpdate.updatedTextEntries + ' JSON UI version label(s) across ' + uiVersionUpdate.updatedUiFiles + ' file(s), including admin_form.json.');
  if (platform === 'REALMS') console.log('[REALMS] Removed @minecraft/server-admin manifest dependency and pruned ' + realmsPrunedFiles.length + ' BDS-only JavaScript module(s).');
  return {
    bytes: mcaddon,
    protection: protectionResult,
    sha256: createHash('sha256').update(mcaddon).digest('hex'),
    scriptApiVersions,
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
  const platform = String(job.platform || '').toUpperCase();
  if (!isValidBedrockVersion(targetMinecraftVersion)) throw new Error('The source revision does not have a valid Minecraft Bedrock Stable target.');
  if (!['BDS','REALMS'].includes(platform)) throw new Error('Invalid build platform.');
  const bpDirectory = await locatePack(process.env.ADMIN_SUITE_BP_PATH || '', 'AdminSuiteBP Pro');
  const rpDirectory = await locatePack(process.env.ADMIN_SUITE_RP_PATH || '', 'AdminSuiteRP Pro');
  const result = await buildPlatform(bpDirectory, rpDirectory, token, job.gamertag, platform, releaseVersion, targetMinecraftVersion, job.scriptApiBeta || {});
  const assetName = 'AdminSuite-v' + releaseVersion.normalized + '-r' + Number(job.revisionNumber || 1) +
    '-MC-' + targetMinecraftVersion + '-' + platform + '.mcaddon';
  const artifactRelease = await uploadReleaseAssets({ [assetName]: result.bytes });
  const uploaded = artifactRelease.assets[assetName];
  if (!uploaded || !Number.isSafeInteger(Number(uploaded.id))) throw new Error('GitHub did not return a valid personal artifact asset ID.');
  await api('internal_admin_suite_v2_build_finish', {
    githubReleaseTag: artifactRelease.tagName, assetId: uploaded.id,
    artifactSize: uploaded.size, artifactSha256: result.sha256,
    sourceCommit: process.env.ADMIN_SUITE_SOURCE_COMMIT || '',
    scriptApiVersions: result.scriptApiVersions,
    protection: {
      securityMode: result.protection.securityMode,
      payloadParts: result.protection.payloadParts,
      sourceRemoved: result.protection.sourceRemoved,
      encodedBytes: result.protection.encodedBytes,
      sourceBytes: result.protection.sourceBytes,
      bundledModules: result.protection.modules,
      dynamicModules: result.protection.dynamicCount,
      editableFiles: result.protection.editablePaths.length,
      platform, targetMinecraftVersion,
      scriptApiVersions: result.scriptApiVersions,
      minEngineVersionChanged: false,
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
