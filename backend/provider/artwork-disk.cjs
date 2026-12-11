'use strict';
const fs=require('node:fs/promises');
const path=require('node:path');
const {randomBytes}=require('node:crypto');
// Only image bytes and opaque URL hashes are persisted. Authentication stays at the API.
function createArtworkDisk({directory,maxBytes=512*1024*1024,maxEntries=10000,maxImageBytes=5*1024*1024,ttl=30*86400000,clock=Date.now}={}){
 const entries=new Map();let bytes=0,tail=Promise.resolve();
 const file=key=>path.join(directory,key+'.img');
 function forget(key){const entry=entries.get(key);if(entry){bytes-=entry.size;entries.delete(key)}}
 const ready=(async()=>{
  await fs.mkdir(directory,{recursive:true,mode:0o700});
  for(const name of await fs.readdir(directory)){
   if(!/^[a-f0-9]{64}\.img$/.test(name))continue;
   const stat=await fs.lstat(path.join(directory,name));
   if(!stat.isFile()||stat.size>maxImageBytes)continue;
   entries.set(name.slice(0,64),{size:stat.size,fetched:stat.mtimeMs,used:stat.atimeMs});bytes+=stat.size;
  }
  await trim();
 })();
 async function trim(){
  if(bytes<=maxBytes&&entries.size<=maxEntries)return;
  for(const [key] of [...entries].sort((a,b)=>a[1].used-b[1].used)){
   await fs.unlink(file(key)).catch(e=>{if(e.code!=='ENOENT')throw e});forget(key);
   if(bytes<=maxBytes&&entries.size<=maxEntries)break;
  }
 }
 return {ready,
  async get(key){
   await ready;const meta=entries.get(key);if(!meta)return null;
   try{const body=await fs.readFile(file(key));if(body.length>maxImageBytes)throw Error('Image size');meta.used=clock();return {body,expires:meta.fetched+ttl}}
   catch{forget(key);return null}
  },
  put(key,body){
   const write=tail.then(async()=>{
    await ready;if(body.length>Math.min(maxImageBytes,maxBytes))return;
    const temporary=path.join(directory,key+'.'+randomBytes(8).toString('hex')+'.tmp');
    try{await fs.writeFile(temporary,body,{mode:0o600,flag:'wx'});const now=clock();await fs.utimes(temporary,new Date(now),new Date(now));await fs.rename(temporary,file(key));forget(key);entries.set(key,{size:body.length,fetched:now,used:now});bytes+=body.length;await trim()}
    finally{await fs.unlink(temporary).catch(()=>{})}
   });tail=write.catch(()=>{});return write;
  },
  async close(){await ready;await tail}
 };
}
module.exports={createArtworkDisk};
