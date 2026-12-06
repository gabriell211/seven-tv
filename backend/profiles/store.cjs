'use strict';
const {randomUUID}=require('node:crypto');
const {tokenFrom,digest}=require('../auth/sessions.cjs');
function createProfiles(pool){
 return {
  async list(account){
   const {rows}=await pool.query('SELECT id,name,kids,slot FROM seven_tv_profiles WHERE account_id=$1 ORDER BY slot',[account]);return rows;
  },
  async create(account,name,kids){
   if(typeof name!=='string'||name.trim().length<1||name.trim().length>32||/[\x00-\x1f\x7f]/.test(name)||typeof kids!=='boolean')return null;
   const {rows}=await pool.query(`INSERT INTO seven_tv_profiles(id,account_id,slot,name,kids)
     SELECT $2,$1,s.slot,$3,$4 FROM generate_series(2,5) AS s(slot)
     WHERE NOT EXISTS(SELECT 1 FROM seven_tv_profiles p WHERE p.account_id=$1 AND p.slot=s.slot)
     ORDER BY s.slot LIMIT 1 ON CONFLICT(account_id,slot) DO NOTHING RETURNING id,name,kids,slot`,[account,randomUUID(),name.trim(),kids]);
   return rows[0]||null;
  },
  async select(account,header,id,adultAuthorized){
   const token=tokenFrom(header);if(!token)return false;
   const {rowCount}=await pool.query(`UPDATE seven_tv_sessions s SET profile_id=p.id FROM seven_tv_profiles p
     WHERE s.token_hash=$1 AND s.account_id=$2 AND s.expires_at>now() AND p.account_id=s.account_id AND p.id=$3 AND (p.kids OR $4::boolean)`,[digest(token),account,id,adultAuthorized===true]);
   return rowCount===1;
  }
 };
}
module.exports={createProfiles};
