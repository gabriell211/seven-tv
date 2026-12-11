'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{Readable}=require('node:stream');
const {createArtwork,imageType}=require('../backend/provider/artwork.cjs');
const {parseM3u}=require('../backend/provider/m3u.cjs');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jqmsAAAAASUVORK5CYII=','base64');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
function response(body=png,headers={}){const r=Readable.from([body]);r.statusCode=200;r.headers=headers;return r}
test('playlist artwork is optional, validated independently and cannot invalidate playable media',async()=>{
 const input='#EXTM3U\n#EXTINF:-1 tvg-logo="https://images.test/poster.png" group-title="Drama",Movie\nhttps://media.test/movie/demo/pass/1.mp4\n#EXTINF:-1 tvg-logo="http://127.0.0.1/private",Other\nhttps://media.test/movie/demo/pass/2.mp4\n';
 const entries=[];for await(const e of parseM3u(Readable.from([Buffer.from(input)]),{validateArtwork:u=>{if(new URL(u).hostname!=='images.test')throw Error()}}))entries.push(e);
 assert.equal(entries[0].artworkUrl,'https://images.test/poster.png');assert.equal(entries[1].artworkUrl,null);assert.equal(entries.length,2);assert.equal('logo' in entries[0],false);
});
test('artwork shares in-flight requests and caches validated raster images',async t=>{
 let calls=0;const art=createArtwork({network:{open:async(url,options)=>{calls++;assert.equal(options.kind,'artwork');assert.equal(options.headers,undefined);return response()}}});t.after(()=>art.close());
 const [a,b]=await Promise.all([art.get('https://images.test/cover'),art.get('https://images.test/cover')]);assert.equal(calls,1);assert.deepEqual(a.body,png);assert.equal(a.type,'image/png');assert.equal(a,b);
 await art.get('https://images.test/cover');assert.equal(calls,1);
});
test('artwork rejects HTML/SVG, declared or streamed oversized responses and expires its cache',async t=>{
 assert.throws(()=>imageType(Buffer.from('<svg/>')));assert.throws(()=>imageType(Buffer.from('<html>')));
 for(const value of [response(Buffer.from('<html>')),response(png,{'content-length':'9999'}),response(Buffer.alloc(200))]){
  const art=createArtwork({maxBytes:100,network:{open:async()=>value}});t.after(()=>art.close());await assert.rejects(art.get('https://images.test/cover'));
 }
 let now=0,calls=0;const art=createArtwork({clock:()=>now,maxCacheBytes:png.length,network:{open:async()=>{calls++;return response()}}});t.after(()=>art.close());
 await art.get('https://images.test/1');await art.get('https://images.test/2');await art.get('https://images.test/1');assert.equal(calls,3);
 now=7*60*60*1000;await art.get('https://images.test/1');assert.equal(calls,4);
});
test('artwork limits upstream concurrency and cancels queued work on shutdown',async()=>{
 let active=0,maximum=0;const art=createArtwork({maxConcurrent:2,network:{open:async(url,{signal})=>{active++;maximum=Math.max(active,maximum);try{return await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))}finally{active--}}}});
 const all=Promise.allSettled(Array.from({length:5},(_,i)=>art.get('https://images.test/'+i)));
 await new Promise(r=>setImmediate(r));assert.equal(maximum,2);await art.close();assert.ok((await all).every(r=>r.status==='rejected'));assert.equal(active,0);await assert.rejects(art.get('https://images.test/closed'));
});

test('downloaded artwork survives a process restart and remains available if an expired source fails',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'seven-art-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 let now=Date.now(),calls=0;const first=createArtwork({directory,clock:()=>now,network:{open:async()=>{calls++;return response()}}});
 await first.get('https://images.test/cover');await first.close();assert.equal(calls,1);
 const files=await fs.readdir(directory);assert.equal(files.length,1);assert.match(files[0],/^[a-f0-9]{64}\.img$/);
 const second=createArtwork({directory,clock:()=>now,network:{open:async()=>{calls++;throw Error('offline')}}});
 assert.deepEqual((await second.get('https://images.test/cover')).body,png);assert.equal(calls,1);
 now+=31*86400000;assert.deepEqual((await second.get('https://images.test/cover')).body,png);assert.equal(calls,2);await second.close();
});

test('persistent artwork evicts old files within its disk budget and retries missing sources with backoff',async t=>{
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'seven-art-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 let calls=0,now=Date.now();const art=createArtwork({directory,maxDiskBytes:png.length,clock:()=>now,maxCacheBytes:0,network:{open:async url=>{calls++;if(url.endsWith('missing'))throw Error('offline');return response()}}});
 await art.get('https://images.test/1');now+=1000;await art.get('https://images.test/2');assert.equal((await fs.readdir(directory)).filter(n=>n.endsWith('.img')).length,1);
 await art.get('https://images.test/1');assert.equal(calls,3);
 await assert.rejects(art.get('https://images.test/missing'));await assert.rejects(art.get('https://images.test/missing'));assert.equal(calls,4);
 now+=6*60000;await assert.rejects(art.get('https://images.test/missing'));assert.equal(calls,5);await art.close();
});
