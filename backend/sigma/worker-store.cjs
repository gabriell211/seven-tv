'use strict';
const {randomUUID}=require('node:crypto');
// A whole turn is exclusive, including its final quota spacing. Provisioning and
// sync also retain their existing lock, so manual tools cannot race a mutation.
const LOCK=71570193;
function createWorkerStore(pool,{workerId=randomUUID()}={}){
 return {
  async exclusive(work){
   const conn=await pool.connect();let locked=false,broken=false;
   try{
    const {rows}=await conn.query('SELECT pg_try_advisory_lock($1) AS locked',[LOCK]);
    locked=rows[0]?.locked===true;
    if(!locked)return {state:'busy'};
    return await work({report:ready=>conn.query(`INSERT INTO seven_tv_worker_health(id,worker_id,checked_at,ready) VALUES(1,$1,now(),$2)
     ON CONFLICT(id) DO UPDATE SET worker_id=EXCLUDED.worker_id,checked_at=EXCLUDED.checked_at,ready=EXCLUDED.ready`,[workerId,ready===true])});
   }finally{
    if(locked){try{await conn.query('SELECT pg_advisory_unlock($1)',[LOCK])}catch{broken=true}}
    conn.release(broken);
   }
  },
  async stop(){await pool.query('UPDATE seven_tv_worker_health SET ready=false WHERE id=1 AND worker_id=$1',[workerId])},
  async ready(){
   const {rows}=await pool.query("SELECT 1 FROM seven_tv_worker_health WHERE id=1 AND ready AND checked_at>now()-interval '30 seconds'");
   return rows.length===1;
  }
 };
}
module.exports={createWorkerStore};
