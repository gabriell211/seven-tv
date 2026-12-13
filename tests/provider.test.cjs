'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Readable}=require('node:stream'),{EventEmitter}=require('node:events');
const {randomBytes}=require('node:crypto');
const {createVault}=require('../backend/provider/vault.cjs');
const {parseM3u,sameCredentials}=require('../backend/provider/m3u.cjs');
const {createProviderNetwork,publicAddress,ProviderError}=require('../backend/provider/network.cjs');
const {createProviderService}=require('../backend/provider/service.cjs');
const {cursorFrom}=require('../backend/provider/store.cjs');
const playlist='#EXTM3U\n#EXTINF:-1 group-title="Canal, notícias",Canal de teste\nhttps://media.test/demo/pass/123\n#EXTINF:-1 group-title="Drama",Série de teste S01 E02\nhttps://media.test/series/demo/pass/45.mp4\n';
test('streaming M3U parser handles split UTF-8, commas in attributes and series without exposing URLs in metadata fields',async()=>{
 const bytes=Buffer.from(playlist),chunks=[];for(let i=0;i<bytes.length;i+=3)chunks.push(bytes.subarray(i,i+3));
 const entries=[];for await(const entry of parseM3u(Readable.from(chunks)))entries.push(entry);
 assert.equal(entries.length,2);assert.equal(entries[0].category,'Canal, notícias');assert.equal(entries[0].kind,'live');
 assert.equal(entries[1].seriesTitle,'Série de teste');assert.equal(entries[1].season,1);assert.equal(entries[1].episode,2);
 assert.equal(sameCredentials(entries[0].url,'demo','pass'),true);assert.equal(sameCredentials(entries[0].url,'demo','other'),false);
});
test('channel categories retain group-title and accept EXTGRP when no group-title exists',async()=>{
 const source='#EXTM3U\n#EXTINF:-1 GROUP-TITLE="Esportes, Brasil",Canal A\n#EXTGRP:Ignorar\nhttps://media.test/live/demo/pass/1.ts\n#EXTINF:-1,Canal B\n#EXTGRP: Notícias locais \nhttps://media.test/live/demo/pass/2.ts\n#EXTINF:-1,Canal C\nhttps://media.test/live/demo/pass/3.ts\n#EXTINF:-1 group-title=Documentários,Canal D\nhttps://media.test/live/demo/pass/4.ts\n#EXTINF:-1 group-title=\'Música, Brasil\',Canal E\nhttps://media.test/live/demo/pass/5.ts\n';
 const entries=[];for await(const entry of parseM3u(Readable.from([Buffer.from(source)])))entries.push(entry);
 assert.deepEqual(entries.map(item=>item.category),['Esportes, Brasil','Notícias locais','Outros','Documentários','Música, Brasil']);
 assert.ok(entries.every(item=>item.kind==='live'));
});
test('parser rejects HTML, empty catalogs, trailing metadata and resource or size limits',async()=>{
 for(const text of ['<html>denied</html>','#EXTM3U\n','#EXTM3U\n#EXTINF:-1,Missing\n'])await assert.rejects(async()=>{for await(const entry of parseM3u(Readable.from([Buffer.from(text)])))void entry});
 await assert.rejects(async()=>{for await(const entry of parseM3u(Readable.from([Buffer.from(playlist)]),{maxEntries:1}))void entry});
 await assert.rejects(async()=>{for await(const entry of parseM3u(Readable.from([Buffer.from(playlist)]),{maxBytes:10}))void entry});
});
test('provider vault is randomized, bound to the account and detects tampering',()=>{
 const vault=createVault(randomBytes(32)),plain='private-credential',a=vault.seal(plain,'account-a'),b=vault.seal(plain,'account-a');
 assert.notEqual(a,b);assert.equal(vault.open(a,'account-a'),plain);assert.throws(()=>vault.open(a,'account-b'));
 const changed=Buffer.from(a,'base64');changed[13]^=1;assert.throws(()=>vault.open(changed.toString('base64'),'account-a'));
 assert.equal(vault.id('stable'),vault.id('stable'));assert.equal(a.includes(plain),false);
});
test('public address policy blocks private, loopback, metadata and mapped IPv6 addresses',()=>{
 for(const address of ['127.0.0.1','10.1.2.3','169.254.169.254','192.168.1.2','100.64.0.1','::1','::ffff:127.0.0.1','fd00::1','2001:db8::1','2002:7f00:1::'])assert.equal(publicAddress(address),false,address);
 for(const address of ['8.8.8.8','93.184.216.34','2606:4700:4700::1111'])assert.equal(publicAddress(address),true,address);
});
function networkFixture(responses,lookup=async()=>[{address:'93.184.216.34',family:4}],config={}){
 const calls=[];
 const network=createProviderNetwork({sourceOrigin:'https://source.test',playlistHosts:['media.test'],mediaHosts:['media.test'],redirectHosts:['*.cdn.test'],...config,lookup,requestImpl:(url,options,done)=>{
  const req=new EventEmitter();req.setTimeout=()=>{};req.end=()=>queueMicrotask(()=>{const value=responses.shift();const stream=Readable.from([Buffer.from(value.body||'media')]);stream.statusCode=value.status;stream.headers=value.headers||{};calls.push({url,options});done(stream)});return req;
 }});
 return {network,calls};
}
test('network pins DNS, identifies SevenTV, forwards only Range and follows approved CDN redirects',async()=>{
 const f=networkFixture([{status:302,headers:{location:'https://edge.cdn.test/video'}},{status:206,headers:{'content-type':'video/mp4'}}]);
 const r=await f.network.open('https://media.test/demo/pass/123',{range:'bytes=0-1023'});r.destroy();
 assert.equal(f.calls.length,2);assert.deepEqual(f.calls[1].options.headers,{'User-Agent':'SevenTV/0.1',Accept:'*/*',Range:'bytes=0-1023'});
 await new Promise((resolve,reject)=>f.calls[0].options.lookup('media.test',{},(error,address,family)=>{try{assert.equal(address,'93.184.216.34');assert.equal(family,4);resolve()}catch(e){reject(e)}}));
});
test('network rejects SSRF, unsafe redirects, mixed DNS answers and arbitrary ports before requesting',async()=>{
 for(const target of ['https://127.0.0.1/','https://media.test:22/','file:///etc/passwd','https://user:pass@media.test/']){
  const f=networkFixture([]);await assert.rejects(f.network.open(target));assert.equal(f.calls.length,0);
 }
 const f=networkFixture([{status:302,headers:{location:'https://169.254.169.254/private'}}]);await assert.rejects(f.network.open('https://media.test/video'));assert.equal(f.calls.length,1);
 const g=networkFixture([],async()=>[{address:'93.184.216.34',family:4},{address:'10.0.0.1',family:4}]);await assert.rejects(g.network.open('https://media.test/video'));assert.equal(g.calls.length,0);
 const h=networkFixture([{status:302,headers:{location:'https://unapproved.test/private'}}]);await assert.rejects(h.network.open('https://source.test/get.php',{kind:'playlist'}));
});
test('provider ports are explicit and preserve a configured port across playlist and media redirects',async()=>{
 const denied=networkFixture([]);await assert.rejects(denied.network.open('https://media.test:8080/video'));assert.equal(denied.calls.length,0);
 const allowed=networkFixture([{status:302,headers:{location:'https://media.test:8080/get.php'}},{status:200}],undefined,{allowedPorts:[80,443,8080]});
 const playlist=await allowed.network.open('https://source.test/get.php',{kind:'playlist'});playlist.destroy();assert.equal(allowed.calls[1].url.port,'8080');
 const media=networkFixture([{status:302,headers:{location:'https://edge.cdn.test:8080/video'}},{status:206}],undefined,{allowedPorts:[80,443,8080]});
 (await media.network.open('https://media.test:8080/video',{range:'bytes=0-1315'})).destroy();assert.equal(media.calls[0].url.port,'8080');assert.equal(media.calls[1].url.port,'8080');
 const privateHost=networkFixture([],undefined,{allowedPorts:[80,443,8080]});await assert.rejects(privateHost.network.open('https://127.0.0.1:8080/'));assert.equal(privateHost.calls.length,0);
 for(const allowedPorts of [[],['8080'],[0],[65536],null])assert.throws(()=>createProviderNetwork({sourceOrigin:'https://source.test',allowedPorts}));
});
test('provider login authenticates playlist before issuing cookie and imports in the background',async()=>{
 const vault=createVault(randomBytes(32));let issued=0,imported=[];
 const store={issue:async(id,credentials)=>{issued++;assert.equal(credentials.password,'pass');return 'safe-cookie'},import:async(id,entries)=>{for await(const entry of entries)imported.push(entry);return {state:'ready'}}};
 const service=createProviderService({vault,store,network:{sourceOrigin:'https://source.test',validate(){},open:async()=>Readable.from([Buffer.from(playlist)])}});
 assert.deepEqual(await service.login('demo','pass'),{cookie:'safe-cookie'});await new Promise(resolve=>setImmediate(resolve));assert.equal(issued,1);assert.equal(imported.length,2);await service.close();
 const denied=createProviderService({vault,store,network:{sourceOrigin:'https://source.test',validate(){},open:async()=>Readable.from([Buffer.from(playlist.replaceAll('/demo/pass/','/other/password/'))])}});
 await assert.rejects(denied.login('demo','pass'));assert.equal(issued,1);await denied.close();
});
test('catalog cursor rejects malformed and oversized values',()=>{
 for(const value of ['bad',Buffer.from('[]').toString('base64url'),'a'.repeat(2001)])assert.throws(()=>cursorFrom(value));
});


