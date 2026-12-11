'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const script=fs.readFileSync(path.join(__dirname,'../apps/web/subscription.js'),'utf8');
const response=(status,data)=>({status,ok:status>=200&&status<300,json:async()=>data});
async function fixture({readiness=true,checkout=response(201,{url:'https://checkout.infinitepay.com.br/test'}),plan='monthly'}={}){
  const calls=[],navigations=[],nodes={status:{textContent:''},pay:{disabled:true},username:{value:'test'},password:{value:'password123'},confirm:{value:'password123'}};
  let submit,resets=0;
  nodes.subscribe={addEventListener:(name,fn)=>{assert.equal(name,'submit');submit=fn},querySelector:()=>plan===null?null:{value:plan},reset:()=>resets++};
  vm.runInNewContext(script,{document:{getElementById:id=>nodes[id]},URL,location:{assign:url=>navigations.push(url)},fetch:async(url,opts)=>{
    calls.push({url,opts});
    if(url.endsWith('/readiness')){if(readiness instanceof Error)throw readiness;return response(200,{checkoutEnabled:readiness})}
    if(checkout instanceof Error)throw checkout;return checkout;
  }});
  await new Promise(resolve=>setImmediate(resolve));
  return {nodes,calls,navigations,submit:()=>submit({preventDefault(){}}),resets:()=>resets};
}
test('disabled or unreachable readiness prevents any checkout request',async()=>{
  for(const readiness of [false,'true',new Error('offline')]){
    const f=await fixture({readiness});await f.submit();assert.equal(f.nodes.pay.disabled,true);assert.equal(f.calls.length,1);
  }
});
test('an ambiguous payment response locks the form and does not resubmit',async()=>{
  for(const checkout of [response(503,{}),response(500,{}),response(201,{url:'https://evil.example/'}),new Error('offline')]){
    const f=await fixture({checkout});await f.submit();await f.submit();assert.equal(f.calls.length,2);assert.equal(f.nodes.pay.disabled,true);assert.equal(f.navigations.length,0);
  }
});
test('validation and account conflicts allow correction but rate limiting does not',async()=>{
  for(const status of [422,409,429]){
    const f=await fixture({checkout:response(status,{})});await f.submit();assert.equal(f.nodes.pay.disabled,status===429);
  }
});
test('missing plan or mismatched passwords never submit',async()=>{
  const f=await fixture({plan:null});await f.submit();assert.equal(f.calls.length,1);
  const g=await fixture();g.nodes.confirm.value='different';await g.submit();assert.equal(g.calls.length,1);
});
test('successful checkout navigates once only to either approved HTTPS host',async()=>{
  for(const host of ['checkout.infinitepay.io','checkout.infinitepay.com.br']){
    const url='https://'+host+'/test',f=await fixture({checkout:response(201,{url})});
    await Promise.all([f.submit(),f.submit()]);assert.equal(f.calls.length,2);assert.deepEqual(f.navigations,[url]);assert.equal(f.resets(),1);
  }
});
