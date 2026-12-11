'use strict';
const {createSigmaClient,SigmaError}=require('./client.cjs');
// Read-only provider homologation. Output intentionally excludes identities,
// balances, URLs, credentials and provider response bodies.
async function diagnose(client){
 const checks=[];
 for(const [name,load] of [
  ['authentication',()=>client.me()],['dns',()=>client.ownDns()],
  ['servers',()=>client.servers(1,100)],['packages',()=>client.packages(1,100)]
 ]){
  try{const result=await load();checks.push({name,ok:true,status:result.httpStatus})}
  catch(error){checks.push({name,ok:false,status:error instanceof SigmaError?error.status:null,code:error instanceof SigmaError?error.code:null})}
 }
 return {ok:checks.every(check=>check.ok),checks};
}
if(require.main===module)(async()=>{
 try{const result=await diagnose(createSigmaClient());console.log(JSON.stringify(result));if(!result.ok)process.exitCode=1}
 catch{console.log(JSON.stringify({ok:false,error:'sigma_configuration_missing'}));process.exitCode=1}
})();
module.exports={diagnose};