test('artwork destinations have their own host policy and never inherit media redirect privileges',async()=>{
 const f=networkFixture([{status:200}],undefined,{artworkHosts:['images.test'],allowedPorts:[80,443,8080]});
 (await f.network.open('https://images.test/cover',{kind:'artwork'})).destroy();assert.equal(f.calls.length,1);
 for(const target of ['https://media.test/cover','https://images.test:8080/cover','https://127.0.0.1/cover'])await assert.rejects(f.network.open(target,{kind:'artwork'}));
 const redirect=networkFixture([{status:302,headers:{location:'https://93.184.216.34/cover'}}],undefined,{artworkHosts:['images.test']});
 await assert.rejects(redirect.network.open('https://images.test/cover',{kind:'artwork'}));assert.equal(redirect.calls.length,1);
});

test('rejected media redirect records only hostname, port and reason and never opens target',async()=>{
 const logs=[],f=networkFixture([{status:302,headers:{location:'https://unapproved.test/movie/user/password/123?token=secret'}}],undefined,{logger:line=>logs.push(line)});
 await assert.rejects(f.network.open('https://media.test/video'),{code:'destination'});
 assert.equal(f.calls.length,1);
 assert.deepEqual(logs,['seven_tv_provider_media_destination_rejected reason=host_not_allowed host=unapproved.test port=443 stage=redirect']);
 assert.doesNotMatch(logs.join(' '),/password|secret|token|\/movie/);
});
test('media diagnostics distinguish port and nonpublic DNS blocks',async()=>{
 const logs=[],f=networkFixture([],async()=>[{address:'10.0.0.1',family:4}],{logger:line=>logs.push(line)});
 await assert.rejects(f.network.open('https://media.test:8888/video'),{code:'destination'});
 await assert.rejects(f.network.open('https://media.test/video'),{code:'destination'});
 await assert.rejects(f.network.open('https://media.test/video'),{code:'destination'});
 assert.equal(f.calls.length,0);assert.equal(logs.length,2);
 assert.match(logs[0],/reason=port host=media.test port=8888 stage=initial/);
 assert.match(logs[1],/reason=nonpublic_dns host=media.test port=443 stage=initial/);
});

