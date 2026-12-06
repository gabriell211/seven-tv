const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createHandler,createLimiter}=require('../backend/http/handler.cjs');
const {createSessions,tokenFrom,digest}=require('../backend/auth/sessions.cjs');
const origin='https://tv.example.test';
async function fixture(t,overrides={}){
 let calls=0;
 const handler=createHandler({origin,accounts:{authenticate:async(u,p)=>u==='test'&&p==='password123'?{id:'account',username:'test'}:null,register:async()=>{throw Error('registration must not run')}},sessions:{issue:async()=>{calls++;return '__Host-seven_tv=test; Secure; HttpOnly'},find:async()=>null,revoke:async()=> '__Host-seven_tv=; Max-Age=0'},...overrides});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base='http://127.0.0.1:'+server.address().port;
 return {get:path=>fetch(base+path),post:(path,body,site=origin)=>fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json',Origin:site},body:JSON.stringify(body)}),calls:()=>calls};
}
test('checkout disabled by default and cannot create accounts',async t=>{
 const f=await fixture(t);assert.deepEqual(await (await f.get('/api/subscriptions/readiness')).json(),{checkoutEnabled:false});
 assert.equal((await f.post('/api/subscriptions/checkout',{username:'test',password:'password123',plan:'monthly'})).status,503);
});
test('login rejects forged origin and wrong password; issues secure session',async t=>{
 const f=await fixture(t);assert.equal((await f.post('/api/auth/login',{username:'test',password:'password123'},'https://other.example')).status,403);
 assert.equal((await f.post('/api/auth/login',{username:'test',password:'wrong'})).status,401);
 const r=await f.post('/api/auth/login',{username:'test',password:'password123'});assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.equal((await r.json()).streamingEnabled,false);assert.equal(f.calls(),1);
 assert.equal((await f.get('/api/auth/me')).status,401);
});
test('webhook ignores forged payload and checks only verified payments',async t=>{
 let n=0;const f=await fixture(t,{payments:{reconcile:async data=>{n++;assert.equal(data.transactionId,'tx');return {verified:false}}}});
 assert.equal((await f.post('/api/infinitepay-webhook',{order_nsu:'other'})).status,422);
 assert.equal((await f.post('/api/infinitepay-webhook',{order_nsu:'seventv_'+'a'.repeat(32),transaction_nsu:'tx',invoice_slug:'slug',paid:true})).status,409);assert.equal(n,1);
});
test('session stores token digest, checks expiry and revokes',async()=>{
 const calls=[],pool={query:async(sql,params)=>{calls.push({sql,params});return {rows:[]}}};
 const sessions=createSessions(pool),cookie=await sessions.issue('account'),token=tokenFrom(cookie);
 assert.match(cookie,/Secure; SameSite=Strict/);assert.equal(token.length,64);assert.equal(calls[0].params[0],digest(token));assert.notEqual(calls[0].params[0],token);
 await sessions.find(cookie);assert.match(calls[1].sql,/expires_at>now/);
 await sessions.revoke(cookie);assert.match(calls[2].sql,/DELETE/);
 assert.equal(tokenFrom(cookie+'; '+cookie),null);
});
test('limiter is bounded and expires',()=>{let now=0;const limit=createLimiter({limit:2,maxKeys:1,clock:()=>now});assert.equal(limit('a'),true);assert.equal(limit('a'),true);assert.equal(limit('a'),false);assert.equal(limit('b'),false);now=60001;assert.equal(limit('b'),true)});
