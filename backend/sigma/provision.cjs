'use strict';
const {randomBytes}=require('node:crypto');
const {verifyMappings}=require('./plans.cjs');
const {SigmaError}=require('./client.cjs');
const {createServerDnsResolver}=require('./dns.cjs');

function remoteMembership(result,expected,now){
  const c=result?.data;
  if(!c||typeof c.id!=='string'||!c.id||c.username!==expected.username||
      c.server_id!==expected.serverId||c.package_id!==expected.packageId||
      c.status!=='ACTIVE'||c.is_trial!=='NO'||c.package_is_adult!==false||
      !Number.isFinite(Date.parse(c.expires_at))||Date.parse(c.expires_at)<=now||
      (expected.id&&c.id!==expected.id)||
      (expected.previousExpiry&&Date.parse(c.expires_at)<=Date.parse(expected.previousExpiry)))throw Error('Unexpected Sigma membership');
  return {customerId:c.id,username:c.username,serverId:c.server_id,packageId:c.package_id,expiresAt:c.expires_at};
}
function createProvisioner({client,store,plans,clock=Date.now,generatePassword=()=>randomBytes(24).toString('hex'),dnsResolver=createServerDnsResolver({client})}){
  return {
    async runOnce(){
      // Database session lock is held by the store across the external request.
      return store.exclusive(async db=>{
        const job=await db.claim();
        if(!job)return {state:'idle'};
        try{
          await verifyMappings(client,plans);
          const plan=plans[job.plan];
          if(!plan)throw Error('Missing plan');
          await dnsResolver.resolve(plan.serverId); // fail before any paid provider mutation
          const linked=await db.membership(job.accountId);
          let result,expected;
          if(linked){
            if(linked.serverId!==plan.serverId)throw Error('Server mismatch');
            const existing=await client.customer(linked.customerId);
            if(existing.data?.id!==linked.customerId||existing.data?.username!==linked.username||existing.data?.server_id!==linked.serverId||
               !Number.isFinite(Date.parse(existing.data?.expires_at)))throw Error('Remote account mismatch');
            expected={id:linked.customerId,username:linked.username,serverId:plan.serverId,packageId:plan.packageId,previousExpiry:existing.data.expires_at};
            result=await client.renewCustomer(linked.customerId,{package_id:plan.packageId});
          }else{
            // Use a deterministic internal username, separate from the chosen login.
            // A pre-existing remote match is NOT automatically adopted or renewed.
            const username='st_'+job.accountId.replace(/-/g,'');
            if(!/^st_[a-f0-9]{32}$/.test(username))throw Error('Invalid account id');
            try{await client.customerByUsername(username);throw Error('Remote username already exists')}
            catch(e){if(!(e instanceof SigmaError)||e.status!==404)throw e}
            expected={username,serverId:plan.serverId,packageId:plan.packageId};
            result=await client.createCustomer({server_id:plan.serverId,package_id:plan.packageId,username,password:generatePassword(),connections:1});
          }
          const membership=remoteMembership(result,expected,clock());
          await db.complete(job,membership);
          return {state:'completed',orderId:job.id};
        }catch(e){
          // No retry after any error: even an HTTP failure may hide a successful mutation.
          // The review screen must reconcile the remote record before an operator proceeds.
          await db.review(job.id,e instanceof SigmaError?'sigma_http_'+e.status:'manual_reconciliation_required');
          return {state:'review',orderId:job.id};
        }
      });
    }
  };
}
module.exports={createProvisioner,remoteMembership};
