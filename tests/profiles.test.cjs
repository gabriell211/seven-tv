const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createProfiles}=require('../backend/profiles/store.cjs');
const {ageGate,profileQuery}=require('../backend/parental/policy.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
const account='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',kid='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
test('profile query binds owned profile and child gate independently of account settings',async()=>{
 let captured;await profileQuery({query:async(sql,args)=>{captured={sql,args}}},kid,'SELECT 1 WHERE '+ageGate('c',true),[account]);
 assert.deepEqual(captured.args,[account,kid]);assert.match(captured.sql,/vp.account_id=\$1 AND vp.id=\$2/);assert.match(captured.sql,/c.age_rating<=12/);assert.match(captured.sql,/ps.enabled/);
});
test('profile creation reserves one of four additional slots and selection checks ownership and adult password flag',async()=>{
 const calls=[],store=createProfiles({query:async(sql,args)=>{calls.push({sql,args});return {rowCount:1,rows:[{id:kid}]}}});
 assert.equal(await store.create(account,'',true),null);
 assert.deepEqual(await store.create(account,' Kids ',true),{id:kid});assert.match(calls[0].sql,/generate_series\(2,5\)/);assert.match(calls[0].sql,/ON CONFLICT\(account_id,slot\) DO NOTHING/);assert.equal(calls[0].args[2],'Kids');
 assert.equal(await store.select(account,'__Host-seven_tv='+'a'.repeat(64),kid,false),true);assert.match(calls[1].sql,/p.account_id=s.account_id/);assert.match(calls[1].sql,/p.kids OR \$4::boolean/);assert.equal(calls[1].args[3],false);
});
test('profile endpoints protect adult selection and reject stale favorite updates',async t=>{
 let auth={id:account,username:'owner',profileId:kid,kids:true},saved=0;
 const h=createHandler({origin:'https://tv.example.test',accounts:{authenticate:async(u,p)=>p==='correct'?{id:account}:null},sessions:{find:async()=>auth},profiles:{list:async()=>[],select:async(a,c,id,owner)=>id===kid||owner,create:async()=>({id:kid})},library:{add:async()=>{saved++;return true}}});
 const server=http.createServer(h);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const base='http://127.0.0.1:'+server.address().port;
 const post=(p,b)=>fetch(base+p,{method:'POST',headers:{Origin:'https://tv.example.test','Content-Type':'application/json'},body:JSON.stringify(b)});
 assert.equal((await post('/api/profiles/select',{id:account})).status,403);
 assert.equal((await post('/api/profiles/select',{id:account,password:'correct'})).status,200);
 assert.equal((await post('/api/profiles/select',{id:kid})).status,200);
 const put=profile=>fetch(base+'/api/favorites/'+account,{method:'PUT',headers:{Origin:'https://tv.example.test','X-Seven-TV-Profile':profile}});
 assert.equal((await put(account)).status,409);assert.equal((await put(kid)).status,200);assert.equal(saved,1);
});