const relayConfig = {
  redirectHosts: ['relay.test', 'static.test'],
  vodRelays: ['https://media.test', 'https://relay.test'],
  allowedPorts: [80,443,8080],
  allowHttp: true
};
const film = 'https://media.test/movie/account1/password1/123.mp4';
const redirect = location => ({status:302,headers:{location}});
const video = {status:206,headers:{'content-type':'video/mp4'}};
const relay = 'https://relay.test/file/film.mp4';
const newEdge = 'https://new-edge.test/video/film.mp4?token=opaque';

test('approved VOD origins can choose a new terminal CDN for each request, including Range and HEAD',async()=>{
 const f=networkFixture([redirect(relay),redirect(newEdge),video,redirect('https://second.test/test.mp4'),video],undefined,relayConfig);
 (await f.network.open(film,{range:'bytes=0-65535'})).destroy();
 assert.equal(f.calls[2].url.href,newEdge);
 assert.deepEqual(f.calls[2].options.headers,{'User-Agent':'SevenTV/0.1',Accept:'*/*',Range:'bytes=0-65535'});
 (await f.network.open(film.replace('/movie/','/series/'),{method:'HEAD'})).destroy();
 assert.equal(f.calls[4].options.method,'HEAD');
 assert.equal(f.calls[4].url.host,'second.test');
 assert.throws(()=>f.network.validate(newEdge,'media'),{code:'destination'});
 await assert.rejects(f.network.open(newEdge),{code:'destination'});
 assert.equal(f.calls.length,5);
});

