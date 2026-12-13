'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const {Readable}=require('node:stream');
const {createProviderHandler}=require('../backend/provider/handler.cjs');
const {ProviderError}=require('../backend/provider/network.cjs');
const origin='https://tv.example.test',id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
async function fixture(t,overrides={}){
 const account={id:'owner',state:'ready',total:1,generation:'generation',sessionId:'session'};
 const options={origin,service:{login:async()=>({cookie:'__Host-seven_tv_provider=test; Secure; HttpOnly'})},store:{find:async header=>header==='owner'?account:null,list:async a=>{assert.equal(a.id,'owner');return {items:[{id,title:'Movie',kind:'movies'}],next:null}},groups:async()=>['Movies'],item:async(a,itemId)=>itemId===id?{id,title:'Movie',extension:'mp4',url:'https://private.test/user/secret/movie.mp4'}:null,revoke:async()=>''},network:{open:async()=>{const r=Readable.from([Buffer.from('private-media-bytes')]);r.statusCode=206;r.headers={'content-type':'video/mp4','content-range':'bytes 0-18/100','content-length':'19','set-cookie':'must-not-forward'};return r}},hls:{logout:async()=>{},stop:async()=>{},serve:async()=>false},...overrides};
 const server=http.createServer(createProviderHandler(options));await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 return (path,opts={})=>fetch('http://127.0.0.1:'+server.address().port+path,{...opts,headers:{Origin:origin,...opts.headers}});
}
test('provider routes require authenticated session and same-origin login',async t=>{
 const request=await fixture(t);assert.equal((await request('/api/provider/catalog')).status,401);
 assert.deepEqual(await (await request('/api/provider/me',{headers:{Cookie:'owner'}})).json(),{state:'ready',total:1,libraryId:'owner',generation:'generation'});
 assert.equal((await request('/api/provider/login',{method:'POST',headers:{Origin:'https://forged.test','Content-Type':'application/json'},body:'{}'})).status,403);
 const r=await request('/api/provider/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'demo',password:'pass'})});
 assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.doesNotMatch(await r.text(),/pass|private/);
});

test('cached Home can refresh the authenticated library via me without losing the current generation',async t=>{
 const calls=[];
 const request=await fixture(t,{service:{refresh(account){calls.push(account.id);return true}}});
 assert.equal((await request('/api/provider/me')).status,401);
 assert.deepEqual(calls,[]);
 const response=await request('/api/provider/me',{headers:{Cookie:'owner'}});
 assert.equal(response.status,200);
 assert.deepEqual(await response.json(),{state:'ready',total:1,libraryId:'owner',generation:'generation'});
 assert.deepEqual(calls,['owner']);
});

test('title information requires the owner session and a visible item',async t=>{
 let calls=0;const request=await fixture(t,{metadata:{get:async(account,item)=>{calls++;assert.equal(account.id,'owner');assert.equal(item.id,id);return {available:true,synopsis:'Sinopse'}}}});
 assert.equal((await request('/api/provider/items/'+id+'/info')).status,401);assert.equal(calls,0);
 const response=await request('/api/provider/items/'+id+'/info',{headers:{Cookie:'owner'}});assert.equal(response.status,200);assert.equal((await response.json()).synopsis,'Sinopse');assert.equal(calls,1);
 assert.equal((await request('/api/provider/items/bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb/info',{headers:{Cookie:'owner'}})).status,404);assert.equal(calls,1);
});
test('catalog and media expose local paths only and never forward upstream cookies or private URL',async t=>{
 const request=await fixture(t),headers={Cookie:'owner'};
 const catalog=await request('/api/provider/catalog?kind=movies&groups=1',{headers});assert.equal(catalog.status,200);assert.doesNotMatch(await catalog.text(),/secret|private\.test/);
 const play=await request('/api/provider/items/'+id+'/play',{method:'POST',headers});assert.deepEqual(await play.json(),{title:'Movie',type:'mp4',url:'/api/provider/items/'+id+'/media',resumeAt:0,favorite:false,listed:false});
 const media=await request('/api/provider/items/'+id+'/media',{headers:{...headers,Range:'bytes=0-18'}});assert.equal(media.status,206);assert.equal(media.headers.get('set-cookie'),null);assert.equal(media.headers.get('cache-control'),'private, no-store');assert.equal(await media.text(),'private-media-bytes');
 assert.equal((await request('/api/provider/items/bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb/media',{headers})).status,404);
});


test('upstream 403 keeps MP4 and HLS items visible and reports a temporary source failure',async t=>{
 for(const mode of ['mp4-media','hls-play','temporary'])await t.test(mode,async t=>{
  let hidden=false;const account={id:'owner',generation:'generation',sessionId:'session'};
  const store={find:async()=>account,item:async()=>hidden?null:{id,title:'Movie',extension:mode==='hls-play'?'ts':'mp4',url:'https://private.test/user/secret/video'},exclude:async(a,itemId)=>{assert.equal(a.id,'owner');assert.equal(itemId,id);hidden=true},list:async()=>({items:hidden?[]:[{id}],next:null})};
  const fail=async()=>{throw new ProviderError('denied',mode==='temporary'?503:403)};
  const request=await fixture(t,{store,network:{open:fail},hls:{start:fail,prepareDirect:async()=>{}}});
  const route='/api/provider/items/'+id+(mode==='hls-play'?'/play':'/media');
  const response=await request(route,{method:mode==='hls-play'?'POST':'GET',headers:{Cookie:'owner'}});
  assert.equal(response.status,mode==='temporary'?503:502);const body=await response.json();
  if(mode!=='temporary')assert.equal(body.code,'provider_denied');
  assert.doesNotMatch(JSON.stringify(body),/403|private.test|secret/);
  const catalog=await (await request('/api/provider/catalog',{headers:{Cookie:'owner'}})).json();
  assert.equal(catalog.items.length,1);assert.equal(hidden,false);
  if(mode==='hls-play')assert.equal((await request('/api/provider/items/'+id+'/play',{method:'POST',headers:{Cookie:'owner'}})).status,502);else assert.equal((await request('/api/provider/items/'+id+'/play',{method:'POST',headers:{Cookie:'owner'}})).status,200);
 });
});


test('artwork is authenticated and an artwork 403 never excludes playable content',async t=>{
 let excluded=0;const account={id:'owner',generation:'generation'};
 const store={find:async h=>h==='owner'?account:null,item:async()=>({id,title:'Movie',extension:'mp4',url:'https://private.test/user/pass/film.mp4',artworkUrl:'https://images.test/cover'}),exclude:async()=>{excluded++}};
 const request=await fixture(t,{store,artwork:{get:async()=>{throw new ProviderError('denied',403)}}});
 assert.equal((await request('/api/provider/items/'+id+'/art')).status,401);
 const missing=await request('/api/provider/items/'+id+'/art',{headers:{Cookie:'owner'}});assert.equal(missing.status,404);assert.equal(excluded,0);
 const ok=await fixture(t,{store,artwork:{get:async()=>({body:Buffer.from([1,2,3]),type:'image/png'})}});
 const r=await ok('/api/provider/items/'+id+'/art',{headers:{Cookie:'owner'}});assert.equal(r.status,200);assert.equal(r.headers.get('content-type'),'image/png');assert.equal(r.headers.get('set-cookie'),null);assert.equal(r.headers.get('cache-control'),'private, max-age=86400');assert.equal(r.headers.get('vary'),'Cookie');assert.equal((await r.arrayBuffer()).byteLength,3);
 assert.equal((await ok('/api/provider/items/'+id+'/art',{method:'HEAD',headers:{Cookie:'owner'}})).status,200);
});


test('home, saved lists and progress require the owner session and same-origin writes',async t=>{
 const changes=[],account={id:'owner',generation:'generation'};
 const store={find:async h=>h==='owner'?account:null,item:async(a,key)=>key===id?{id,kind:'movies',title:'Movie',extension:'mp4',url:'https://media.test/movie',resumeAt:32}:null,save:async(...args)=>changes.push(args),progress:async(...args)=>changes.push(args),home:async a=>({state:'ready',total:1,continueWatching:[{id,resumeAt:32,duration:600}]})};
 const request=await fixture(t,{store});assert.equal((await request('/api/provider/home')).status,401);
 const home=await request('/api/provider/home',{headers:{Cookie:'owner'}});assert.equal(home.status,200);assert.equal((await home.json()).continueWatching[0].resumeAt,32);
 const post=(action,body,originValue=origin)=>request('/api/provider/items/'+id+'/'+action,{method:'POST',headers:{Cookie:'owner',Origin:originValue,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await post('save',{collection:'favorites',enabled:true},'https://foreign.test')).status,403);assert.equal(changes.length,0);
 assert.equal((await post('save',{collection:'all-users',enabled:true})).status,422);
 assert.equal((await post('save',{collection:'favorites',enabled:true})).status,200);assert.equal(changes[0][0].id,'owner');
 assert.equal((await post('progress',{position:30,duration:600,completed:false})).status,200);assert.equal(changes[1][2],30);
 for(const value of [{position:-1,duration:600,completed:false},{position:800,duration:600,completed:false},{position:20,duration:null,completed:false},{position:20,duration:600,completed:'yes'}])assert.equal((await post('progress',value)).status,422);
 const play=await post('play',{});assert.equal((await play.json()).resumeAt,32);
 assert.equal((await request('/api/provider/items/bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb/progress',{method:'POST',headers:{Cookie:'owner','Content-Type':'application/json'},body:JSON.stringify({position:20,duration:600,completed:false})})).status,404);
});

test('series episodes endpoint scopes the season and selected episode playback',async t=>{
 const episodeId='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
 const store={find:async h=>h==='owner'?{id:'owner',generation:'generation'}:null,item:async(a,key)=>[id,episodeId].includes(key)?{id:key,kind:'series',seriesTitle:'Series',title:key===episodeId?'Series S02E01':'Series S01E01',extension:'mp4',url:'https://private.test/example.mp4'}:null,episodes:async(a,title,opts)=>{assert.equal(a.id,'owner');assert.equal(title,'Series');assert.equal(opts.season,'2');return {seasons:[{season:1,count:1},{season:2,count:1}],items:[{id:episodeId,season:2,episode:1}],next:null}}};
 const request=await fixture(t,{store}),headers={Cookie:'owner'};
 const path='/api/provider/items/'+id+'/episodes?season=2';
 assert.equal((await request(path)).status,401);
 const list=await request(path,{headers});assert.equal(list.status,200);assert.equal((await list.json()).items[0].id,episodeId);
 const play=await request('/api/provider/items/'+episodeId+'/play',{method:'POST',headers});assert.equal(play.status,200);assert.equal((await play.json()).url,'/api/provider/items/'+episodeId+'/media');
 const media=await request('/api/provider/items/'+episodeId+'/media',{headers:{...headers,Range:'bytes=0-18'}});assert.equal(media.status,206);assert.equal(await media.text(),'private-media-bytes');
});

test('playback failures expose safe diagnostic codes and never leak source URLs or credentials',async t=>{
 for(const scenario of [{reason:'denied',status:401,code:'provider_denied',http:502},{reason:'destination',status:null,code:'play_destination',http:502},{reason:'redirect',status:null,code:'play_redirect',http:502},{reason:'unavailable',status:503,code:'play_unavailable',http:503}]){
  const logs=[],request=await fixture(t,{logger:line=>logs.push(line),network:{open:async()=>{throw new ProviderError(scenario.reason,scenario.status)}}});
  const response=await request('/api/provider/items/'+id+'/media',{headers:{Cookie:'owner'}});
  assert.equal(response.status,scenario.http);const body=await response.json();assert.equal(body.code,scenario.code);
  assert.match(logs[0],new RegExp('^seven_tv_provider_playback_media_'+scenario.reason+(scenario.status?'_'+scenario.status:'')+'$'));
  assert.doesNotMatch(JSON.stringify({body,logs}),/private\.test|secret|https:/);
 }
});

test('MP4 opens directly without probing, streams range bytes, and rejects unauthorized access',async t=>{
 const calls=[],request=await fixture(t,{network:{open:async(url,options)=>{calls.push(options.range);const r=Readable.from([Buffer.from('video')]);r.statusCode=206;r.headers={'content-type':'video/mp4','content-range':'bytes 0-4/10','content-length':'5'};return r}}});
 const endpoint='/api/provider/items/'+id;
 assert.equal((await request(endpoint+'/media')).status,401);
 assert.equal((await request(endpoint+'/play',{method:'POST',headers:{Cookie:'owner'}})).status,200);
 assert.deepEqual(calls,[]);
 const response=await request(endpoint+'/media',{headers:{Cookie:'owner',Range:'bytes=0-4'}});
 assert.equal(response.status,206);assert.equal(response.headers.get('content-range'),'bytes 0-4/10');assert.equal(await response.text(),'video');assert.deepEqual(calls,['bytes=0-4']);
});
test('unsatisfiable media range is forwarded without pretending it is playable',async t=>{
 const logs=[],request=await fixture(t,{logger:line=>logs.push(line),network:{open:async()=>{const r=Readable.from(['denied']);r.statusCode=416;r.headers={'content-range':'bytes */100','content-length':'6'};return r}}});
 const response=await request('/api/provider/items/'+id+'/media',{headers:{Cookie:'owner',Range:'bytes=200-'}});
 assert.equal(response.status,416);assert.equal(response.headers.get('content-length'),'0');assert.equal(await response.text(),'');assert.equal(response.headers.get('content-range'),'bytes */100');assert.deepEqual(logs,['seven_tv_provider_playback_media_range_416']);
});

test('partial event playlist duration cannot replace a resumable position',async t=>{
 const store={find:async()=>({id:'owner'}),item:async()=>({id,kind:'series',extension:'mkv'})};
 const request=await fixture(t,{store});
 const response=await request('/api/provider/items/'+id+'/progress',{
  method:'POST',headers:{Cookie:'owner','Content-Type':'application/json'},
  body:JSON.stringify({position:20,duration:24,completed:false})
 });
 assert.equal(response.status,422);
});

test('device recovery rejects another origin and rate-limits before invoking the proof verifier',async t=>{
 const request=await fixture(t,{deviceLimit:()=>false,devices:{resume(){throw Error('unexpected')},challenge(){throw Error('unexpected')}}});
 for(const name of ['challenge','resume']){
  const path='/api/provider/'+name;
  const options={method:'POST',headers:{'Content-Type':'application/json'},body:'{}'};
  assert.equal((await request(path,{...options,headers:{...options.headers,Origin:'https://forged.test'}})).status,403);
  assert.equal((await request(path,options)).status,429);
 }
});

test('conversion respects item, session, mode and refuses live streams',async t=>{
 const calls=[];
 const request=await fixture(t,{
  store:{find:async h=>h?{id:'test',sessionId:h}:null,item:async(a,id)=>({id,kind:a.sessionId==='live'?'live':'series',extension:'mp4'})},
  network:{open:async()=>{throw new ProviderError('denied',403)}},
  hls:{start:async(a,item)=>{calls.push([a.sessionId,item.compatibility]);return id}}
 });
 const endpoint='/api/provider/items/'+id,attempt='a'.repeat(24);
 const play=(session,mode)=>request(endpoint+'/play?attempt='+attempt+'&mode='+mode,{method:'POST',headers:{Cookie:session}});
 assert.equal((await play('live','tv')).status,422);
 assert.equal((await play('owner','other')).status,422);
 assert.equal((await play('owner','check')).status,415);
 assert.equal((await request(endpoint+'/media?attempt='+attempt,{headers:{Cookie:'owner'}})).status,502);
 assert.equal((await (await play('owner','tv')).json()).code,'provider_denied');
 assert.equal((await play('other','tv')).status,200);
 assert.deepEqual(calls,[['other',true]]);
});

test('only series playback carries successor metadata, with fresh authorization for every episode',async t=>{
 const nextEpisode={id:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',title:'Sul S02 E01',seriesTitle:'Sul',kind:'series',season:2,episode:1};
 const store={find:async h=>h==='owner'?{id:'owner'}:null,
  item:async(a,key,{includeNextEpisode})=>key===id?{id,title:'Sul S01 E10',kind:'series',extension:'mp4',
   url:'https://private.test/secret',nextEpisode:includeNextEpisode?nextEpisode:null}:null};
 const request=await fixture(t,{store,hls:{start:async()=>id}});
 const play=(key,cookie='owner',mode='')=>request('/api/provider/items/'+key+'/play'+mode,{method:'POST',headers:{Cookie:cookie}});
 assert.equal((await play(id,'other')).status,401);
 for(const mode of ['','?mode=tv&attempt=1234567890abcdef12345678']){
  const data=await (await play(id,'owner',mode)).json();
  assert.deepEqual(data.nextEpisode,nextEpisode);
  assert.doesNotMatch(JSON.stringify(data),/secret|private/);
 }
 assert.equal((await play(nextEpisode.id)).status,404);
});
