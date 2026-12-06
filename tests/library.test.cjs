const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createLibraryStore}=require('../backend/library/store.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
test('series query authorizes parent and episodes and preserves episode order',async()=>{
 let q;const store=createLibraryStore({query:async(sql,args)=>{q={sql,args};return {rows:[{id,seasons:[]}]}}});
 assert.deepEqual(await store.series('a',id),{id,seasons:[]});assert.deepEqual(q.args,['a',id,'a']);assert.match(q.sql,/ec.rights_until>now/);assert.match(q.sql,/c.rights_until>now/);assert.match(q.sql,/remote_status='ACTIVE'/);assert.match(q.sql,/ORDER BY episode.number/);
});
test('favorites are scoped to account and idempotent',async()=>{
 const queries=[];const store=createLibraryStore({query:async(sql,args)=>{queries.push({sql,args});return {rows:[{allowed:true}]}}});
 assert.equal(await store.add('a',id),true);await store.remove('b',id);await store.favorites('a',2);
 assert.match(queries[0].sql,/ON CONFLICT\(account_id,profile_id,catalog_id\) DO NOTHING/);assert.deepEqual(queries[1].args,['b',id,'b']);assert.match(queries[1].sql,/account_id=\$1 AND catalog_id=\$2/);assert.deepEqual(queries[2].args,['a',25,'a']);
});
test('library routes require session, exact origin on writes and valid identifiers',async t=>{
 let account=null,allowed=false;const calls=[];
 const h=createHandler({origin:'https://tv.example.test',accounts:{},sessions:{find:async()=>account},library:{series:async()=>allowed?{id,seasons:[]}:null,favorites:async()=>({items:[]}),add:async(a,i)=>{calls.push([a,i]);return allowed},remove:async(a,i)=>calls.push([a,i])}});
 const server=http.createServer(h);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port;
 assert.equal((await fetch(base+'/api/favorites')).status,401);account={id:'account'};
 assert.equal((await fetch(base+'/api/series/'+id)).status,404);allowed=true;
 assert.equal((await fetch(base+'/api/series/'+id)).status,200);
 assert.equal((await fetch(base+'/api/favorites/'+id,{method:'PUT'})).status,403);
 assert.equal((await fetch(base+'/api/favorites/'+id,{method:'PUT',headers:{Origin:'https://tv.example.test'}})).status,200);
 assert.deepEqual(calls,[['account',id]]);
 assert.equal((await fetch(base+'/api/favorites/invalid',{method:'DELETE',headers:{Origin:'https://tv.example.test'}})).status,404);
});