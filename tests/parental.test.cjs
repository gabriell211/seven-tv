const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {createParental,ageGate,validPin}=require('../backend/parental/policy.cjs');
const {createHandler}=require('../backend/http/handler.cjs');
test('age gate blocks unknown and higher classifications and rejects invalid aliases',()=>{
 assert.match(ageGate('c'),/c.age_rating IS NULL OR c.age_rating>ps.max_age/);
 assert.match(ageGate('c'),/ps.account_id=\$1 AND ps.enabled/);
 assert.throws(()=>ageGate('c;drop'));assert.equal(validPin('001234'),true);assert.equal(validPin(123456),false);
});
test('parental settings require existing PIN and never expose PIN hash',async()=>{
 let row=null;
 const pool={query:async(sql,args)=>{
  if(sql.startsWith('SELECT pin_hash'))return {rows:row?[{pin_hash:row.pin_hash}]:[]};
  if(sql.startsWith('SELECT enabled'))return {rows:row?[row]:[]};
  if(sql.startsWith('INSERT')){row={enabled:args[1],max_age:args[2],pin_hash:args[3]};return {rowCount:1}}
  if(sql.startsWith('UPDATE')){if(row.pin_hash!==args[4])return {rowCount:0};row={enabled:args[1],max_age:args[2],pin_hash:args[3]};return {rowCount:1}}
  throw Error('unexpected query');
 }};
 const policy=createParental(pool);
 assert.deepEqual(await policy.settings('a'),{enabled:false,maxAge:12,hasPin:false});
 assert.equal((await policy.configure('a',{enabled:true,maxAge:12,pin:'001234'})).status,'ok');
 assert.notEqual(row.pin_hash,'001234');assert.match(row.pin_hash,/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/);
 assert.equal((await policy.configure('a',{enabled:false,maxAge:18,pin:'111111'})).status,'denied');
 assert.equal((await policy.configure('a',{enabled:false,maxAge:18,pin:'001234'})).status,'ok');
 assert.deepEqual(await policy.settings('a'),{enabled:false,maxAge:18,hasPin:true});
 assert.equal((await policy.configure('a',{enabled:true,maxAge:11,pin:'001234'})).status,'invalid');
});
test('settings writes require session, same origin and account password',async t=>{
 let account=null,calls=0;
 const h=createHandler({origin:'https://tv.example.test',accounts:{authenticate:async(u,p)=>p==='correct'?{id:'a'}:null},sessions:{find:async()=>account},parental:{settings:async()=>({enabled:true}),configure:async()=>{calls++;return {status:'ok'}}}});
 const server=http.createServer(h);await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
 const url='http://127.0.0.1:'+server.address().port+'/api/parental';
 assert.equal((await fetch(url)).status,401);account={id:'a',username:'owner'};
 const put=(p,origin='https://tv.example.test')=>fetch(url,{method:'PUT',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({password:p,enabled:true,maxAge:12,pin:'001234'})});
 assert.equal((await put('correct','https://other.example')).status,403);
 assert.equal((await put('bad')).status,403);
 assert.equal((await put('correct')).status,200);assert.equal(calls,1);
 for(let i=0;i<3;i++)assert.equal((await put('bad')).status,403);
 assert.equal((await put('correct')).status,429);assert.equal(calls,1);
});