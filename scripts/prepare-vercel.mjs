import { mkdir, readFile, writeFile, rm, mkdtemp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';

// Release lock derived from the private v0.1.05 standalone, not a live deployment.
// To update, audit the new private release and replace its version and complete lock.
// Asset payloads are deliberately not committed to this public repository.
// Supply the extracted, authorized files in PAPERWARS_PACK_DIR (default browser/),
// or configure PAPERWARS_PACK_ORIGIN as an immutable HTTPS release directory.
// Optional PAPERWARS_PACK_TOKEN is a build-only bearer credential.
// Never use previous game deployment URLs as an asset source.
const manifest = {
  "engine": "v0.1.05",
  "files": {
    "artwork-v100.json": {
      "bytes": 21983185,
      "sha256": "46c4c83363820215e54b6f60d6b929f6bd2235b20a149721653abb1415bad9b1"
    },
    "chapter-ui-v100.json": {
      "bytes": 3169815,
      "sha256": "a7f434eda345820dfc317ad55913b7f52aa4b962f73110040761bb0cb002c0e4"
    },
    "cinematic104-FTUE_anim.json": {
      "bytes": 386252,
      "sha256": "0ef6dfdbc4911ddace9a2a93f542c3ae1dd0377260b3bedb56f79044050f8615"
    },
    "cinematic104-bg1_transition.json": {
      "bytes": 455004,
      "sha256": "11502c5cd9c5b70102c0c003ca27e0c01c68c578a22fff9bd3b8503481a38b2e"
    },
    "cinematic104-bg2_transition.json": {
      "bytes": 232762,
      "sha256": "c9c40a524cbbfac747a29b92c9ead8f252ed1a8c448f29ddb981ace42938b4b7"
    },
    "cinematic104-bg3_transition.json": {
      "bytes": 330408,
      "sha256": "42e05c31376119d1e800e28692c28b92393d2f326e5a84654f3cac3c5ed85b04"
    },
    "cinematic104-bg4_transition.json": {
      "bytes": 243390,
      "sha256": "7859b4029766aa25d09aef236605bb0ba4d45cd364a4b7da0a4a1908fe3110e9"
    },
    "cinematic104-bg5_transition.json": {
      "bytes": 298068,
      "sha256": "e93cc289fc573072e82a9fe4cb35b9176abb5a32a1a24c9533787990096f4fc9"
    },
    "cinematic104-bg6_transition.json": {
      "bytes": 364623,
      "sha256": "737b4c63a8d9313764af3a6cfc675993d48abaf5ca0183435fef1a7ef23f6a0b"
    },
    "cinematic104-bg7_transition.json": {
      "bytes": 363494,
      "sha256": "1676a29fcc2e9f51067ee1259b8ab50336d9fc9ad08247b2ad9f4861a3a77d5a"
    },
    "cinematic104-bg8_transition.json": {
      "bytes": 290489,
      "sha256": "3121b5fd0408c2dc93cf65f7a29652085010bdfef974abe596805bd786ad0248"
    },
    "cinematic104-bg9_transition.json": {
      "bytes": 516864,
      "sha256": "4fc814a21998bcb48f0412b709a95594501af427175fd4a28f25229c8c7dd4e6"
    },
    "cinematic104-end_anim.json": {
      "bytes": 840095,
      "sha256": "6432297aac320b67a49f1b1580b17ec3aaa224e2796424eaf54f89a8bb4830ff"
    },
    "native-campaign.json": {
      "bytes": 1227272,
      "sha256": "5972764c4b3e607f5b99229702b22fbb59f65b125aad9f7a7816bb1a5fe74e40"
    },
    "shop-ui-v47.json": {
      "bytes": 650350,
      "sha256": "ff9320bde6b4ddd5ff2c76d5151c9072c8f972498451c7c6d69f867b828bdc03"
    },
    "start-ui-v51.json": {
      "bytes": 211879,
      "sha256": "4424e220def94481bd0795d6dae63b31763c1fcbb12b2a87438f4ac49fc9ae15"
    },
    "ui-labels-v48.json": {
      "bytes": 118334,
      "sha256": "27008942e386cedef3f13fb5fcdcee2ff2bc7ed79d9e35e43f7ac9f001770701"
    }
  }
};
const sourceDir = process.env.PAPERWARS_PACK_DIR || 'browser';
// The linked private store supplies its credential only at build time.
const privateOrigin = new URL('https://uwlwxsxzyw1itocj.private.blob.vercel-storage.com/'+manifest.engine+'/');
const customOrigin = process.env.PAPERWARS_PACK_ORIGIN;
const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
const origin = customOrigin ? new URL(customOrigin) : blobToken ? privateOrigin : null;
// Never forward the Blob credential to a different host.
const token = customOrigin ? process.env.PAPERWARS_PACK_TOKEN : blobToken;
if (origin && (origin.protocol !== 'https:' || origin.username ||
    origin.password || origin.search || origin.hash ||
    origin.hostname.endsWith('.vercel.app') || !origin.pathname.endsWith('/'))) {
  throw Error('PAPERWARS_PACK_ORIGIN must be an authorized immutable HTTPS directory, ending in /, not a game deployment');
}
const html = await readFile('browser/index.html','utf8');

// Layout regression gate: menu views may alter internal content, never the window.
// Keep the 4:3 landscape dimensions and portrait dimensions approved by the user.
function verifyMenuWindow(html) {
  const shell='body:not(.in-game):not(.lab-open) #homeMenu';
  const dimensions=/^(?:(?:min-|max-)?(?:width|height)|aspect-ratio)$/;
  const locked=[];
  for (const st of html.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/gi)) {
    const css=st[2].replace(/\/\*[\s\S]*?\*\//g,'');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const selector=m[1].trim();
      // Strip balanced :has/:not/:is arguments before checking the final
      // compound selector. Descendant layout (e.g. #homeMenu #shopGrid) is free.
      const plain=selector.replace(/\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g,'');
      const targetsShell=plain.split(',').some(s=>/#homeMenu(?:[.#:][\w-]+)*\s*$/.test(s.trim()));
      if (!targetsShell) continue;
      const declarations=Object.fromEntries(m[2].split(';').map(d=>{const i=d.indexOf(':');return [d.slice(0,i).trim(),d.slice(i+1).trim()]}).filter(([k])=>dimensions.test(k)));
      const keys=Object.keys(declarations);
      if (!keys.length) continue;
      if (st[1].includes('id="menuWindowLock142"')&&selector===shell) {
        locked.push(declarations);
      } else if (keys.length===1&&keys[0]==='min-height'&&
        (selector==='#homeMenu'||selector==='#homeMenu:has(#menuEquipment:not([hidden]))')) {
        // Legacy lab-only/default minima; the shared normal-menu rule wins.
        continue;
      } else {
        throw Error('Menu window size override outside shared contract: '+selector);
      }
    }
  }
  const expected=[
    {width:'min(1024px,100%,calc(var(--menu-available-height)*4/3))',height:'auto','aspect-ratio':'4/3','min-width':'0','max-width':'100%','min-height':'0','max-height':'var(--menu-available-height)'},
    {width:'min(100%,520px)',height:'min(var(--menu-available-height),740px)','aspect-ratio':'auto','max-height':'var(--menu-available-height)'}
  ];
  const same=(a,b)=>Object.keys(a).length===Object.keys(b).length&&Object.entries(b).every(([k,v])=>a[k]?.replace(/\s+/g,'')===v);
  if (locked.length!==2||!locked.every((r,i)=>same(r,expected[i]))) throw Error('Shared menu window contract changed; preserve approved sizing');
  if (!html.includes('--menu-available-height:calc(100dvh - max(8px,env(safe-area-inset-top)) - max(8px,env(safe-area-inset-bottom)))')) throw Error('Shared menu safe-area contract changed');
}
verifyMenuWindow(html);
console.log('Menu window contract verified (4:3 landscape, fixed shared portrait shell)');

if (!html.includes("const PACK_VERSION='"+manifest.engine+"'")) {
  throw Error('Engine and release lock version mismatch');
}
const required = ['native-campaign.json','artwork-v100.json','shop-ui-v47.json',
  'chapter-ui-v100.json','ui-labels-v48.json','start-ui-v51.json',
  'cinematic104-FTUE_anim.json','cinematic104-end_anim.json',
  ...Array.from({length:9},(_,i)=>'cinematic104-bg'+(i+1)+'_transition.json')];
if (required.length !== Object.keys(manifest.files).length ||
    required.some(n=>!Object.hasOwn(manifest.files,n))) {
  throw Error('Incomplete release lock');
}
function verify(name, bytes) {
  const expected=manifest.files[name];
  if (bytes.length !== expected.bytes ||
      createHash('sha256').update(bytes).digest('hex') !== expected.sha256) {
    throw Error(name+' failed release size/SHA-256 verification');
  }
  const parsed=JSON.parse(bytes.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Error(name+' is not a valid pack object');
  }
}
async function getPack(name) {
  let bytes;
  try { bytes=await readFile(join(sourceDir,name)); }
  catch (e) {
    if(e.code!=='ENOENT') throw e;
    if(!origin) throw Error('Missing required pack '+name+'; configure PAPERWARS_PACK_DIR or PAPERWARS_PACK_ORIGIN');
    const response=await fetch(new URL(name,origin),{
      redirect:'error', signal:AbortSignal.timeout(60000),
      headers:token?{Authorization:'Bearer '+token}:{}, cache:'no-store'
    });
    if(!response.ok) throw Error(name+' asset source HTTP '+response.status);
    const reader=response.body.getReader();
    let size=0;const chunks=[];
    try {
      for(;;){
        const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;
        if(size>manifest.files[name].bytes) throw Error(name+' exceeds locked size');
        chunks.push(Buffer.from(value));
      }
    }finally{await reader.cancel().catch(()=>{});}
    bytes=Buffer.concat(chunks);
  }
  verify(name,bytes);
  console.log('Verified '+name+' ('+bytes.length+' bytes)');
  return bytes;
}

// Single immutable ZIP uploaded to the root of the linked private store.
const archiveName='paperwars-v0.1.05-verified-private-release-assets.zip';
const archiveLock={bytes:21957045,sha256:'fbffe8c45a0e7d797dc646ae465ae2aa338f82f3f096aa13e918ef6f0d44cf95'};
const masterArchiveName='scribblehero-private-master-assets-v151.zip';
const masterArchiveLock={bytes:92215279,sha256:'8c84e0a4d29c0e4fc2f3f90aae200b0963a9d15c3953c39e86719b7ecbb24a5f'};
const bowArchiveLock={bytes:351401,sha256:'70e3a1ff118aae25d3bafcbf6df55068f7ca0d98c34e98bb2c817a162a0fb9ef'};
function matchesLock(bytes,lock){return bytes.length===lock.bytes&&createHash('sha256').update(bytes).digest('hex')===lock.sha256;}
async function downloadArchive(url,maxBytes,allowMissing=false) {
  const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(120000),
    headers:{Authorization:'Bearer '+blobToken},cache:'no-store'});
  if(allowMissing&&response.status===404)return null;
  if(!response.ok) throw Error('Release archive HTTP '+response.status);
  const reader=response.body.getReader();let length=0;const chunks=[];
  try {
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      length+=value.byteLength;
      if(length>maxBytes) throw Error('Release archive exceeds locked size');
      chunks.push(Buffer.from(value));
    }
  }finally{await reader.cancel().catch(()=>{});}
  return Buffer.concat(chunks);
}
function checkedArchiveURL(name){
  const url=new URL(name,new URL('/',privateOrigin));
  if(url.origin!==privateOrigin.origin||url.username||url.password||url.search||url.hash)
    throw Error('Release archive URL must belong to the linked private Blob store');
  return url;
}
async function readArchive() {
  const local=process.env.PAPERWARS_PACK_ARCHIVE;
  let bytes;
  if(local) bytes=await readFile(local);
  else {
    if(!blobToken||customOrigin||process.env.PAPERWARS_PACK_DIR) return null;
    if(process.env.PAPERWARS_PACK_ARCHIVE_URL){
      bytes=await downloadArchive(checkedArchiveURL(process.env.PAPERWARS_PACK_ARCHIVE_URL),masterArchiveLock.bytes);
    }else{
      bytes=await downloadArchive(checkedArchiveURL(masterArchiveName),masterArchiveLock.bytes,true);
      if(!bytes){console.log('Private master archive not uploaded; using verified existing release');bytes=await downloadArchive(checkedArchiveURL(archiveName),archiveLock.bytes);}
    }
  }
  const master=matchesLock(bytes,masterArchiveLock);
  if(!master&&!matchesLock(bytes,archiveLock))throw Error('Release archive size/SHA-256 mismatch');
  if(master)console.log('Verified private master archive v151; selecting runtime files only');
  const tmp=await mkdtemp(join(tmpdir(),'paperwars-release-'));
  try{
    const file=join(tmp,'release.zip');
    await writeFile(file,bytes,{mode:0o600});
    const packs=[];
    for(const name of required){
      const data=execFileSync('unzip',['-p',file,name],{maxBuffer:manifest.files[name].bytes+65536});
      verify(name,data);
      console.log('Verified archive member '+name+' ('+data.length+' bytes)');
      packs.push([name,data]);
    }
    let bow=null;
    if(master){
      bow=execFileSync('unzip',['-p',file,'bow-animation-v150.png'],{maxBuffer:bowArchiveLock.bytes+65536});
      if(!matchesLock(bow,bowArchiveLock))throw Error('Master Bowcopter sheet failed verification');
    }
    return {packs,bow};
  }finally{await rm(tmp,{recursive:true,force:true});}
}

