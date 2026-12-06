const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createCatalog}=require('../backend/catalog/read-model.cjs');
const {createMembershipSync}=require('../backend/sigma/sync.cjs');
const {SigmaError}=require('../backend/sigma/client.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
const link={customerId:'c',username:'u',serverId:'s',packageId:'p'};
const valid={id:'c',username:'u',server_id:'s',package_id:'p',status:'ACTIVE',is_trial:'NO',package_is_adult:false,expires_at:'2027-01-01T00:00:00Z'};
test('sync confirms identity and does not leak private provider fields',async()=>{
 let saved;const sync=createMembershipSync({client:{customer:async()=>({data:{...valid,password:'secret',m3u_url:'private'}})},store:{exclusive:fn=>fn({nextMembership:async()=>link,save:async(l,m)=>{saved=m}})}});
 assert.equal((await sync.runOnce()).state,'synced');assert.deepEqual(saved,{status:'ACTIVE',expiresAt:valid.expires_at});
});
test('mismatch or missing remote customer invalidates entitlement',async()=>{
 for(const customer of [async()=>({data:{...valid,package_id:'other'}}),async()=>{throw new SigmaError(404)}]){
  let invalidated=0;const sync=createMembershipSync({client:{customer},store:{exclusive:fn=>fn({nextMembership:async()=>link,invalidate:async()=>{invalidated++}})}});
  assert.ok(['review','missing'].includes((await sync.runOnce()).state));assert.equal(invalidated,1);
 }
});
test('network failure never extends verification freshness',async()=>{
 const sync=createMembershipSync({client:{customer:async()=>{throw Error('timeout')}},store:{exclusive:fn=>fn({nextMembership:async()=>link,save:async()=>assert.fail('must not save')})}});
 assert.equal((await sync.runOnce()).state,'unavailable');
});
test('catalog query binds parameters and enforces current rights and fresh subscription',async()=>{
 let statement;const catalog=createCatalog({query:async(sql,args)=>{statement={sql,args};return {rows:[{eligible:true,items:[{title:'Allowed'}]}]}}});
 assert.equal((await catalog.list('account',{kind:'movies',query:'%_a',page:2})).items[0].title,'Allowed');
 assert.deepEqual(statement.args,['account','movies','%_a',25,'account']);assert.match(statement.sql,/rights_until>now/);assert.match(statement.sql,/remote_status='ACTIVE'/);assert.match(statement.sql,/verified_at>now/);assert.doesNotMatch(statement.sql,/rights_reference|m3u_url|password/);
 await assert.rejects(catalog.list('account',{kind:'invalid'}));
});
test('catalog HTTP requires session and current entitlement',async t=>{
 let session=null,eligible=false,calls=0;
 const h=createHandler({origin:'https://tv.example.test',accounts:{},sessions:{find:async()=>session},catalog:{membership:async()=>({eligible}),list:async()=>{calls++;return {eligible,items:[]}}}});
 const server=http.createServer(h);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const get=p=>fetch('http://127.0.0.1:'+server.address().port+p);
 assert.equal((await get('/api/catalog')).status,401);session={id:'account'};assert.equal((await get('/api/catalog?kind=bad')).status,422);assert.equal((await get('/api/catalog')).status,403);eligible=true;assert.equal((await get('/api/catalog')).status,200);assert.equal(calls,2);
});