import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { pruneServerAdminFilesForRealms, serverAdminPackageTarget } = require('./protection/platform-source.cjs');

const API_URL=required('HERADIGITAL_API_URL'), SECRET=required('ADMIN_SUITE_BUILD_CALLBACK_SECRET');
const SOURCE_ID=required('ADMIN_SUITE_V2_SOURCE_ID'), SOURCE_COMMIT=required('ADMIN_SUITE_SOURCE_COMMIT').toLowerCase();
const SOURCE_ROOT=path.resolve(required('ADMIN_SUITE_SOURCE_DIR')), UA='Heradigital-AdminSuite-V2-Scanner/1.0';
function required(n){const v=process.env[n]?.trim();if(!v)throw new Error('Missing '+n);return v;}
async function getText(url,accept='text/plain'){const r=await fetch(url,{headers:{'User-Agent':UA,Accept:accept},signal:AbortSignal.timeout(25000)});if(!r.ok)throw new Error('Source HTTP '+r.status+': '+url);return r.text();}
async function locateBp(){
 const configured=process.env.ADMIN_SUITE_BP_PATH?.trim();
 if(configured){const p=path.resolve(SOURCE_ROOT,configured);if(!p.startsWith(SOURCE_ROOT+path.sep))throw new Error('BP path escapes source root');await fs.access(path.join(p,'manifest.json'));return p;}
 const direct=path.join(SOURCE_ROOT,'AdminSuiteBP Pro');try{await fs.access(path.join(direct,'manifest.json'));return direct;}catch{}
 const found=[];async function walk(d,n){if(n>4||found.length>1)return;for(const e of await fs.readdir(d,{withFileTypes:true}).catch(()=>[])){if(!e.isDirectory()||['.git','node_modules','.github'].includes(e.name))continue;const p=path.join(d,e.name);if(e.name==='AdminSuiteBP Pro'){try{await fs.access(path.join(p,'manifest.json'));found.push(p);}catch{}}else await walk(p,n+1);}}
 await walk(SOURCE_ROOT,0);if(found.length!==1)throw new Error('Could not uniquely locate AdminSuiteBP Pro');return found[0];
}
async function locateRp(){
 const configured=process.env.ADMIN_SUITE_RP_PATH?.trim();
 if(configured){
  const p=path.resolve(SOURCE_ROOT,configured);
  if(!p.startsWith(SOURCE_ROOT+path.sep))throw new Error('RP path escapes source root');
  await fs.access(path.join(p,'manifest.json'));return p;
 }
 const direct=path.join(SOURCE_ROOT,'AdminSuiteRP Pro');
 try{await fs.access(path.join(direct,'manifest.json'));return direct;}catch{}
 const found=[];async function walk(d,n){
  if(n>4||found.length>1)return;
  for(const e of await fs.readdir(d,{withFileTypes:true}).catch(()=>[])){
   if(!e.isDirectory()||['.git','node_modules','.github'].includes(e.name))continue;
   const p=path.join(d,e.name);
   if(e.name==='AdminSuiteRP Pro'){try{await fs.access(path.join(p,'manifest.json'));found.push(p);}catch{}}
   else await walk(p,n+1);
  }
 }
 await walk(SOURCE_ROOT,0);if(found.length!==1)throw new Error('Could not uniquely locate AdminSuiteRP Pro');return found[0];
}

