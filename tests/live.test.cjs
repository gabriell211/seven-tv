const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {validatePlaylist,createHlsServer}=require('../backend/live/hls.cjs');
const {createLiveStore}=require('../backend/live/store.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const valid='#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:6\n#EXT-X-MEDIA-SEQUENCE:1\n#EXTINF:6,\nseg-1.ts\n';
test('HLS rejects external references, traversal and unsupported tags',()=>{
 assert.equal(validatePlaylist(valid),valid);
 for(const malicious of [valid.replace('seg-1.ts','https://example.org/seg.ts'),valid.replace('seg-1.ts','../seg-1.ts'),valid.replace('seg-1.ts','seg-1.ts?x=1'),valid.replace('#EXTINF:6,','#EXT-X-KEY:METHOD=AES-128,URI="private"\n#EXTINF:6,'),valid.replace('seg-1.ts',''),valid+'seg-2.ts\n'])assert.throws(()=>validatePlaylist(malicious));
});
test('HLS manifest and segments are protected independently',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'seven-live-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 await fs.writeFile(path.join(dir,id+'-index.m3u8'),valid);await fs.writeFile(path.join(dir,id+'-seg-1.ts'),'012345');
 let account=null,eligible=false;
 const handler=createHandler({origin:'https://tv.example.test',accounts:{},sessions:{find:async()=>account},live:{channel:async()=>eligible?{id}:null,guide:async()=>eligible?{id,programmes:[]}:null},streamHls:await createHlsServer(dir)});
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/api/live/'+id+'/';
 assert.equal((await fetch(base+'index.m3u8')).status,401);
 account={id:'account'};assert.equal((await fetch(base+'seg-1.ts')).status,404);
 eligible=true;const manifest=await fetch(base+'index.m3u8');assert.equal(manifest.status,200);assert.equal(await manifest.text(),valid);
 const chunk=await fetch(base+'seg-1.ts',{headers:{Range:'bytes=1-2'}});assert.equal(chunk.status,206);assert.equal(await chunk.text(),'12');
 assert.equal((await fetch(base+'guide')).status,200);eligible=false;assert.equal((await fetch(base+'seg-1.ts')).status,404);
});
test('guide is bounded to current and next 24 hours and uses entitled channel',async()=>{
 let query;const store=createLiveStore({query:async(sql,args)=>{query={sql,args};return {rows:[]}}});
 assert.equal(await store.guide('account',id),null);assert.deepEqual(query.args,['account',id,'account']);assert.match(query.sql,/24 hours/);assert.match(query.sql,/rights_until>now/);assert.match(query.sql,/remote_status='ACTIVE'/);
});