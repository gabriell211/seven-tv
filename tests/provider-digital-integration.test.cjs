'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const {randomBytes}=require('node:crypto');
const {createProviderService}=require('../backend/provider/service.cjs');
const {createProviderStore}=require('../backend/provider/store.cjs');
const {createVault}=require('../backend/provider/vault.cjs');
const {ProviderError}=require('../backend/provider/network.cjs');

const account={id:'account',generation:'12345678-1234-1234-1234-123456789012'};
const credentials={username:'viewer',password:'secret',source:'digital',origin:'https://panel.example'};
const summary={id:'22345678-1234-1234-1234-123456789012',kind:'series',extension:'index',
 seriesTitle:'Show',category:'Drama',title:'Show',url:'https://panel.example/ssiptv/get/viewer/secret/list_episodes/9/'};

test('Digital login imports nested channels, movies and series instead of three index entries',async()=>{
 const base='https://panel.example/ssiptv/get/viewer/secret/';
 const data=new Map([
  [base+'download_m3u','#EXTM3U\n#EXTINF:-1,CANAIS\n'+base+'list_lives/\n#EXTINF:-1,FILMES\n'+base+'movie_categories/\n#EXTINF:-1,SÉRIES\n'+base+'serie_categories/\n'],
  [base+'list_lives/','#EXTM3U\n#EXTINF:-1,Channel\nhttps://media.example/live/viewer/secret/1.m3u8\n'],
  [base+'movie_categories/','#EXTM3U\n#EXTINF:-1,Drama\n'+base+'list_movies/2/\n#EXTINF:-1,Empty\n'+base+'list_movies/4/\n'],
  [base+'list_movies/2/','#EXTM3U\n#EXTINF:-1,Movie\nhttps://media.example/movie/viewer/secret/2.mp4\n'],
  [base+'list_movies/4/','#EXTM3U size="Medium"#EXTINF:-1,Não tem nenhum conteúdo no momento.'],
  [base+'serie_categories/','#EXTM3U\n#EXTINF:-1,Drama\n'+base+'list_series/3/\n'],
  [base+'list_series/3/','#EXTM3U\n#EXTINF:-1,Show\n'+base+'list_episodes/9/\n'],
 ]);
 const selected={type:'ssiptv',sourceOrigin:'https://panel.example',
  validate(value,kind){const url=new URL(value);if(url.hostname!==(kind==='playlist'?'panel.example':'media.example'))throw new ProviderError('destination');return url},
  async open(url){if(!data.has(url))throw new ProviderError('denied',404);return Readable.from([Buffer.from(data.get(url))])},
 };
 const network={select(id){assert.equal(id,'digital');return selected}};
 let titles=[];
 const store={async issue(){return 'cookie'},async import(_id,entries){for await(const item of entries)titles.push([item.title,item.kind,item.extension])}};
 const service=createProviderService({network,store,vault:createVault(randomBytes(32)),requireSource:true});
 assert.deepEqual(await service.login('viewer','secret','digital'),{cookie:'cookie'});
 await service.close();
 assert.deepEqual(titles,[['Channel','live','m3u8'],['Movie','movies','mp4'],['Show','series','index']]);
});

test('Digital loads one series on demand and keeps other account paths out of the catalog',async()=>{
 let opened=0,inserted=0;
 const selected={type:'ssiptv',sourceOrigin:'https://panel.example',
  validate(value,kind){
   const url=new URL(value);
   if(kind==='playlist'?url.hostname!=='panel.example':url.hostname!=='media.example')throw new ProviderError('destination');
   return url;
  },
  async open(url){
   assert.equal(url,summary.url);opened++;
   return Readable.from([Buffer.from('#EXTM3U\n#EXTINF:-1,Episódio 1\nhttps://media.example/series/viewer/secret/1.mp4\n')]);
  },
 };
 const store={async credentials(){return credentials},async insertEpisodes(_account,_summary,entries){
  for await(const item of entries){assert.equal(item.seriesTitle,'Show');inserted++}
 }};
 const network={select(id){assert.equal(id,'digital');return selected}};
 const service=createProviderService({network,store,vault:createVault(randomBytes(32))});
 await Promise.all([service.ensureEpisodes(account,summary),service.ensureEpisodes(account,summary)]);
 await service.ensureEpisodes(account,summary);
 assert.equal(opened,1);assert.equal(inserted,1);
 await service.close();
});

test('lazy episode writes are tied to the current account generation and encrypted',async()=>{
 const calls=[];
 const pool={async query(sql,params){calls.push({sql,params});return {rowCount:1}}};
 const store=createProviderStore(pool,createVault(randomBytes(32)));
 await store.insertEpisodes(account,summary,[{kind:'series',title:'Episódio 1',category:'Drama',
  seriesTitle:'Show',extension:'mp4',url:'https://media.example/series/viewer/secret/1.mp4',
  season:1,episode:1,artworkUrl:null}]);
 assert.equal(calls.length,1);
 assert.match(calls[0].sql,/WHERE a\.id=\$1 AND a\.generation=\$2/);
 assert.match(calls[0].sql,/ON CONFLICT\(account_id,generation,id\) DO NOTHING/);
 assert.equal(calls[0].params[0],account.id);
 assert.equal(calls[0].params[1],account.generation);
 assert.doesNotMatch(calls[0].params[2],/media\.example|viewer\/secret/);
});
