'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const {Readable}=require('node:stream'),http=require('node:http');
const {createProviderHls}=require('../backend/provider/hls.cjs');
const ffmpeg=spawnSync('ffmpeg',['-version'],{stdio:'ignore',windowsHide:true}).status===0;
const {ProviderError}=require('../backend/provider/network.cjs');

test('HLS preserves provider HTTP 403 and releases capacity after a denied upstream',async t=>{
 const hls=createProviderHls({maxJobs:1,network:{open:async()=>{throw new ProviderError('denied',403)}}});t.after(()=>hls.close());
 for(let i=0;i<2;i++)await assert.rejects(hls.start({id:'owner',sessionId:'session'},{id:'item',kind:'live',url:'https://media.test/live'}),e=>e instanceof ProviderError&&e.status===403);
});
test('HLS remux produces protected playlists and segments, owns jobs and cleans temporary resources',{skip:!ffmpeg},async t=>{
 const fixture=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc=size=160x90:rate=10','-t','5','-pix_fmt','yuv420p','-c:v','libx264','-g','10','-f','mpegts','pipe:1'],{encoding:null,maxBuffer:5*1024*1024,windowsHide:true});assert.equal(fixture.status,0);
 const hls=createProviderHls({network:{open:async()=>{const stream=Readable.from([fixture.stdout]);stream.statusCode=200;return stream}}});
 t.after(()=>hls.close());const owner={id:'owner',sessionId:'session'},item={id:'item',kind:'live',url:'https://private.test/user/password/live'};
 const id=await hls.start(owner,item);
 const server=http.createServer(async(req,res)=>{if(!await hls.serve(req,res,req.headers.cookie==='owner'?owner:{id:'other'},id,req.url.slice(1))){res.writeHead(404);res.end()}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const root='http://127.0.0.1:'+server.address().port;
 const r=await fetch(root+'/index.m3u8',{headers:{Cookie:'owner'}});assert.equal(r.status,200);const manifest=await r.text();assert.match(manifest,/#EXTM3U/);assert.doesNotMatch(manifest,/private|password|https:/);
 const segment=manifest.split('\n').find(line=>/^seg-\d+\.ts$/.test(line));assert.ok(segment);
 assert.equal((await fetch(root+'/'+segment,{headers:{Cookie:'owner'}})).status,200);
 assert.equal((await fetch(root+'/'+segment)).status,404);
 await hls.stop(owner,id);assert.equal((await fetch(root+'/index.m3u8',{headers:{Cookie:'owner'}})).status,404);
});
