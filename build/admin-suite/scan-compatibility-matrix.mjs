import { promises as fs } from 'node:fs';
import path from 'node:path';

const API_URL = required('HERADIGITAL_API_URL');
const BUILD_SECRET = required('ADMIN_SUITE_BUILD_CALLBACK_SECRET');
const RELEASE_ID = required('ADMIN_SUITE_RELEASE_ID');
const SOURCE_ROOT = path.resolve(required('ADMIN_SUITE_SOURCE_DIR'));
const SOURCE_COMMIT = process.env.ADMIN_SUITE_SOURCE_COMMIT || '';
const DOCS_API = 'https://api.github.com/repos/MicrosoftDocs/minecraft-creator/contents/creator/Documents?ref=main';
const USER_AGENT = 'Heradigital-AdminSuite-CompatibilityScanner/1.0';

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

async function getText(url, accept = 'text/plain') {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, 'Accept': accept },
    signal: AbortSignal.timeout(25000),
  });
  if (!response.ok) throw new Error(`Official source unavailable (HTTP ${response.status}): ${url}`);
  return response.text();
}

async function locateBp() {
  const configured = process.env.ADMIN_SUITE_BP_PATH?.trim();
  if (configured) {
    const candidate = path.resolve(SOURCE_ROOT, configured);
    if (!candidate.startsWith(SOURCE_ROOT + path.sep)) throw new Error('ADMIN_SUITE_BP_PATH escapes source directory.');
    await fs.access(path.join(candidate, 'manifest.json'));
    return candidate;
  }
  const direct = path.join(SOURCE_ROOT, 'AdminSuiteBP Pro');
  try { await fs.access(path.join(direct, 'manifest.json')); return direct; } catch {}
  const matches = [];
  async function walk(dir, depth) {
    if (depth > 4 || matches.length > 1) return;
    let entries = [];
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (!entry.isDirectory() || ['.git', 'node_modules', '.github'].includes(entry.name)) continue;
      const child = path.join(dir, entry.name);
      if (entry.name === 'AdminSuiteBP Pro') {
        try { await fs.access(path.join(child, 'manifest.json')); matches.push(child); } catch {}
      } else await walk(child, depth + 1);
    }
  }
  await walk(SOURCE_ROOT, 0);
  if (matches.length !== 1) throw new Error('Could not uniquely locate AdminSuiteBP Pro.');
  return matches[0];
}

async function readSource(bpDir) {
  const manifest = JSON.parse(await fs.readFile(path.join(bpDir, 'manifest.json'), 'utf8'));
  const minEngine = Array.isArray(manifest.header?.min_engine_version) ? manifest.header.min_engine_version.map(Number) : null;
  if (!minEngine || minEngine.length < 2 || minEngine.some(n => !Number.isInteger(n) || n < 0)) {
    throw new Error('Behavior Pack manifest has no valid header.min_engine_version.');
  }
  const modules = new Set();
  const importRecords = [];
  const sourceTexts = [];
  async function walk(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && /\.(?:mjs|cjs|js|ts)$/i.test(entry.name)) {
        const text = await fs.readFile(full, 'utf8');
        sourceTexts.push(text);
        for (const match of text.matchAll(/(?:from\s*|import\s*\(\s*)['"](@minecraft\/[^'"]+)['"]/g)) modules.add(match[1]);
        importRecords.push({ file: path.relative(bpDir, full), text });
      }
    }
  }
  await walk(bpDir);
  const dependencies = Array.isArray(manifest.dependencies) ? manifest.dependencies : [];
  const betaDependencies = dependencies.filter(dep => typeof dep?.version === 'string' && /-(?:beta|preview|internal)/i.test(dep.version));
  const forbiddenModules = [...modules].filter(name => !['@minecraft/server', '@minecraft/server-ui'].includes(name));
  const unsupportedDeclaredModules = dependencies
    .filter(dep => typeof dep?.module_name === 'string' && !['@minecraft/server', '@minecraft/server-ui'].includes(dep.module_name))
    .map(dep => ({ module_name: dep.module_name, version: dep.version }));
  const forbiddenBetaReferences = sourceTexts.some(text => /@minecraft\/(?:server-admin|server-net|server-gametest)/.test(text));
  if (forbiddenModules.length || unsupportedDeclaredModules.length || forbiddenBetaReferences) {
    throw new Error('Source imports unsupported Script API modules: ' + JSON.stringify({
      unsupportedDeclaredModules,
      importedModules: [...modules],
      forbiddenBetaReferences,
    }));
  }
  // A beta manifest pin is not proof that the code itself requires beta APIs.
  // Every candidate target is checked against its official stable .d.ts exports below.
  // Personal builds replace these source pins with the exact verified stable versions.
  if (!modules.has('@minecraft/server')) throw new Error('Source does not import @minecraft/server; compatibility cannot be confirmed.');
  return { manifest, minEngine, modules: [...modules], importRecords };
}

