const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {parseRange,createMediaServer}=require('../backend/playback/media.cjs');
const {createPlaybackStore}=require('../backend/playback/store.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
test('single byte ranges support suffix, clipping and invalid values',()=>{
 assert.equal(parseRange(undefined,100),null);
 assert.deepEqual(parseRange('bytes=10-19',100),{start:10,end:19});
 assert.deepEqual(parseRange('bytes=-10',100),{start:90,end:99});
 assert.deepEqual(parseRange('bytes=95-999',100),{start:95,end:99});
 for(const v of ['bytes=100-','bytes=9-3','bytes=-0','bytes=0-1,4-5','items=0-1','bytes=9007199254740992-'])assert.equal(parseRange(v,100),false);
});
test('private media uses session and entitlement, rejects symlinks, handles Range and HEAD',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'seven-vod-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 await fs.writeFile(path.join(dir,id+'.mp4'),Buffer.from('0123456789'));
 const streamMedia=await createMediaServer(dir);
 let account=null,allowed=false;
 const handler=createHandler({origin:'https://tv.example.test',accounts:{},sessions:{find:async()=>account},streamMedia,playback:{item:async()=>allowed?{id,title:'Fixture',duration:10,position:2}:null}});
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const url='http://127.0.0.1:'+server.address().port+'/api/playback/'+id+'/media';
 assert.equal((await fetch(url)).status,401);account={id:'account'};assert.equal((await fetch(url)).status,404);allowed=true;
 const r=await fetch(url,{headers:{Range:'bytes=2-5'}});assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 2-5/10');assert.equal(await r.text(),'2345');
 assert.equal((await fetch(url,{headers:{Range:'bytes=10-'}})).status,416);
 const head=await fetch(url,{method:'HEAD'});assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),'10');
 await fs.unlink(path.join(dir,id+'.mp4'));await fs.symlink('/etc/passwd',path.join(dir,id+'.mp4'));
 assert.equal((await fetch(url)).status,404);
});
test('watch progress is isolated by account, checks rights and duration',async()=>{
 let captured;const store=createPlaybackStore({query:async(sql,args)=>{captured={sql,args};return {rowCount:1,rows:[]}}});
 assert.equal(await store.save('account',id,10),true);assert.deepEqual(captured.args,['account',id,10,'account']);assert.match(captured.sql,/rights_until>now/);assert.match(captured.sql,/remote_status='ACTIVE'/);assert.match(captured.sql,/\$3<=m.duration_seconds/);
 assert.equal(await store.save('account',id,-1),false);assert.equal(await store.save('account','bad',10),false);
 await store.recent('account');assert.match(captured.sql,/p.account_id=\$1/);
});