const test=require('node:test'),assert=require('node:assert/strict');
const {createSigmaClient,SigmaError,BASE}=require('../backend/sigma/client.cjs');
const {mapPlans,verifyMappings}=require('../backend/sigma/plans.cjs');
function fixture(replies){
 let time=0;const waits=[],calls=[];
 const client=createSigmaClient({token:'not-a-real-token',clock:()=>time,delay:async ms=>{waits.push(ms);time+=ms},random:()=>0,fetchImpl:async(url,options)=>{
   calls.push({url,method:options.method,body:options.body?JSON.parse(options.body):undefined,headers:options.headers});
   if(!replies.length)throw Error('Unexpected network request');
   return replies.shift();
 }});
 return {client,waits,calls};
}
const res=(status,body,headers={})=>new Response(JSON.stringify(body),{status,headers});
const resource={data:{id:'hashid',username:'user',status:'ACTIVE'}};
test('exact documented routes and body; token sent only in header',async()=>{
 const f=fixture([res(200,resource),res(201,resource),res(200,resource)]);
 await f.client.customerByUsername('name + test');
 await f.client.createCustomer({server_id:'s',package_id:'p',username:'user',password:'secret'});
 await f.client.renewCustomer('id',{package_id:'p'});
 assert.equal(f.calls[0].url,BASE+'/customers/by-username/name%20%2B%20test');
 assert.equal(f.calls[1].method,'POST');assert.deepEqual(f.calls[1].body,{server_id:'s',package_id:'p',username:'user',password:'secret',connections:1});
 assert.equal(f.calls[1].headers.Authorization,'Bearer not-a-real-token');
 assert.equal(f.calls[2].url,BASE+'/customers/id/renew');
 assert.deepEqual(f.calls[2].body,{package_id:'p'});
 await assert.rejects(f.client.customer('..'));
 await assert.rejects(f.client.packages(1,101));assert.equal(f.calls.length,3);
});
test('429 preserves quota and delays next call without replay',async()=>{
 const f=fixture([res(429,{message:'limited'},{'Retry-After':'8','X-RateLimit-Limit':'120','X-RateLimit-Remaining':'0'}),res(200,resource)]);
 await assert.rejects(f.client.renewCustomer('id'),e=>e instanceof SigmaError&&e.status===429&&e.headers['retry-after']==='8');
 assert.equal(f.calls.length,1);await f.client.customer('id');assert.ok(f.waits[0]>=8000);
});
test('403 retains documented error code and does not leak provider payload',async()=>{
 const f=fixture([res(403,{error:'insufficient_scope',message:'private'})]);
 await assert.rejects(f.client.customer('id'),e=>e.code==='insufficient_scope'&&e.status===403&&!e.message.includes('private'));
});
test('network failure never replays a mutation',async()=>{
 let calls=0;const c=createSigmaClient({token:'fake',fetchImpl:async()=>{calls++;throw Error('timeout')}});
 await assert.rejects(c.createCustomer({server_id:'s',package_id:'p',username:'u',password:'p'}));assert.equal(calls,1);
});
test('configured plan mapping validates package server, duration, status and adult/trial flags',async()=>{
 const env={};for(const [name,duration] of [['MONTHLY',1],['SEMIANNUAL',6],['ANNUAL',12]]){const p='SIGMA_'+name;env[p+'_SERVER_ID']='s';env[p+'_PACKAGE_ID']=name;env[p+'_DURATION']=String(duration);env[p+'_DURATION_IN']='test-unit'}
 const plans=mapPlans(env);
 const packages=Object.values(plans).map(p=>({id:p.packageId,server_id:'s',status:'ACTIVE',is_trial:'NO',is_adult:false,duration:p.duration,duration_in:p.durationIn,connections:1}));
 const client={packages:async(page)=>({data:page===1?packages.slice(0,1):packages.slice(1),meta:{current_page:page,last_page:2}}),servers:async()=>({data:[{id:'s',status:'ACTIVE'}],meta:{current_page:1,last_page:1}})};
 assert.equal(await verifyMappings(client,plans),true);
 packages[1].is_trial='YES';await assert.rejects(verifyMappings(client,plans));
 assert.throws(()=>mapPlans({}));
});

test('own DNS uses documented unpaginated GET and rejects malformed data',async()=>{
 const f=fixture([res(200,{data:[{server_id:'s',dns:'https://stream.example.com',inherited_dns:null}]}),res(200,{data:{}})]);
 assert.equal((await f.client.ownDns()).data[0].server_id,'s');
 assert.equal(f.calls[0].url,BASE+'/me/dns');assert.equal(f.calls[0].method,'GET');
 await assert.rejects(f.client.ownDns());
});
