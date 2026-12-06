const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createHandler}=require('../backend/http/handler.cjs');
const {createAdminReadModel,pageNumber}=require('../backend/admin/read-model.cjs');
test('admin endpoints deny anonymous and ordinary users, validate page and allow admin',async t=>{
 let permitted=false,authenticated=false,calls=0;
 const handler=createHandler({origin:'https://tv.example.test',accounts:{},sessions:{find:async()=>authenticated?{id:'account'}:null},admin:{permitted:async()=>permitted,overview:async()=>{calls++;return {accounts:1}},list:async(kind,page)=>{calls++;return {items:[{kind}],page,hasNext:false}}}});
 const server=http.createServer(handler);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const get=path=>fetch('http://127.0.0.1:'+server.address().port+path);
 assert.equal((await get('/api/admin/overview')).status,401);
 authenticated=true;assert.equal((await get('/api/admin/accounts')).status,403);assert.equal(calls,0);
 permitted=true;assert.equal((await get('/api/admin/accounts?page=-1')).status,422);
 assert.equal((await get('/api/admin/unknown')).status,404);
 assert.deepEqual(await (await get('/api/admin/overview')).json(),{accounts:1});
 assert.equal((await (await get('/api/admin/review?page=2')).json()).page,2);
});
test('admin read-model validates pagination and excludes private credentials',async()=>{
 const calls=[],model=createAdminReadModel({query:async(sql,args)=>{calls.push({sql,args});return {rows:Array.from({length:26},()=>({username:'example'}))}}});
 assert.equal(pageNumber('1'),1);assert.equal(pageNumber('1001'),null);assert.equal(pageNumber('1;DROP'),null);
 const data=await model.list('orders',2);assert.equal(data.items.length,25);assert.equal(data.hasNext,true);assert.deepEqual(calls[0].args,[26,25]);assert.doesNotMatch(calls[0].sql,/password|transaction_id|invoice_slug/i);
 await assert.rejects(model.list('bad',1));await assert.rejects(model.list('orders',0));assert.equal(calls.length,1);
});