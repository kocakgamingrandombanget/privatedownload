"use strict";
const path = require("node:path");
const esbuild = require("esbuild");
const { strToU8, strFromU8 } = require("fflate");

function makeStaticModuleImports(files, entry, arrayName, loaderName) {
  const original = strFromU8(files[entry]);
  const declaration = new RegExp('(const\\s+' + arrayName + '\\s*=\\s*\\[[\\s\\S]*?\\]\\s*;)');
  const match = original.match(declaration);
  if (!match) throw new Error('Dynamic module list ' + arrayName + ' was not found in ' + entry + '.');
  const modules = [...match[1].matchAll(/["'](\.\/[^"']+\.js)["']/g)].map(item => item[1]);
  if (!modules.length || new Set(modules).size !== modules.length) {
    throw new Error('Dynamic module list ' + arrayName + ' is empty or contains duplicate paths.');
  }
  // The entire plugin2 feature folder is intentionally excluded from Admin Suite.
  // Ignore every plugin2 loader entry, whether its file exists or not; do not
  // restore, bundle, or require any plugin2 module in member builds.
  const availableModules = [];
  for (const specifier of modules) {
    const normalizedSpecifier = path.posix.normalize(specifier).replace(/^\.\//, '');
    if (normalizedSpecifier === 'modules/plugin2' || normalizedSpecifier.startsWith('modules/plugin2/')) continue;
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(entry), specifier));
    if (!files[target]) {
      throw new Error('Dynamic module ' + specifier + ' from ' + entry + ' is missing (' + target + ').');
    }
    availableModules.push(specifier);
  }
  if (!availableModules.length) throw new Error('No available dynamic modules remain in ' + entry + '.');
  const entries = availableModules.map(specifier =>
    JSON.stringify(specifier) + ': () => import(' + JSON.stringify(specifier) + ')'
  );
  const dispatch = '\nconst ' + loaderName + ' = Object.freeze({' + entries.join(',') + '});';
  const rewrittenDeclaration = 'const ' + arrayName + ' = [' + availableModules.map(JSON.stringify).join(',') + '];';
  let rewritten = original.replace(match[1], rewrittenDeclaration + dispatch);
  const dynamicCall = /\bimport\s*\(\s*modulePath\s*\)/g;
  const callCount = [...rewritten.matchAll(dynamicCall)].length;
  if (callCount !== 1) throw new Error('Expected one import(modulePath) call in ' + entry + ', found ' + callCount + '.');
  rewritten = rewritten.replace(dynamicCall,
    '(' + loaderName + '[modulePath] ? ' + loaderName + '[modulePath]() : Promise.reject(new Error("Unregistered module path: " + modulePath)))'
  );
  files[entry] = strToU8(rewritten);
  return availableModules.length;
}

function connectEditableDataModules(files, editablePaths) {
  const mappings = new Map([
    ['scripts/modules/npc/cosmeticDatabase.js', 'scripts/editable/cosmeticDatabase.js'],
    ['scripts/modules/npc/questDatabase.js', 'scripts/editable/questDatabase.js'],
  ]);
  const editableSet = new Set(editablePaths);
  let rewrites = 0;
  for (const [fileName, bytes] of Object.entries(files)) {
    if (!/\.m?js$/i.test(fileName)) continue;
    let source = strFromU8(bytes);
    let changed = false;
    if (fileName === 'scripts/modules/shop/shopData.js' && source.includes("'@hera/editable-shop'")) {
      const relative = path.posix.relative(path.posix.dirname(fileName), 'scripts/editable/shopDefaults.js');
      source = source.replaceAll("'@hera/editable-shop'", "'" + (relative.startsWith('.') ? relative : './' + relative) + "'");
      changed = true;
    }
    source = source.replace(/((?:from\s*|import\s*)["'])(\.{1,2}\/[^"']+)(["'])/g, (whole, prefix, specifier, suffix) => {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(fileName), specifier));
      const editableTarget = mappings.get(target);
      if (!editableTarget) return whole;
      let relative = path.posix.relative(path.posix.dirname(fileName), editableTarget);
      if (!relative.startsWith('.')) relative = './' + relative;
      changed = true;
      rewrites += 1;
      return prefix + relative + suffix;
    });
    if (changed) files[fileName] = strToU8(source);
  }
  for (const sourcePath of mappings.keys()) delete files[sourcePath];
  for (const fileName of editableSet) {
    if (fileName.endsWith('.js') && !files[fileName]) throw new Error('Editable source module was not generated: ' + fileName);
  }
  return rewrites;
}

async function minifyStaticEsm(files, editablePaths) {
  const editableSet = new Set(editablePaths);
  const candidates = Object.keys(files).filter(name => /\.m?js$/i.test(name));
  let minified = 0;
  let dynamicModules = 0;
  dynamicModules += makeStaticModuleImports(files, 'scripts/.core.js', 'modulesToLoad', '__heraCoreModuleLoaders');
  dynamicModules += makeStaticModuleImports(files, 'scripts/modules/npc/npcSystem.js', 'npcTypeModules', '__heraNpcModuleLoaders');
  const editableRewrites = connectEditableDataModules(files, editablePaths);
  for (const name of candidates) {
    if (editableSet.has(name)) continue;
    const source = strFromU8(files[name]);
    if (/\bimport\s*\(\s*(?!["'])/.test(source)) {
      throw new Error('Unmapped variable-based dynamic import remains in ' + name + '.');
    }
    const result = await esbuild.transform(source, {
      loader: 'js', format: 'esm', target: 'es2020', minify: true,
      legalComments: 'none', charset: 'utf8',
    });
    if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(result.code)) {
      throw new Error('Static no-eval build rejected executable eval/Function usage in ' + name + '.');
    }
    files[name] = strToU8(result.code);
    minified += 1;
  }
  for (const name of Object.keys(files).filter(file => /\.m?js$/i.test(file))) {
    const code = strFromU8(files[name]);
    if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(code)) {
      throw new Error('The final package still contains eval/Function in ' + name + '.');
    }
  }
  return {
    securityMode: 'static-esm-minified-no-eval',
    minifiedFiles: minified,
    editableFiles: editableSet.size,
    dynamicModules,
    editableImportRewrites: editableRewrites,
  };
}
module.exports = { minifyStaticEsm };
