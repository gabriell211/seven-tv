'use strict';
const {ProviderError}=require('./network.cjs');
const {storedSource}=require('./sources.cjs');
const {parseGuide}=require('./epg.cjs');
const {createCoverDirectory}=require('./covers.cjs');
const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
function text(value,max=600){return typeof value==='string'?value.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max):''}
function cleanInfo(info={}){
 const date=text(info.releasedate||info.releaseDate,30),year=/\b(?:19|20)\d{2}\b/.exec(date)?.[0]||'';
 const seconds=Number(info.duration_secs),minutes=Number(info.episode_run_time),rating=Number(info.rating);
 return {synopsis:text(info.plot||info.description,6000),year,genre:text(info.genre,200),cast:text(info.cast||info.actors,1000),director:text(info.director,300),country:text(info.country,150),age:text(info.mpaa_rating||info.age,40),durationMinutes:Number.isFinite(seconds)&&seconds>0?Math.round(seconds/60):Number.isFinite(minutes)&&minutes>0?Math.round(minutes):null,rating:info.rating!==''&&info.rating!=null&&Number.isFinite(rating)&&rating>0&&rating<=10?rating:null};
}
function createMetadata({network,store,clock=Date.now,maxBytes=32*1024*1024}={}){
 const directories=new Map(),inflight=new Map(),controllers=new Set(),guides=new Map();let closed=false;
 async function json(credentials,action,id){
  const selected=storedSource(network,credentials);
  const url=new URL('/player_api.php',selected.sourceOrigin);url.searchParams.set('username',credentials.username);url.searchParams.set('password',credentials.password);url.searchParams.set('action',action);
  if(id)url.searchParams.set(action==='get_short_epg'?'stream_id':action==='get_vod_info'?'vod_id':'series_id',id);
  if(action==='get_short_epg')url.searchParams.set('limit','8');
  const controller=new AbortController();controllers.add(controller);const timer=setTimeout(()=>controller.abort(),25000);timer.unref();let response;
  try{response=await selected.open(url.href,{kind:'playlist',signal:controller.signal});let size=0;const chunks=[];for await(const chunk of response){size+=chunk.length;if(size>(action==='get_short_epg'?Math.min(maxBytes,262144):maxBytes))throw new ProviderError('metadata');chunks.push(chunk)}return JSON.parse(Buffer.concat(chunks).toString('utf8'))}
  finally{clearTimeout(timer);controllers.delete(controller);response?.destroy()}
 }
 async function directory(account,credentials){
  const hit=directories.get(account.id);if(hit&&hit.expires>clock())return hit.promise;
  if(directories.size>=5)directories.delete(directories.keys().next().value);
  const entry={expires:clock()+3600000,promise:(async()=>{const rows=await json(credentials,'get_series');if(!Array.isArray(rows)||rows.length>50000)throw new ProviderError('metadata');const map=new Map();for(const row of rows)if(typeof row.name==='string'&&/^\d{1,16}$/.test(String(row.series_id)))map.set(normalize(row.name),String(row.series_id));return map})()};
  directories.set(account.id,entry);try{return await entry.promise}catch(error){directories.delete(account.id);throw error}
 }
 const covers=createCoverDirectory({clock,validate:(url,kind)=>network.validate(url,kind),load:async(account,action)=>json(await store.credentials(account),action)});
 return {
  cover(account,item){return covers.get(account,item)},
  async guide(account,item){
   if(closed||item.kind!=='live')return {available:false,current:null,next:null};
   const id=/\/(\d{1,16})(?:\.[a-z0-9]+)?$/i.exec(new URL(item.url).pathname)?.[1];
   if(!id)return {available:false,current:null,next:null};
   const key=account.id+':epg:'+account.generation+':'+id;
   const cached=guides.get(key);if(cached&&cached.expires>clock())return parseGuide(cached.data,clock());
   if(inflight.has(key))return inflight.get(key);
   if(inflight.size>=4)return {available:false,current:null,next:null};
   const promise=(async()=>{try{
    const credentials=await store.credentials(account),data=await json(credentials,'get_short_epg',id);
    if(guides.size>=256)guides.delete(guides.keys().next().value);
    guides.set(key,{data,expires:clock()+60000});return parseGuide(data,clock());
   }catch{return {available:false,current:null,next:null}}})().finally(()=>inflight.delete(key));
   inflight.set(key,promise);return promise;
  },
  async get(account,item){
   if(closed||item.kind==='live')return {available:false};
   const key=item.kind==='series'?'series:'+normalize(item.seriesTitle||item.title):'movie:'+item.id;
   const saved=await store.metadataRead(account,key);if(saved&&saved.expires>clock())return saved.data;
   const requestKey=account.id+':'+key;if(inflight.has(requestKey))return inflight.get(requestKey);if(inflight.size>=4)return saved?.data||{available:false};
   const promise=(async()=>{
    try{const credentials=await store.credentials(account);let info;
     if(item.kind==='series'){const id=(await directory(account,credentials)).get(normalize(item.seriesTitle||item.title));if(!id)return {available:false};info=(await json(credentials,'get_series_info',id)).info}
     else{const id=/\/(\d{1,16})\.[a-z0-9]+$/i.exec(new URL(item.url).pathname)?.[1];if(!id)return {available:false};info=(await json(credentials,'get_vod_info',id)).info}
     if(!info||typeof info!=='object'||Array.isArray(info))throw new ProviderError('metadata');
     const data=cleanInfo(info);data.available=Object.values(data).some(value=>value!==''&&value!==null);await store.metadataWrite(account,key,data);return data;
    }catch{return saved?.data||{available:false}}
   })().finally(()=>inflight.delete(requestKey));inflight.set(requestKey,promise);return promise;
  },
  async close(){closed=true;covers.close();for(const controller of controllers)controller.abort();await Promise.allSettled([...inflight.values()]);directories.clear();guides.clear()}
 };
}
module.exports={createMetadata,cleanInfo};
