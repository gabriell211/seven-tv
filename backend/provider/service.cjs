'use strict';
const {parseM3u,sameCredentials}=require('./m3u.cjs');
const {ProviderError}=require('./network.cjs');
const {selectSource}=require('./sources.cjs');
function validCredentials(username,password){return [username,password].every(v=>typeof v==='string'&&v.length>0&&Buffer.byteLength(v)<=128&&!/[\u0000-\u001f\u007f]/.test(v))}
function createProviderService({network,store,vault,maxImports=2,logger=()=>{}}){
 const imports=new Map();let closing=false,pending=0;
 return {
  async login(username,password,sourceId){
   if(!validCredentials(username,password))throw new ProviderError('credentials');
   if(closing||pending+imports.size>=maxImports)throw new ProviderError('busy');
   const selected=selectSource(network,sourceId);
   const credentials=sourceId===undefined?{username,password}:{username,password,source:sourceId,origin:selected.sourceOrigin};
   const source=new URL('/get.php',selected.sourceOrigin);source.search=new URLSearchParams({username,password,type:'m3u_plus',output:'mpegts'}).toString();
   // Large alternate feeds can spend several minutes in indexed batch writes.
   const budget=sourceId===undefined?180000:360000;
   const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),budget);deadline.unref();
   let response,iterator,handedOff=false;
   try{
    pending++;
    response=await selected.open(source.href,{kind:'playlist',signal:controller.signal});
    iterator=parseM3u(response,{validateUrl:url=>selected.validate(url,'media'),validateArtwork:url=>selected.validate(url,'artwork')})[Symbol.asyncIterator]();
    const first=await iterator.next();
    if(first.done||!sameCredentials(first.value.url,username,password))throw new ProviderError('credentials');
    const accountId=vault.id((selected.accountOrigin||selected.sourceOrigin)+':'+username),cookie=await store.issue(accountId,credentials);
    const version=vault.version(JSON.stringify(credentials)),previous=imports.get(accountId);
    if(!closing&&previous?.version!==version){
     previous?.controller.abort();
     const entries=(async function*(){yield first.value;for(;;){const next=await iterator.next();if(next.done)break;yield next.value}})();
     const job=(async()=>{
      if(previous)await previous.job;
      if(!controller.signal.aborted)await store.import(accountId,entries,{credentialVersion:version});
     })().catch(()=>{if(!controller.signal.aborted)logger('seven_tv_provider_import_failed')}).finally(()=>{
      clearTimeout(deadline);response.destroy();
      if(imports.get(accountId)?.controller===controller)imports.delete(accountId);
     });
     imports.set(accountId,{job,controller,version});handedOff=true;
    }
    return {cookie};
   }catch(error){if(error instanceof ProviderError)throw error;throw new ProviderError()}
   finally{pending--;if(!handedOff){clearTimeout(deadline);response?.destroy()}}
  },
  async close(){closing=true;for(const entry of imports.values())entry.controller.abort();await Promise.allSettled([...imports.values()].map(entry=>entry.job))}
 };
}
module.exports={createProviderService,validCredentials};
