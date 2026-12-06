'use strict';
const {passwordHash,matches}=require('../auth/accounts.cjs');
const ages=new Set([0,10,12,14,16,18]);
const validPin=v=>typeof v==='string'&&/^[0-9]{6}$/.test(v);
// All protected read models use $1 for the authenticated account.
// An unrated title is blocked whenever parental restriction is enabled.
function ageGate(alias,profile=false){
 if(!/^[a-z][a-z0-9_]*$/.test(alias))throw Error('Invalid SQL alias');
 return "NOT EXISTS(SELECT 1 FROM seven_tv_parental_settings ps WHERE ps.account_id=$1 AND ps.enabled AND ("+alias+".age_rating IS NULL OR "+alias+".age_rating>ps.max_age))"+(profile?" AND EXISTS(SELECT 1 FROM seven_tv_profiles vp WHERE vp.account_id=$1 AND vp.id=$PROFILE AND (NOT vp.kids OR ("+alias+".age_rating IS NOT NULL AND "+alias+".age_rating<=12)))":"");
}
function createParental(pool){
 return {
  async settings(account){
   const {rows}=await pool.query('SELECT enabled,max_age FROM seven_tv_parental_settings WHERE account_id=$1',[account]);
   const r=rows[0];return {enabled:r?.enabled===true,maxAge:r?.max_age??12,hasPin:!!r};
  },
  async configure(account,{enabled,maxAge,pin,newPin}){
   if(typeof enabled!=='boolean'||!ages.has(maxAge)||!validPin(pin)||(newPin!==undefined&&!validPin(newPin)))return {status:'invalid'};
   const {rows}=await pool.query('SELECT pin_hash FROM seven_tv_parental_settings WHERE account_id=$1',[account]);
   const previous=rows[0]?.pin_hash;
   if(previous&&!await matches('parental:'+pin,previous))return {status:'denied'};
   if(!previous&&!enabled)return {status:'invalid'};
   const hash=previous&&newPin===undefined?previous:await passwordHash('parental:'+(newPin??pin));
   const result=previous?await pool.query('UPDATE seven_tv_parental_settings SET enabled=$2,max_age=$3,pin_hash=$4,updated_at=now() WHERE account_id=$1 AND pin_hash=$5',[account,enabled,maxAge,hash,previous]):
   await pool.query('INSERT INTO seven_tv_parental_settings(account_id,enabled,max_age,pin_hash) VALUES($1,$2,$3,$4) ON CONFLICT(account_id) DO NOTHING',[account,enabled,maxAge,hash]);
   return {status:result.rowCount===1?'ok':'conflict'};
  }
 };
}
function profileQuery(pool,profile,sql,args){
 if(!sql.includes('$PROFILE'))throw Error('Missing profile scope');
 const placeholder = `$${args.length+1}`;
 return pool.query(sql.replaceAll('$PROFILE',()=>placeholder),[...args,profile]);
}
module.exports={createParental,ageGate,validPin,ages,profileQuery};