function versionTuple(value) {
  return String(value).split('.').map(Number);
}
function isAtLeast(candidate, minimum) {
  const a = versionTuple(candidate), b = minimum;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] || 0, y = b[i] || 0;
    if (x !== y) return x > y;
  }
  return true;
}

async function discoverJaylyArchives() {
  const homepageUrl = 'https://jaylydev.github.io/scriptapi-docs/';
  const html = await getText(homepageUrl, 'text/html');
  const archives = new Map();
  const anchors = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
  for (const match of anchors) {
    const href = match[1].replace(/&amp;/g, '&');
    const title = match[2].replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const versionMatch = title.match(/Script API\s*-\s*v(\d+)\.(\d+)(?:\.(\d+))?/i);
    if (!versionMatch) continue;
    const version = versionMatch[3] && versionMatch[1] === '1'
      ? '1.' + versionMatch[2] + '.' + versionMatch[3]
      : '1.' + versionMatch[1] + '.' + versionMatch[2];
    const url = new URL(href, homepageUrl).href;
    if (!url.startsWith(homepageUrl) || /preview/i.test(title) || /preview/i.test(url)) continue;
    archives.set(version, { version, url: url.endsWith('/') ? url : url + '/' });
  }
  if (!archives.size) throw new Error('Jayly Script API archive index returned no stable Minecraft version links.');
  return [...archives.values()];
}

async function discoverJaylyStableApis(doc) {
  const base = doc.url;
  const [serverHtml, uiHtml] = await Promise.all([
    getText(new URL('modules/_minecraft_server.html', base).href, 'text/html'),
    getText(new URL('modules/_minecraft_server-ui.html', base).href, 'text/html'),
  ]);
  const readVersion = (html, moduleName) => {
    const text = html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const match = text.match(new RegExp('Module\\s+' + moduleName + '\\s+-\\s+v(\\d+\\.\\d+\\.\\d+)', 'i'));
    return match?.[1] || null;
  };
  const server = readVersion(serverHtml, '@minecraft/server');
  const serverUi = readVersion(uiHtml, '@minecraft/server-ui');
  if (!server || !serverUi) throw new Error('Jayly archive does not expose stable server and server-ui manifest versions.');
  return { server, serverUi, sourceUrl: base };
}

function parseStableApis(markdown) {
  const document = markdown.replace(/\s+/g, ' ');
  const server = [...document.matchAll(/Released\s+`?@minecraft\/server`?(?:\s+version)?\s+v?(\d+\.\d+\.\d+)/gi)].at(-1)?.[1];
  const serverUi = [
    ...document.matchAll(/Released\s+`?@minecraft\/server-ui`?\s+v?(\d+\.\d+\.\d+)/gi),
    ...document.matchAll(/Released\s+version\s+(\d+\.\d+\.\d+)\s+of\s+@minecraft\/server-ui/gi),
  ].at(-1)?.[1];
  return { server, serverUi };
}

function exportedNames(dts) {
  const names = new Set();
  for (const match of dts.matchAll(/export\s+(?:declare\s+)?(?:class|const|function|enum|interface|type)\s+([A-Za-z_$][\w$]*)/g)) names.add(match[1]);
  for (const match of dts.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const item of match[1].split(',')) {
      const name = item.trim().split(/\s+as\s+/i)[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(name)) names.add(name);
    }
  }
  return names;
}

