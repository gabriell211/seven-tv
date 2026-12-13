'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{randomBytes,randomUUID}=require('node:crypto');
const connectionString=process.env.SEVEN_TV_TEST_DATABASE_URL;
test('PostgreSQL provider access: encrypted credentials, account isolation, paging and atomic import',{skip:!connectionString},async t=>{
 assert.match(new URL(connectionString).pathname,/^\/seven_tv_test(?:_[a-z0-9]+)?$/);
 const {Pool}=require('../../backend/node_modules/pg');
 const {migrate}=require('../../backend/db/migrate.cjs');
 const {createVault}=require('../../backend/provider/vault.cjs');
 const {createProviderStore}=require('../../backend/provider/store.cjs');
 const previous=process.env.DATABASE_URL;process.env.DATABASE_URL=connectionString;
 try{await migrate()}finally{if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous}
 const pool=new Pool({connectionString,max:4});t.after(()=>pool.end());const vault=createVault(randomBytes(32)),store=createProviderStore(pool,vault);
 const a=randomUUID(),b=randomUUID(),credentials={username:'test-user',password:'private-test-password'};
 const cookie=await store.issue(a,credentials),otherCookie=await store.issue(b,{username:'other',password:'other-private-password'});
 let account=await store.find(cookie);assert.equal(account.id,a);
 assert.ok(account.remaining>2591900&&account.remaining<=2592000);
 const expired=await store.issue(a,credentials),stale=await store.find(expired);
 await pool.query("UPDATE seven_tv_provider_sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1",[stale.sessionId]);
 assert.equal(await store.find(expired),null);assert.equal((await store.find(cookie)).id,a);
 const entries=Array.from({length:45},(_,i)=>({title:'Movie '+String(i).padStart(2,'0'),kind:'movies',category:'Drama',extension:'mp4',url:'https://media.test/test-user/private-test-password/'+i+'.mp4',seriesTitle:null,season:null,episode:null}));
 entries.push({title:'Série A S01 E01',kind:'series',category:'Series',extension:'mp4',url:'https://media.test/series/test-user/private-test-password/episode1.mp4',seriesTitle:'Série A',season:1,episode:1});
 entries.push({title:'Série A S01 E02',kind:'series',category:'Series',extension:'mp4',url:'https://media.test/series/test-user/private-test-password/episode2.mp4',seriesTitle:'Série A',season:1,episode:2});
 entries[0].artworkUrl='https://images.test/movie.png';entries[45].artworkUrl='https://images.test/series.png';
 const repeated={...entries[0],title:'Repeated URL',category:'Duplicate'};
 const result=await store.import(a,[...entries,repeated]);assert.equal(result.total,47);account=await store.find(cookie);
 const first=await store.list(account,{kind:'movies'});assert.equal(first.items.length,40);assert.ok(first.next);assert.doesNotMatch(JSON.stringify(first),/private-test-password|url_cipher|https:/);
 const second=await store.list(account,{kind:'movies',cursor:first.next});assert.equal(second.items.length,5);assert.equal(second.next,null);
 assert.equal((await store.list(account,{query:'Movie 42'})).items.length,1);
 const globalSearch=await store.list(account,{query:'serie',groupSeries:true});
 assert.equal(globalSearch.items.length,1);assert.equal(globalSearch.items[0].episodeCount,2);
 assert.equal(globalSearch.items[0].title,'Série A');
 const page=await store.list(account,{query:'Movie',groupSeries:true});
 assert.equal(page.items.length,40);assert.ok(page.next);
 const rest=await store.list(account,{query:'Movie',groupSeries:true,cursor:page.next});
 assert.equal(rest.items.length,5);assert.equal(new Set([...page.items,...rest.items].map(i=>i.id)).size,45);
 assert.equal((await store.list(account,{query:'%',groupSeries:true})).items.length,0);
 const folders=await store.list(account,{kind:'series'});assert.equal(folders.items.length,1);assert.equal(folders.items[0].episodeCount,2);
 const episodes=await store.list(account,{kind:'series',series:'Série A'});assert.equal(episodes.items.length,2);
 assert.deepEqual(await store.groups(account),['Drama','Series']);
 const item=await store.item(account,first.items[0].id);assert.equal(item.url,entries[0].url);assert.equal(item.artworkUrl,entries[0].artworkUrl);assert.equal(first.items[0].artwork,'/api/provider/items/'+item.id+'/art');
 assert.doesNotMatch(JSON.stringify(first),/images.test|artwork_cipher/);
 assert.ok(folders.items[0].artwork);assert.equal(episodes.items[0].artwork,episodes.items[1].artwork);assert.deepEqual(await store.alternateArtwork(account,await store.item(account,episodes.items[1].id)),[entries[45].artworkUrl]);
 assert.deepEqual(await store.groups(account,'movies'),['Drama']);assert.deepEqual(await store.groups(account,'series'),['Series']);
 assert.equal((await store.list(account,{kind:'movies',category:'Drama'})).items.length,40);
 assert.equal((await store.list(account,{kind:'movies',category:'Series'})).items.length,0);
 assert.equal((await store.list(account,{kind:'series',category:'Series'})).items.length,1);
 assert.equal((await store.list(account,{kind:'series',category:'Drama'})).items.length,0);
 const cipher=(await pool.query('SELECT artwork_cipher FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND id=$3',[a,account.generation,item.id])).rows[0].artwork_cipher;assert.equal(cipher.includes('images.test'),false);
 const other=await store.find(otherCookie);assert.equal(await store.item({...other,generation:account.generation},item.id),null);
 assert.deepEqual(await store.credentials(account),credentials);
 await store.metadataWrite(account,'movie:'+item.id,{available:true,synopsis:'Sinopse do servidor'});
 assert.equal((await store.metadataRead(account,'movie:'+item.id)).data.synopsis,'Sinopse do servidor');
 assert.ok((await store.metadataRead(account,'movie:'+item.id)).expires>Date.now());assert.equal(await store.metadataRead(other,'movie:'+item.id),null);
 const raw=(await pool.query('SELECT credentials_cipher FROM seven_tv_provider_accounts WHERE id=$1',[a])).rows[0];assert.equal(raw.credentials_cipher.includes(credentials.password),false);
 const kept=first.items[1].id,progressItem=(await store.list(account,{query:'Movie 42'})).items[0].id;
 await store.save(account,kept,'favorites',true);await store.save(account,kept,'favorites',true);assert.equal((await store.list(account,{collection:'favorites'})).items.length,1);
 assert.equal((await store.list(other,{collection:'favorites'})).items.length,0);
 await store.save(account,kept,'favorites',false);assert.equal((await store.list(account,{collection:'favorites'})).items.length,0);
 await store.save(account,kept,'watchlist',true);
 await store.progress(account,progressItem,120,600,false);assert.equal((await store.continueWatching(account))[0].resumeAt,120);assert.equal((await store.item(account,progressItem)).resumeAt,120);assert.equal((await store.continueWatching(other)).length,0);
 await store.progress(account,progressItem,595,600,false);assert.equal((await store.continueWatching(account)).length,1);await store.progress(account,progressItem,600,600,true);assert.equal((await store.continueWatching(account)).length,0);
 await store.progress(account,progressItem,200,600,false);const home=await store.home(account);assert.equal(home.continueWatching[0].resumeAt,200);assert.equal(home.counts.watchlist,1);assert.ok(home.movies[0].artwork);assert.ok(home.series[0].artwork);assert.doesNotMatch(JSON.stringify(home),/images.test|private-test-password/);
 const generation=account.generation;
 await assert.rejects(store.import(a,(async function*(){yield entries[0];throw Error('upstream interrupted')})()));
 account=await store.find(cookie);assert.equal(account.generation,generation);assert.equal(account.state,'error');assert.equal((await store.list(account,{kind:'movies'})).items.length,40);
 account=await store.find(cookie);assert.equal(account.total,47);assert.ok(await store.item(account,item.id));
 assert.equal((await store.list(account,{kind:'series'})).items.length,1);assert.deepEqual(await store.groups(account),['Drama','Series']);
 await store.import(b,[{...entries[0],artworkUrl:null}]);const withoutArt=await store.home(await store.find(otherCookie));assert.equal(withoutArt.movies.length,1);assert.equal(withoutArt.movies[0].artwork,'/api/provider/items/'+withoutArt.movies[0].id+'/art');assert.equal((await store.item(await store.find(otherCookie),withoutArt.movies[0].id)).artworkUrl,null);assert.equal((await store.list(await store.find(otherCookie),{kind:'movies'})).items.length,1);
 await store.import(a,entries);account=await store.find(cookie);
 assert.notEqual(account.generation,generation);assert.equal(account.total,47);assert.equal((await store.continueWatching(account))[0].resumeAt,200);assert.equal((await store.list(account,{collection:'watchlist'})).items.length,1);assert.ok(await store.item(account,item.id));
 assert.equal((await store.list(account,{kind:'movies',query:'Movie 00'})).items.length,1);
 assert.equal((await store.list(account,{kind:'series',series:'Série A'})).items.length,2);
 const replacement=await store.issue(a,{...credentials,password:'changed-private-password'});assert.equal(await store.find(cookie),null);assert.ok(await store.find(replacement));
 await store.revoke(replacement);assert.equal(await store.find(replacement),null);
});