test('unknown domains cannot be promoted into media origins or issue redirects on their own',async()=>{
 const inactive=networkFixture([redirect(newEdge)]);
 await assert.rejects(inactive.network.open(film),{code:'destination'});
 for(const [source,kind] of [[film,'playlist'],[film,'artwork'],[film.replace('/movie/','/live/'),'media'],['https://media.test/live.ts','media']]){
  const f=networkFixture([redirect(newEdge)],undefined,{...relayConfig,artworkHosts:['media.test']});
  await assert.rejects(f.network.open(source,{kind}),{code:'destination'});
  assert.equal(f.calls.length,1);
 }
 const ordinary=networkFixture([redirect('https://static.test/a.mp4'),redirect(newEdge)],undefined,relayConfig);
 await assert.rejects(ordinary.network.open(film),{code:'destination'});
 const delegated=networkFixture([redirect(newEdge),redirect('https://third.test/b.mp4')],undefined,relayConfig);
 await assert.rejects(delegated.network.open(film),{code:'destination'});
 assert.equal(delegated.calls.length,2);
 for(const origin of ['https://any.test','https://*.cdn.test','https://media.test/path','https://media.test:4000','https://user@media.test']){
  assert.throws(()=>networkFixture([],undefined,{...relayConfig,vodRelays:[origin]}));
 }
});

test('a new VOD domain must pass port, protocol, login, media, and public DNS checks',async()=>{
 for(const target of [
  'https://edge.test:8080/file.mp4','http://edge.test/file.mp4','https://edge.test/anything.php',
  'https://edge.test/anything.mp4?username=hidden','https://edge.test/account1/file.mp4',
  'https://edge.test/file.mp4?token=pass%77ord1','https://user:pass@edge.test/file.mp4',
  'https://127.0.0.1/file.mp4','https://[::1]/file.mp4','https://localhost/file.mp4',
  'https://edge.internal/file.mp4'
 ]){
  const f=networkFixture([redirect(target)],undefined,relayConfig);
  await assert.rejects(f.network.open(film),{code:'destination'});
  assert.equal(f.calls.length,1);
 }
 const mixed=networkFixture([redirect(newEdge)],async host=>host==='media.test'?[{address:'93.184.216.34',family:4}]:[{address:'93.184.216.34',family:4},{address:'169.254.169.254',family:4}],relayConfig);
 await assert.rejects(mixed.network.open(film),{code:'destination'});
 assert.equal(mixed.calls.length,1);
 const bad=networkFixture([redirect(newEdge),{status:200,headers:{'content-type':'text/html'}}],undefined,relayConfig);
 await assert.rejects(bad.network.open(film),{code:'stream'});
});

test('upstream 403 remains distinct from local rejection and logs only a validated support reference',async()=>{
 for(const ray of ['1234567890abcdef-GIG','oops?token=secret','bad\nline']){
  const logs=[];
  const f=networkFixture([redirect(newEdge),{status:403,headers:{'cf-ray':ray}}],undefined,{...relayConfig,logger:line=>logs.push(line)});
  await assert.rejects(f.network.open(film),{code:'denied',status:403});
  assert.equal(f.calls.length,2);
  assert.deepEqual(logs,['seven_tv_provider_media_upstream_denied status=403 host=new-edge.test stage=redirect'+(ray.endsWith('-GIG')?' ray='+ray:'')]);
 }
});

test('VOD terminal hosts cannot be literal IPs or disclose subscriber data in diagnostics',async()=>{
 const logs=[];
 for(const target of ['https://93.184.216.34/video.mp4','https://account1.edge.test/video.mp4','https://PASSWORD1.edge.test:8888/test.mp4']){
  const f=networkFixture([redirect(target)],undefined,{...relayConfig,logger:line=>logs.push(line)});
  await assert.rejects(f.network.open(film),{code:'destination'});
  assert.equal(f.calls.length,1);
 }
 assert.doesNotMatch(logs.join(' '),/account1|password1/i);
 const live=networkFixture([redirect('http://93.184.216.34/live'),video],undefined,relayConfig);
 (await live.network.open('http://media.test/live/1.ts')).destroy();
 assert.equal(live.calls.length,2);
});

test('a signed CDN username is allowed only if separate from the subscriber login',async()=>{
 const signed='https://stream.example/series/1.mp4?username=cdn123&token=signed';
 const f=networkFixture([redirect(relay),redirect(signed),video],undefined,relayConfig);
 (await f.network.open(film.replace('/movie/','/series/'))).destroy();
 assert.equal(f.calls[2].url.href,signed);
 for(const target of [signed.replace('cdn123','account1'),signed.replace('cdn123','password1'),signed.replace('username','password')]){
   const denied=networkFixture([redirect(relay),redirect(target)],undefined,relayConfig);
   await assert.rejects(denied.network.open(film),{code:'destination'});
   assert.equal(denied.calls.length,2);
 }
});

