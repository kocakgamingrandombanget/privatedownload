"use strict";
const assert = require("node:assert/strict");
const { strToU8, strFromU8 } = require("fflate");
const { prepareEditableData } = require("./protection/editable.cjs");
const { minifyStaticEsm } = require("./protection/static-esm.cjs");
const { pruneServerAdminFilesForRealms, serverAdminPackageTarget } = require("./protection/platform-source.cjs");

(async () => {
  const files = {
    "scripts/.core.js": strToU8("const modulesToLoad = [\"./modules/admin/main.js\", \"./modules/plugin2/plugin.js\"]; (async () => { for (const modulePath of modulesToLoad) await import(modulePath); })();"),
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
  assert.equal(files["scripts/modules/npc/cosmeticDatabase.js"]?.length || 0, 0);
  assert.equal(files["scripts/modules/npc/questDatabase.js"]?.length || 0, 0);

  const core = strFromU8(files["scripts/.core.js"]);
  const npc = strFromU8(files["scripts/modules/npc/npcSystem.js"]);
  const shop = strFromU8(files["scripts/modules/shop/shopData.js"]);
  const cosmeticNpc = strFromU8(files["scripts/modules/npc/cosmeticNpc.js"]);
  const questNpc = strFromU8(files["scripts/modules/npc/questNpc.js"]);

  assert.ok(core.includes("import(\"./modules/admin/main.js\")"));
  assert.ok(!core.includes("./modules/plugin2/plugin.js"), "The deliberately removed plugin2 module must not be included in the personal build.");
  assert.ok(npc.includes("import(\"./commandNpc.js\")"));
  assert.ok(shop.includes("../../editable/shopDefaults.js"));
  assert.ok(cosmeticNpc.includes("../../editable/cosmeticDatabase.js"));
  assert.ok(questNpc.includes("../../editable/questDatabase.js"));

  for (const [name, bytes] of Object.entries(files)) {
    if (!/\.m?js$/i.test(name)) continue;
    const source = strFromU8(bytes);
    assert.ok(!/\beval\s*\(|\bnew\s+Function\s*\(/.test(source), name + " contains a forbidden eval/Function call.");
  }
  const platformSource = {
    "scripts/.core.js": 'const modulesToLoad = ["./modules/admin/serverAdmin.js", "./modules/admin/adminWrapper.js", "./modules/admin/normalAdmin.js"]; (async () => { for (const modulePath of modulesToLoad) await import(modulePath); })();',
    "scripts/modules/admin/serverAdmin.js": 'import { ServerAdmin } from "@minecraft/server-admin"; export function runServerAdmin() { return ServerAdmin; }',
    "scripts/modules/admin/adminWrapper.js": 'import { runServerAdmin } from "./serverAdmin.js"; export const adminWrapper = runServerAdmin;',
    "scripts/modules/admin/normalAdmin.js": 'export const normalAdmin = true;'
  };
  const originalBdsSource = { ...platformSource };
  const realmsSource = pruneServerAdminFilesForRealms(platformSource, { entry: "scripts/.core.js" });
  assert.equal(realmsSource.removedCount, 2);
  assert.ok(!realmsSource.files["scripts/modules/admin/serverAdmin.js"]);
  assert.ok(!realmsSource.files["scripts/modules/admin/adminWrapper.js"]);
  assert.ok(realmsSource.files["scripts/modules/admin/normalAdmin.js"]);
  assert.ok(realmsSource.files["scripts/.core.js"].includes("./modules/admin/normalAdmin.js"));
  assert.ok(!realmsSource.files["scripts/.core.js"].includes("serverAdmin.js"));
  assert.ok(!realmsSource.files["scripts/.core.js"].includes("adminWrapper.js"));
  assert.ok(originalBdsSource["scripts/modules/admin/serverAdmin.js"].includes("@minecraft/server-admin"));
  assert.ok(originalBdsSource["scripts/.core.js"].includes("./modules/admin/serverAdmin.js"));

  assert.equal(serverAdminPackageTarget("1.0.0-beta.1.26.71-stable"), "1.26.71");
  assert.equal(serverAdminPackageTarget("1.0.0-beta.1.26.70-preview.23"), "1.26.70");
  assert.equal(serverAdminPackageTarget("1.0.0"), null);
  console.log("Static ESM fixture passed: no-eval output, editable data modules, BDS preservation, Realms server-admin pruning, and server-admin target parsing.");

})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
