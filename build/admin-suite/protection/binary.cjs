"use strict";
const path=require('node:path');
const crypto=require('node:crypto');
const esbuild=require('esbuild');
const parser=require('@babel/parser');
const traverse=require('@babel/traverse').default;
const generator=require('@babel/generator').default;
const t=require('@babel/types');
const {strFromU8,strToU8}=require('fflate');
const {prepareEditableData}=require('./editable.cjs');

const BASE=0xE000;
const VROOT=path.resolve(process.cwd(),'__hera_virtual_zip_root__');
function rewriteDynamicImports(source,files,entry,arrayName){
  const list=source.match(new RegExp('const\\s+'+arrayName+'\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*;'));
  if(!list)throw Error('Daftar '+arrayName+' tidak ditemukan: '+entry);
  const modules=[...list[1].matchAll(/["'](\.\/[^"']+\.js)["']/g)].map(m=>m[1]);
  if(!modules.length)throw Error('Daftar modul dinamis tidak terbaca.');
  if(!source.includes('import(modulePath)'))throw Error('Pola import(modulePath) berubah: '+entry);
  const existing=modules.map(specifier=>({
    specifier,
    resolved:path.posix.normalize(path.posix.join(path.posix.dirname(entry),specifier))
  })).filter(item=>Boolean(files[item.resolved]));
  const missing=modules.filter(specifier=>!existing.some(item=>item.specifier===specifier));
  // Each literal import is guarded below using its normalized source path.
  const mapping='Promise.resolve(({' + existing.map(item=>JSON.stringify(item.specifier)+':()=>import('+JSON.stringify(item.specifier)+')').join(',')+'}[modulePath]?.()))';
  return {
    source:source.replace('import(modulePath)',mapping),
    dynamicCount:existing.length,
    dynamicModules:existing.map(item=>item.resolved),
    missing
  };
}
function isModuleImportChain(node){
  if(node?.type!=='CallExpression')return false;
  const callee=node.callee;
  if(callee.type!=='MemberExpression'||callee.computed)return false;
  if(callee.object.type==='Identifier'&&callee.object.name==='require'&&callee.property.name==='importModule')return true;
  return ['then','catch','finally'].includes(callee.property.name)&&isModuleImportChain(callee.object);
}
function guardDynamicImports(source,entry,files){
  const ast=parser.parse(source,{sourceType:'unambiguous',createImportExpressions:true});
  function rewriteImport(p,specifier){
    if(!specifier.startsWith('.'))return;
    const candidate=path.posix.normalize(path.posix.join(path.posix.dirname(entry),specifier));
    const resolved=files[candidate]?candidate:files[candidate+'.js']?candidate+'.js':candidate;
    const args=[t.stringLiteral(resolved)];
    if(files[resolved])args.push(t.arrowFunctionExpression([],p.node));
    p.replaceWith(t.callExpression(t.memberExpression(t.identifier('require'),t.identifier('importModule')),args));
    p.skip();
  }
  traverse(ast,{
    ImportExpression(p){
      const specifier=p.node.source;
      if(specifier.type==='StringLiteral')rewriteImport(p,specifier.value);
    },
    CallExpression:{
      enter(p){
        // Babel 7 may represent import("./file.js") as CallExpression(Import).
        if(p.node.callee.type==='Import'&&p.node.arguments[0]?.type==='StringLiteral'){
          rewriteImport(p,p.node.arguments[0].value);
        }
      },
      exit(p){
        const callee=p.node.callee;
        if(callee.type!=='MemberExpression'||callee.computed||callee.property.name!=='then'||!isModuleImportChain(callee.object))return;
        const callback=p.node.arguments[0];
        if(!callback||callback.type==='SpreadElement')return;
        p.node.arguments[0]=t.callExpression(t.memberExpression(t.identifier('require'),t.identifier('onModuleLoaded')),[callback]);
      }
    }
  });
  return generator(ast,{comments:false}).code;
}
function nativeDependencies(inputs){
  const result=Object.create(null);
  for(const name of Object.keys(inputs)){
    const visited=new Set(),dependencies=new Set();
    function visit(current){
      if(visited.has(current))return;
      visited.add(current);
      for(const item of inputs[current]?.imports||[]){
        if(item.kind==='dynamic-import')continue;
        if(item.external){
          if(item.path.startsWith('@minecraft/'))dependencies.add(item.path);
        }else visit(item.path);
      }
    }
    visit(name);
    if(dependencies.size)result[name.replace(/^hera-zip:/,'')]=[...dependencies].sort();
  }
  return result;
}
function encode(source,key){
  let encoded='';
  for(let i=0;i<source.length;i++){
    const value=source.charCodeAt(i)^key;
    encoded+=String.fromCharCode(BASE+(value>>8),BASE+(value&255));
  }
  return encoded;
}
function decode(payload,key){
  let source='';
  for(let i=0;i<payload.length;i+=2){
    const value=((payload.charCodeAt(i)-BASE)<<8)|(payload.charCodeAt(i+1)-BASE);
    source+=String.fromCharCode(value^key);
  }
  return source;
}
const FOLDERS=['system','config','resources','services','internal','runtime','modules','extensions','bridge','state','handlers','components','api','common','shared','secure'];
const SUBFOLDERS=['lifecycle','cache','storage','resolver','events','defaults','engine','sessions','metadata','bootstrap','provider','registry','binding','network','dispatch'];
const STEMS=['bootstrap','validator','index','config','defaults','registry','container','state','runtime','cache','provider','controller','adapter','resolver','pipeline','handler','bridge','dispatch','component','context','session','lifecycle','policy','metadata','events','kernel','store','manifest','service','hooks','module'];
const SUFFIXES=['','.runtime','.cache','.internal','.service','.config','.registry'];
function pick(items){return items[crypto.randomInt(items.length)];}
function adaptivePaths(count,files,root){
  const names=new Set(),attemptLimit=count*100;
  for(let tries=0;names.size<count&&tries<attemptLimit;tries++){
    const directories=[pick(FOLDERS)];
    if(crypto.randomInt(100)<65)directories.push(pick(SUBFOLDERS));
    if(crypto.randomInt(100)<20)directories.push(pick(SUBFOLDERS));
    const filename=pick(STEMS)+pick(SUFFIXES)+'.js';
    const name=path.posix.join(...directories,filename);
    if(!files[path.posix.join(root,name)])names.add(name);
  }
  if(names.size<count)throw Error('Tidak dapat membuat nama payload unik.');
  return [...names];
}
function adaptiveCount(sourceBytes){
  // About 1.9 MB source -> 18-27 files; caps avoid excessive import overhead.
  const base=Math.round(sourceBytes/105000);
  return Math.max(8,Math.min(36,base+crypto.randomInt(-3,7)));
}
function splitGroups(chunks,count){
  const result=[],weights=Array.from({length:count},()=>0.6+crypto.randomInt(180)/100);
  const sum=weights.reduce((a,b)=>a+b,0);
  let cumulative=0,start=0;
  for(let i=0;i<count;i++){
    cumulative+=weights[i];
    const end=i===count-1?chunks.length:Math.max(start+1,Math.min(chunks.length-(count-i-1),Math.floor(chunks.length*cumulative/sum)));
    result.push(chunks.slice(start,end));start=end;
  }
  return result;
}
function checksum(chunks){
  let sum=0;
  for(const chunk of chunks)for(let i=0;i<chunk.length;i++)sum=(sum+chunk.charCodeAt(i))>>>0;
  return sum;
}

