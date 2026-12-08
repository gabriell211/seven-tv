const test=require('node:test'),assert=require('node:assert/strict');
const {createProvisioner}=require('../backend/sigma/provision.cjs');
const {SigmaError}=require('../backend/sigma/client.cjs');
const accountId='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',username='st_'+accountId.replace(/-/g,'');
const plans={monthly:{serverId:'s',packageId:'p1',duration:1,durationIn:'unit'},semiannual:{serverId:'s',packageId:'p6',duration:6,durationIn:'unit'},annual:{serverId:'s',packageId:'p12',duration:12,durationIn:'unit'}};
function fixture({linked=null,overrides={}}={}){
 const calls=[],job={id:'order',accountId,plan:'monthly'};
 const remote={id:'c',username,server_id:'s',package_id:'p1',status:'ACTIVE',is_trial:'NO',package_is_adult:false,expires_at:'2027-02-01T00:00:00Z'};
 const client={
  packages:async()=>({data:Object.values(plans).map(p=>({id:p.packageId,server_id:'s',status:'ACTIVE',is_trial:'NO',is_adult:false,duration:p.duration,duration_in:p.durationIn,connections:1})),meta:{current_page:1,last_page:1}}),
  servers:async()=>({data:[{id:'s',status:'ACTIVE'}],meta:{current_page:1,last_page:1}}),
  ownDns:async()=>({data:[{server_id:'s',dns:'https://stream.example.com',inherited_dns:'https://general.example.com'}]}),
  customerByUsername:async()=>{throw new SigmaError(404)},
  createCustomer:async body=>{calls.push(['create',body]);return {data:remote}},
  customer:async()=>({data:{...remote,expires_at:'2027-01-01T00:00:00Z'}}),
  renewCustomer:async(id,body)=>{calls.push(['renew',id,body]);return {data:remote}},
  ...overrides
 };
 const store={exclusive:async fn=>fn({claim:async()=>job,membership:async()=>linked,complete:async(j,m)=>calls.push(['complete',j.id,m]),review:async(id,reason)=>calls.push(['review',id,reason])})};
 return {calls,worker:createProvisioner({client,store,plans,dnsResolver:require('../backend/sigma/dns.cjs').createServerDnsResolver({client,approvedOrigins:new Map()}),clock:()=>Date.parse('2026-12-01'),generatePassword:()=> 'test-only-password'})};
}
test('paid provisioning creates an internal account and saves only membership metadata',async()=>{
 const f=fixture();assert.equal((await f.worker.runOnce()).state,'completed');
 assert.equal(f.calls[0][0],'create');assert.equal(f.calls[0][1].username,username);assert.equal(f.calls[0][1].package_id,'p1');
 assert.equal(f.calls[1][0],'complete');assert.equal(f.calls[1][2].customerId,'c');assert.equal('password' in f.calls[1][2],false);
});
test('existing linked membership renews the exact account',async()=>{
 const f=fixture({linked:{customerId:'c',username,serverId:'s'}});
 assert.equal((await f.worker.runOnce()).state,'completed');assert.deepEqual(f.calls[0],['renew','c',{package_id:'p1'}]);
});
test('existing unlinked remote username is sent to review without mutation',async()=>{
 const f=fixture({overrides:{customerByUsername:async()=>({data:{id:'other'}})}});
 assert.equal((await f.worker.runOnce()).state,'review');assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'review');
});
test('ambiguous timeout after creation never retries',async()=>{
 let count=0;const f=fixture({overrides:{createCustomer:async()=>{count++;throw Error('timeout')}}});
 assert.equal((await f.worker.runOnce()).state,'review');assert.equal(count,1);assert.equal(f.calls[0][0],'review');
});
test('invalid package response blocks all mutations',async()=>{
 const f=fixture({overrides:{packages:async()=>({data:[],meta:{current_page:1,last_page:1}})}});
 assert.equal((await f.worker.runOnce()).state,'review');assert.equal(f.calls.length,1);
});
test('renewal without increased expiry is sent to review',async()=>{
 const f=fixture({linked:{customerId:'c',username,serverId:'s'},overrides:{renewCustomer:async()=>({data:{id:'c',username,server_id:'s',package_id:'p1',status:'ACTIVE',is_trial:'NO',package_is_adult:false,expires_at:'2027-01-01T00:00:00Z'}})}});
 assert.equal((await f.worker.runOnce()).state,'review');assert.equal(f.calls[0][0],'review');
});
test('missing specific DNS blocks provisioning without consuming credits',async()=>{
 const f=fixture({overrides:{ownDns:async()=>({data:[{server_id:'s',dns:null,inherited_dns:'https://general.example.com'}]})}});
 assert.equal((await f.worker.runOnce()).state,'review');
 assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'review');
});
test('DNS from another server cannot be used for renewal',async()=>{
 const f=fixture({linked:{customerId:'c',username,serverId:'s'},overrides:{ownDns:async()=>({data:[{server_id:'other',dns:'https://other.example.com'}]})}});
 assert.equal((await f.worker.runOnce()).state,'review');
 assert.equal(f.calls.length,1);assert.equal(f.calls[0][0],'review');
});
