'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../apps/web/home.js'),'utf8');
const tv=fs.readFileSync(require.resolve('../apps/web/tv.js'),'utf8');
const item={id:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',kind:'series',seriesTitle:'Series A'};
const episode=(season,number)=>({id:'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb',kind:'series',seriesTitle:item.seriesTitle,season,episode:number});
function fixture(respond){
 const calls=[],signal=new AbortController().signal;
 const context=vm.createContext({URLSearchParams,fetch:async(url,options)=>{assert.equal(options.signal,signal);assert.equal(options.credentials,'same-origin');const parsed=new URL(url,'https://tv.test');assert.equal(parsed.pathname,'/api/provider/items/'+item.id+'/episodes');const season=parsed.searchParams.get('season');calls.push(season);return {ok:true,json:async()=>respond(season)}}});
 vm.runInContext(source.slice(source.indexOf('function firstSeriesEpisode('),source.indexOf('var activePrimary')),context);
 return {calls,run:()=>context.firstSeriesEpisode(item,signal)};
}
test('primary play starts first episode of regular season 1, not specials or selected season',async()=>{
 const ep=episode(1,1),f=fixture(()=>({seasons:[{season:0},{season:1},{season:2}],items:[ep,episode(1,2)]}));
 assert.equal(await f.run(),ep);assert.deepEqual(f.calls,['1']);
 assert.match(source.replace(/\s/g,''),/callbacks\.playEpisode\(ep,previous,true\)/);
 assert.match(tv.replace(/\s/g,''),/startPosition:data\.type==='mp4'&&!fromStart\?data\.resumeAt:0/);
});
test('missing season one chooses earliest available regular season before specials',async()=>{
 const ep=episode(2,3),f=fixture(s=>s==='1'?{seasons:[{season:0},{season:3},{season:2}],items:[]}:{items:[ep]});
 assert.equal(await f.run(),ep);assert.deepEqual(f.calls,['1','2']);
});
test('empty series never starts representative or unrelated item',async()=>{
 const f=fixture(()=>({seasons:[],items:[{...episode(1,1),seriesTitle:'Other'}]}));assert.equal(await f.run(),null);
});