async function binaryBuild(files,entry,preprocess,manifestDependencies=[]){
  const editable=prepareEditableData(files,entry);
  const original=files[entry];
  const coreRewrite=rewriteDynamicImports(strFromU8(original),files,entry,'modulesToLoad');
  const {source:rewritten,dynamicCount}=coreRewrite;
  const expectedDynamicModules=new Set(coreRewrite.dynamicModules);
  files[entry]=strToU8(rewritten);
  const missing=[];
  const plugin={name:'heraclaus-zip',setup(build){
    build.onResolve({filter:/.*/},args=>{
      if(args.path.startsWith('@minecraft/'))return {path:args.path,external:true};
      if(args.path==='@hera/editable-shop')return {path:args.path,external:true};
      if(!args.path.startsWith('.')&&args.kind!=='entry-point'){
        missing.push(args.path);return {errors:[{text:'Import eksternal tidak dikenal: '+args.path}]};
      }
      const base=args.kind==='entry-point'?'':path.relative(VROOT,args.resolveDir).replace(/\\/g,'/');
      const candidate=args.kind==='entry-point'?args.path:path.posix.join(base,args.path);
      const resolved=path.posix.normalize(candidate);
      if(resolved.endsWith('/modules/npc/cosmeticDatabase.js'))return {path:'@hera/editable-cosmetic',external:true};
      if(resolved.endsWith('/modules/npc/questDatabase.js'))return {path:'@hera/editable-quest',external:true};
      const found=files[resolved]?resolved:files[resolved+'.js']?resolved+'.js':null;
      if(!found)return {errors:[{text:'Berkas impor tidak ditemukan: '+resolved}]};
      return {path:found,namespace:'hera-zip'};
    });
    build.onLoad({filter:/.*/,namespace:'hera-zip'},args=>{
      let contents=strFromU8(files[args.path]);
      if(args.path.endsWith('/modules/npc/npcSystem.js')){
        const nestedRewrite=rewriteDynamicImports(contents,files,args.path,'npcTypeModules');
        for(const modulePath of nestedRewrite.dynamicModules)expectedDynamicModules.add(modulePath);
        contents=nestedRewrite.source;
      }
      return {contents:guardDynamicImports(contents,args.path,files),loader:'js',resolveDir:path.resolve(VROOT,...path.posix.dirname(args.path).split('/'))};
    });
  }};
  const output=await esbuild.build({entryPoints:[entry],bundle:true,platform:'neutral',format:'iife',target:'es2020',write:false,plugins:[plugin],logLevel:'silent',metafile:true,minify:true});
  if(missing.length)throw Error('Masih ada dependensi eksternal: '+missing.join(', '));
  // Obfuscate the executable program itself before encoding/splitting it.
  // Keeping it inside the IIFE avoids changing Minecraft module imports.
  const buildMarker='HERACLAUS ADMIN SUITE | OWNER: HERACLAUS | BUILD '+crypto.randomBytes(6).toString('hex');
  const transformed=preprocess?preprocess(output.outputFiles[0].text):output.outputFiles[0].text;
  // Inert provenance marker deliberately retained in the decoded program.
  // This is a watermark, NOT an integrity check or an unremovable license lock.
  const source=transformed+'\n;void '+JSON.stringify(buildMarker)+';';
  const key=173;
  const payload=encode(source,key);
  const chunks=[];
  for(let pos=0;pos<payload.length;){
    const size=12288+crypto.randomInt(0,4097)*2;
    chunks.push(payload.slice(pos,pos+size));pos+=size;
  }
  const payloadNames=[],payloadImports=[],payloadAliases=[],payloadChecksums=[];
  let encodedBytes=0;
  const targetFiles=Math.min(chunks.length,adaptiveCount(source.length));
  const candidates=adaptivePaths(targetFiles,files,path.posix.dirname(entry));
  const groups=splitGroups(chunks,targetFiles);
  for(let i=0;i<targetFiles;i++){
    const index=payloadNames.length,filename=candidates[i];
    const name=path.posix.join(path.posix.dirname(entry),filename),alias='__heraPart'+index;
    const segment=groups[i];
    files[name]=strToU8('export default '+JSON.stringify(segment)+';');
    encodedBytes+=files[name].length;
    payloadNames.push(name);payloadAliases.push(alias);
    payloadChecksums.push(checksum(segment));
    payloadImports.push(`import ${alias} from ${JSON.stringify('./'+filename)};`);
  }
  const imports=Object.keys(output.metafile.inputs);
  const bundledInputs=new Set(imports.map(name=>path.posix.normalize(name.replace(/^hera-zip:/,''))));
  const notBundled=[...expectedDynamicModules].filter(name=>!bundledInputs.has(path.posix.normalize(name)));
  if(notBundled.length)throw Error('Modul dinamis tidak ikut terbundel: '+notBundled.join(', '));
  const dependencyMap=nativeDependencies(output.metafile.inputs);
  const nativeNames=[...new Set(Object.values(dependencyMap).flat())].sort();
  const declaredNames=new Set(manifestDependencies.map(dependency=>dependency?.module_name));
  const coreNativeNames=(dependencyMap[entry]||[]).filter(name=>
    declaredNames.has(name)&&['@minecraft/server','@minecraft/server-ui'].includes(name)
  );
  const coreImports=coreNativeNames.map((name,index)=>'import * as __heraNative'+index+' from '+JSON.stringify(name)+';');
  const coreBindings=coreNativeNames.map((name,index)=>JSON.stringify(name)+':__heraNative'+index);
  const nativeLoads=nativeNames.filter(name=>declaredNames.has(name)&&!coreNativeNames.includes(name)).map(name=>
    JSON.stringify(name)+':()=>import('+JSON.stringify(name)+')'
  );
  const undeclared=Object.fromEntries(nativeNames.filter(name=>!declaredNames.has(name)).map(name=>[name,'Native module '+name+' is not declared in manifest.json.']));
  const loader=`${coreImports.join('\n')}
import * as __heraShop from './editable/shopDefaults.js';
import * as __heraCosmetic from './editable/cosmeticDatabase.js';
import * as __heraQuest from './editable/questDatabase.js';
${payloadImports.join('\n')}
const __heraPayload=[${payloadAliases.join(',')}];
const __heraChecks=[${payloadChecksums.join(',')}];
const __heraModules={${coreBindings.length?coreBindings.join(',')+',':''}'@hera/editable-shop':__heraShop,'@hera/editable-cosmetic':__heraCosmetic,'@hera/editable-quest':__heraQuest};
const __heraImports={${nativeLoads.join(',')}};
const __heraPending=Object.create(null);
const __heraErrors=${JSON.stringify(undeclared)};
const __heraSkipped=Object.freeze(Object.create(null));
const __heraDependencies=${JSON.stringify(dependencyMap)};
function require(name){
  if(Object.prototype.hasOwnProperty.call(__heraModules,name))return __heraModules[name];
  const cause=__heraErrors[name];
  throw new Error('Native module "'+name+'" is unavailable. Check manifest.json and platform support. '+(cause?.message||String(cause||'')));
}
function __heraLogModuleError(name,error){
  console.warn('[Core] Failed to load module "'+name+'". Skipping this module and continuing. '+(error?.message||String(error))+(error?.stack?'\\n'+error.stack:''));
}
require.onModuleLoaded=function(callback){
  if(typeof callback!=='function')return callback;
  return value=>value===__heraSkipped?__heraSkipped:callback(value);
};
require.importModule=function(name,load){
  const dependencies=__heraDependencies[name]||[];
  const pending=dependencies.map(dependency=>{
    if(Object.prototype.hasOwnProperty.call(__heraModules,dependency))return;
    if(__heraPending[dependency])return __heraPending[dependency];
    const importer=__heraImports[dependency];
    if(!importer)return;
    return __heraPending[dependency]=importer().then(mod=>{
      __heraModules[dependency]=mod;
    },error=>{
      __heraErrors[dependency]=error;
    });
  });
  return Promise.all(pending).then(()=>{
    if(dependencies.some(dependency=>!Object.prototype.hasOwnProperty.call(__heraModules,dependency)))return __heraSkipped;
    return load?load():__heraSkipped;
  }).then(value=>value===undefined?__heraSkipped:value).catch(error=>{
    __heraLogModuleError(name,error);
    return __heraSkipped;
  });
};
const __heraParts=[],__heraBuffer=[];
for(let p=0;p<__heraPayload.length;p++){
  let sum=0;
  for(const chunk of __heraPayload[p]){
    for(let i=0;i<chunk.length;i+=2){
      const hi=chunk.charCodeAt(i),lo=chunk.charCodeAt(i+1);
      sum=(sum+hi+lo)>>>0;
      const c=((hi-${BASE})<<8)|(lo-${BASE});
      __heraBuffer.push(c^${key});
      if(__heraBuffer.length>=1024){
        __heraParts.push(String.fromCharCode(...__heraBuffer));
        __heraBuffer.length=0;
      }
    }
  }
  if(sum!==__heraChecks[p])throw Error('Komponen runtime tidak lengkap: '+p);
}
if(__heraBuffer.length)__heraParts.push(String.fromCharCode(...__heraBuffer));
const __heraEntry=${JSON.stringify(entry)};
const __heraEntryDependencies=__heraDependencies[__heraEntry]||[];
if(__heraEntryDependencies.every(dependency=>!__heraImports[dependency])){
  try{
    if(__heraEntryDependencies.every(dependency=>Object.prototype.hasOwnProperty.call(__heraModules,dependency))){
      eval(__heraParts.join(''));
    }
  }catch(error){
    __heraLogModuleError(__heraEntry,error);
  }
}else{
  require.importModule(__heraEntry,()=>eval(__heraParts.join(''))).catch(()=>{});
}
`;
  files[entry]=strToU8(loader);
  const scriptRoot=path.posix.dirname(entry)+'/';
  const keep=new Set([entry,...payloadNames,...editable.editablePaths]);
  let sourceRemoved=0;
  for(const name of Object.keys(files)){
    if(name.startsWith(scriptRoot)&&name.endsWith('.js')&&!keep.has(name)){
      delete files[name];sourceRemoved++;
    }
  }
  return {
    securityMode:'binary-obfuscated-encoded-chunked',
    modules:imports.length,
    dynamicCount,
    sourceRemoved,
    payloadParts:payloadNames.length,
    editablePaths:editable.editablePaths,
    sourceBytes:source.length,
    encodedBytes,
    buildMarker,
  };
}

module.exports={binaryBuild,encode,decode,rewriteDynamicImports};
