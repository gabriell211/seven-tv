'use strict';
const {verifyMappings}=require('./plans.cjs');
const {setTimeout:delay}=require('node:timers/promises');
function createWorker({client,plans,dnsResolver,provisioner,sync,store,clock=Date.now,wait=delay,logger=()=>{}}){
 let stopped=false,running=false,verifiedAt=null;
 async function tick(){
  // Prevent overlapping timers in the same process as well as competing processes.
  if(stopped)return {state:'stopped'};
  if(running)return {state:'busy'};
  running=true;
  try{return await store.exclusive(async db=>{
   try{
    if(verifiedAt===null||clock()-verifiedAt>=60000){
     await verifyMappings(client,plans);
     for(const serverId of new Set(Object.values(plans).map(p=>p.serverId)))await dnsResolver.resolve(serverId);
     verifiedAt=clock();
    }
    const provision=await provisioner.runOnce();
    // Always refresh existing memberships, even on a busy purchase queue.
    const membership=await sync.runOnce();
    const ready=membership.state!=='unavailable';
    if(!ready)verifiedAt=null;
    await db.report(ready);
    return {state:ready?'ready':'unavailable',provision:provision.state,membership:membership.state};
   }catch{
    verifiedAt=null;
    await db.report(false);
    // Mapping problems must not prevent revoking an existing entitlement.
    try{await sync.runOnce()}catch{}
    logger('seven_tv_worker_unavailable');
    return {state:'unavailable'};
   }finally{
    // Quota spacing survives handoff to another process at the turn boundary.
    await wait(550);
   }
  })}finally{running=false}
 }
 return {
  tick,
  async run(signal){
   try{while(!stopped&&!signal?.aborted){
    let result;
    try{result=await tick()}catch{logger('seven_tv_worker_database_unavailable')}
    if(stopped||signal?.aborted)break;
    const worked=result?.state==='ready'&&(['completed','review'].includes(result.provision)||['synced','missing','review'].includes(result.membership));
    try{await wait(worked?0:2000,undefined,{signal})}catch(e){if(!signal?.aborted)throw e}
   }}finally{stopped=true;await store.stop()}
  },
  stop(){stopped=true}
 };
}
module.exports={createWorker};
