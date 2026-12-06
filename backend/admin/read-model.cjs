'use strict';
function pageNumber(value){
 if(typeof value!=='string'||!/^\d{1,4}$/.test(value)||Number(value)<1||Number(value)>1000)return null;
 return Number(value);
}
function createAdminReadModel(pool){
 return {
  async permitted(id){
   const {rows}=await pool.query('SELECT 1 FROM seven_tv_admins WHERE account_id=$1',[id]);return rows.length===1;
  },
  async overview(){
   const {rows}=await pool.query(`SELECT
     (SELECT count(*)::int FROM seven_tv_accounts) AS accounts,
     (SELECT count(*)::int FROM seven_tv_sigma_memberships WHERE expires_at>now()) AS unexpired_memberships,
     (SELECT count(*)::int FROM seven_tv_orders WHERE status='paid') AS paid_orders,
     (SELECT count(*)::int FROM seven_tv_provisioning_queue WHERE state='review') AS review_orders,
     (SELECT coalesce(sum(amount),0)::text FROM seven_tv_orders WHERE status='paid') AS paid_amount_cents`);
   return rows[0];
  },
  async list(kind,page){
   const pageSize=25,offset=(page-1)*pageSize;
   const queries={
    accounts:`SELECT a.id,a.username,a.created_at,m.expires_at FROM seven_tv_accounts a LEFT JOIN seven_tv_sigma_memberships m ON m.account_id=a.id ORDER BY a.created_at DESC,a.id LIMIT $1 OFFSET $2`,
    orders:`SELECT o.id,a.username,o.plan,o.amount,o.status,o.created_at,o.paid_at,q.state AS provisioning_state FROM seven_tv_orders o JOIN seven_tv_accounts a ON a.id=o.account_id LEFT JOIN seven_tv_provisioning_queue q ON q.order_id=o.id ORDER BY o.created_at DESC,o.id LIMIT $1 OFFSET $2`,
    review:`SELECT o.id,a.username,o.plan,o.amount,q.state,q.review_reason,q.claimed_at FROM seven_tv_provisioning_queue q JOIN seven_tv_orders o ON o.id=q.order_id JOIN seven_tv_accounts a ON a.id=o.account_id WHERE q.state='review' ORDER BY q.created_at DESC,q.order_id LIMIT $1 OFFSET $2`
   };
   if(!Object.hasOwn(queries,kind)||!Number.isInteger(page)||page<1||page>1000)throw Error('Invalid page');
   const {rows}=await pool.query(queries[kind],[pageSize+1,offset]);
   return {items:rows.slice(0,pageSize),page,hasNext:rows.length>pageSize};
  }
 };
}
module.exports={createAdminReadModel,pageNumber};
