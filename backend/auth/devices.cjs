'use strict';
const {tokenFrom,digest}=require('./sessions.cjs');
function deviceKind(userAgent){
 if(typeof userAgent!=='string'||!userAgent)return 'unknown';
 const ua=userAgent.slice(0,512).toLowerCase();
 if(/roku/.test(ua))return 'roku';
 if(/webos|web0s|netcast/.test(ua))return 'lg-tv';
 if(/tizen/.test(ua))return 'samsung-tv';
 if(/aft[a-z0-9]+|fire tv/.test(ua))return 'fire-tv';
 if(/android/.test(ua))return /android tv|google tv|\bsmart-tv\b|\bshield\b/.test(ua)?'android-tv':'android';
 if(/windows/.test(ua))return 'windows';
 if(/macintosh|mac os x/.test(ua))return 'macos';
 if(/linux/.test(ua))return 'linux';
 return 'other';
}
function createDevices(pool){
 return {
  async list(account,header,page=1){
   const token=tokenFrom(header);if(!token)throw Error('Session unavailable');
   if(!Number.isSafeInteger(page)||page<1||page>1000)throw Error('Invalid page');
   const {rows}=await pool.query(`SELECT s.session_id AS id,s.device_kind AS kind,s.created_at,s.expires_at,
    (s.token_hash=$2) AS current,p.name AS profile_name
    FROM seven_tv_sessions s JOIN seven_tv_profiles p ON p.account_id=s.account_id AND p.id=s.profile_id
    WHERE s.account_id=$1 AND s.expires_at>now()
    ORDER BY (s.token_hash=$2) DESC,s.created_at DESC,s.session_id LIMIT 26 OFFSET $3`,[account,digest(token),(page-1)*25]);
   return {items:rows.slice(0,25),page,hasNext:rows.length>25};
  },
  async revoke(account,header,id){
   const token=tokenFrom(header);if(!token)return false;
   const {rowCount}=await pool.query(`DELETE FROM seven_tv_sessions WHERE account_id=$1 AND session_id=$3
    AND token_hash<>$2 AND expires_at>now()
    AND EXISTS(SELECT 1 FROM seven_tv_sessions current_session WHERE current_session.account_id=$1 AND current_session.token_hash=$2 AND current_session.expires_at>now())`,[account,digest(token),id]);
   return rowCount===1;
  },
  async revokeOthers(account,header){
   const token=tokenFrom(header);if(!token)return 0;
   const {rowCount}=await pool.query(`DELETE FROM seven_tv_sessions WHERE account_id=$1 AND token_hash<>$2 AND expires_at>now()
    AND EXISTS(SELECT 1 FROM seven_tv_sessions current_session WHERE current_session.account_id=$1 AND current_session.token_hash=$2 AND current_session.expires_at>now())`,[account,digest(token)]);
   return rowCount;
  }
 };
}
module.exports={deviceKind,createDevices};
