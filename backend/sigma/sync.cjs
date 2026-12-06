'use strict';
const {SigmaError}=require('./client.cjs');
function normalizeMembership(link,result){
 const c=result?.data;
 if(!c||c.id!==link.customerId||c.username!==link.username||c.server_id!==link.serverId||
    c.package_id!==link.packageId||!['ACTIVE','INACTIVE','EXPIRED'].includes(c.status)||
    c.is_trial!=='NO'||c.package_is_adult!==false||typeof c.expires_at!=='string'||!Number.isFinite(Date.parse(c.expires_at)))return null;
 return {status:c.status,expiresAt:c.expires_at};
}
function createMembershipSync({client,store}){
 return {
  async runOnce(){
   return store.exclusive(async db=>{
    const link=await db.nextMembership();
    if(!link)return {state:'idle'};
    try{
     const result=await client.customer(link.customerId),m=normalizeMembership(link,result);
     if(!m){await db.invalidate(link);return {state:'review'}}
     await db.save(link,m);
     return {state:'synced'};
    }catch(e){
     if(e instanceof SigmaError&&e.status===404){await db.invalidate(link);return {state:'missing'}}
     // An upstream outage does not extend verification freshness.
     return {state:'unavailable'};
    }
   });
  }
 };
}
module.exports={normalizeMembership,createMembershipSync};