test('a preapproved CDN may still deliver VOD on a public IP and explicit port with no further delegation',async()=>{
 const config={...relayConfig,redirectHosts:['relay.test','*.cdn.test'],allowedPorts:[443,39310]};
 const edge='https://93.184.216.34:39310/file.mp4';
 const chain=[redirect(relay),redirect('https://one.cdn.test/a.mp4')];
 const f=networkFixture([...chain,redirect(edge),video],undefined,config);
 (await f.network.open(film)).destroy();
 assert.equal(f.calls[3].url.href,edge);
 for(const target of [edge.replace('39310','2222'),edge.replace('93.184.216.34','10.1.0.1'),edge.replace('/file','/account1/file')]){
   const denied=networkFixture([...chain,redirect(target)],undefined,config);
   await assert.rejects(denied.network.open(film),{code:'destination'});
   assert.equal(denied.calls.length,3);
 }
 const bounce=networkFixture([...chain,redirect(edge),redirect(newEdge)],undefined,config);
 await assert.rejects(bounce.network.open(film),{code:'destination'});
 assert.equal(bounce.calls.length,4);
});

test('same-provider DNS migration retains account, saved IDs and session version without contacting the old host',async()=>{
 const vault=createVault(randomBytes(32));
 const issued=[],items=[];
 const store={
  async issue(id,credentials){issued.push([id,vault.version(JSON.stringify(credentials))]);return 'safe-cookie'},
  async import(id,entries){for await(const item of entries)items.push(vault.id(id+':item:'+item.url))}
 };
 const old='http://old.test:8080',fresh='https://fresh.test';
 for(const [sourceOrigin,accountOrigin] of [[old,undefined],[fresh,old],[fresh,'']]){
  const {network,calls}=networkFixture([{status:200,body:playlist}],undefined,{sourceOrigin,accountOrigin,allowHttp:true,allowedPorts:[80,443,8080]});
  const service=createProviderService({network,store,vault});
  await service.login('demo','pass');
  await new Promise(resolve=>setImmediate(resolve));await service.close();
  assert.equal(calls.length,1);assert.equal(calls[0].url.origin,sourceOrigin);
  assert.equal(calls[0].url.pathname,'/get.php');
  if(accountOrigin)assert.throws(()=>network.validate(old+'/get.php','playlist'),{code:'destination'});
 }
 assert.equal(issued[0][0],vault.id(old+':demo'));
 assert.deepEqual(issued[0],issued[1]);assert.notEqual(issued[0][0],issued[2][0]);
 assert.equal(items.length,6);assert.deepEqual(items.slice(0,2),items.slice(2,4));
});
test('provider account origin rejects invalid aliases and is never an extra transport target',async()=>{
 for(const accountOrigin of [123,'ftp://old.test','http://user:pass@old.test','https://old.test/path','https://old.test?key=1','https://old.test#fragment','https://old.test/','https://old.test:443']){
  assert.throws(()=>networkFixture([],undefined,{accountOrigin}),/Invalid provider account origin/);
 }
 const f=networkFixture([{status:302,headers:{location:'http://source.test/get.php'}}],undefined,{allowHttp:true});
 await assert.rejects(f.network.open('https://source.test/get.php',{kind:'playlist'}),{code:'destination'});
 assert.equal(f.calls.length,1);
});

const dynamicConfig = { ...relayConfig, dynamicMediaOrigins: ['https://media.test'] };
const liveUrl = 'https://media.test/account1/password1/123.ts';
const liveEdge = 'https://rotating.test/ch/123.ts?token=signed';
const transport = { status: 200, headers: { 'content-type': 'video/MP2T' } };

test('catalog channels, films and episodes can change CDN, port and transport within a request', async () => {
  for (const url of [liveUrl, liveUrl.replace('/account1','/live/account1'), liveUrl.slice(0,-3),
      film, film.replace('/movie/', '/series/').replace('.mp4', '.ts')]) {
    const f = networkFixture([
      redirect(liveEdge), redirect('https://another.test:8080/file.idxg?token=two'),
      redirect('https://93.184.216.34/ch/12.ts'), transport,
    ], undefined, dynamicConfig);
    (await f.network.open(url, { range: 'bytes=0-' })).destroy();
    assert.equal(f.calls.length, 4);
    assert.deepEqual(f.calls.at(-1).options.headers,
      { 'User-Agent': 'SevenTV/0.1', Accept: '*/*', Range: 'bytes=0-' });
    await assert.rejects(f.network.open(liveEdge), { code: 'destination' });
    assert.throws(() => f.network.validate(liveEdge, 'media'), { code: 'destination' });
    assert.equal(f.calls.length, 4);
  }
});

