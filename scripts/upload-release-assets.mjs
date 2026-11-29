import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

if(process.platform==='win32') throw Error('Run this script from macOS, Linux or WSL');
const dir=process.argv[2];
if(!dir) throw Error('Usage: node scripts/upload-release-assets.mjs /path/to/extracted-assets');
const linked=JSON.parse(await readFile('.vercel/project.json','utf8'));
if(linked.projectId!=='prj_A7ftmjAdqVaU9rr5gPreraXph6LR') throw Error('Link the scribblehero Vercel project first');
const code=await readFile('scripts/prepare-vercel.mjs','utf8');
const manifest=JSON.parse(code.match(/const manifest = (\{[\s\S]*?\n\});/)[1]);
const verify=(name,bytes)=>{
  const expected=manifest.files[name];
  if(bytes.length!==expected.bytes||createHash('sha256').update(bytes).digest('hex')!==expected.sha256)
    throw Error(name+' does not match release lock');
};
for(const name of Object.keys(manifest.files)) verify(name,await readFile(join(dir,name)));
console.log('All local release packs match '+manifest.engine);
const tmp=await mkdtemp(join(tmpdir(),'paperwars-verify-'));
const host='uwlwxsxzyw1itocj.private.blob.vercel-storage.com';
const cli=(args)=>spawnSync('vercel',args,{stdio:'inherit',shell:false});
try{
  for(const name of Object.keys(manifest.files)){
    const pathname=manifest.engine+'/'+name;
    const url='https://'+host+'/'+pathname;
    // If the object already exists, verify and leave it unchanged.
    const file=join(tmp,name);
    const probe=cli(['blob','get',url,'--access','private','--output',file]);
    if(probe.status!==0){
      const put=cli(['blob','put',join(dir,name),'--access','private','--pathname',pathname,'--content-type','application/json']);
      if(put.status!==0) throw Error('Upload failed for '+name);
      if(cli(['blob','get',url,'--access','private','--output',file]).status!==0) throw Error('Remote verification download failed for '+name);
    }
    verify(name,await readFile(file));
    console.log('Verified remote '+pathname);
  }
} finally {await rm(tmp,{recursive:true,force:true});}
console.log('All release packs uploaded and remotely verified. Trigger a preview deployment; do not promote before testing.');