test('first batches are playable only by the importing account and roll back on failure', {skip:!connectionString}, async t=>{
 const {Pool}=require('../../backend/node_modules/pg');
 const {createVault}=require('../../backend/provider/vault.cjs');
 const {createProviderStore}=require('../../backend/provider/store.cjs');
 assert.match(new URL(connectionString).pathname,/^\/seven_tv_test(?:_[a-z0-9]+)?$/);
 const pool=new Pool({connectionString,max:5}); t.after(()=>pool.end());
 const store=createProviderStore(pool,createVault(randomBytes(32)));
 const a=randomUUID(),b=randomUUID(), credentials={username:'demo',password:'private'};
 const cookie=await store.issue(a,credentials),other=await store.issue(b,credentials);
 const movie=n=>({title:'Film '+n,kind:'movies',extension:'mp4',category:'Test',url:'https://media.test/movie/demo/private/'+n+'.mp4'});
 const entries=Array.from({length:500},(_,n)=>movie(n));
 let checked=false;
 await assert.rejects(store.import(a,(async function*(){
   yield* entries;
   const current=await store.find(cookie);
   assert.equal(current.state,'loading');assert.equal(current.total,500);assert.ok(current.preview);
   const preview=await store.home(current);
   assert.equal(preview.counts.movies,500);
   assert.equal(preview.movies.length,10);
   assert.doesNotMatch(JSON.stringify(preview),/private|https:/);
   const id=preview.movies[0].id;
   const item=await store.item(current,id);
   assert.ok(item);assert.equal(await store.item(await store.find(other),id),null);
   assert.equal((await store.home(await store.find(other))).movies.length,0);
   assert.equal((await pool.query('SELECT generation FROM seven_tv_provider_accounts WHERE id=$1',[a])).rows[0].generation,null);
   checked=true;
   throw Error('Test interruption');
 })()),/Test interruption/);
 assert.ok(checked);
 const interrupted=await store.find(cookie);
 assert.equal(interrupted.state,'error');assert.equal(interrupted.generation,null);
 assert.equal((await pool.query('SELECT count(*)::int AS n FROM seven_tv_provider_items WHERE account_id=$1',[a])).rows[0].n,0);
 const completed=await store.import(a,(async function*(){
   yield* entries;
   const first=await store.find(cookie);
   assert.equal((await store.home(first)).counts.movies,500);
   for(let i=500;i<1000;i++)yield {...movie(i),kind:'live'};
   const next=await store.find(cookie);
   assert.equal(next.total,1000);assert.equal((await store.home(next)).counts.live,500);
   yield movie(1000);
 })());
 assert.equal(completed.total,1001);
 const live=await store.find(cookie);
 assert.equal(live.state,'ready');assert.equal(live.preview,undefined);
 assert.equal((await store.home(live)).counts.movies,501);
 await assert.rejects(store.import(a,(async function*(){
   yield* entries;
   const during=await store.find(cookie);
   assert.equal(during.generation,live.generation);assert.equal(during.total,1001);
   throw Error('Later interruption');
 })()),/Later interruption/);
 assert.equal((await store.find(cookie)).total,1001);
 let changed;
 await assert.rejects(store.import(b,(async function*(){
   yield* entries;
   assert.ok((await store.find(other)).preview);
   changed=await store.issue(b,{...credentials,password:'changed'});
   assert.equal((await store.find(changed)).generation,null);
   yield movie(550);
 })()),/Stale import|credentials changed/);
 assert.equal(await store.find(other),null);assert.equal((await store.find(changed)).total,0);
});

