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

async function discoverOfficialFeedbackChangelogs() {
  const results = new Map();
  // Minecraft Feedback may rate-limit GitHub-hosted runners (HTTP 403).
  // Treat it as an optional discovery source; MicrosoftDocs remains authoritative fallback.
  for (let page = 1; page <= 3; page++) {
    const url = 'https://feedback.minecraft.net/hc/en-us/sections/360001186971?page=' + page;
    let html;
    try {
      html = await getText(url, 'text/html');
    } catch (error) {
      console.warn('Minecraft Feedback index unavailable; continuing with MicrosoftDocs:', String(error?.message || error));
      break;
    }
    const anchors = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    for (const match of anchors) {
      const href = match[1].replace(/&amp;/g, '&');
      const title = match[2].replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      if (!/Bedrock/i.test(title) || !/Changelog/i.test(title)) continue;
      let version = '';
      const direct = title.match(/\b(1\.\d+\.\d+)\b/);
      const modern = title.match(/\b(2\d)\.(\d{1,3})\b/);
      if (direct) version = direct[1];
      else if (modern) version = '1.' + modern[1].slice(0, 2) + '.' + modern[2];
      if (!version) continue;
      const articleUrl = new URL(href, 'https://feedback.minecraft.net').href;
      if (!articleUrl.startsWith('https://feedback.minecraft.net/hc/en-us/articles/')) continue;
      results.set(version, { version, url: articleUrl });
    }
  }
  return [...results.values()];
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

async function scan() {
  const source = await readSource(await locateBp());
  const listing = await getText(DOCS_API, 'application/vnd.github+json');
  const entries = JSON.parse(listing);
  const microsoftDocs = entries
    .filter(entry => entry.type === 'file' && /^Update\d+\.\d+\.\d+\.md$/i.test(entry.name))
    .map(entry => ({ version: entry.name.match(/^Update(\d+\.\d+\.\d+)\.md$/i)[1], url: entry.download_url }));
  const feedbackDocs = await discoverOfficialFeedbackChangelogs();
  const docsByVersion = new Map(microsoftDocs.map(doc => [doc.version, doc]));
  for (const doc of feedbackDocs) docsByVersion.set(doc.version, doc);
  const docs = [...docsByVersion.values()]
    .sort((a, b) => versionTuple(b.version).reduce((acc, n, i) => acc || n - (versionTuple(a.version)[i] || 0), 0));
  if (!docs.length) throw new Error('No official Minecraft Bedrock update notes were found in MicrosoftDocs or Minecraft Feedback.');
  const results = [];
  for (const doc of docs) {
    try {
      if (!isAtLeast(doc.version, source.minEngine)) {
        results.push({ targetMinecraftVersion: doc.version, status: 'UNAVAILABLE', sourceUrl: doc.url, details: { reason: 'Below manifest min_engine_version', minEngineVersion: source.minEngine } });
        continue;
      }
      const markdown = await getText(doc.url);
      const apis = parseStableApis(markdown);
      if (!apis.server || !apis.serverUi) {
        results.push({ targetMinecraftVersion: doc.version, status: 'SCAN_FAILED', sourceUrl: doc.url, details: { reason: 'Stable server/server-ui versions missing from official release notes.' } });
        continue;
      }
      const symbolFailures = await verifyImportedSymbols(source, apis);
      if (symbolFailures.length) {
        results.push({ targetMinecraftVersion: doc.version, status: 'UNAVAILABLE', scriptServerVersion: apis.server, scriptServerUiVersion: apis.serverUi, sourceUrl: doc.url, details: { symbolFailures: symbolFailures.slice(0, 100), importedModules: source.modules, minEngineVersion: source.minEngine } });
        continue;
      }
      results.push({
        targetMinecraftVersion: doc.version,
        scriptServerVersion: apis.server,
        scriptServerUiVersion: apis.serverUi,
        status: 'VERIFIED',
        sourceUrl: doc.url,
        details: { importedModules: source.modules, minEngineVersion: source.minEngine, sourceManifestChecked: true, stableTypeExportsChecked: true },
      });
    } catch (error) {
      results.push({ targetMinecraftVersion: doc.version, status: 'SCAN_FAILED', sourceUrl: doc.url, details: { reason: String(error?.message || error).slice(0, 500) } });
    }
  }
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
