'use strict';
const {ageGate,profileQuery}=require('../parental/policy.cjs');
const allowed="c.kind='live' AND c.published AND c.rights_from<=now() AND c.rights_until>now() AND l.enabled AND EXISTS(SELECT 1 FROM seven_tv_sigma_memberships WHERE account_id=$1 AND remote_status='ACTIVE' AND expires_at>now() AND verified_at>now()-interval '5 minutes') AND "+ageGate('c',true);
function createLiveStore(pool){
 return {
  async channel(account,id,profile=account){
   const {rows}=await profileQuery(pool,profile,`SELECT c.id,c.title FROM seven_tv_catalog c JOIN seven_tv_live_channels l ON l.catalog_id=c.id WHERE c.id=$2 AND ${allowed}`,[account,id]);
   return rows[0]||null;
  },
  async guide(account,id,profile=account){
   const {rows}=await profileQuery(pool,profile,`SELECT c.id,coalesce((SELECT json_agg(p ORDER BY p.starts_at,p.id) FROM (
    SELECT id,title,description,starts_at,ends_at FROM seven_tv_programmes WHERE catalog_id=c.id
    AND ends_at>now() AND starts_at<now()+interval '24 hours' ORDER BY starts_at,id LIMIT 100
   ) p),'[]'::json) AS programmes
   FROM seven_tv_catalog c JOIN seven_tv_live_channels l ON l.catalog_id=c.id WHERE c.id=$2 AND ${allowed}`,[account,id]);
   return rows[0]||null;
  }
 };
}
module.exports={createLiveStore};
