'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createWorker}=require('../backend/sigma/worker.cjs');
function fixture(overrides={}){
 const reports=[],calls=[],waits=[];let now=1000;
 const plans=Object.fromEntries(['monthly','semiannual','annual'].map((code,i)=>[code,{serverId:'s',packageId:'p'+i,duration:i+1,durationIn:'unit'}]));
 const client={packages:async()=>{calls.push('packages');return {data:Object.values(plans).map(p=>({id:p.packageId,server_id:'s',status:'ACTIVE',is_trial:'NO',is_adult:false,duration:p.duration,duration_in:'unit',connections:1})),meta:{current_page:1,last_page:1}}},servers:async()=>({data:[{id:'s',status:'ACTIVE'}],meta:{current_page:1,last_page:1}})};
 const store={exclusive:fn=>fn({report:async value=>reports.push(value)}),stop:async()=>calls.push('stopped')};
 const options={client,plans,store,dnsResolver:{resolve:async()=>calls.push('dns')},provisioner:{runOnce:async()=>{calls.push('provision');return {state:'idle'}}},sync:{runOnce:async()=>{calls.push('sync');return {state:'synced'}}},clock:()=>now,wait:async ms=>waits.push(ms),...overrides};
 return {worker:createWorker(options),reports,calls,waits,advance:ms=>now+=ms};
}
test('worker verifies plans and DNS before paid work, refreshes memberships and spaces turns',async()=>{
 const f=fixture();assert.equal((await f.worker.tick()).state,'ready');
 assert.deepEqual(f.calls,['packages','dns','provision','sync']);assert.deepEqual(f.reports,[true]);assert.deepEqual(f.waits,[550]);
 await f.worker.tick();assert.equal(f.calls.filter(x=>x==='packages').length,1);
 f.advance(60000);await f.worker.tick();assert.equal(f.calls.filter(x=>x==='packages').length,2);
});
test('mapping or DNS failure disables checkout and still refreshes existing memberships',async()=>{
 const f=fixture({dnsResolver:{resolve:async()=>{throw Error('private upstream body')}}});
 assert.equal((await f.worker.tick()).state,'unavailable');assert.deepEqual(f.reports,[false]);
 assert.equal(f.calls.includes('provision'),false);assert.equal(f.calls.includes('sync'),true);
});
test('upstream sync outage closes checkout and forces revalidation next turn',async()=>{
 const f=fixture({sync:{runOnce:async()=>({state:'unavailable'})}});
 await f.worker.tick();await f.worker.tick();assert.deepEqual(f.reports,[false,false]);
 assert.equal(f.calls.filter(x=>x==='packages').length,2);
});
test('overlapping timers and competing worker lock never run duplicate jobs',async()=>{
 let release;const held=new Promise(resolve=>release=resolve);
 const f=fixture({provisioner:{runOnce:async()=>{await held;return {state:'idle'}}}});
 const first=f.worker.tick();assert.equal((await f.worker.tick()).state,'busy');release();await first;
 const g=fixture({store:{exclusive:async()=>({state:'busy'})}});assert.equal((await g.worker.tick()).state,'busy');assert.deepEqual(g.calls,[]);
});
test('shutdown waits for in-flight turn then withdraws readiness and does not claim another job',async()=>{
 const controller=new AbortController();let provisions=0,stops=0;
 const f=fixture({provisioner:{runOnce:async()=>{provisions++;controller.abort();return {state:'completed'}}},store:{exclusive:fn=>fn({report:async()=>{}}),stop:async()=>stops++}});
 await f.worker.run(controller.signal);assert.equal(provisions,1);assert.equal(stops,1);assert.equal((await f.worker.tick()).state,'stopped');
});
