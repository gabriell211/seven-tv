'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../apps/web/order-status.js'),'utf8');
async function fixture(statusCode,state){
 const nodes={status:{textContent:''},library:{hidden:true},refresh:{addEventListener(){}}},calls=[],timers=[];
 vm.runInNewContext(script,{document:{getElementById:id=>nodes[id]},window:{addEventListener(){}},fetch:async(url,options)=>{calls.push({url,options});return {ok:statusCode===200,status:statusCode,json:async()=>({state})}},setTimeout:(fn,ms)=>timers.push(ms),clearTimeout(){}});
 await new Promise(resolve=>setImmediate(resolve));return {nodes,calls,timers};
}
test('payment return only reads authenticated server status; forged return parameters cannot activate',async()=>{
 const f=await fixture(200,'awaiting_payment');assert.equal(f.nodes.library.hidden,true);assert.match(f.nodes.status.textContent,/Aguardando/);
 assert.equal(f.calls[0].url,'/api/subscriptions/orders/latest');assert.equal(f.calls[0].options.credentials,'same-origin');assert.equal(f.calls[0].options.method,undefined);assert.deepEqual(f.timers,[10000]);
});
test('only confirmed active state exposes library and terminal states stop polling',async()=>{
 for(const state of ['active','review','none']){const f=await fixture(200,state);assert.equal(f.nodes.library.hidden,state!=='active');assert.deepEqual(f.timers,[])}
 for(const statusCode of [401,403,503]){const f=await fixture(statusCode,'active');assert.equal(f.nodes.library.hidden,true);assert.deepEqual(f.timers,[])}
 const f=await fixture(200,'constructor');assert.equal(f.nodes.library.hidden,true);assert.match(f.nodes.status.textContent,/Não foi possível/);
});
