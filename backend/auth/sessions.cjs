'use strict';
const {randomBytes,createHash}=require('node:crypto');
const TTL=24*60*60;
function digest(token){return createHash('sha256').update(token).digest('hex')}
function valid(token){return typeof token==='string'&&/^[a-f0-9]{64}$/.test(token)}
function cookie(token,ttl=TTL){return '__Host-seven_tv='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+ttl}
function tokenFrom(header){
  if(typeof header!=='string')return null;
  const values=header.split(';').map(v=>v.trim()).filter(v=>v.startsWith('__Host-seven_tv='));
  if(values.length!==1)return null;
  const token=values[0].slice('__Host-seven_tv='.length);
  return valid(token)?token:null;
}
function createSessions(pool){
  return {
    async issue(accountId,deviceKind='unknown'){
      const token=randomBytes(32).toString('hex');
      await pool.query("INSERT INTO seven_tv_sessions(token_hash,account_id,profile_id,expires_at,device_kind) VALUES($1,$2,$2,now()+interval '24 hours',$3)",[digest(token),accountId,deviceKind]);
      return cookie(token);
    },
    async find(header){
      const token=tokenFrom(header);if(!token)return null;
      const {rows}=await pool.query('SELECT a.id,a.username,s.profile_id AS "profileId",p.kids FROM seven_tv_sessions s JOIN seven_tv_accounts a ON a.id=s.account_id JOIN seven_tv_profiles p ON p.account_id=s.account_id AND p.id=s.profile_id WHERE s.token_hash=$1 AND s.expires_at>now()',[digest(token)]);
      return rows[0]||null;
    },
    async revoke(header){
      const token=tokenFrom(header);if(token)await pool.query('DELETE FROM seven_tv_sessions WHERE token_hash=$1',[digest(token)]);
      return cookie('',0);
    }
  };
}
module.exports={createSessions,tokenFrom,digest};
