"use strict";
const assert = require("node:assert/strict");
const { strToU8, strFromU8 } = require("fflate");
const { binaryBuild, encode, decode } = require("./protection/binary.cjs");
const { pruneServerAdminFilesForRealms, serverAdminPackageTarget } = require("./protection/platform-source.cjs");

(async () => {
  const files = {
    "manifest.json": strToU8(JSON.stringify({ dependencies: [
      { module_name: "@minecraft/server", version: "2.0.0" },
      { module_name: "@minecraft/server-ui", version: "2.0.0" },
      { module_name: "@minecraft/server-admin", version: "1.0.0-beta.1.26.71-stable" }
    ] })),
    "scripts/.core.js": strToU8('const modulesToLoad = ["./modules/admin/main.js", "./modules/admin/serverAdmin.js"]; (async () => { for (const modulePath of modulesToLoad) await import(modulePath); })();'),
    "scripts/modules/admin/main.js": strToU8('import { world } from "@minecraft/server"; export const mainReady = !!world;'),
    "scripts/modules/admin/serverAdmin.js": strToU8('import { ServerAdmin } from "@minecraft/server-admin"; export const adminReady = !!ServerAdmin;'),
    "scripts/modules/npc/npcSystem.js": strToU8('const npcTypeModules = ["./commandNpc.js"]; (async () => { for (const modulePath of npcTypeModules) await import(modulePath); })();'),
    "scripts/modules/npc/commandNpc.js": strToU8("export const npcReady = true;"),
    "scripts/modules/npc/cosmeticNpc.js": strToU8('import { defaultCosmetics } from "./cosmeticDatabase.js"; export const cosmetics = defaultCosmetics;'),
    "scripts/modules/npc/questNpc.js": strToU8('import { questDatabase } from "./questDatabase.js"; export const quests = questDatabase;'),
    "scripts/modules/npc/cosmeticDatabase.js": strToU8("export const defaultCosmetics = [];"),
    "scripts/modules/npc/questDatabase.js": strToU8("export const questDatabase = [];"),
    "scripts/modules/shop/shopData.js": strToU8('import { world } from "@minecraft/server"; export const ShopConfig = { autoRestock: false }; const DEFAULT_DB = { categories: [] }; export const ShopDB = { ...DEFAULT_DB };')
  };
  const originalSource = strFromU8(files["scripts/modules/admin/main.js"]);
  const result = await binaryBuild(files, "scripts/.core.js", undefined, JSON.parse(strFromU8(files["manifest.json"])).dependencies);
  assert.equal(result.securityMode, "binary-obfuscated-encoded-chunked");
  assert.ok(result.payloadParts >= 1);
  assert.ok(result.sourceRemoved >= 4);
  assert.ok(result.encodedBytes > result.sourceBytes);
  const loader = strFromU8(files["scripts/.core.js"]);
  assert.ok(loader.includes("eval(__heraParts.join(''))"));
  assert.ok(loader.includes("@minecraft/server-admin"));
  assert.ok(!files["scripts/modules/admin/main.js"]);
  assert.ok(!files["scripts/modules/admin/serverAdmin.js"]);
  assert.ok(Object.keys(files).some(name => name.startsWith("scripts/") && name.endsWith(".js") && /^(scripts\/(system|config|resources|services|internal|runtime|modules|extensions|bridge|state|handlers|components|api|common|shared|secure))\//.test(name)));
  assert.ok(files["scripts/editable/shopDefaults.js"]);
  assert.ok(files["scripts/editable/cosmeticDatabase.js"]);
  assert.ok(files["scripts/editable/questDatabase.js"]);
  assert.equal(decode(encode("HERA protected payload ✓", 173), 173), "HERA protected payload ✓");
  assert.ok(!Object.values(files).some(bytes => strFromU8(bytes).includes(originalSource)));

  const platformSource = {
    "scripts/.core.js": 'const modulesToLoad = ["./modules/admin/serverAdmin.js", "./modules/admin/adminWrapper.js", "./modules/admin/normalAdmin.js"]; (async () => { for (const modulePath of modulesToLoad) await import(modulePath); })();',
    "scripts/modules/admin/serverAdmin.js": 'import { ServerAdmin } from "@minecraft/server-admin"; export function runServerAdmin() { return ServerAdmin; }',
    "scripts/modules/admin/adminWrapper.js": 'import { runServerAdmin } from "./serverAdmin.js"; export const adminWrapper = runServerAdmin;',
    "scripts/modules/admin/normalAdmin.js": 'export const normalAdmin = true;'
  };
  const realmsSource = pruneServerAdminFilesForRealms(platformSource, { entry: "scripts/.core.js" });
  assert.equal(realmsSource.removedCount, 2);
  assert.ok(!realmsSource.files["scripts/modules/admin/serverAdmin.js"]);
  assert.ok(!realmsSource.files["scripts/modules/admin/adminWrapper.js"]);
  assert.ok(realmsSource.files["scripts/modules/admin/normalAdmin.js"]);
  assert.ok(realmsSource.files["scripts/.core.js"].includes("./modules/admin/normalAdmin.js"));
  assert.ok(!realmsSource.files["scripts/.core.js"].includes("serverAdmin.js"));
  assert.equal(serverAdminPackageTarget("1.0.0-beta.1.26.71-stable"), "1.26.71");
  assert.equal(serverAdminPackageTarget("1.0.0-beta.1.26.70-preview.23"), "1.26.70");
  assert.equal(serverAdminPackageTarget("1.0.0"), null);
  console.log("Binary protection fixture passed: encoded/chunked payload, randomized paths, source removal, editable data, BDS native dependency wiring, and Realms pruning.");
})().catch(error => { console.error(error); process.exitCode = 1; });
