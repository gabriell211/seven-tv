const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {createTrackStore,createSubtitleServer}=require('../backend/playback/tracks.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',track='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',nextId='cccccccc-cccc-4ccc-cccc-cccccccccccc';
test('subtitle and next episode queries enforce title and parent rights',async()=>{
 const calls=[],store=createTrackStore({query:async(sql,args)=>{calls.push({sql,args});return {rows:[]}}});
 await store.subtitles('account',id);await store.subtitle('account',id,track);await store.next('account',id);
 assert.deepEqual(calls[1].args,['account',id,track,'account']);assert.match(calls[1].sql,/t.enabled/);assert.match(calls[1].sql,/p.rights_until<=now/);assert.match(calls[2].sql,/ORDER BY s.number,e.number LIMIT 1/);
 for(const q of calls){assert.match(q.sql,/remote_status='ACTIVE'/);assert.match(q.sql,/c.rights_until>now/)}
});
test('protected WebVTT response and next episode metadata',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'seven-vtt-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const filename=path.join(dir,id+'-'+track+'.vtt'),valid='WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nTest\n';
 await fs.writeFile(filename,valid);
 let account=null,eligible=false;
 const handler=createHandler({origin:'https://tv.example.test',accounts:{},sessions:{find:async()=>account},playback:{item:async()=>eligible?{id,title:'Test',duration:10,position:0}:null},streamMedia:()=>{},tracks:{subtitles:async()=>[{id:track,language:'pt-BR',label:'Português',kind:'subtitles'}],next:async()=>({id:nextId,title:'Next'}),subtitle:async()=>eligible?{id:track}:null},streamSubtitle:await createSubtitleServer(dir)});
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port+'/api/playback/'+id;
 assert.equal((await fetch(base+'/subtitle/'+track)).status,401);
 account={id:'account'};assert.equal((await fetch(base+'/subtitle/'+track)).status,404);
 eligible=true;
 const info=await (await fetch(base+'/info')).json();assert.equal(info.next.id,nextId);assert.equal(info.subtitles[0].id,track);
 const response=await fetch(base+'/subtitle/'+track);assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/^text\/vtt/);assert.equal(await response.text(),valid);
 assert.equal((await fetch(base+'/subtitle/'+track,{method:'HEAD'})).status,200);
 await fs.writeFile(filename,'invalid data');assert.equal((await fetch(base+'/subtitle/'+track)).status,404);
 await fs.unlink(filename);await fs.symlink('/etc/passwd',filename);assert.equal((await fetch(base+'/subtitle/'+track)).status,404);
});