// Do not publish partial output or allow an older asset from a cached dist directory.
await rm('dist',{recursive:true,force:true});
const archived=await readArchive();
const verified=archived?.packs||[];
if(!archived) for(const name of required) verified.push([name,await getPack(name)]);
await mkdir('dist',{recursive:true});
// Optional authorized Bowcopter sheet. Keep the locked 17-file release usable
// even when the separately recovered artwork has not been supplied.
async function loadBowSheet150(){
  const name='bow-animation-v150.png', bytes=351401, sha='70e3a1ff118aae25d3bafcbf6df55068f7ca0d98c34e98bb2c817a162a0fb9ef';
  let data;
  try {data=await readFile(join(sourceDir,name));}
  catch(e){
    if(e.code!=='ENOENT')throw e;
    if(!origin)return null;
    try{
      const url=customOrigin?new URL(name,origin):new URL(name,new URL('/',privateOrigin));
      const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000),headers:token?{Authorization:'Bearer '+token}:{},cache:'no-store'});
      if(!response.ok){console.log('Optional Bowcopter sheet unavailable; synchronized fallback active');return null;}
      const reader=response.body.getReader(),chunks=[];let size=0;
      try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>bytes)throw Error('Oversize Bowcopter sheet');chunks.push(Buffer.from(value));}}finally{await reader.cancel().catch(()=>{});}
      data=Buffer.concat(chunks);
    }catch(e){console.log('Optional Bowcopter sheet could not be read; synchronized fallback active');return null;}
  }
  if(data.length!==bytes||createHash('sha256').update(data).digest('hex')!==sha){console.log('Optional Bowcopter sheet failed verification; synchronized fallback active');return null;}
  return data;
}
const bow=archived?.bow||await loadBowSheet150(),bowMarker='<script id="privateBow150" type="application/json"></script>';
if(!html.includes(bowMarker))throw Error('Missing optional Bowcopter marker');
const outputHtml=bow?html.replace(bowMarker,'<script id="privateBow150" type="application/json">'+JSON.stringify('data:image/png;base64,'+bow.toString('base64'))+'</script>'):html;
if(bow)console.log('Verified native Bowcopter sheet (50 frames)');
await writeFile('dist/index.html',outputHtml);
for(const [name,bytes] of verified) await writeFile(join('dist',name),bytes);
for(const name of required) verify(name,await readFile(join('dist',name)));
await writeFile('dist/release-manifest.json',JSON.stringify(manifest,null,2)+'\n');
console.log('Release '+manifest.engine+': all '+required.length+' required packs verified in dist');