function tuple(v){return String(v).match(/^\s*(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number)||null;}
function atLeast(v,min){const a=tuple(v);if(!a||!min)return false;for(let i=0;i<3;i++)if(a[i]!==min[i])return a[i]>min[i];return true;}
function stripComments(s){return String(s).replace(/\/\*[\s\S]*?\*\//g,' ').replace(/(^|[^:])\/\/.*$/gm,'$1 ');}
async function readSource(bp,rp){
 const manifest=JSON.parse(await fs.readFile(path.join(bp,'manifest.json'),'utf8'));
 const rpManifest=JSON.parse(await fs.readFile(path.join(rp,'manifest.json'),'utf8'));
 const minimum=tuple((manifest.header?.min_engine_version||[]).join('.'));if(!minimum)throw new Error('BP manifest min_engine_version invalid');
 if(!rpManifest.header||!Array.isArray(rpManifest.modules))throw new Error('RP source manifest is invalid');
 const records=[],modules=new Set(),texts=[];
 async function walk(d){for(const e of await fs.readdir(d,{withFileTypes:true})){if(e.name==='node_modules'||(e.isDirectory()&&e.name.startsWith('.')))continue;const p=path.join(d,e.name);if(e.isDirectory())await walk(p);else if(e.isFile()&&/\.(?:mjs|cjs|js|ts)$/i.test(e.name)){const s=stripComments(await fs.readFile(p,'utf8'));records.push({file:path.relative(bp,p),text:s});texts.push(s);for(const m of s.matchAll(/(?:from\s*|import\s*\(\s*)['"](@minecraft\/[^'"]+)['"]/g))modules.add(m[1]);}}}
 await walk(bp);
 const deps=Array.isArray(manifest.dependencies)?manifest.dependencies:[];
 for(const dep of deps)if(dep&&typeof dep.module_name==='string'&&dep.module_name.startsWith('@minecraft/'))modules.add(dep.module_name);
 if(!modules.has('@minecraft/server'))throw new Error('Source does not import @minecraft/server');
 const serverAdminDependency=deps.find(dep=>dep&&dep.module_name==='@minecraft/server-admin');
 const serverAdminVersion=typeof serverAdminDependency?.version==='string'?serverAdminDependency.version.trim():'';
 const serverAdminTarget=serverAdminPackageTarget(serverAdminVersion);
 const unsupported=[...modules].filter(x=>!['@minecraft/server','@minecraft/server-ui','@minecraft/server-admin'].includes(x));
 const sourceFiles=Object.fromEntries(records.map(record=>[record.file,record.text]));
 let realmsPruned={files:sourceFiles,removedFiles:[],removedCount:0};
 let realmsPruneError='';
 try{realmsPruned=pruneServerAdminFilesForRealms(sourceFiles,{entry:'scripts/.core.js'});}
 catch(error){realmsPruneError=String(error?.message||error);}
 const realmsRecords=Object.entries(realmsPruned.files).map(([file,text])=>({file,text}));
 const realmsModules=new Set();
 for(const record of realmsRecords){
  for(const m of record.text.matchAll(/(?:from\s*|import\s*\(\s*)['"](@minecraft\/[^'"]+)['"]/g))realmsModules.add(m[1]);
 }
 for(const dep of deps){
  if(dep&&typeof dep.module_name==='string'&&dep.module_name.startsWith('@minecraft/')&&dep.module_name!=='@minecraft/server-admin')realmsModules.add(dep.module_name);
 }
 const realmsUnsupported=[...realmsModules].filter(x=>!['@minecraft/server','@minecraft/server-ui'].includes(x));
 const realmsBlocked=realmsModules.has('@minecraft/server-net');
 return {
  manifest:{behaviorPack:manifest,resourcePack:rpManifest},
  minimum,
  records,
  modules:[...modules].sort(),
  unsupported,
  serverAdminImported:modules.has('@minecraft/server-admin'),
  serverAdminVersion,
  serverAdminTarget,
  realms:{
   records:realmsRecords,
   modules:[...realmsModules].sort(),
   unsupported:realmsUnsupported,
   prunedFiles:realmsPruned.removedFiles,
   pruneError:realmsPruneError,
   serverAdminDependencyRemoved:true,
   realmsBlocked
  }
 };
}
function exportsFrom(dts){const s=new Set();for(const m of dts.matchAll(/export\s+(?:declare\s+)?(?:abstract\s+)?(?:class|const|function|enum|interface|type|namespace)\s+([A-Za-z_$][\w$]*)/g))s.add(m[1]);for(const m of dts.matchAll(/export\s*\{([^}]+)\}/g))for(const x of m[1].split(',')){const n=x.trim().replace(/^type\s+/,'').split(/\s+as\s+/i)[0].trim();if(/^[A-Za-z_$][\w$]*$/.test(n))s.add(n);}return s;}
function importedNames(record,moduleName){const names=new Set();const re=new RegExp('import\\s+(?:type\\s+)?\\{([^}]+)\\}\\s+from\\s+[\\x27\\x22]'+moduleName+'[\\x27\\x22]','g');for(const m of record.text.matchAll(re))for(const raw of m[1].split(',')){const n=raw.trim().replace(/^type\s+/,'').split(/\s+as\s+/i)[0].trim();if(/^[A-Za-z_$][\w$]*$/.test(n))names.add(n);}return [...names];}
async function verify(source,pair){
 const failures=[];
 for(const mod of source.modules){
  let version='';
  if(mod==='@minecraft/server')version=pair.server;
  else if(mod==='@minecraft/server-ui')version=pair.serverUi;
  else if(mod==='@minecraft/server-admin')version=source.serverAdminVersion||'';
  if(!version){failures.push(mod+' has no exact compatible package version in the source manifest.');continue;}
  const dts=await getText('https://unpkg.com/'+mod+'@'+version+'/index.d.ts');
  const exp=exportsFrom(dts);
  for(const file of source.records){
   for(const name of importedNames(file,mod))if(!exp.has(name))failures.push(file.file+': '+mod+' missing export '+name+' in '+version);
   const nsRe=new RegExp('import\\s+\\*\\s+as\\s+([A-Za-z_$][\\w$]*)\\s+from\\s+[\\x27\\x22]'+mod+'[\\x27\\x22]','g');
   for(const ns of file.text.matchAll(nsRe)){
    for(const use of file.text.matchAll(new RegExp('\\b'+ns[1]+'\\.([A-Za-z_$][\\w$]*)','g'))){
     if(!exp.has(use[1]))failures.push(file.file+': '+mod+' missing export '+use[1]+' in '+version);
    }
   }
  }
 }
 return failures;
}
function cmp(a,b){const x=String(a).match(/^\d+\.\d+\.\d+/)?.[0].split('.').map(Number)||[0,0,0],y=String(b).match(/^\d+\.\d+\.\d+/)?.[0].split('.').map(Number)||[0,0,0];for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]-y[i];return 0;}
async function stableTargets(){
 const url='https://jaylydev.github.io/scriptapi-docs/',html=await getText(url,'text/html'),index=new Map();
 for(const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  const title=m[2].replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').replace(/\s+/g,' ').trim();
  const parsed=title.match(/Script API\s*-\s*(?:\(?Latest\)?\s*)?\(?v(\d+)\.(\d+)(?:\.(\d+))?/i);
  if(!parsed||/preview|beta/i.test(title+m[1]))continue;
  const major=Number(parsed[1]),minor=Number(parsed[2]),patch=parsed[3]===undefined?null:Number(parsed[3]);
  // Archive labels use modern Minecraft numbering (26.70) and legacy
  // Bedrock numbering (1.21.130). Normalize both to the game version.
  const target=major===1?'1.'+minor+'.'+(patch===null?'0':patch):'1.'+major+'.'+minor;
  const docUrl=new URL(m[1].replace(/&amp;/g,'&'),url).href;
  if(docUrl.startsWith(url))index.set(target,{target,track:'stable',docUrl:docUrl.endsWith('/')?docUrl:docUrl+'/'});
 }
 if(!index.size)throw new Error('Stable Script API archive returned no Minecraft targets.');
 const out=[];
 for(const candidate of index.values()){
  try{
   const [serverHtml,uiHtml]=await Promise.all([
    getText(new URL('modules/_minecraft_server.html',candidate.docUrl),'text/html'),
    getText(new URL('modules/_minecraft_server-ui.html',candidate.docUrl),'text/html')
   ]);
   const readVersion=(html,moduleName)=>{
    const text=html.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ');
    const escaped=moduleName.replaceAll('/','\\/');
    const declared=text.match(new RegExp('Module\\s+'+escaped+'\\s+-\\s+v(\\d+\\.\\d+\\.\\d+(?:-[A-Za-z0-9.]+)?)','i'))?.[1]||'';
    // Stable archives must not leak a Beta/Preview module version.
    return /^\d+\.\d+\.\d+$/.test(declared)?declared:null;
   };
   const server=readVersion(serverHtml,'@minecraft/server'),serverUi=readVersion(uiHtml,'@minecraft/server-ui');
   if(!server||!serverUi)throw new Error('Missing stable module versions in Script API archive.');
   out.push({...candidate,server,serverUi,sourceUrl:candidate.docUrl});
  }catch(error){
   out.push({...candidate,statusHint:'SCAN_FAILED',reason:String(error?.message||error)});
  }
 }
 return out.sort((a,b)=>cmp(b.target,a.target));
}
function compareBetaPackageVersions(a,b){
 const parse=value=>{
  const m=String(value).match(/^(\d+)\.(\d+)\.(\d+)-beta\.(\d+)\.(\d+)\.(\d+)-stable$/);
  return m?m.slice(1).map(Number):null;
 };
 const x=parse(a),y=parse(b);
 if(!x||!y)return String(a).localeCompare(String(b),undefined,{numeric:true});
 for(let i=0;i<x.length;i++)if(x[i]!==y[i])return x[i]-y[i];
 return 0;
}
function targetFromBeta(v){
 const i=String(v).indexOf('-beta.');
 if(i<0)return null;
 let tail=String(v).slice(i+6);
 // Keep the game engine on a Stable release. The Beta track describes
 // Script API packages for that Stable engine; Preview-engine packages
 // must not appear as member-selectable Minecraft targets.
 if(!tail.endsWith('-stable'))return null;
 tail=tail.slice(0,-7);
 return /^\d+\.\d+\.\d+$/.test(tail)?tail:null;
}
async function npmMeta(mod){const url='https://registry.npmjs.org/'+encodeURIComponent(mod).replace('%40','@').replace('%2F','%2f'),r=await fetch(url,{headers:{'User-Agent':UA,Accept:'application/json'},signal:AbortSignal.timeout(30000)});if(!r.ok)throw new Error('NPM metadata unavailable for '+mod+' HTTP '+r.status);return r.json();}
async function betaTargets(){
 const [s,u]=await Promise.all([npmMeta('@minecraft/server'),npmMeta('@minecraft/server-ui')]),sv=Object.keys(s.versions||{}).filter(v=>v.includes('-beta.')),uv=Object.keys(u.versions||{}).filter(v=>v.includes('-beta.')),byTarget=new Map();
 for(const server of sv){const target=targetFromBeta(server);if(!target)continue;const ui=uv.filter(v=>targetFromBeta(v)===target).sort(compareBetaPackageVersions).at(-1);if(!ui)continue;const prior=byTarget.get(target);if(!prior||compareBetaPackageVersions(server,prior.server)>0)byTarget.set(target,{target,track:'beta',server,serverUi:ui,sourceUrl:'https://registry.npmjs.org/@minecraft%2fserver',serverUiSourceUrl:'https://registry.npmjs.org/@minecraft%2fserver-ui'});}
 return [...byTarget.values()].sort((a,b)=>cmp(b.target,a.target));
}
async function scanTrack(source,candidates){
 const results=[];
 for(const c of candidates){
  for(const platform of ['BDS','REALMS']){
   let status='VERIFIED',reason='';
   const targetSource=platform==='REALMS'?source.realms:source;
   if(!atLeast(c.target,source.minimum)){
    status='UNAVAILABLE';reason='Below source manifest min_engine_version';
   }else if(platform==='REALMS'&&source.realms.pruneError){
    status='UNAVAILABLE';reason='Realms source pruning is unsafe for this module dependency graph: '+source.realms.pruneError;
   }else if(platform==='REALMS'&&source.realms.realmsBlocked){
    status='UNAVAILABLE';reason='Source requires another BDS-only Script API module that is not part of the Realms build.';
   }else if(c.track==='beta'&&platform==='REALMS'){
    status='UNAVAILABLE';reason='Beta Script API is not supported on Realms.';
   }else if(c.statusHint){
    status='SCAN_FAILED';reason=String(c.reason||'Stable API archive could not be read.');
   }else if(platform==='BDS'&&source.serverAdminImported&&c.track!=='beta'){
    status='UNAVAILABLE';reason='@minecraft/server-admin is pre-release; use the Beta Script API track on BDS.';
   }else if(platform==='BDS'&&source.serverAdminImported&&(!source.serverAdminVersion||!source.serverAdminTarget)){
    status='UNAVAILABLE';reason='BDS source imports @minecraft/server-admin but the exact preview/stable-engine package version is missing from its manifest.';
   }else if(platform==='BDS'&&source.serverAdminImported&&source.serverAdminTarget!==c.target){
    status='UNAVAILABLE';reason='The @minecraft/server-admin package targets Minecraft '+source.serverAdminTarget+', not '+c.target+'.';
   }else{
    try{
     const failures=targetSource.unsupported.length
      ? ['Unsupported module(s): '+targetSource.unsupported.join(', ')]
      : await verify(targetSource,c);
     if(failures.length){status='UNAVAILABLE';reason=failures.slice(0,50).join('\n');}
    }catch(error){
     status='SCAN_FAILED';reason=String(error?.message||error).slice(0,500);
    }
   }
   results.push({
    targetMinecraftVersion:c.target,apiTrack:c.track,platform,status,
    scriptServerVersion:c.server||'',scriptServerUiVersion:c.serverUi||'',
    sourceUrl:c.sourceUrl||'',
    details:{
     platform,apiTrack:c.track,
     importedModules:targetSource.modules,
     serverAdminManifestVersion:platform==='BDS'?(source.serverAdminVersion||undefined):undefined,
     serverAdminMinecraftTarget:platform==='BDS'?(source.serverAdminTarget||undefined):undefined,
     minEngineVersion:source.minimum.join('.'),
     sourceManifestPreserved:true,
     realmsManifestPrunesServerAdmin:platform==='REALMS',
     realmsPrunedFiles:platform==='REALMS'?source.realms.prunedFiles:[],
     typeDeclarationsChecked:status==='VERIFIED',
     reason:reason||undefined,
     serverUiSourceUrl:c.serverUiSourceUrl||c.sourceUrl||''
    }
   });
  }
 }
 return results;
}
async function main(){
 const source=await readSource(await locateBp(),await locateRp()),results=[],errors=[];
 try{results.push(...await scanTrack(source,await stableTargets()));}catch(e){errors.push('Stable: '+String(e.message||e).slice(0,700));}
 try{results.push(...await scanTrack(source,await betaTargets()));}catch(e){errors.push('Beta: '+String(e.message||e).slice(0,700));}
 if(!results.length)throw new Error('No compatibility candidates found: '+errors.join(' | '));
 const r=await fetch(API_URL,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({action:'internal_admin_suite_v2_compatibility_matrix_upsert',buildSecret:SECRET,sourceId:SOURCE_ID,sourceCommit:SOURCE_COMMIT,sourceManifest:source.manifest,results,scanErrors:errors}),signal:AbortSignal.timeout(30000)});
 const payload=await r.json().catch(()=>({}));if(!r.ok||payload.status!=='success')throw new Error(payload.message||'Compatibility callback failed');
 console.log(JSON.stringify({...payload,scanErrors:errors},null,2));if(!payload.verifiedTargets)throw new Error('No verified compatibility combination available');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
