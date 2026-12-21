'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {parseM3u}=require('../backend/provider/m3u.cjs');
const {ProviderError}=require('../backend/provider/network.cjs');
const {digitalPrimaryUrl,digitalEntries,digitalEpisodes,indexPath}=require('../backend/provider/digital.cjs');

const credentials={username:'viewer',password:'secret'};
const base='https://panel.example/ssiptv/get/viewer/secret/';
const master='#EXTM3U\n#EXTINF:-1,CANAIS\n'+base+'list_lives/\n'+
 '#EXTINF:-1,FILMES\n'+base+'movie_categories/\n'+
 '#EXTINF:-1,SÉRIES\n'+base+'serie_categories/\n';
const fixtures=new Map([
 [base+'list_lives/','#EXTM3U\n#EXTINF:-1 group-title="Adultos",Example\nhttps://media.example/live/viewer/secret/1.m3u8\n'],
 [base+'movie_categories/','#EXTM3U\n#EXTINF:-1,VER TUDO\n'+base+'list_movies/-1/\n#EXTINF:-1,Drama\n'+base+'list_movies/2/\n'],
 [base+'list_movies/-1/','#EXTM3U\n#EXTINF:-1 group-title="Drama",Movie\nhttps://media.example/movie/viewer/secret/2.mp4\n'],
 [base+'list_movies/2/','#EXTM3U\n#EXTINF:-1 group-title="Drama",Movie\nhttps://media.example/movie/viewer/secret/2.mp4\n'],
 [base+'serie_categories/','#EXTM3U\n#EXTINF:-1,VER TUDO\n'+base+'list_series/-1/\n#EXTINF:-1,Comedy\n'+base+'list_series/3/\n'],
 [base+'list_series/-1/','#EXTM3U\n#EXTINF:-1 group-title="Comedy",Show\n'+base+'list_episodes/9/\n'],
 [base+'list_series/3/','#EXTM3U\n#EXTINF:-1,Show\n'+base+'list_episodes/9/\n'],
 [base+'list_episodes/9/','#EXTM3U\n#EXTINF:-1,Episódio 1\nhttps://media.example/series/viewer/secret/10.mp4\n'],
]);
function setup(){
 const opened=[];
 const network={sourceOrigin:'https://panel.example',
  validate(value,kind){
   const url=new URL(value);
   if(url.protocol!=='https:'||!['panel.example','media.example'].includes(url.hostname)||
      kind==='playlist'&&url.hostname!=='panel.example'||
      kind==='media'&&url.hostname!=='media.example')throw new ProviderError('destination');
   return url;
  },
  async open(url,{kind}){
   assert.equal(kind,'playlist');opened.push(url);
   if(!fixtures.has(url))throw new ProviderError('unavailable',404);
   return Readable.from([Buffer.from(fixtures.get(url))]);
  },
 };
 const response=Readable.from([Buffer.from(master)]);
 const iterator=parseM3u(response,{validateUrl:u=>network.validate(u,'playlist')});
 return {network,opened,response,iterator};
}
test('Digital master URL is constructed from the selected source and credentials',()=>{
 assert.equal(digitalPrimaryUrl({sourceOrigin:'https://panel.example'},credentials),base+'download_m3u');
 assert.equal(digitalPrimaryUrl({sourceOrigin:'https://panel.example'},{username:'a+b',password:'p/ss'}),
  'https://panel.example/ssiptv/get/a%2Bb/p%2Fss/download_m3u');
});
test('Digital imports channels and movies once, and indexes series for lazy episodes',async()=>{
 const {network,iterator,opened}=setup();const first=(await iterator.next()).value;
 const items=[];
 for await(const item of digitalEntries({network,credentials,primary:{first,iterator}}))items.push(item);
 assert.deepEqual(items.map(item=>[item.kind,item.title,item.category]),[
  ['live','Example','Adultos'],['movies','Movie','Drama'],['series','Show','Comedy']]);
 assert.equal(items[2].digitalSummary,true);
 assert.equal(items[2].seriesTitle,'Show');
 assert.equal(items[2].extension,'index');
 assert.equal(opened.includes(base+'list_movies/2/'),true);
 assert.equal(opened.includes(base+'list_movies/-1/'),false);
 assert.equal(opened.includes(base+'list_series/3/'),true);
 assert.equal(opened.includes(base+'list_series/-1/'),false);
 const episodes=[];
 for await(const item of digitalEpisodes({network,credentials,summary:items[2]}))episodes.push(item);
 assert.deepEqual(episodes.map(item=>[item.kind,item.seriesTitle,item.episode,item.extension]),[['series','Show',1,'mp4']]);
});
test('Digital rejects a nested URL with another account or domain',()=>{
 const {network}=setup();
 assert.throws(()=>indexPath(network,credentials,base.replace('/viewer/','/other/')+'list_lives/','list_lives'),
  {code:'destination'});
 assert.throws(()=>indexPath(network,credentials,'https://other.example/ssiptv/get/viewer/secret/list_lives/','list_lives'),
  {code:'destination'});
 assert.throws(()=>indexPath(network,credentials,base+'list_lives/?redirect=https://evil.example','list_lives'),
  {code:'destination'});
});
test('Digital enforces a cumulative entry budget',async()=>{
 const {network,iterator}=setup();const first=(await iterator.next()).value;
 await assert.rejects(async()=>{
  for await(const item of digitalEntries({network,credentials,primary:{first,iterator},maxEntries:2}))void item;
 },{code:'size'});
});
