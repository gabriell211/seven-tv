'use strict';
const {StringDecoder}=require('node:string_decoder');
const {ProviderError}=require('./network.cjs');
function normalize(value){return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()}
function metadata(line){
 let quote='',comma=-1;
 for(let i=0;i<line.length;i++){
  if(line[i]===quote)quote='';else if(!quote&&(line[i]==='"'||line[i]==="'"))quote=line[i];
  else if(line[i]===','&&!quote){comma=i;break}
 }
 // Some exports leave literal quotes inside metadata. Recover the separator
 // from a later well-formed attribute rather than splitting inside a title.
 const endings=[...line.matchAll(/(?:^|\s)(?:group-title|description)\s*=\s*(?:"[^"]*"|'[^']*')\s*,/gi)];
 const end=endings.at(-1);
 if(end&&(comma<0||comma>=end.index&&comma<end.index+end[0].length))comma=end.index+end[0].length-1;
 if(comma<0)return null;
 const attributes=line.slice(0,comma);
 function attribute(name){const match=new RegExp('(?:^|\\s)'+name+'\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s,]*))','i').exec(attributes);return match?.[1]??match?.[2]??match?.[3]??''}
 const clean=value=>value.replace(/[\u0000-\u001f\u007f]/g,' ').trim();
 return {title:(clean(line.slice(comma+1))||clean(attribute('tvg-name'))).slice(0,300),category:clean(attribute('group-title')).slice(0,120),logo:attribute('tvg-logo')};
}
function sameCredentials(value,username,password){
 try{const u=new URL(value),parts=u.pathname.split('/').map(decodeURIComponent);return parts.some((part,i)=>part===username&&parts[i+1]===password)||(u.searchParams.get('username')===username&&u.searchParams.get('password')===password)}catch{return false}
}
async function* lines(stream,maxBytes){
 const decoder=new StringDecoder('utf8');let pending='',size=0;
 for await(const chunk of stream){size+=chunk.length;if(size>maxBytes)throw new ProviderError('size');pending+=decoder.write(chunk);
  let end;while((end=pending.indexOf('\n'))>=0){if(end>16384)throw new ProviderError('line');yield pending.slice(0,end).replace(/\r$/,'');pending=pending.slice(end+1)}
  if(pending.length>16384)throw new ProviderError('line');
 }
 pending+=decoder.end();if(pending)yield pending;
}
async function* parseM3u(stream,{validateUrl,validateArtwork,maxBytes=128*1024*1024,maxEntries=500000,allowEmpty=false}={}){
 let header=false,pending=null,count=0,emitted=0;
 for await(let line of lines(stream,maxBytes)){
  line=line.replace(/^\uFEFF/,'').trim();if(!line)continue;
  if(!header){if(!/^#EXTM3U(?:\s|$)/.test(line))throw new ProviderError('invalid_playlist');header=true;continue}
  if(line.startsWith('#EXTINF:')){pending=metadata(line);continue}
  if(line.toUpperCase().startsWith('#EXTGRP:')&&pending){
   if(!pending.category)pending.category=line.slice(8).replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,120);
   continue;
  }
  if(line.startsWith('#'))continue;
  if(!pending)throw new ProviderError('invalid_playlist');
  let u;try{u=new URL(line);validateUrl?.(u.href)}catch{throw new ProviderError('destination')}
  if(++count>maxEntries)throw new ProviderError('size');
  // A blank title still consumes an entry and must pass the destination checks.
  if(!pending.title){pending=null;continue}
  const kind=u.pathname.startsWith('/movie/')?'movies':u.pathname.startsWith('/series/')?'series':'live';
  const extension=(/\.([a-z0-9]{1,6})$/i.exec(u.pathname)?.[1]||'ts').toLowerCase();
  const episode=kind==='series'?/^(.*?)\s*[-._ ]*S(\d{1,3})\s*E(\d{1,4})(?:\b|[ ._-])/i.exec(pending.title):null;
  let artworkUrl=null;
  if(pending.logo&&pending.logo.length<=2048)try{const logo=new URL(pending.logo);if(!['http:','https:'].includes(logo.protocol)||logo.username||logo.password)throw Error();validateArtwork?.(logo.href);artworkUrl=logo.href}catch{}
  emitted++;
  yield {title:pending.title,category:pending.category||'Outros',kind,extension,url:u.href,artworkUrl,seriesTitle:episode?.[1]?.trim()||null,season:episode?Number(episode[2]):null,episode:episode?Number(episode[3]):null};pending=null;
 }
 if(!header||(!emitted&&!allowEmpty)||pending)throw new ProviderError('invalid_playlist');
}
module.exports={parseM3u,metadata,sameCredentials,normalize};
