'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createProviderHandler,loginOriginAllowed}=require('../backend/provider/handler.cjs');
const {ProviderError}=require('../backend/provider/network.cjs');
const origin='https://tv.example.test';
const legacy={'x-seven-tv-login':'1','content-type':'application/json'};
test('legacy LG origin fallback is limited to explicit non-safelisted JSON requests',()=>{
 assert.equal(loginOriginAllowed({origin},origin),true);
 assert.equal(loginOriginAllowed(legacy,origin),true);
 assert.equal(loginOriginAllowed({...legacy,origin:'null'},origin),true);
 for(const headers of [{},{origin:'null'},{...legacy,origin:'https://other.test'},{...legacy,'sec-fetch-site':'cross-site'},{...legacy,'sec-fetch-site':'same-site'},{...legacy,'content-type':'text/plain'},{...legacy,'x-seven-tv-login':'0'}])
  assert.equal(loginOriginAllowed(headers,origin),false);
});
test('legacy login preserves origin protection, distinguishes upstream denial and never grants CORS',async t=>{
 let called=0,logs=[];
 const handler=createProviderHandler({origin,limit:()=>true,logger:m=>logs.push(m),store:{find:async()=>null},service:{login:async(user,password)=>{
  called++;
  if(user==='denied')throw new ProviderError('denied',403);
  if(user==='busy')throw new ProviderError('busy');
  if(user!=='fixture'||password!=='fixture-secret')throw new ProviderError('credentials');
  return {cookie:'fixture=1; HttpOnly; Secure; SameSite=Strict'};
 }}});
 const server=http.createServer(handler);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/api/provider/login';
 const post=(headers,user='fixture')=>fetch(url,{method:'POST',headers,body:JSON.stringify({username:user,password:'fixture-secret'})});
 const preflight=await fetch(url,{method:'OPTIONS',headers:{Origin:'null','Access-Control-Request-Method':'POST','Access-Control-Request-Headers':'x-seven-tv-login,content-type'}});
 assert.equal(preflight.ok,false);
 assert.equal(preflight.headers.has('access-control-allow-origin'),false);
 assert.equal(preflight.headers.has('access-control-allow-headers'),false);
 for(const headers of [{'content-type':'application/json',origin:'null'},{...legacy,origin:'https://other.test'},{...legacy,origin:'null','sec-fetch-site':'cross-site'}]){
  const r=await post(headers);assert.equal(r.status,403);assert.equal((await r.json()).code,'login_origin');
 }
 assert.equal(called,0);
 const r=await post({...legacy,origin:'null'});assert.equal(r.status,200);assert.equal(r.headers.has('access-control-allow-origin'),false);
 assert.match(r.headers.get('set-cookie'),/HttpOnly/);
 const denied=await post({...legacy,origin},'denied');assert.equal(denied.status,503);assert.equal((await denied.json()).code,'provider_denied');
 const busy=await post({...legacy,origin},'busy');assert.equal(busy.status,503);assert.equal((await busy.json()).code,'provider_busy');
 const bad=await post({...legacy,origin},'bad');assert.equal(bad.status,401);await bad.text();
 assert.ok(logs.includes('seven_tv_provider_login_denied_403'));
 assert.ok(logs.includes('seven_tv_provider_login_request_403'));
 assert.ok(!logs.join(' ').includes('fixture-secret'));
});

test('legacy authenticated playback requires a session and protected POST',async t=>{
 const id='12345678-1234-4234-8234-123456789abc';
 let starts=0;
 const handler=createProviderHandler({origin,playLimit:()=>true,store:{
 find:async cookie=>cookie==='fixture=1'?{id}:null,
 item:async()=>({id,title:'Synthetic video',extension:'ts',kind:'live'})
 },hls:{start:async()=>{starts++;return id}}});
 const server=http.createServer(handler);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const url='http://127.0.0.1:'+server.address().port+'/api/provider/items/'+id+'/play';
 const post=headers=>fetch(url,{method:'POST',headers,body:'{}'});
 assert.equal((await post({...legacy,origin:'null'})).status,401);
 assert.equal((await post({origin:'null',cookie:'fixture=1'})).status,403);
 assert.equal((await post({...legacy,origin:'https://other.test',cookie:'fixture=1'})).status,403);
 assert.equal(starts,0);
 const ok=await post({...legacy,origin:'null',cookie:'fixture=1'});
 assert.equal(ok.status,200);
 assert.equal((await ok.json()).type,'hls');
 assert.equal(starts,1);
});
