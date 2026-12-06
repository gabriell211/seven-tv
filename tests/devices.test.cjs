const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {deviceKind,createDevices}=require('../backend/auth/devices.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
const account='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',id='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',cookie='__Host-seven_tv='+'a'.repeat(64);
test('device category is bounded and does not retain raw user agent',()=>{
 for(const [ua,kind] of [['Mozilla Android TV','android-tv'],['Mozilla Android AFTMM','fire-tv'],['Mozilla Android','android'],['Mozilla Tizen','samsung-tv'],['Mozilla Web0S','lg-tv'],['Roku/DVP','roku'],['Windows NT','windows'],['', 'unknown']])assert.equal(deviceKind(ua),kind);
});
test('device store scopes revocation to owner and preserves current session',async()=>{
 const calls=[],store=createDevices({query:async(sql,args)=>{calls.push({sql,args});return {rows:[],rowCount:1}}});
 await store.list(account,cookie,2);assert.equal(calls[0].args[2],25);assert.match(calls[0].sql,/s.account_id=\$1/);
 assert.equal(await store.revoke(account,cookie,id),true);assert.match(calls[1].sql,/account_id=\$1 AND session_id=\$3/);assert.match(calls[1].sql,/token_hash<>\$2/);assert.match(calls[1].sql,/current_session.expires_at>now/);
 await store.revokeOthers(account,cookie);assert.match(calls[2].sql,/account_id=\$1 AND token_hash<>\$2/);assert.equal(await store.revoke(account,'',id),false);
});
test('device routes deny kids, cross-origin requests and invalid password',async t=>{
 let auth=null,calls=0;
 const h=createHandler({origin:'https://tv.example.test',sessions:{find:async()=>auth},accounts:{authenticate:async(u,p)=>p==='correct'?{id:account}:null},devices:{list:async()=>({items:[]}),revoke:async()=>{calls++;return true},revokeOthers:async()=>{calls++;return 2}}});
 const server=http.createServer(h);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const url='http://127.0.0.1:'+server.address().port+'/api/devices';
 const post=(body,origin='https://tv.example.test')=>fetch(url+'/revoke',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await fetch(url)).status,401);auth={id:account,username:'owner',kids:true};assert.equal((await fetch(url)).status,403);
 auth.kids=false;assert.equal((await fetch(url)).status,200);assert.equal((await post({id,password:'correct'},'https://other.example')).status,403);
 assert.equal((await post({id,allOthers:true,password:'correct'})).status,422);assert.equal((await post({id,password:'wrong'})).status,403);
 assert.equal((await post({id,password:'correct'})).status,200);
 assert.deepEqual(await (await post({allOthers:true,password:'correct'})).json(),{revoked:2});assert.equal(calls,2);
});