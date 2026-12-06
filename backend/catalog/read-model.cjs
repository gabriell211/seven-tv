'use strict';
const {ageGate,profileQuery}=require('../parental/policy.cjs');
const kinds=new Set(['live','movies','series']);
function createCatalog(pool){
 return {
  async membership(accountId){
   const {rows}=await pool.query(`SELECT expires_at,remote_status,
    (remote_status='ACTIVE' AND expires_at>now() AND verified_at>now()-interval '5 minutes') AS eligible
    FROM seven_tv_sigma_memberships WHERE account_id=$1`,[accountId]);
   const m=rows[0];return {eligible:m?.eligible===true,expiresAt:m?.expires_at||null,status:m?.remote_status||'UNKNOWN'};
  },
  async list(accountId,{kind='',query='',page=1}={},profile=accountId){
   if(kind&&!kinds.has(kind)||typeof query!=='string'||query.length>100||!Number.isSafeInteger(page)||page<1||page>1000)throw Error('Invalid catalog query');
   // The entitlement is checked in the same SQL statement as the catalog read.
   // Only metadata is exposed; media locations, credentials and rights records stay private.
   const {rows}=await profileQuery(pool,profile,`WITH allowed AS (
    SELECT 1 FROM seven_tv_sigma_memberships WHERE account_id=$1 AND remote_status='ACTIVE' AND expires_at>now() AND verified_at>now()-interval '5 minutes'
   )
   SELECT EXISTS(SELECT 1 FROM allowed) AS eligible,coalesce((
    SELECT json_agg(i ORDER BY i.title,i.id) FROM (
     SELECT id,kind,title,description,category,age_rating, (kind IN ('movies','series') AND EXISTS(SELECT 1 FROM seven_tv_media m WHERE m.catalog_id=seven_tv_catalog.id AND m.enabled) OR kind='live' AND EXISTS(SELECT 1 FROM seven_tv_live_channels l WHERE l.catalog_id=seven_tv_catalog.id AND l.enabled)) AS playable, EXISTS(SELECT 1 FROM seven_tv_seasons s WHERE s.series_id=seven_tv_catalog.id) AS has_seasons, EXISTS(SELECT 1 FROM seven_tv_favorites f WHERE f.catalog_id=seven_tv_catalog.id AND f.account_id=$1 AND f.profile_id=$PROFILE) AS favorite FROM seven_tv_catalog
     WHERE published AND rights_from<=now() AND rights_until>now() AND ${ageGate('seven_tv_catalog',true)} AND NOT EXISTS(SELECT 1 FROM seven_tv_episodes e WHERE e.catalog_id=seven_tv_catalog.id)
       AND ($2='' OR kind=$2) AND ($3='' OR strpos(lower(title),lower($3))>0)
       AND EXISTS(SELECT 1 FROM allowed)
     ORDER BY title,id LIMIT 26 OFFSET $4
    ) i
   ),'[]'::json) AS items`,[accountId,kind,query,(page-1)*25]);
   const result=rows[0];if(result?.eligible!==true)return {eligible:false,items:[],page,hasNext:false};
   return {eligible:true,items:result.items.slice(0,25),page,hasNext:result.items.length>25};
  }
 };
}
module.exports={createCatalog,kinds};
