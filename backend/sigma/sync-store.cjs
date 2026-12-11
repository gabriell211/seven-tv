'use strict';
// Same lock as the provisioning store: run both from a single coordinated worker.
const LOCK=71570191;
function createSyncStore(pool){
 return {
  async exclusive(work){
   const conn=await pool.connect();let locked=false,broken=false;
   try{
    const {rows}=await conn.query('SELECT pg_try_advisory_lock($1) AS locked',[LOCK]);locked=rows[0]?.locked===true;
    if(!locked)return {state:'busy'};
    return await work({
     async nextMembership(){
      const {rows}=await conn.query(`WITH candidate AS (
       SELECT account_id FROM seven_tv_sigma_memberships
       WHERE (verified_at IS NULL OR verified_at<now()-interval '2 minutes')
        AND (sync_attempted_at IS NULL OR sync_attempted_at<now()-interval '10 seconds')
       ORDER BY sync_attempted_at NULLS FIRST,account_id LIMIT 1
      ) UPDATE seven_tv_sigma_memberships m SET sync_attempted_at=now() FROM candidate c
       WHERE m.account_id=c.account_id RETURNING m.account_id AS "accountId",m.sigma_customer_id AS "customerId",
       m.sigma_username AS username,m.server_id AS "serverId",m.package_id AS "packageId"`);
      return rows[0]||null;
     },
     async save(link,m){
      await conn.query('UPDATE seven_tv_sigma_memberships SET remote_status=$3,expires_at=$4,verified_at=now(),updated_at=now() WHERE account_id=$1 AND sigma_customer_id=$2 AND package_id=$5',[link.accountId,link.customerId,m.status,m.expiresAt,link.packageId]);
     },
     async invalidate(link){
      await conn.query("UPDATE seven_tv_sigma_memberships SET remote_status='UNKNOWN',verified_at=now(),updated_at=now() WHERE account_id=$1 AND sigma_customer_id=$2 AND package_id=$3",[link.accountId,link.customerId,link.packageId]);
     }
    });
   }finally{
    if(locked){try{await conn.query('SELECT pg_advisory_unlock($1)',[LOCK])}catch{broken=true}}
    conn.release(broken);
   }
  }
 };
}
module.exports={createSyncStore};
