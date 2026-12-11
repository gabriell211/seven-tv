'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createHandler}=require('../backend/http/handler.cjs');
const {createOrderStatus}=require('../backend/payments/order-status.cjs');
async function fixture(t,overrides={}){
 const handler=createHandler({origin:'https://tv.example.test',accounts:{},sessions:{find:async()=>({id:'owner'})},orderStatus:{latest:async id=>{assert.equal(id,'owner');return {state:'activating'}}},...overrides});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 return path=>fetch('http://127.0.0.1:'+server.address().port+path);
}
test('order status requires adult session and ignores client account and order identifiers',async t=>{
 for(const account of [null,{id:'owner',kids:true}]){
  const get=await fixture(t,{sessions:{find:async()=>account},orderStatus:{latest:async()=>{throw Error('must not read')}}});
  assert.equal((await get('/api/subscriptions/orders/latest')).status,account?403:401);
 }
 const get=await fixture(t),r=await get('/api/subscriptions/orders/latest?accountId=other&orderId=forged');
 assert.deepEqual(await r.json(),{state:'activating'});assert.equal(r.headers.get('cache-control'),'no-store');
});
test('order status returns only public fields and requires payment and fresh entitlement for active state',async()=>{
 const calls=[],status=createOrderStatus({query:async(sql,params)=>{calls.push({sql,params});return {rows:[]}}});
 assert.deepEqual(await status.latest('owner'),{state:'none'});
 assert.deepEqual(calls[0].params,['owner']);assert.match(calls[0].sql,/o.account_id=\$1/);
 assert.match(calls[0].sql,/verified_at>now\(\)-interval '5 minutes'/);
 assert.doesNotMatch(calls[0].sql,/transaction_id|invoice_slug|sigma_username|review_reason/);
});
test('readiness awaits database result and fails closed if worker heartbeat is absent',async t=>{
 for(const ready of [true,false]){
  const get=await fixture(t,{payments:{},checkoutReady:async()=>ready});
  assert.deepEqual(await (await get('/api/subscriptions/readiness')).json(),{checkoutEnabled:ready});
 }
 const get=await fixture(t,{payments:{},checkoutReady:async()=>{throw Error('database offline')}});
 assert.equal((await get('/api/subscriptions/readiness')).status,503);
});
