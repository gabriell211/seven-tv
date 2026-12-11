'use strict';
function createOrderStatus(pool){
 return {
  async latest(accountId){
   const {rows}=await pool.query(`SELECT o.id,o.plan,o.created_at AS "createdAt",
    CASE WHEN o.status='pending' THEN 'awaiting_payment'
     WHEN q.state='review' THEN 'review'
     WHEN q.state='completed' THEN CASE WHEN m.remote_status='ACTIVE' AND m.expires_at>now()
      AND m.verified_at>now()-interval '5 minutes' THEN 'active' ELSE 'inactive' END
     ELSE 'activating' END AS state
    FROM seven_tv_orders o LEFT JOIN seven_tv_provisioning_queue q ON q.order_id=o.id
    LEFT JOIN seven_tv_sigma_memberships m ON m.account_id=o.account_id
    WHERE o.account_id=$1 ORDER BY o.created_at DESC,o.id DESC LIMIT 1`,[accountId]);
   return rows[0]||{state:'none'};
  }
 };
}
module.exports={createOrderStatus};