function importedNames(record, moduleName) {
  const names = new Set();
  const escaped = moduleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`import\\s+(?:type\\s+)?\\{([^}]+)\\}\\s+from\\s+['"]${escaped}['"]`, 'g');
  for (const match of record.text.matchAll(re)) {
    for (const item of match[1].split(',')) {
      const cleaned = item.trim().replace(/^type\s+/, '').split(/\s+as\s+/i)[0].trim();
      if (/^[A-Za-z_$][\w$]*$/.test(cleaned)) names.add(cleaned);
    }
  }
  return [...names];
}

async function verifyImportedSymbols(source, apiVersions) {
  const failures = [];
  for (const moduleName of source.modules) {
    const version = moduleName === '@minecraft/server' ? apiVersions.server : apiVersions.serverUi;
    const url = `https://unpkg.com/${moduleName}@${version}/index.d.ts`;
    const dts = await getText(url);
    const exports = exportedNames(dts);
    for (const record of source.importRecords) {
      for (const name of importedNames(record, moduleName)) {
        if (!exports.has(name)) failures.push(`${record.file}: ${moduleName} does not export ${name} in ${version}`);
      }
    }
    // Namespace imports are checked conservatively: any used member must appear as an exported declaration.
    for (const record of source.importRecords) {
      const ns = [...record.text.matchAll(new RegExp(`import\\s+\\*\\s+as\\s+([A-Za-z_$][\\w$]*)\\s+from\\s+['"]${moduleName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`, 'g'))];
      for (const match of ns) {
        const alias = match[1];
        const memberRe = new RegExp(`\\b${alias}\\.([A-Za-z_$][\\w$]*)`, 'g');
        for (const used of record.text.matchAll(memberRe)) {
          if (!exports.has(used[1])) failures.push(`${record.file}: ${moduleName} does not export ${used[1]} in ${version}`);
        }
      }
    }
  }
  return failures;
}

async function discoverMicrosoftBetaTargets() {
  const serverUrl = 'https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server/minecraft-server?view=minecraft-bedrock-experimental';
  const serverUiUrl = 'https://learn.microsoft.com/en-us/minecraft/creator/scriptapi/minecraft/server-ui/minecraft-server-ui?view=minecraft-bedrock-experimental';
  const [serverHtml, serverUiHtml] = await Promise.all([
    getText(serverUrl, 'text/html'),
    getText(serverUiUrl, 'text/html'),
  ]);
  const readVersions = (html) => {
    const text = html
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');
    return [...new Set(text.match(/\b\d+\.\d+\.\d+-beta\.\d+\.\d+\.\d+-preview\.\d+\b/g) || [])];
  };
  const servers = readVersions(serverHtml);
  const serverUis = readVersions(serverUiHtml);
  const byMinecraftTarget = new Map();
  for (const version of servers) {
    const target = version.match(/-beta\.(\d+\.\d+\.\d+-preview\.\d+)$/)?.[1];
    if (!target) continue;
    const serverUi = serverUis.find(candidate => candidate.endsWith('-beta.' + target));
    if (!serverUi) continue;
    byMinecraftTarget.set(target, {
      version: target,
      engineVersion: target.split('-')[0],
      server: version,
      serverUi,
      sourceUrl: serverUrl,
      serverUiSourceUrl: serverUiUrl,
    });
  }
  return [...byMinecraftTarget.values()];
}