test('Sigma: partial playlists roll back independently and only unique subscriber videos are committed',{skip:!connectionString},async t=>{
 assert.match(new URL(connectionString).pathname,/^\/seven_tv_test(?:_[a-z0-9]+)?$/);
 const {Pool}=require('../../backend/node_modules/pg');
 const {migrate}=require('../../backend/db/migrate.cjs');
 const {createVault}=require('../../backend/provider/vault.cjs');
 const {createProviderStore}=require('../../backend/provider/store.cjs');
 const previous=process.env.DATABASE_URL;process.env.DATABASE_URL=connectionString;
 try{await migrate()}finally{if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous}
 const pool=new Pool({connectionString,max:4});t.after(()=>pool.end());
 const vault=createVault(randomBytes(32)),store=createProviderStore(pool,vault),id=randomUUID();
 const credentials={username:'user',password:'private-fixture'},cookie=await store.issue(id,credentials);
 const version=vault.version(JSON.stringify(credentials));
 const movie=n=>({kind:'movies',title:'Filme '+n,category:'Aventura',extension:'mp4',url:'https://source.test/movie/user/private-fixture/'+n+'.mp4'});
 const episode={...movie(4),kind:'series',title:'Show S01 E01',seriesTitle:'Show',season:1,episode:1,url:'https://source.test/series/user/private-fixture/4.mp4'};
 async function* broken(){for(let i=1;i<=530;i++)yield movie(i);throw Error('interrupted')}
 const base=[movie(0),movie(0)];
 const fallback=await store.import(id,base,{extraSources:[broken()],credentialVersion:version});
 assert.equal(fallback.total,1);assert.equal(fallback.extraSource,'rejected');
 let account=await store.find(cookie);assert.equal(account.state,'ready');
 const first=(await store.list(account,{kind:'movies'})).items[0];await store.save(account,first.id,'favorites',true);
 await store.progress(account,first.id,44,900,false);
 const recovered=await store.import(id,base,{extraSources:[broken(),[movie(0),movie(1),episode,episode]],credentialVersion:version});
 assert.equal(recovered.extraSource,'added');assert.equal(recovered.total,3);
 account=await store.find(cookie);
 const home=await store.home(account);
 assert.equal(home.counts.movies,2);assert.equal(home.counts.series,1);assert.equal(home.counts.favorites,1);
 assert.equal(home.continueWatching[0].resumeAt,44);
 assert.doesNotMatch(JSON.stringify(home),/private-fixture|source\.test/);
 const raw=await pool.query('SELECT url_cipher FROM seven_tv_provider_items WHERE account_id=$1',[id]);
 assert.equal(raw.rowCount,3);assert.doesNotMatch(JSON.stringify(raw.rows),/private-fixture/);
 await assert.rejects(store.import(id,base,{credentialVersion:'stale'}));
 assert.equal((await store.find(cookie)).generation,account.generation);
});

