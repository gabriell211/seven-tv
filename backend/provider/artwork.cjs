'use strict';
const {createHash}=require('node:crypto');
const {ProviderError}=require('./network.cjs');
const {createArtworkDisk}=require('./artwork-disk.cjs');
function imageType(b){
 if(b.length>=3&&b[0]===255&&b[1]===216&&b[2]===255)return 'image/jpeg';
 if(b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')))return 'image/png';
 if(['GIF87a','GIF89a'].includes(b.subarray(0,6).toString('ascii')))return 'image/gif';
 if(b.subarray(0,4).toString('ascii')==='RIFF'&&b.subarray(8,12).toString('ascii')==='WEBP')return 'image/webp';
 if(b.subarray(4,8).toString('ascii')==='ftyp'&&/^avi[fs]/.test(b.subarray(8,12).toString('ascii')))return 'image/avif';
 throw new ProviderError('artwork');
}
function createArtwork({network,directory,maxDiskBytes=512*1024*1024,maxBytes=5*1024*1024,maxCacheBytes=32*1024*1024,maxEntries=512,maxConcurrent=6,clock=Date.now}={}){
 const disk=directory?createArtworkDisk({directory,maxBytes:maxDiskBytes,maxImageBytes:maxBytes,clock}):null;
 const cache=new Map(),failures=new Map(),inflight=new Map(),controllers=new Set(),queue=[];let bytes=0,active=0,closed=false;
 function remember(key,entry){
  if(entry.body.length<=maxCacheBytes&&!closed){
   while(cache.size&&(bytes+entry.body.length>maxCacheBytes||cache.size>=maxEntries)){const oldest=cache.keys().next().value;bytes-=cache.get(oldest).body.length;cache.delete(oldest)}
   cache.set(key,entry);bytes+=entry.body.length;
  }
  return entry;
 }
 async function slot(){if(closed)throw new ProviderError();if(active<maxConcurrent){active++;return}if(queue.length>=64)throw new ProviderError('busy');await new Promise((resolve,reject)=>queue.push({resolve,reject}));}
 function release(){const next=queue.shift();if(next)next.resolve();else active--}
 async function fetchImage(url,key){
  await slot();const controller=new AbortController();controllers.add(controller);const timer=setTimeout(()=>controller.abort(),15000);timer.unref();let response;
  try{
   response=await network.open(url,{kind:'artwork',signal:controller.signal});
   if(response.statusCode!==200||Number(response.headers['content-length']||0)>maxBytes)throw new ProviderError('artwork');
   const chunks=[];let length=0;
   for await(const chunk of response){length+=chunk.length;if(length>maxBytes)throw new ProviderError('artwork');chunks.push(chunk)}
   const body=Buffer.concat(chunks),type=imageType(body),entry={body,type,expires:clock()+6*60*60*1000};
   await disk?.put(key,body).catch(()=>{});failures.delete(key);return remember(key,entry);
  }finally{clearTimeout(timer);response?.destroy();controllers.delete(controller);release()}
 }
 return {
  ready:disk?.ready||Promise.resolve(),
  async get(url){
   if(closed)throw new ProviderError();const key=createHash('sha256').update(url).digest('hex'),hit=cache.get(key);
   if(hit&&hit.expires>clock()){cache.delete(key);cache.set(key,hit);return hit}
   if(hit){bytes-=hit.body.length;cache.delete(key)}
   if(inflight.has(key))return inflight.get(key);
   const promise=(async()=>{
    const saved=await disk?.get(key);let stale;
    if(saved)try{stale={...saved,type:imageType(saved.body)};if(saved.expires>clock())return remember(key,{...stale,expires:Math.min(saved.expires,clock()+6*60*60*1000)})}catch{}
    try{if((failures.get(key)||0)>clock())throw new ProviderError('artwork');return await fetchImage(url,key)}
    catch(error){if(failures.size>=512)failures.delete(failures.keys().next().value);failures.set(key,clock()+5*60*1000);if(stale)return remember(key,{...stale,expires:clock()+60*1000});throw error}
   })().finally(()=>inflight.delete(key));inflight.set(key,promise);return promise;
  },
  async close(){closed=true;for(const queued of queue.splice(0))queued.reject(new ProviderError());for(const c of controllers)c.abort();await Promise.allSettled([...inflight.values()]);await disk?.close();cache.clear();failures.clear();bytes=0}
 };
}
module.exports={createArtwork,imageType};
