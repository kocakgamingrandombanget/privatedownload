"use strict";
const assert = require("node:assert/strict");
const { strToU8, strFromU8 } = require("fflate");
const { prepareEditableData } = require("./protection/editable.cjs");
const { minifyStaticEsm } = require("./protection/static-esm.cjs");

(async () => {
  const files = {
    "scripts/.core.js": strToU8("const modulesToLoad = [\"./modules/admin/main.js\"]; (async () => { for (const modulePath of modulesToLoad) await import(modulePath); })();"),
    "scripts/modules/admin/main.js": strToU8("export const mainReady = true;"),
    "scripts/modules/npc/npcSystem.js": strToU8("const npcTypeModules = [\"./commandNpc.js\"]; (async () => { for (const modulePath of npcTypeModules) await import(modulePath); })();"),
    "scripts/modules/npc/commandNpc.js": strToU8("export const npcReady = true;"),
    "scripts/modules/npc/cosmeticNpc.js": strToU8("import { defaultCosmetics } from \"./cosmeticDatabase.js\"; export const cosmetics = defaultCosmetics;"),
    "scripts/modules/npc/questNpc.js": strToU8("import { questDatabase } from \"./questDatabase.js\"; export const quests = questDatabase;"),
    "scripts/modules/npc/cosmeticDatabase.js": strToU8("export const defaultCosmetics = [];"),
    "scripts/modules/npc/questDatabase.js": strToU8("export const questDatabase = [];"),
    "scripts/modules/shop/shopData.js": strToU8("import { world } from \"@minecraft/server\"; export const ShopConfig = { autoRestock: false }; const DEFAULT_DB = { categories: [] }; export const ShopDB = { ...DEFAULT_DB };")
  };

  const editable = prepareEditableData(files, "scripts/.core.js");
  const result = await minifyStaticEsm(files, editable.editablePaths);

  assert.equal(result.securityMode, "static-esm-minified-no-eval");
  assert.equal(result.dynamicModules, 2);
  assert.equal(result.editableFiles, 3);
  assert.equal(result.editableImportRewrites, 2);
  assert.ok(files["scripts/editable/shopDefaults.js"]);
  assert.ok(files["scripts/editable/cosmeticDatabase.js"]);
  assert.ok(files["scripts/editable/questDatabase.js"]);
  assert.equal(files["scripts/modules/npc/cosmeticDatabase.js"], undefined);
  assert.equal(files["scripts/modules/npc/questDatabase.js"], undefined);

  const core = strFromU8(files["scripts/.core.js"]);
  const npc = strFromU8(files["scripts/modules/npc/npcSystem.js"]);
  const shop = strFromU8(files["scripts/modules/shop/shopData.js"]);
  const cosmeticNpc = strFromU8(files["scripts/modules/npc/cosmeticNpc.js"]);
  const questNpc = strFromU8(files["scripts/modules/npc/questNpc.js"]);

  assert.ok(core.includes("import(\"./modules/admin/main.js\")"));
  assert.ok(npc.includes("import(\"./commandNpc.js\")"));
  assert.ok(shop.includes("../../editable/shopDefaults.js"));
  assert.ok(cosmeticNpc.includes("../../editable/cosmeticDatabase.js"));
  assert.ok(questNpc.includes("../../editable/questDatabase.js"));

  for (const [name, bytes] of Object.entries(files)) {
    if (!/\.m?js$/i.test(name)) continue;
    const source = strFromU8(bytes);
    assert.ok(!/\beval\s*\(|\bnew\s+Function\s*\(/.test(source), name + " contains a forbidden eval/Function call.");
  }
  console.log("Static ESM fixture passed: dynamic module maps, editable data imports, and no-eval output.");
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