test('dynamic redirects are scoped to exact media origins and catalog paths', async () => {
  for (const [url,kind] of [[liveUrl,'playlist'],[liveUrl,'artwork'],[liveUrl.replace('https:','http:'),'media'],
    [liveUrl.replace('media.test','media.test:8080'),'media'],['https://media.test/get.php','media']]) {
    const f = networkFixture([redirect(liveEdge)], undefined, {...dynamicConfig, artworkHosts:['media.test']});
    await assert.rejects(f.network.open(url,{kind}),{code:'destination'});
    assert.equal(f.calls.length,1);
  }
  for (const origin of ['https://source.test','https://relay.test','https://media.test/path',
    'https://*.test','https://media.test:9000','https://user@media.test']) {
    assert.throws(() => networkFixture([],undefined,{...dynamicConfig,dynamicMediaOrigins:[origin]}));
  }
});

test('every dynamic hop checks credentials, DNS, scheme and port, including IPs and returning hosts', async () => {
  for (const destination of [
    'http://another.test/ch.ts', 'https://another.test:9000/ch.ts', 'https://[::1]/secret',
    'https://169.254.169.254/metadata', 'https://server.local/ch.ts', 'https://localhost/stream',
    'https://account1.another.test/ch.ts', 'https://foo:bar@another.test/ch.ts',
    'https://93.184.216.34/file.ts?token=account1','https://another.test/?password=value',
    'https://relay.test/file.ts?token=signed&username=account1','https://another.test/pass%2577ord1/stream',
  ]) {
    const logs = [];
    const f = networkFixture([redirect(liveEdge),redirect(destination)],undefined,
      {...dynamicConfig, logger:line=>logs.push(line)});
    await assert.rejects(f.network.open(liveUrl),{code:'destination'});
    assert.equal(f.calls.length,2);
    assert.doesNotMatch(logs.join(' '),/account1|password1|signed/);
  }
  const mixed = networkFixture([redirect(liveEdge)],async host => [
    {address:'93.184.216.34',family:4}, ...(host==='rotating.test'?[{address:'10.2.0.1',family:4}]:[])
  ],dynamicConfig);
  await assert.rejects(mixed.network.open(liveUrl),{code:'destination'});
  assert.equal(mixed.calls.length,1);
});

test('dynamic CDN rejects loops and HTML, preserves HEAD, ranges and upstream denials', async () => {
  const loop = networkFixture(Array(7).fill(redirect(liveEdge)),undefined,dynamicConfig);
  await assert.rejects(loop.network.open(liveUrl),{code:'redirect'});
  assert.equal(loop.calls.length,7);
  const f = networkFixture([redirect(liveEdge),{status:200,headers:{'content-type':'text/html'}},
    redirect(liveEdge),{status:403},redirect(liveEdge),video,redirect(liveEdge),{status:416}],undefined,dynamicConfig);
  await assert.rejects(f.network.open(liveUrl),{code:'stream'});
  await assert.rejects(f.network.open(liveUrl),{code:'denied',status:403});
  (await f.network.open(film,{method:'HEAD'})).destroy();
  assert.equal(f.calls.at(-1).options.method,'HEAD');
  const response = await f.network.open(film,{range:'bytes=1000-'});
  assert.equal(response.statusCode,416);
  response.destroy();
});

test('a secondary source can rotate delivery hosts without granting the primary those rights', async () => {
  const { createSources } = require('../backend/provider/sources.cjs');
  const calls = [];
  const common = {
    lookup: async () => [{address:'93.184.216.34',family:4}],
    requestImpl(url, options, done) {
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.end = () => {
        calls.push(url.hostname);
        const reply = url.hostname==='rotating.test' ? transport : redirect(liveEdge);
        const stream = Readable.from([]);
        stream.statusCode = reply.status;
        stream.headers = reply.headers;
        done(stream);
      };
      return req;
    },
  };
  const primary = createProviderNetwork({...common,sourceOrigin:'https://primary.test',mediaHosts:['files.test']});
  const network = createSources(primary,[{id:'extra',label:'Outro',origin:'https://second.test',
    mediaHosts:['media.test'],dynamicMediaOrigins:dynamicConfig.dynamicMediaOrigins}],common);
  (await network.open(liveUrl)).destroy();
  await assert.rejects(network.open(liveUrl.replace('media.test','files.test')),{code:'destination'});
  assert.deepEqual(calls,['media.test','rotating.test','files.test']);
});

