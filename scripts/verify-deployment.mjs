// Run from repository root: node scripts/verify-deployment.mjs https://paperwars-pied.vercel.app
// Intentionally verifies actual served bytes, not just the published manifest.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const source=await readFile('scripts/prepare-vercel.mjs','utf8');
const lock=JSON.parse(source.match(/const manifest = (\{[\s\S]*?\n\});/)[1]);
const base=new URL(process.argv[2]||'https://paperwars-pied.vercel.app');
if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||base.pathname!=='/')
  throw Error('Specify an HTTPS deployment origin with no path or credentials');
async function get(path,max) {
  const r=await fetch(new URL(path,base),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(90000)});
  if(!r.ok)throw Error(path+' HTTP '+r.status);
  const reader=r.body.getReader(),chunks=[];let length=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.byteLength;
    if(length>max)throw Error(path+' exceeds expected size');chunks.push(Buffer.from(value));}}
  finally{await reader.cancel().catch(()=>{});}
  return {bytes:Buffer.concat(chunks),type:r.headers.get('content-type')||''};
}
const {bytes:html}=await get('/',2*1024*1024);
if(!html.toString().includes("const PACK_VERSION='"+lock.engine+"'"))throw Error('Wrong deployed engine version');
const {bytes:manifest}=await get('/release-manifest.json',65536);
const remote=JSON.parse(manifest);
if(remote.engine!==lock.engine||Object.keys(remote.files||{}).length!==Object.keys(lock.files).length)
  throw Error('Wrong release manifest');
for(const [name,expected] of Object.entries(lock.files)){
  const m=remote.files[name];
  if(m?.bytes!==expected.bytes||m?.sha256!==expected.sha256)throw Error('Manifest mismatch: '+name);
  const {bytes,type}=await get('/'+name,expected.bytes);
  if(!type.includes('application/json')||bytes.length!==expected.bytes||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)
    throw Error('Deployed bytes do not match release: '+name);
  console.log('PASS '+name+' '+bytes.length+' bytes');
}
console.log('PASS '+base.origin+' '+lock.engine+' all '+Object.keys(lock.files).length+' deployed packs verified');
