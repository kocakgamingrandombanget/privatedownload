"use strict";

const path = require("node:path");

function resolveJsTarget(fromFile, specifier, files) {
  const candidate = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  if (files.has(candidate)) return candidate;
  if (!path.posix.extname(candidate)) {
    for (const extension of [".js", ".mjs", ".cjs"]) {
      if (files.has(candidate + extension)) return candidate + extension;
    }
  }
  return candidate;
}

function relativeImports(source) {
  const results = [];
  const patterns = [
    /(?:\bfrom\s*|\bimport\s*\(\s*)["'](\.{1,2}\/[^"']+)["']/g,
    /\bimport\s+["'](\.{1,2}\/[^"']+)["']/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) results.push(match[1]);
  }
  return results;
}

function pruneServerAdminFilesForRealms(inputFiles, options = {}) {
  const entry = path.posix.normalize(options.entry || "scripts/.core.js");
  const files = new Map(
    Object.entries(inputFiles || {})
      .filter(([name, source]) => /\.(?:mjs|cjs|js|ts)$/i.test(name) && typeof source === "string")
      .map(([name, source]) => [path.posix.normalize(name), source])
  );
  const removed = new Set();
  const isServerAdminImport = source =>
    /(?:\bfrom\s*|\bimport\s*\(\s*)["']@minecraft\/server-admin["']/.test(source);

  for (const [name, source] of files) {
    if (isServerAdminImport(source)) removed.add(name);
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const [name, source] of files) {
      if (removed.has(name) || name === entry) continue;
      const dependencies = relativeImports(source)
        .map(specifier => resolveJsTarget(name, specifier, files));
      if (dependencies.some(target => removed.has(target))) {
        removed.add(name);
        changed = true;
      }
    }
  }

  if (removed.has(entry)) {
    throw new Error("Realms build cannot safely prune @minecraft/server-admin because the BP entry point depends on it directly.");
  }

  const output = Object.create(null);
  for (const [name, original] of files) {
    if (removed.has(name)) continue;
    let source = original;

    // The Admin Suite loader uses literal module-path arrays. Remove only entries
    // pointing at pruned BDS-only modules; every unrelated module remains loaded.
    source = source.replace(
      /((?:const|let|var)\s+[\w$]+\s*=\s*\[)([\s\S]*?)(\]\s*;?)/g,
      (whole, prefix, body, suffix) => {
        let nextBody = body.replace(/(["'])(\.{1,2}\/[^"']+\.(?:mjs|cjs|js|ts))\1/g, (literal, quote, specifier) => {
          const target = resolveJsTarget(name, specifier, files);
          return removed.has(target) ? "" : literal;
        });
        nextBody = nextBody
          .replace(/,\s*,/g, ",")
          .replace(/^\s*,\s*/, "")
          .replace(/,\s*$/, "");
        return prefix + nextBody + suffix;
      }
    );

    if (isServerAdminImport(source)) {
      throw new Error("Realms pruning left an @minecraft/server-admin import in " + name + ".");
    }
    for (const specifier of relativeImports(source)) {
      const target = resolveJsTarget(name, specifier, files);
      if (removed.has(target)) {
        throw new Error("Realms pruning left " + name + " importing removed BDS-only module " + target + ".");
      }
    }
    output[name] = source;
  }

  return {
    files: output,
    removedFiles: [...removed].sort(),
    removedCount: removed.size,
    serverAdminDependencyRemoved: true,
  };
}

function serverAdminPackageTarget(version) {
  const match = String(version || "").trim().match(/-beta\\.\\d+\\.(\\d+\\.\\d+\\.\\d+)-(?:stable|preview)\\.\\d+$/i);
  return match ? match[1] : null;
}

module.exports = { pruneServerAdminFilesForRealms, serverAdminPackageTarget };