test('transient delivery errors can refresh the route once without replaying a failed signed URL', async () => {
  const f = networkFixture([redirect(liveEdge),{status:502},redirect(newEdge),video],undefined,dynamicConfig);
  (await f.network.open(film,{range:'bytes=400-'})).destroy();
  assert.deepEqual(f.calls.map(call=>call.url.href),[film,liveEdge,film,newEdge]);
  assert.ok(f.calls.every(call=>call.options.headers.Range==='bytes=400-'));
  const failed = networkFixture([redirect(liveEdge),{status:504},redirect(liveEdge),{status:502}],undefined,dynamicConfig);
  await assert.rejects(failed.network.open(liveUrl),{code:'unavailable',status:502});
  assert.equal(failed.calls.length,4);
});

test('cancellation, denials, throttling and Retry-After prevent automatic replay', async () => {
  for (const status of [401,403,404,429,503]) {
    const f = networkFixture([redirect(liveEdge),{status,headers:status===503?{'retry-after':'60'}:{}}],undefined,dynamicConfig);
    await assert.rejects(f.network.open(liveUrl),{status});
    assert.equal(f.calls.length,2);
  }
  const controller = new AbortController();
  const f = networkFixture([redirect(liveEdge),{status:502}],undefined,dynamicConfig);
  const result = f.network.open(liveUrl,{signal:controller.signal});
  setImmediate(()=>controller.abort());
  await assert.rejects(result,{code:'unavailable'});
  assert.equal(f.calls.length,2);
});

test('a signed live relay is restricted to a direct hop, the same channel and an exact approved public endpoint', async () => {
  const src = 'http://media.test:8080/account1/password1/123';
  const origin = 'http://93.184.216.34:8080';
  const target = origin + '/live/account1/password1/123.ts?token=abcdefghijklmnopqrst';
  const config = { ...dynamicConfig, dynamicMediaOrigins: ['http://media.test:8080'], liveRelayOrigins: [origin] };
  for (const url of [src, src + '.ts', src.replace('/account1', '/live/account1')]) {
    const f = networkFixture([redirect(target), transport], undefined, config);
    (await f.network.open(url)).destroy();
    assert.equal(f.calls.length, 2);
    assert.throws(() => f.network.validate(target, 'media'), {code: 'destination'});
  }
  for (const bad of [
    target.replace('123.ts', '345.ts'), target.replace('8080', '80'),
    target.replace('.34:', '.35:'), target.replace('live/', 'movie/'),
    target.replace('token=', 'other='), target + '&foo=1', target.split('?')[0],
  ]) {
    const f = networkFixture([redirect(bad)], undefined, config);
    await assert.rejects(f.network.open(src), { code: 'destination' });
    assert.equal(f.calls.length, 1);
  }
  for (const steps of [[redirect(target), redirect(liveEdge)], [redirect(liveEdge), redirect(target)]]) {
    const f = networkFixture(steps, undefined, config);
    await assert.rejects(f.network.open(src), { code: 'destination' });
    assert.equal(f.calls.length, 2);
  }
  for (const bad of ['http://localhost', 'http://127.0.0.1:8080', 'https://10.1.1.1', 'http://[::1]', origin+'/live', origin+'1']) {
    assert.throws(() => networkFixture([], undefined, { ...config, liveRelayOrigins: [bad] }));
  }
  const untrusted = networkFixture([redirect(target)], undefined, {...config, liveRelayOrigins: []});
  await assert.rejects(untrusted.network.open(src), { code: 'destination' });
  const html = networkFixture([redirect(target), { status: 200, headers: { 'content-type': 'text/html' } }], undefined, config);
  await assert.rejects(html.network.open(src), { code: 'stream' });
});

const discoverSource = 'http://media.test:8080';
const discoverStream = discoverSource + '/account1/password1/123';
const discoveryConfig = {
  ...dynamicConfig, dynamicMediaOrigins: [discoverSource], liveDiscoveryOrigins: [discoverSource],
};
const relayA = 'http://93.184.216.34:8080/live/account1/password1/123.ts?token=abcdefghijklmnopqrst';
const relayB = relayA.replace('.34:', '.35:');
const renewed = (url) => url.replace('abcdefghijklmnopqrst', '1234567890abcdefghij');

