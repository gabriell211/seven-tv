'use strict';
const {parseM3u,sameCredentials}=require('./m3u.cjs');
const {ProviderError}=require('./network.cjs');
function validCredentials(username,password){return [username,password].every(v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v)<=128&&!/[\u0000-\u001f\u007f]/.test(v))}
function createProviderService({network,store,vault,maxImports=2,logger=()=>{}}){
 const imports=new Map();let closing=false;
 return {
  async login(username,password){
   if(!validCredentials(username,password))throw new ProviderError('credentials');
   if(closing||imports.size>=maxImports)throw new ProviderError('busy');
   const source=new URL('/get.php',network.sourceOrigin);source.search=new URLSearchParams({username,password,type:'m3u_plus',output:'mpegts'}).toString();
   const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),180000);deadline.unref();
   let response,iterator,handedOff=false;
   try{
    response=await network.open(source.href,{kind:'playlist',signal:controller.signal});
    iterator=parseM3u(response,{validateUrl:url=>network.validate(url,'media'),validateArtwork:url=>network.validate(url,'artwork')})[Symbol.asyncIterator]();
    const first=await iterator.next();
    if(first.done||!sameCredentials(first.value.url,username,password))throw new ProviderError('credentials');
    const accountId=vault.id((network.accountOrigin||network.sourceOrigin)+':'+username),cookie=await store.issue(accountId,{username,password});
    if(!imports.has(accountId)){
     const entries=(async function*(){yield first.value;for(;;){const next=await iterator.next();if(next.done)break;yield next.value}})();
     const job=store.import(accountId,entries).catch(()=>logger('seven_tv_provider_import_failed')).finally(()=>{clearTimeout(deadline);response.destroy();imports.delete(accountId)});
     imports.set(accountId,{job,controller});handedOff=true;
    }
    return {cookie};
   }catch(error){if(error instanceof ProviderError)throw error;throw new ProviderError()}
   finally{if(!handedOff){clearTimeout(deadline);response?.destroy()}}
  },
  async close(){closing=true;for(const entry of imports.values())entry.controller.abort();await Promise.allSettled([...imports.values()].map(entry=>entry.job))}
 };
}
module.exports={createProviderService,validCredentials};
