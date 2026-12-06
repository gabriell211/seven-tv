const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../backend/payments/infinitepay.cjs');
const { createPaymentService } = require('../backend/payments/payment-service.cjs');
const id = 'seventv_' + 'a'.repeat(32);
const credentials = { handle: 'demo', siteUrl: 'https://seven-tv.example', apiKey: 'test-not-real-key' };
const response = body => ({ ok:true, json:async()=>body });
test('prices and callbacks are server-controlled', () => {
  assert.deepEqual(Object.values(P.PLANS).map(p=>p.amount),[2500,13000,24000]);
  const body=P.checkoutPayload({...credentials,orderId:id,plan:'semiannual',amount:1},0);
  assert.equal(body.items[0].price,13000);
  assert.equal(body.webhook_url,'https://seven-tv.example/api/infinitepay-webhook');
  assert.equal(body.options.valid_until,'1970-01-01T00:30:00.000Z');
  assert.throws(()=>P.planFor('constructor'));
  assert.throws(()=>P.checkoutPayload({...credentials,orderId:'sevendesk_123',plan:'monthly'}));
});
test('provider checkout endpoint and trusted URL', async () => {
  const url=await P.createCheckout({...credentials,orderId:id,plan:'monthly'},{apiKey:credentials.apiKey,fetchImpl:async (url,opts)=>{
    assert.equal(url,'https://api.checkout.infinitepay.io/links');
    assert.equal(JSON.parse(opts.body).items[0].price,2500);
    assert.equal(opts.redirect,'error');
    return response({url:'https://checkout.infinitepay.io/test'});
  }});
  assert.equal(url,'https://checkout.infinitepay.io/test');
  await assert.rejects(P.createCheckout({...credentials,orderId:id,plan:'monthly'},{apiKey:credentials.apiKey,fetchImpl:async()=>response({url:'https://evil.example/'})}));
});
test('unpaid and incorrect amounts never verify', async () => {
  for(const data of [{success:true,paid:false,amount:2500},{success:true,paid:true,amount:1},{success:false,paid:true,amount:2500},{success:true,paid:true,amount:'2500'}]){
    assert.equal(await P.verifyPayment({...credentials,orderId:id,transactionId:'tx',slug:'invoice',plan:'monthly'},{apiKey:credentials.apiKey,fetchImpl:async()=>response(data)}),false);
  }
});
test('reconciliation verifies through provider before atomic store', async () => {
  let records=0,calls=0;
  const orders={insert:async()=>{},find:async()=>({id,plan:'monthly',amount:2500,status:'pending'}),recordVerifiedPayment:async()=>{records++;return true}};
  const svc=createPaymentService({orders,credentials,fetchImpl:async(url,opts)=>{calls++;assert.equal(url,'https://api.checkout.infinitepay.io/payment_check');assert.equal(JSON.parse(opts.body).order_nsu,id);return response({success:true,paid:true,amount:2500})}});
  assert.deepEqual(await svc.reconcile({orderId:'other',transactionId:'tx',slug:'invoice'}),{verified:false});
  assert.equal(calls,0);
  assert.deepEqual(await svc.reconcile({orderId:id,transactionId:'tx',slug:'invoice'}),{verified:true});
  assert.equal(records,1);
});
test('checkout persists order before provider call',async()=>{
  let saved;
  const svc=createPaymentService({orders:{insert:async(o)=>{saved=o},find:async()=>null,recordVerifiedPayment:async()=>false},credentials,fetchImpl:async(url,opts)=>{assert.equal(JSON.parse(opts.body).order_nsu,saved.id);assert.equal(saved.amount,24000);return response({url:'https://checkout.infinitepay.io/test'})}});
  const result=await svc.checkout({accountId:'account',plan:'annual'});
  assert.equal(result.orderId,saved.id);
  await assert.rejects(svc.checkout({accountId:'',plan:'annual'}));
});
test('Vercel payment return and IP webhook are distinct server-controlled origins',()=>{
 const body=P.checkoutPayload({...credentials,siteUrl:'https://79.176.23.46',billingSiteUrl:'https://seven-tv-two.vercel.app',orderId:id,plan:'monthly'},0);
 assert.equal(body.redirect_url,'https://seven-tv-two.vercel.app/pagamento-retorno');
 assert.equal(body.webhook_url,'https://79.176.23.46/api/infinitepay-webhook');
 for(const url of ['http://example.org','https://example.org/checkout','https://user@example.org','https://example.org:8443','https://example.org?x=1'])assert.throws(()=>P.checkoutPayload({...credentials,billingSiteUrl:url,orderId:id,plan:'monthly'}));
});