test('live IP rotation asks only the source over pinned TLS, per stream and per request', async () => {
  const f = networkFixture([
    redirect(relayA), redirect(renewed(relayA)), transport,
    redirect(relayB), redirect(renewed(relayA)), redirect(renewed(relayB)), transport,
    redirect(relayA), {status: 403},
  ], async () => [{address:'93.184.216.80', family:4}], discoveryConfig);
  for (const target of [relayA, relayB]) {
    (await f.network.open(discoverStream, {live:true})).destroy();
    assert.equal(f.calls.at(-1).url.href, target);
    assert.throws(() => f.network.validate(target, 'media'), {code:'destination'});
  }
  await assert.rejects(f.network.open(discoverStream, {live:true}), {code:'denied',status:403});
  assert.deepEqual(f.calls.map(x => x.options.method),
    ['GET','HEAD','GET','GET','HEAD','HEAD','GET','GET','HEAD']);
  for (const {url,options} of f.calls.filter(x=>x.options.method==='HEAD')) {
    assert.equal(url.href, 'https://media.test/account1/password1/123');
    assert.equal(options.rejectUnauthorized, true);
    assert.equal(options.headers.Range, undefined);
    options.lookup(url.hostname, {}, (error, address) => {
      assert.ifError(error);
      assert.equal(address, '93.184.216.80');
    });
  }
});

test('unconfirmed, changed and indirect destinations never receive the login', async () => {
  for (const steps of [
    [redirect(relayB), redirect(relayB)], [redirect(relayA.replace('123.ts', '456.ts'))],
    [redirect(relayA.replace('password1', 'other'))], [redirect(relayA.replace('8080', '80'))],
    [redirect(relayA.replace('93.184.216.34', '10.1.0.1'))], [redirect(relayA.replace('93.184.216.34', 'fake.test'))],
    [redirect(relayA.replace('http:', 'https:'))], [redirect(relayA.replace('token=', 'key='))],
    [redirect(relayA + '&token=abcdefghijklmnopqrst')], [redirect(relayA + '#fragment')],
    [redirect(relayA.replace('http://','http://someone@'))], [redirect('/next')],
    [{status: 200}], [{status: 401}], [{status: 429}], [{status: 503}],
  ]) {
    const logs = [];
    const f = networkFixture([redirect(relayA), ...steps], undefined, {...discoveryConfig, logger:x=>logs.push(x)});
    await assert.rejects(f.network.open(discoverStream, {live:true}), ProviderError);
    assert.ok(f.calls.every(call => call.url.hostname === 'media.test'));
    assert.doesNotMatch(logs.join(' '), /account1|password1|token|abcdefghijkl/);
  }
  for (const bad of [redirect(liveEdge), {status:200,headers:{'content-type':'text/html'}}]) {
    const f = networkFixture([redirect(relayA),redirect(renewed(relayA)),bad], undefined, discoveryConfig);
    await assert.rejects(f.network.open(discoverStream, {live:true}), ProviderError);
    assert.equal(f.calls.length,3);
  }
});

test('discovery is opt-in and isolated to live playback without promoting a relay', async () => {
  for (const opts of [{}, {live:false}, {live:true,method:'HEAD'}, {live:true,range:'bytes=0-'}]) {
    const f = networkFixture([redirect(relayA)], undefined, discoveryConfig);
    await assert.rejects(f.network.open(discoverStream, opts), {code:'destination'});
    assert.equal(f.calls.length,1);
  }
  const disabled = networkFixture([redirect(relayA)], undefined, {...discoveryConfig,liveDiscoveryOrigins:[]});
  await assert.rejects(disabled.network.open(discoverStream,{live:true}),{code:'destination'});
  const nested = networkFixture([redirect(liveEdge),redirect(relayA)], undefined, discoveryConfig);
  await assert.rejects(nested.network.open(discoverStream,{live:true}),{code:'destination'});
  assert.equal(nested.calls.length,2);
  const known = networkFixture([redirect(relayA),transport],undefined,{
    ...discoveryConfig,liveRelayOrigins:[new URL(relayA).origin],
  });
  (await known.network.open(discoverStream,{live:true})).destroy();
  assert.deepEqual(known.calls.map(x=>x.options.method),['GET','GET']);
  for (const invalid of ['other', ['*'], ['https://media.test'], ['http://media.test:8081'], ['http://127.0.0.1']]) {
    assert.throws(()=>networkFixture([],undefined,{...discoveryConfig,liveDiscoveryOrigins:invalid}));
  }
});
