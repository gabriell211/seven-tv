'use strict';
// Exact provider identifiers only: never search for a visually similar title.
function seriesKey(value){return typeof value==='string'?value.normalize('NFC').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR'):''}
function validatedCover(row,validate){
 for(const value of [row.cover,row.stream_icon,row.movie_image]){
  if(typeof value!=='string'||!value||value.length>2048)continue;
  try{const url=new URL(value);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.hash)continue;validate(url.href,'artwork');return url.href}catch{}
 }
 return null;
}
function indexCovers(rows,kind,validate){
 if(!Array.isArray(rows)||rows.length>100000)throw Error('Invalid cover directory');
 const map=new Map();
 for(const row of rows){
  if(!row||typeof row!=='object')continue;
  const key=kind==='series'?seriesKey(row.name):String(row.stream_id??'');
  if(!key||(kind!=='series'&&!/^\d{1,16}$/.test(key)))continue;
  const cover=validatedCover(row,validate);
  if(kind==='series'){
   const id=String(row.series_id??'');
   if(!/^\d{1,16}$/.test(id))continue;
   if(map.has(key)&&map.get(key).id!==id){map.set(key,{id:null,cover:null});continue}
   if(!map.has(key)||!map.get(key).cover)map.set(key,{id,cover});
  }else if(cover){if(!map.has(key))map.set(key,{cover});else if(map.get(key).cover!==cover)map.set(key,{cover:null})}
 }
 return map;
}
function createCoverDirectory({load,validate,clock=Date.now,maxAccounts=8}){
 const cache=new Map();let closed=false;
 return {
  async get(account,item){
   if(closed||!['movies','series'].includes(item.kind))return null;
   const key=item.kind==='series'?seriesKey(item.seriesTitle||item.title):/\/(\d{1,16})(?:\.[a-z0-9]+)?$/i.exec(new URL(item.url).pathname)?.[1];
   if(!key)return null;
   const cacheKey=account.id+':'+account.generation+':'+item.kind,now=clock();
   let entry=cache.get(cacheKey);
   if(!entry||entry.expires<=now){
    if(cache.size>=maxAccounts*2)cache.delete(cache.keys().next().value);
    if([...cache.values()].filter(e=>e.pending).length>=2)return null;
    entry={expires:Infinity,pending:true,promise:null};
    entry.promise=Promise.resolve().then(()=>load(account,item.kind==='series'?'get_series':'get_vod_streams')).then(rows=>{
     entry.expires=clock()+60*60*1000;return indexCovers(rows,item.kind,validate);
    }).catch(()=>{entry.expires=clock()+5*60*1000;return new Map()}).finally(()=>{entry.pending=false});
    cache.set(cacheKey,entry);
   }
   return (await entry.promise).get(key)?.cover||null;
  },
  close(){closed=true;cache.clear()}
 };
}
module.exports={createCoverDirectory,indexCovers,seriesKey};
