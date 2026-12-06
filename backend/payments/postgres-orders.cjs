'use strict';
// The supplied pool is a PostgreSQL-compatible pool (pg). No secrets are read here.
function createPostgresOrders(pool) {
  if (!pool || typeof pool.query !== 'function') throw new Error('Database pool required');
  return {
    async insert(order) {
      await pool.query('INSERT INTO seven_tv_orders (id,account_id,plan,amount) VALUES ($1,$2,$3,$4)',
        [order.id,order.accountId,order.plan,order.amount]);
    },
    async find(id) {
      const { rows } = await pool.query('SELECT id, account_id AS "accountId", plan, amount, status FROM seven_tv_orders WHERE id=$1',[id]);
      return rows[0] || null;
    },
    async recordVerifiedPayment({ orderId, transactionId, slug, expectedAmount }) {
      // A single SQL statement performs the transition and queues at most one job.
      // The UNIQUE transaction_id constraint blocks cross-order reuse, including concurrent calls.
      try {
        const { rows } = await pool.query(
          `WITH updated AS (
              UPDATE seven_tv_orders SET status='paid',transaction_id=$2,invoice_slug=$3,paid_at=now()
              WHERE id=$1 AND amount=$4 AND status='pending'
              RETURNING id
            ), queued AS (
              INSERT INTO seven_tv_provisioning_queue(order_id)
              SELECT id FROM updated ON CONFLICT(order_id) DO NOTHING RETURNING order_id
            )
            SELECT EXISTS(SELECT 1 FROM updated) AS changed`,[orderId,transactionId,slug,expectedAmount]);
        if (rows[0]?.changed) return true;
        // Repeated identical callbacks are successful without provisioning twice.
        const retry=await pool.query(
          "SELECT 1 FROM seven_tv_orders WHERE id=$1 AND transaction_id=$2 AND invoice_slug=$3 AND amount=$4 AND status='paid'",
          [orderId,transactionId,slug,expectedAmount]);
        return retry.rows.length===1;
      } catch (error) {
        if (error?.code==='23505') return false;
        throw error;
      }
    },
  };
}
module.exports={createPostgresOrders};
