"use strict";
const path=require('node:path');
const parser=require('@babel/parser');
const generate=require('@babel/generator').default;
const {strFromU8,strToU8}=require('fflate');

function prepareEditableData(files,entry){
  const scriptsRoot=path.posix.dirname(entry);
  const shopPath=path.posix.join(scriptsRoot,'modules/shop/shopData.js');
  const shop=files[shopPath];
  if(!shop)throw Error('shopData.js tidak ditemukan; build Hybrid dihentikan agar data tidak hilang.');
  const ast=parser.parse(strFromU8(shop),{sourceType:'module'});
  let shopConfig=null,defaultDB=null;
  for(const statement of ast.program.body){
    const declaration=statement.type==='ExportNamedDeclaration'?statement.declaration:statement;
    if(declaration?.type!=='VariableDeclaration')continue;
    for(const item of declaration.declarations){
      if(item.id?.name==='ShopConfig')shopConfig=item.init;
      if(item.id?.name==='DEFAULT_DB')defaultDB=item.init;
    }
  }
  if(shopConfig?.type!=='ObjectExpression'||defaultDB?.type!=='ObjectExpression'){
    throw Error('Struktur default Shop berubah; ekstraksi dibatalkan demi keamanan data.');
  }
  const configCode=generate(shopConfig,{comments:true}).code;
  const dbCode=generate(defaultDB,{comments:true}).code;
  const shopDataPath=path.posix.join(scriptsRoot,'editable/shopDefaults.js');
  files[shopDataPath]=strToU8(`// EDIT DATA DEFAULT SHOP DI SINI. Tidak berisi logika lisensi.\n`+
    `// Perubahan hanya menjadi default baru ketika data dunia belum ada atau direstorasi.\n`+
    `export const ShopSettings=${configCode};\nexport const ShopDefaults=${dbCode};\n`);
  for(const statement of ast.program.body){
    const declaration=statement.type==='ExportNamedDeclaration'?statement.declaration:statement;
    if(declaration?.type!=='VariableDeclaration')continue;
    for(const item of declaration.declarations){
      if(item.id?.name==='ShopConfig')item.init=parser.parseExpression('ShopSettings');
      if(item.id?.name==='DEFAULT_DB')item.init=parser.parseExpression('ShopDefaults');
    }
  }
  const modified=`import {ShopSettings,ShopDefaults} from '@hera/editable-shop';\n`+generate(ast,{comments:true}).code;
  files[shopPath]=strToU8(modified);

  const npcData=[
    ['modules/npc/cosmeticDatabase.js','editable/cosmeticDatabase.js'],
    ['modules/npc/questDatabase.js','editable/questDatabase.js']
  ];
  for(const [source,dest] of npcData){
    const origin=path.posix.join(scriptsRoot,source);
    if(!files[origin])throw Error('Data default NPC hilang: '+source);
    const destination=path.posix.join(scriptsRoot,dest);
    files[destination]=files[origin];
  }
  files[path.posix.join(scriptsRoot,'editable/README.md')]=strToU8(
    'HERACLAUS - PANDUAN EDIT DATA DEFAULT / DEFAULT DATA EDITING GUIDE\n'+
    '=============================================================\n\n'+
    '[BAHASA INDONESIA]\n\n'+
    'File yang boleh diedit:\n'+
    '- shopDefaults.js: kategori, item, harga (basePrice), stok awal (currentStock), stok maksimum (maxStock), serta pengaturan Shop.\n'+
    '- cosmeticDatabase.js: daftar kosmetik, nama, efek, harga, dan ikon bawaan.\n'+
    '- questDatabase.js: quest bawaan, target, jumlah, dan hadiah.\n\n'+
    'Aturan edit:\n'+
    '1. Cadangkan file sebelum mengubah data.\n'+
    '2. Ubah NILAI DATA saja. Jangan ganti nama export, nama field, tanda kurung, koma, atau struktur JavaScript.\n'+
    '3. Contoh Shop: basePrice: 150 menjadi basePrice: 200 untuk mengubah harga default.\n'+
    '4. Jangan menambahkan kode perintah, fungsi, atau skrip pihak ketiga ke file data.\n'+
    '5. Uji perubahan pada salinan world sebelum digunakan di server utama.\n\n'+
    'PENTING: data world yang sudah tersimpan tidak otomatis tertimpa oleh perubahan file default.\n'+
    'Untuk Shop, default baru dipakai saat belum ada data tersimpan atau saat fitur restore default digunakan.\n'+
    'Lisensi HERA2 dan hak akses dikendalikan oleh kode addon, bukan oleh file data ini.\n\n'+
    '-------------------------------------------------------------\n\n'+
    '[ENGLISH]\n\n'+
    'Editable files:\n'+
    '- shopDefaults.js: categories, items, prices (basePrice), starting stock (currentStock), maximum stock (maxStock), and Shop settings.\n'+
    '- cosmeticDatabase.js: default cosmetics, names, effects, prices, and icons.\n'+
    '- questDatabase.js: default quests, objectives, quantities, and rewards.\n\n'+
    'Editing rules:\n'+
    '1. Back up the files before making changes.\n'+
    '2. Change DATA VALUES only. Keep export names, field names, brackets, commas, and JavaScript structure intact.\n'+
    '3. Shop example: change basePrice: 150 to basePrice: 200 to adjust the default price.\n'+
    '4. Do not insert commands, functions, or third-party scripts into these data files.\n'+
    '5. Test changes in a copy of your world before using them on a live server.\n\n'+
    'IMPORTANT: previously saved world data is not automatically overwritten by edited defaults.\n'+
    'For Shop, updated defaults apply when no saved data exists or when Restore Defaults is used.\n'+
    'HERA2 licensing and access permissions are controlled by addon code, not by these data files.\n'
  );
  return {
    editablePaths:[shopDataPath,...npcData.map(([,dest])=>path.posix.join(scriptsRoot,dest))],
    moduleNames:['@hera/editable-shop','@hera/editable-cosmetic','@hera/editable-quest']
  };
}
module.exports={prepareEditableData};
