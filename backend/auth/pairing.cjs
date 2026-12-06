'use strict';
const {randomBytes}=require('node:crypto');
const {digest}=require('./sessions.cjs');
const codeValid=v=>typeof v==='string'&&/^[A-F0-9]{10}$/.test(v);
const secretValid=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function createPairing(pool){
 return {
  async start(){
   const secret=randomBytes(32).toString('hex'),code=randomBytes(5).toString('hex').toUpperCase();
   await pool.query('DELETE FROM seven_tv_pairing WHERE expires_at<=now()');
   await pool.query('INSERT INTO seven_tv_pairing(secret_hash,code) VALUES($1,$2)',[digest(secret),code]);
   return {secret,code,expiresIn:600,interval:5};
  },
  async approve(account,profile,code){
   if(!codeValid(code))return false;
   const {rowCount}=await pool.query(`UPDATE seven_tv_pairing SET account_id=$1,profile_id=$2
    WHERE code=$3 AND expires_at>now() AND account_id IS NULL
    AND EXISTS(SELECT 1 FROM seven_tv_profiles WHERE account_id=$1 AND id=$2)`,[account,profile,code]);
   return rowCount===1;
  },
  async poll(secret){
   if(!secretValid(secret))return {state:'expired'};
   const token=randomBytes(32).toString('hex');
   const {rows}=await pool.query(`WITH claimed AS (
    DELETE FROM seven_tv_pairing WHERE secret_hash=$1 AND expires_at>now() AND account_id IS NOT NULL
    RETURNING account_id,profile_id
   ), issued AS (
    INSERT INTO seven_tv_sessions(token_hash,account_id,profile_id,expires_at,device_kind)
    SELECT $2,account_id,profile_id,now()+interval '24 hours','roku' FROM claimed RETURNING profile_id
   ) SELECT profile_id AS "profileId" FROM issued`,[digest(secret),digest(token)]);
   if(rows[0])return {state:'authorized',token,profileId:rows[0].profileId};
   const result=await pool.query('SELECT 1 FROM seven_tv_pairing WHERE secret_hash=$1 AND expires_at>now() AND account_id IS NULL',[digest(secret)]);
   return {state:result.rows.length?'pending':'expired'};
  }
 };
}
module.exports={createPairing,codeValid,secretValid};
