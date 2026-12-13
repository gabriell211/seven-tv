'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{Readable}=require('node:stream');
const {createMetadata,cleanInfo}=require('../backend/provider/metadata.cjs');
function reply(data){const r=Readable.from([Buffer.from(typeof data==='string'?data:JSON.stringify(data))]);r.destroy=r.destroy.bind(r);return r}
function fixture(respond,options={}){
 let calls=0;const cache=new Map(),store={metadataRead:async(a,k)=>cache.get(a.id+':'+k),metadataWrite:async(a,k,data)=>cache.set(a.id+':'+k,{expires:Date.now()+86400000,data}),credentials:async()=>({username:'demo-user',password:'private-password'})};
 const meta=createMetadata({store,network:{sourceOrigin:'https://provider.test',open:async(url,{kind})=>{calls++;const u=new URL(url);assert.equal(u.origin,'https://provider.test');assert.equal(u.pathname,'/player_api.php');assert.equal(u.searchParams.get('username'),'demo-user');assert.equal(u.searchParams.get('password'),'private-password');assert.equal(kind,'playlist');return reply(await respond(u))}},...options});return {meta,get calls(){return calls},cache};
}
test('metadata sanitizes descriptive fields and omits URLs and credentials',()=>{
 const data=cleanInfo({plot:'<b>Uma história.</b>',cast:'A, B',releasedate:'2025-03-12',duration_secs:5400,rating:'8.2',genre:'Drama',direct_source:'private-password',backdrop_path:['https://private.test']});
 assert.equal(data.synopsis,'Uma história.');assert.equal(data.year,'2025');assert.equal(data.durationMinutes,90);assert.equal(data.rating,8.2);assert.doesNotMatch(JSON.stringify(data),/https|password|direct_source/);
 assert.equal(cleanInfo({rating:'not-a-number',duration_secs:'NaN'}).rating,null);assert.equal(cleanInfo({rating:0}).rating,null);
});
test('movie metadata is cached per account and concurrent requests share one source lookup',async t=>{
 const f=fixture(async u=>{assert.equal(u.searchParams.get('vod_id'),'123');await new Promise(r=>setImmediate(r));return {info:{plot:'Sinopse',duration_secs:7200,genre:'Ação'}}});t.after(()=>f.meta.close());const item={id:'movie',kind:'movies',url:'https://media.test/movie/u/p/123.mp4'};
 const [a,b]=await Promise.all([f.meta.get({id:'a'},item),f.meta.get({id:'a'},item)]);assert.equal(a,b);assert.equal(a.available,true);assert.equal(f.calls,1);await f.meta.get({id:'a'},item);assert.equal(f.calls,1);await f.meta.get({id:'b'},item);assert.equal(f.calls,2);
});
test('series metadata resolves the series ID by exact normalized name and shares it across episodes',async t=>{
 const f=fixture(u=>u.searchParams.get('action')==='get_series'?[{name:'Série Exemplo',series_id:456}]:{info:{plot:'Sinopse da série',episode_run_time:'45',releaseDate:'2024-01-01',cast:'Elenco'}});t.after(()=>f.meta.close());
 const first=await f.meta.get({id:'a'},{id:'ep1',kind:'series',title:'Série Exemplo - S01E01',seriesTitle:'Série Exemplo'});assert.equal(first.durationMinutes,45);assert.equal(first.year,'2024');assert.equal(f.calls,2);
 await f.meta.get({id:'a'},{id:'ep2',kind:'series',seriesTitle:'Série Exemplo'});assert.equal(f.calls,2);
 const missing=await f.meta.get({id:'a'},{id:'other',kind:'series',seriesTitle:'Outro título'});assert.equal(missing.available,false);assert.equal(f.calls,2);
});
test('invalid or oversized upstream data never fabricates metadata and stale cache survives failure',async t=>{
 const item={id:'movie',kind:'movies',url:'https://media.test/movie/u/p/123.mp4'};
 for(const value of ['<html>Access denied</html>','x'.repeat(200)]){const f=fixture(()=>value,{maxBytes:100});t.after(()=>f.meta.close());assert.deepEqual(await f.meta.get({id:'a'},item),{available:false})}
 const f=fixture(()=>{throw Error('offline')});t.after(()=>f.meta.close());f.cache.set('a:movie:movie',{expires:0,data:{available:true,synopsis:'Cópia anterior'}});assert.equal((await f.meta.get({id:'a'},item)).synopsis,'Cópia anterior');
});

test('cached guide advances to the next show without another provider request', async t => {
  let now = 1800000000;
  const f = fixture(url => {
    assert.equal(url.searchParams.get('action'), 'get_short_epg');
    assert.equal(url.searchParams.get('stream_id'), '123');
    assert.equal(url.searchParams.get('limit'), '8');
    return { epg_listings: ['Jornal', 'Esportes', 'Cinema'].map((title, index) => ({
      title, start_timestamp: now + index * 30, stop_timestamp: now + (index + 1) * 30,
    })) };
  }, { clock: () => now * 1000 });
  t.after(() => f.meta.close());
  const account = {id: 'a', generation: 'g'};
  const item = {kind: 'live', url: 'https://media.test/live/u/p/123.ts'};
  const guide = await f.meta.guide(account, item);
  assert.equal(guide.current.title, 'Jornal');
  assert.deepEqual(guide.upcoming.map(show => show.title), ['Esportes', 'Cinema']);
  now += 30;
  const updated = await f.meta.guide(account, item);
  assert.equal(updated.current.title, 'Esportes');
  assert.equal(updated.next.title, 'Cinema');
  assert.equal(f.calls, 1);
  assert.deepEqual((await f.meta.guide(account, {...item, kind:'movies'})).upcoming, []);
});
