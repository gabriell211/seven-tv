'use strict';
const {Readable}=require('node:stream');
const {parseM3u}=require('./m3u.cjs');
const {ProviderError}=require('./network.cjs');

const DEFAULT_MAX_BYTES=128*1024*1024;
const DEFAULT_MAX_ENTRIES=150000;

function digitalPrimaryUrl(network,{username,password}){
 const base=new URL(network.sourceOrigin);
 base.pathname='/ssiptv/get/'+encodeURIComponent(username)+'/'+encodeURIComponent(password)+'/download_m3u';
 return base.href;
}

function indexPath(network,credentials,value,action){
 let target;
 try{target=network.validate(value,'playlist')}catch{throw new ProviderError('destination')}
 const origin=new URL(network.sourceOrigin);
 if(target.hostname!==origin.hostname||target.search||target.hash)throw new ProviderError('destination');
 let segments;
 try{segments=target.pathname.split('/').filter(Boolean).map(decodeURIComponent)}catch{throw new ProviderError('destination')}
 if(segments.length<5||segments.length>6||segments[0]!=='ssiptv'||segments[1]!=='get'||
    segments[2]!==credentials.username||segments[3]!==credentials.password||segments[4]!==action||
    (segments.length===6&&!/^-?\d{1,12}$/.test(segments[5])))throw new ProviderError('destination');
 if(['list_movies','list_series','list_episodes'].includes(action)!==(segments.length===6))throw new ProviderError('destination');
 return target.href;
}

function createDigitalCatalog({network,credentials,signal,maxBytes=DEFAULT_MAX_BYTES,maxEntries=DEFAULT_MAX_ENTRIES}={}){
 if(!network||!credentials||!Number.isSafeInteger(maxBytes)||maxBytes<1||
    !Number.isSafeInteger(maxEntries)||maxEntries<1)throw Error('Invalid Digital catalog');
 let bytes=0,entries=0;
 const count=async function*(response){
  for await(const chunk of response){
   bytes+=chunk.length;
   if(bytes>maxBytes)throw new ProviderError('size');
   yield chunk;
  }
 };
 const parse=(response,entryKind='media',allowEmpty=false)=>parseM3u(Readable.from(count(response)),{
  maxBytes, maxEntries, allowEmpty,
  validateUrl:value=>network.validate(value,entryKind),
  validateArtwork:value=>network.validate(value,'artwork'),
 });
 const bounded=async function*(iterator){
  for await(const entry of iterator){
   if(++entries>maxEntries)throw new ProviderError('size');
   yield entry;
  }
 };
 const list=async function*(url,entryKind='media',allowEmpty=false){
  const response=await network.open(url,{kind:'playlist',signal});
  try{yield* bounded(parse(response,entryKind,allowEmpty))}finally{response.destroy()}
 };
 return {list,parse,bounded};
}

async function* digitalEntries({network,credentials,signal,primary,maxBytes,maxEntries}={}){
 if(!primary?.first||!primary.iterator)throw Error('Invalid Digital primary');
 const catalog=createDigitalCatalog({network,credentials,signal,maxBytes,maxEntries});
 const master=[primary.first];
 for await(const entry of primary.iterator){
  master.push(entry);
  if(master.length>3)throw new ProviderError('invalid_playlist');
 }
 const byAction=new Map();
 for(const entry of master){
  let found=false;
  for(const action of ['list_lives','movie_categories','serie_categories']){
   try{
    const url=indexPath(network,credentials,entry.url,action);
    if(byAction.has(action))throw new ProviderError('invalid_playlist');
    byAction.set(action,url);
    found=true;
    break;
   }catch(error){if(error.code==='invalid_playlist')throw error}
  }
  if(!found)throw new ProviderError('destination');
 }
 if(byAction.size!==3)throw new ProviderError('invalid_playlist');
 for await(const item of catalog.list(byAction.get('list_lives'))){
  if(item.kind!=='live'||item.extension!=='m3u8')throw new ProviderError('invalid_playlist');
  yield item;
 }
 for(const [section,categoryAction,itemAction] of [
  ['movies','movie_categories','list_movies'],
  ['series','serie_categories','list_series'],
 ]){
  const categories=[];
  for await(const item of catalog.list(byAction.get(categoryAction),'playlist'))
   categories.push({...item,url:indexPath(network,credentials,item.url,itemAction)});
  const all=categories.find(item=>new URL(item.url).pathname.includes('/'+itemAction+'/-1/'));
  // The combined movie export times out; the combined series export omits
  // category names. Category lists preserve the provider's grouping.
  const grouped=categories.filter(item=>item!==all);
  const selected=grouped.length?grouped:categories;
  const seen=new Set();
  for(const category of selected){
   if(seen.has(category.url))continue;
   seen.add(category.url);
   for await(const item of catalog.list(category.url,section==='series'?'playlist':'media',true)){
    if(section==='series'){
     const url=indexPath(network,credentials,item.url,'list_episodes');
     yield {...item,kind:'series',extension:'index',url,seriesTitle:item.title,
      season:null,episode:null,digitalSummary:true,
      category:item.category==='Outros'?(category.title||'Séries'):item.category};
    }else{
     if(item.kind!=='movies')throw new ProviderError('invalid_playlist');
     yield {...item,category:item.category==='Outros'?(category.title||'Filmes'):item.category};
    }
   }
  }
 }
}

async function* digitalEpisodes({network,credentials,signal,summary,maxBytes=16*1024*1024,maxEntries=1000}={}){
 if(!summary||summary.kind!=='series'||!summary.digitalSummary)throw new ProviderError('destination');
 const url=indexPath(network,credentials,summary.url,'list_episodes');
 const catalog=createDigitalCatalog({network,credentials,signal,maxBytes,maxEntries});
 for await(const item of catalog.list(url)){
  if(item.kind!=='series')throw new ProviderError('invalid_playlist');
  const found=/(?:epis[oó]dio|episode)\s*(\d{1,4})/i.exec(item.title);
  yield {...item,category:summary.category,seriesTitle:summary.seriesTitle,
   season:item.season,episode:item.episode??(found?Number(found[1]):null),
   artworkUrl:item.artworkUrl||summary.artworkUrl};
 }
}

module.exports={digitalPrimaryUrl,digitalEntries,digitalEpisodes,indexPath,createDigitalCatalog};
