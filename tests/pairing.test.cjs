const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createPairing,codeValid,secretValid}=require('../backend/auth/pairing.cjs');
const {digest}=require('../backend/auth/sessions.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
test('activation uses distinct public code and hashed private secret',async()=>{
 const queries=[],store=createPairing({query:async(sql,args)=>{queries.push({sql,args});return {rows:[],rowCount:1}}});
 const pair=await store.start();assert.equal(codeValid(pair.code),true);assert.equal(secretValid(pair.secret),true);assert.equal(queries[1].args[0],digest(pair.secret));assert.notEqual(queries[1].args[0],pair.secret);
 assert.equal(await store.approve('account','profile',pair.code),true);assert.match(queries[2].sql,/account_id IS NULL/);assert.match(queries[2].sql,/expires_at>now/);
});
test('poll atomically consumes authorized pairing and issues hashed session',async()=>{
 const queries=[],store=createPairing({query:async(sql,args)=>{queries.push({sql,args});return {rows:[{profileId:'profile'}]}}});
 const result=await store.poll('a'.repeat(64));assert.equal(result.state,'authorized');assert.equal(result.profileId,'profile');assert.equal(queries[0].args[1],digest(result.token));assert.match(queries[0].sql,/DELETE FROM seven_tv_pairing/);assert.match(queries[0].sql,/INSERT INTO seven_tv_sessions/);
});
test('approval requires same origin, session and account password',async t=>{
 let account=null,approved=0;
 const h=createHandler({origin:'https://tv.example.test',accounts:{authenticate:async(u,p)=>p==='correct'?{id:'a'}:null},sessions:{find:async()=>account},pairing:{start:async()=>({code:'ABCDEF0123'}),poll:async()=>({state:'pending'}),approve:async(a,p,c)=>{assert.equal(p,'profile');approved++;return true}}});
 const server=http.createServer(h);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base='http://127.0.0.1:'+server.address().port+'/api/pairing/';
 const post=(path,b,origin='https://tv.example.test')=>fetch(base+path,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(b)});
 assert.equal((await post('start',{})).status,201);assert.equal((await post('poll',{secret:'invalid'})).status,422);assert.equal((await post('poll',{secret:'a'.repeat(64)})).status,200);
 assert.equal((await post('approve',{code:'ABCDEF0123',password:'correct'})).status,401);
 account={id:'a',username:'u',profileId:'profile',kids:true};
 assert.equal((await post('approve',{code:'ABCDEF0123',password:'correct'},'https://other.example')).status,403);
 assert.equal((await post('approve',{code:'ABCDEF0123',password:'wrong'})).status,403);
 assert.equal((await post('approve',{code:'ABCDEF0123',password:'correct'})).status,200);assert.equal(approved,1);
});