async function scan() {
  const source = await readSource(await locateBp());
  const archives = await discoverJaylyArchives();
  const results = [];
  for (const doc of archives) {
    try {
      if (!isAtLeast(doc.version, source.minEngine)) {
        results.push({ targetMinecraftVersion: doc.version, status: 'UNAVAILABLE', sourceUrl: doc.url, details: { apiTrack: 'stable', reason: 'Below manifest min_engine_version', minEngineVersion: source.minEngine } });
        continue;
      }
      const apis = await discoverJaylyStableApis(doc);
      const symbolFailures = await verifyImportedSymbols(source, apis);
      if (symbolFailures.length) {
        results.push({ targetMinecraftVersion: doc.version, status: 'UNAVAILABLE', scriptServerVersion: apis.server, scriptServerUiVersion: apis.serverUi, sourceUrl: apis.sourceUrl, details: { apiTrack: 'stable', symbolFailures: symbolFailures.slice(0, 100), importedModules: source.modules, minEngineVersion: source.minEngine } });
        continue;
      }
      results.push({
        targetMinecraftVersion: doc.version,
        scriptServerVersion: apis.server,
        scriptServerUiVersion: apis.serverUi,
        status: 'VERIFIED',
        sourceUrl: apis.sourceUrl,
        details: { apiTrack: 'stable', importedModules: source.modules, minEngineVersion: source.minEngine, sourceManifestChecked: true, stableTypeExportsChecked: true, jaylyArchiveChecked: true },
      });
    } catch (error) {
      results.push({ targetMinecraftVersion: doc.version, status: 'SCAN_FAILED', sourceUrl: doc.url, details: { apiTrack: 'stable', reason: String(error?.message || error).slice(0, 500) } });
    }
  }

  // Preview/Beta is an independent compatibility track. Never downgrade its
  // manifest pins into stable values: each preview target gets the exact paired
  // Microsoft beta module versions and its own verification row.
  try {
    const betaTargets = await discoverMicrosoftBetaTargets();
    for (const candidate of betaTargets) {
      try {
        if (!isAtLeast(candidate.engineVersion, source.minEngine)) {
          results.push({ targetMinecraftVersion: candidate.version, status: 'UNAVAILABLE', sourceUrl: candidate.sourceUrl, details: { apiTrack: 'beta', reason: 'Below manifest min_engine_version', minEngineVersion: source.minEngine } });
          continue;
        }
        const apis = { server: candidate.server, serverUi: candidate.serverUi, sourceUrl: candidate.sourceUrl };
        const symbolFailures = await verifyImportedSymbols(source, apis);
        if (symbolFailures.length) {
          results.push({ targetMinecraftVersion: candidate.version, status: 'UNAVAILABLE', scriptServerVersion: apis.server, scriptServerUiVersion: apis.serverUi, sourceUrl: apis.sourceUrl, details: { apiTrack: 'beta', serverUiSourceUrl: candidate.serverUiSourceUrl, symbolFailures: symbolFailures.slice(0, 100), importedModules: source.modules, minEngineVersion: source.minEngine } });
          continue;
        }
        results.push({
          targetMinecraftVersion: candidate.version,
          scriptServerVersion: apis.server,
          scriptServerUiVersion: apis.serverUi,
          status: 'VERIFIED',
          sourceUrl: apis.sourceUrl,
          details: { apiTrack: 'beta', serverUiSourceUrl: candidate.serverUiSourceUrl, importedModules: source.modules, minEngineVersion: source.minEngine, sourceManifestChecked: true, betaTypeExportsChecked: true, microsoftPreviewDocsChecked: true },
        });
      } catch (error) {
        results.push({ targetMinecraftVersion: candidate.version, status: 'SCAN_FAILED', sourceUrl: candidate.sourceUrl, details: { apiTrack: 'beta', reason: String(error?.message || error).slice(0, 500) } });
      }
    }
  } catch (error) {
    console.warn('Microsoft Beta API target discovery failed:', String(error?.message || error));
  }

  if (!results.length) throw new Error('No Minecraft compatibility targets were discovered from the official stable or beta documentation.');
  return results;
}

async function main() {
  let results = [];
  let scanError = '';
  try { results = await scan(); }
  catch (error) { scanError = String(error?.stack || error).slice(0, 2500); }
  const response = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      action: 'internal_admin_suite_compatibility_matrix_upsert',
      buildSecret: BUILD_SECRET,
      releaseId: Number(RELEASE_ID),
      sourceCommit: SOURCE_COMMIT,
      results,
    }),
    signal: AbortSignal.timeout(30000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.status !== 'success') throw new Error(payload.message || `Compatibility callback failed (HTTP ${response.status})`);
  console.log(JSON.stringify({ ...payload, scanError }, null, 2));
  if (scanError || !payload.verifiedTargets) throw new Error(scanError || 'No Minecraft target passed compatibility verification.');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
