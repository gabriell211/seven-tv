'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const {Readable}=require('node:stream'),http=require('node:http');
const {createProviderHls,ffmpegArgs}=require('../backend/provider/hls.cjs');
const {validatePlaylist}=require('../backend/live/hls.cjs');
const ffmpeg=spawnSync('ffmpeg',['-version'],{stdio:'ignore',windowsHide:true}).status===0;
const {ProviderError}=require('../backend/provider/network.cjs');
test('VOD admission reserves disk space before connecting to the provider',async t=>{
 const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'seven-tv-storage-test-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 let opened=false;const hls=createProviderHls({directory,maxVodBytes:1024**3,freeSpace:async()=>2*1024**3-1,network:{open:async()=>{opened=true;throw Error('Unexpected connection')}}});t.after(()=>hls.close());
 await assert.rejects(hls.start({id:'owner',sessionId:'session'},{id:'movie',kind:'movies',url:'https://private.test/movie'}),e=>e instanceof ProviderError&&e.code==='busy');
 assert.equal(opened,false);
});
test('VOD remux reads ahead and retains event segments, while live keeps a small moving window',()=>{
 const vod=ffmpegArgs({kind:'movies',url:'https://private.test/user/password/movie'},'/tmp/private');
 const live=ffmpegArgs({kind:'live'},'/tmp/private');
 assert.equal(vod.includes('-re'),false);assert.deepEqual(vod.slice(vod.indexOf('-readrate'),vod.indexOf('-readrate')+2),['-readrate','2']);
 assert.deepEqual(vod.slice(vod.indexOf('-hls_playlist_type'),vod.indexOf('-hls_playlist_type')+2),['-hls_playlist_type','event']);
 assert.equal(vod.includes('delete_segments+temp_file'),false);assert.equal(live.includes('-re'),true);
 assert.equal(vod.some(arg=>arg.includes('password')),false);
 assert.match(validatePlaylist('#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:4.0,\nseg-0.ts\n'),/#EXT-X-PLAYLIST-TYPE:EVENT/);
 assert.throws(()=>validatePlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:4.0,\nhttps://private.test/seg.ts\n'));
});

test('HLS preserves provider HTTP 403 and releases capacity after a denied upstream',async t=>{
 const hls=createProviderHls({maxJobs:1,network:{open:async()=>{throw new ProviderError('denied',403)}}});t.after(()=>hls.close());
 for(let i=0;i<2;i++)await assert.rejects(hls.start({id:'owner',sessionId:'session'},{id:'item',kind:'live',url:'https://media.test/live'}),e=>e instanceof ProviderError&&e.status===403);
});
test('HLS remux produces protected playlists and segments, owns jobs and cleans temporary resources',{skip:!ffmpeg},async t=>{
 const fixture=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc=size=160x90:rate=10','-t','5','-pix_fmt','yuv420p','-c:v','libx264','-g','10','-f','mpegts','pipe:1'],{encoding:null,maxBuffer:5*1024*1024,windowsHide:true});assert.equal(fixture.status,0);
 const hls=createProviderHls({network:{open:async()=>{const stream=Readable.from([fixture.stdout]);stream.statusCode=200;return stream}}});
 t.after(()=>hls.close());const owner={id:'owner',sessionId:'session'},item={id:'item',kind:'live',url:'https://private.test/user/password/live'};
 const id=await hls.start(owner,item);
 const other={...owner,sessionId:'second-device'};
 assert.equal(await hls.serve({}, {}, other,id,'index.m3u8'),false);
 assert.equal(await hls.serve({}, {}, other,id,'seg-0.ts'),false);
 assert.equal(await hls.status(other,id),null);
 await hls.stop(other,id);
 await hls.logout(other);
 for(const open of [()=>hls.start(other,item),()=>hls.start(other,{...item,id:'another'}),()=>hls.prepareDirect(other)]){
  await assert.rejects(open,e=>e instanceof ProviderError&&e.code==='busy');
 }
 assert.equal(await hls.start(owner,item),id);
 const server=http.createServer(async(req,res)=>{if(!await hls.serve(req,res,req.headers.cookie==='owner'?owner:{id:'other'},id,req.url.slice(1))){res.writeHead(404);res.end()}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const root='http://127.0.0.1:'+server.address().port;
 const r=await fetch(root+'/index.m3u8',{headers:{Cookie:'owner'}});assert.equal(r.status,200);const manifest=await r.text();assert.match(manifest,/#EXTM3U/);assert.doesNotMatch(manifest,/private|password|https:/);
 const segment=manifest.split('\n').find(line=>/^seg-\d+\.ts$/.test(line));assert.ok(segment);
 assert.equal((await fetch(root+'/'+segment,{headers:{Cookie:'owner'}})).status,200);
 assert.equal((await fetch(root+'/'+segment)).status,404);
 await hls.stop(owner,id);assert.equal((await fetch(root+'/index.m3u8',{headers:{Cookie:'owner'}})).status,404);
});
test('VOD remux serves an event playlist with retained segments',{skip:!ffmpeg},async t=>{
 const fixture=spawnSync('ffmpeg',['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc=size=160x90:rate=10','-t','9','-pix_fmt','yuv420p','-c:v','libx264','-g','10','-f','mpegts','pipe:1'],{encoding:null,maxBuffer:10*1024*1024,windowsHide:true});assert.equal(fixture.status,0);
 const hls=createProviderHls({maxVodBytes:1024**3,network:{open:async()=>{const stream=Readable.from([fixture.stdout]);stream.statusCode=200;return stream}}});t.after(()=>hls.close());
 const account={id:'vod-owner',sessionId:'vod-session'},id=await hls.start(account,{id:'vod-item',kind:'movies',url:'https://private.test/movie'});
 const server=http.createServer(async(req,res)=>{if(!await hls.serve(req,res,account,id,req.url.slice(1))){res.writeHead(404);res.end()}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const root='http://127.0.0.1:'+server.address().port;
 const manifest=await (await fetch(root+'/index.m3u8')).text();assert.match(manifest,/#EXT-X-PLAYLIST-TYPE:EVENT/);
 const first=manifest.split('\n').find(line=>/^seg-\d+\.ts$/.test(line));assert.ok(first);
 await new Promise(resolve=>setTimeout(resolve,2000));
 assert.equal((await fetch(root+'/'+first)).status,200);
});

test('live retries replace a clean EOF or a stalled playlist without taking another session', async t => {
 const { EventEmitter } = require('node:events');
 const { Writable } = require('node:stream');
 const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
 const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'seven-reopen-'));
 const owner = { id: 'owner', sessionId: 'tv' };
 const item = { id: 'channel', kind: 'live', url: 'https://media.test/live.ts' };
 let child, opens = 0, time = 1;
 const hls = createProviderHls({
  directory, maxJobs: 1, clock: () => time,
  network: { open: async () => {
   opens++;
   return Object.assign(Readable.from([]), { statusCode: 200 });
  } },
  spawnImpl: (_, args) => {
   fs.writeFileSync(args.at(-1), '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg-0.ts\n');
   child = Object.assign(new EventEmitter(), {
    stdin: new Writable({ write: (_, __, done) => done() }), exitCode: null,
    kill() { this.exitCode = 0; process.nextTick(() => this.emit('exit', 0)); },
   });
   return child;
  },
 });
 t.after(async () => { await hls.close(); fs.rmSync(directory, { recursive: true, force: true }); });
 const first = await hls.start(owner, item);
 assert.equal(await hls.start(owner, item), first);
 child.exitCode = 0;
 child.emit('exit', 0);
 await assert.rejects(hls.start({ ...owner, sessionId: 'other' }, item), e => e.code === 'busy');
 const second = await hls.start(owner, item);
 assert.notEqual(second, first);
 assert.equal(await hls.status(owner, first), null);
 time += 16000;
 assert.deepEqual(await hls.status(owner, second), { state: 'interrupted' });
 assert.notEqual(await hls.start(owner, item), second);
 assert.equal(opens, 3);
});

test('only a missing live rendition can use one alternative', async t => {
 for(const [kind,status,expected] of [['live',404,2],['live',401,1],['live',403,1],['live',503,1],['movies',404,1]]){
  const attempts = [];
  const hls = createProviderHls({
   network: { open: async url => { attempts.push(url); throw new ProviderError('denied',status); } },
   liveAlternate: async () => 'https://media.test/hd-plus.ts',
   freeSpace: async () => 12 * 1024 ** 3,
  });
  t.after(()=>hls.close());
  await assert.rejects(hls.start({id:'a',sessionId:'s'},{id:'i',kind,url:'https://media.test/hd.ts'}),
   e=>e instanceof ProviderError && e.status===status);
  assert.equal(attempts.length,expected);
  assert.equal(new Set(attempts).size,expected);
 }
});
