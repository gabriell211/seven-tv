const test=require('node:test'),assert=require('node:assert/strict');
const {createServerDnsResolver,readApprovedOrigins}=require('../backend/sigma/dns.cjs');
const rows=[{server_id:'a',dns:'https://one.example.com/',inherited_dns:'https://general.example.com'},{server_id:'b',dns:'https://two.example.com:8443',inherited_dns:'https://general.example.com'},{server_id:'c',dns:null,inherited_dns:'https://general.example.com'}];
const resolver=(data=rows,approvedOrigins=new Map())=>createServerDnsResolver({client:{ownDns:async()=>({data})},approvedOrigins});
test('selects only exact server ID and preserves explicit HTTPS port',async()=>{
 assert.equal(await resolver().resolve('a'),'https://one.example.com');
 assert.equal(await resolver().resolve('b'),'https://two.example.com:8443');
 await assert.rejects(resolver().resolve('missing'));
});
test('never falls back to inherited general DNS; explicit confirmed override is per server',async()=>{
 await assert.rejects(resolver().resolve('c'));
 const r=resolver(rows,readApprovedOrigins('{"c":"https://confirmed.example.com"}'));
 assert.equal(await r.resolve('c'),'https://confirmed.example.com');
 assert.equal(await r.resolve('a'),'https://one.example.com');
 await assert.rejects(r.resolve('missing'));
});
test('rejects ambiguous rows, malformed response and unsafe origin values',async()=>{
 await assert.rejects(resolver([rows[0],rows[0]]).resolve('a'));
 await assert.rejects(resolver(null).resolve('a'));
 for(const dns of ['http://one.example.com','https://user:secret@one.example.com','https://one.example.com/playlist','https://one.example.com/?a=1','https://127.0.0.1','https://[::1]','https://host.local','https://localhost','https://host.example.com/#x','']){
   await assert.rejects(resolver([{server_id:'a',dns}]).resolve('a'));
 }
 assert.throws(()=>readApprovedOrigins('[]'));
 assert.throws(()=>readApprovedOrigins('{"a":"http://one.example.com"}'));
});
