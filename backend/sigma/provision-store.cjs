'use strict';
const LOCK=71570191;
function createProvisionStore(pool){
  return {
    async exclusive(work){
      const conn=await pool.connect();
      let locked=false;
      try{
        const {rows}=await conn.query('SELECT pg_try_advisory_lock($1) AS locked',[LOCK]);
        locked=rows[0]?.locked===true;
        if(!locked)return {state:'busy'};
        // Once exclusive lock is acquired, interrupted jobs are ambiguous.
        // Never send them back to pending automatically.
        await conn.query("UPDATE seven_tv_provisioning_queue SET state='review',review_reason='interrupted_operation' WHERE state='processing'");
        return await work({
          async claim(){
            const {rows}=await conn.query(`WITH candidate AS (
              SELECT q.order_id FROM seven_tv_provisioning_queue q JOIN seven_tv_orders o ON o.id=q.order_id
              WHERE q.state='pending' AND o.status='paid'
                AND NOT EXISTS(SELECT 1 FROM seven_tv_provisioning_queue q2 JOIN seven_tv_orders o2 ON o2.id=q2.order_id WHERE o2.account_id=o.account_id AND q2.state='review')
              ORDER BY q.created_at,q.order_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED
            ), claimed AS (
              UPDATE seven_tv_provisioning_queue q SET state='processing',claimed_at=now() FROM candidate c WHERE q.order_id=c.order_id RETURNING q.order_id
            ) SELECT o.id,o.account_id AS "accountId",o.plan FROM claimed c JOIN seven_tv_orders o ON o.id=c.order_id`);
            return rows[0]||null;
          },
          async membership(accountId){
            const {rows}=await conn.query('SELECT sigma_customer_id AS "customerId",sigma_username AS username,server_id AS "serverId",package_id AS "packageId",expires_at AS "expiresAt" FROM seven_tv_sigma_memberships WHERE account_id=$1',[accountId]);
            return rows[0]||null;
          },
          async complete(job,m){
            await conn.query('BEGIN');
            try{
              const r=await conn.query(`INSERT INTO seven_tv_sigma_memberships(account_id,sigma_customer_id,sigma_username,server_id,package_id,expires_at,remote_status,verified_at)
              VALUES($1,$2,$3,$4,$5,$6,'ACTIVE',now()) ON CONFLICT(account_id) DO UPDATE SET package_id=EXCLUDED.package_id,expires_at=EXCLUDED.expires_at,remote_status='ACTIVE',verified_at=now(),updated_at=now()
              WHERE seven_tv_sigma_memberships.sigma_customer_id=EXCLUDED.sigma_customer_id AND seven_tv_sigma_memberships.sigma_username=EXCLUDED.sigma_username AND seven_tv_sigma_memberships.server_id=EXCLUDED.server_id AND EXCLUDED.expires_at>seven_tv_sigma_memberships.expires_at`,[job.accountId,m.customerId,m.username,m.serverId,m.packageId,m.expiresAt]);
              if(r.rowCount!==1)throw Error('Membership conflict');
              const q=await conn.query("UPDATE seven_tv_provisioning_queue SET state='completed',completed_at=now() WHERE order_id=$1 AND state='processing'",[job.id]);
              if(q.rowCount!==1)throw Error('Queue conflict');
              await conn.query('COMMIT');
            }catch(e){await conn.query('ROLLBACK');throw e}
          },
          async review(id,reason){
            await conn.query("UPDATE seven_tv_provisioning_queue SET state='review',review_reason=$2 WHERE order_id=$1 AND state='processing'",[id,reason]);
          }
        });
      }finally{
        // If unlock fails, destroy the pooled connection rather than reuse its lock.
        let broken=false;
        if(locked){try{await conn.query('SELECT pg_advisory_unlock($1)',[LOCK])}catch{broken=true}}
        conn.release(broken);
      }
    }
  };
}
module.exports={createProvisionStore};