test('autoplay skips duplicates, exclusions and other accounts across pages and seasons', {skip:!connectionString}, async t=>{
 const {Pool}=require('../../backend/node_modules/pg');
 const {createVault}=require('../../backend/provider/vault.cjs');
 const {createProviderStore}=require('../../backend/provider/store.cjs');
 assert.match(new URL(connectionString).pathname,/^\/seven_tv_test(?:_[a-z0-9]+)?$/);
 const pool=new Pool({connectionString,max:3});t.after(()=>pool.end());
 const store=createProviderStore(pool,createVault(randomBytes(32)));
 const a=randomUUID(),b=randomUUID(),credentials={username:'demo',password:'private'};
 const cookie=await store.issue(a,credentials);await store.issue(b,credentials);
 const make=(season,episode,seriesTitle='Sul')=>({
   title:seriesTitle+' S'+season+' E'+episode,kind:'series',category:'Séries',extension:'mp4',
   url:'https://media.test/series/private/'+randomUUID()+'.mp4',seriesTitle,season,episode
 });
 const catalog=Array.from({length:41},(_,i)=>make(1,i+1));
 await store.import(a,[...catalog,make(1,41),make(1,42),make(1,43,'Norte'),make(2,1),make(2,null)]);
 await store.import(b,[make(1,43)]);
 const owner=await store.find(cookie);
 const page=await store.episodes(owner,'Sul');
 const successor=async id=>(await store.item(owner,id,{includeNextEpisode:true})).nextEpisode;
 const current=page.items[39];
 assert.equal((await store.item(owner,current.id)).nextEpisode,undefined);
 const next=await successor(current.id);
 assert.deepEqual(next,{id:next.id,title:'Sul S1 E41',kind:'series',seriesTitle:'Sul',season:1,episode:41});
 const hidden=await successor(next.id);
 assert.equal(hidden.episode,42);
 await pool.query('INSERT INTO seven_tv_provider_exclusions(account_id,item_id,status) VALUES ($1,$2,403)',[a,hidden.id]);
 const season=await successor(next.id);
 assert.equal(season.title,'Sul S2 E1');
 assert.equal(await successor(season.id),null);
});

