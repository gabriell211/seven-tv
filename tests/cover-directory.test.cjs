'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createCoverDirectory,indexCovers}=require('../backend/provider/covers.cjs');
const {createProviderStore}=require('../backend/provider/store.cjs');
const url='https://images.test/cover.jpg';
const validate=(v,kind)=>{assert.equal(kind,'artwork');if(new URL(v).hostname!=='images.test')throw Error('blocked')};
test('exact provider identifiers, ambiguous series names and unsafe sources',()=>{
 const rows=[{name:'Série A',series_id:1,cover:url},{name:'Série B',series_id:2,cover:url},{name:'Série B',series_id:3,cover:url},{name:'Série C',series_id:4,cover:'http://127.0.0.1/secret'}];
 const indexed=indexCovers(rows,'series',validate);assert.equal(indexed.get('série a').cover,url);assert.equal(indexed.get('série b').cover,null);assert.equal(indexed.get('série c').cover,null);
 const movies=indexCovers([{stream_id:1,stream_icon:url},{stream_id:2,stream_icon:'https://bad.test/poster'}],'movies',validate);
 assert.equal(movies.get('1').cover,url);assert.equal(movies.has('2'),false);
});
test('missing covers share one bounded directory per account and generation',async t=>{
 let calls=0;const directory=createCoverDirectory({validate,load:async(a,action)=>{calls++;assert.equal(action,'get_vod_streams');return [{stream_id:1,stream_icon:url},{stream_id:2,stream_icon:'https://images.test/second.jpg'}]}});
 t.after(()=>directory.close());const account={id:'owner',generation:'generation'};
 const movie=n=>({kind:'movies',url:'https://provider.test/movie/demo/pass/'+n+'.mp4'});
 const results=await Promise.all([directory.get(account,movie(1)),directory.get(account,movie(2)),directory.get(account,movie(99))]);
 assert.deepEqual(results,[url,'https://images.test/second.jpg',null]);assert.equal(calls,1);
 await directory.get({...account,generation:'new'},movie(1));assert.equal(calls,2);
});
test('catalog exposes local artwork endpoint even if VOD has no imported image',async()=>{
 const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
 const store=createProviderStore({query:async()=>({rows:[{id,title:'Missing cover',kind:'movies',artworkId:null}]})},{});
 const page=await store.list({id:'owner',generation:'generation'},{kind:'movies'});
 assert.equal(page.items[0].artwork,'/api/provider/items/'+id+'/art');
});
test('artwork endpoint falls back to authorized metadata and same-series cover; no source URL is returned',async t=>{
 const http=require('node:http'),{createProviderHandler}=require('../backend/provider/handler.cjs');
 const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',account={id:'owner',generation:'generation'};
 const item={id,kind:'series',seriesTitle:'Series',artworkUrl:'https://images.test/broken'};
 const calls=[],handler=createProviderHandler({origin:'https://tv.example.test',service:{},store:{find:async cookie=>cookie==='owner'?account:null,item:async()=>item,alternateArtwork:async(a,i)=>{assert.equal(a,account);assert.equal(i,item);return [url]}},network:{},hls:{},metadata:{cover:async()=> 'https://images.test/broken'},artwork:{get:async u=>{calls.push(u);if(u!==url)throw Error('broken');return {type:'image/png',body:Buffer.from('image')}}}});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const endpoint='http://127.0.0.1:'+server.address().port+'/api/provider/items/'+id+'/art';
 assert.equal((await fetch(endpoint)).status,401);
 const response=await fetch(endpoint,{headers:{Cookie:'owner'}});assert.equal(response.status,200);assert.equal(await response.text(),'image');assert.deepEqual(calls,[item.artworkUrl,url]);
});