test('Continue Watching keeps only the last episode actually watched per series, before the page limit', {skip:!connectionString}, async t=>{
 const {Pool}=require('../../backend/node_modules/pg');
 const {createVault}=require('../../backend/provider/vault.cjs');
 const {createProviderStore}=require('../../backend/provider/store.cjs');
 assert.match(new URL(connectionString).pathname,/^\/seven_tv_test(?:_[a-z0-9]+)?$/);
 const pool=new Pool({connectionString,max:3});t.after(()=>pool.end());
 const store=createProviderStore(pool,createVault(randomBytes(32)));
 const id=randomUUID(),cookie=await store.issue(id,{username:'test',password:'private'});
 const make=(episode,seriesTitle='Sul',season=1)=>({
  title:seriesTitle+' S'+season+' E'+episode,kind:'series',category:'Séries',extension:'mp4',
  url:'https://media.test/series/'+randomUUID()+'.mp4',seriesTitle,season,episode
 });
 const film=n=>({...make(n),kind:'movies',seriesTitle:null,season:null,episode:null,title:'Movie '+n});
 await store.import(id,[...Array.from({length:15},(_,i)=>make(i+1)),make(1,'Sul',2),make(1,'Norte'),film(1),film(2)]);
 const account=await store.find(cookie);
 const eps=(await store.episodes(account,'Sul')).items;
 const other=(await store.episodes(account,'Norte')).items[0];
 const movies=(await store.list(account,{kind:'movies'})).items;
 for(const item of [...movies,other,...eps])await store.progress(account,item.id,81,1800);
 const recent=()=>store.continueWatching(account);
 assert.deepEqual((await recent()).map(x=>x.id),[eps.at(-1).id,other.id,movies[1].id,movies[0].id]);
 const second=eps[1],third=eps[2];
 await store.progress(account,second.id,280,1800);
 await store.item(account,third.id,{includeNextEpisode:true});
 assert.equal((await recent())[0].id,second.id);
 await store.progress(account,third.id,0.25,1800);
 assert.equal((await recent())[0].id,third.id);
 await store.progress(account,third.id,300,1800);
 const cards=(await store.home(account)).continueWatching.filter(i=>i.seriesTitle==='Sul');
 assert.deepEqual(cards.map(x=>[x.season,x.episode,x.resumeAt]),[[1,3,300]]);
 assert.equal((await store.item(account,second.id)).resumeAt,280);
 await store.progress(account,third.id,1800,1800,true);
 assert.equal((await recent()).some(x=>x.seriesTitle==='Sul'),false);
 await store.progress(account,second.id,140,1800);
 assert.equal((await recent())[0].id,second.id);
});

test('live rendition stays within the channel, generation, origin, category and account', {skip:!connectionString}, async t=>{
 const {Pool}=require('../../backend/node_modules/pg');
 const {createVault}=require('../../backend/provider/vault.cjs');
 const {createProviderStore}=require('../../backend/provider/store.cjs');
 assert.match(new URL(connectionString).pathname,/^\/seven_tv_test(?:_[a-z0-9]+)?$/);
 const pool=new Pool({connectionString,max:3});t.after(()=>pool.end());
 const store=createProviderStore(pool,createVault(randomBytes(32)));
 const a=randomUUID(),b=randomUUID(),credentials={username:'demo',password:'private'};
 const cookie=await store.issue(a,credentials);await store.issue(b,credentials);
 const channel=(title,category='Esportes',host='media.test')=>({
  title,kind:'live',extension:'ts',category,url:'https://'+host+'/'+randomUUID()+'.ts'
 });
 const hd=channel('Canal 1 HD'),plus=channel('Canal 1 HD+');
 await store.import(a,[hd,plus,channel('Canal 1 SD','Local'),channel('Canal 2 HD+'),channel('Canal 1 FHD','Esportes','other.test'),channel('Canal 1 UHD')]);
 await store.import(b,[channel('Canal 1 HD+'),channel('Canal 1 SD')]);
 const account=await store.find(cookie);
 const items=(await store.list(account,{kind:'live'})).items;
 const get=title=>items.find(x=>x.title===title);
 const selected=await store.item(account,get(hd.title).id);
 assert.equal(await store.liveAlternate(account,selected),plus.url);
 await pool.query('INSERT INTO seven_tv_provider_exclusions(account_id,item_id,status) VALUES ($1,$2,403)',[a,get(plus.title).id]);
 const uhd=await store.item(account,get('Canal 1 UHD').id);
 assert.equal(await store.liveAlternate(account,selected),uhd.url);
 await pool.query('INSERT INTO seven_tv_provider_exclusions(account_id,item_id,status) VALUES ($1,$2,403)',[a,uhd.id]);
 assert.equal(await store.liveAlternate(account,selected),null);
 await store.import(a,[hd]);
 assert.equal(await store.liveAlternate(account,selected),null);
});
