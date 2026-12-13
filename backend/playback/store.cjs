'use strict';
const {ageGate,profileQuery}=require('../parental/policy.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const eligible="EXISTS(SELECT 1 FROM seven_tv_sigma_memberships WHERE account_id=$1 AND remote_status='ACTIVE' AND expires_at>now() AND verified_at>now()-interval '5 minutes')";
const available="c.published AND c.kind IN ('movies','series') AND c.rights_from<=now() AND c.rights_until>now() AND m.enabled AND NOT EXISTS(SELECT 1 FROM seven_tv_episodes e JOIN seven_tv_seasons s ON s.id=e.season_id JOIN seven_tv_catalog p ON p.id=s.series_id WHERE e.catalog_id=c.id AND (p.kind<>'series' OR NOT p.published OR p.rights_from>now() OR p.rights_until<=now() OR NOT ("+ageGate('p',true)+"))) AND "+ageGate('c',true);
function createPlaybackStore(pool){
 return {
  async item(account,id,profile=account){
   if(!UUID.test(id))return null;
   const {rows}=await profileQuery(pool,profile,`SELECT c.id,c.title,m.duration_seconds AS "duration",COALESCE(p.position_seconds,0) AS "position"
   FROM seven_tv_catalog c JOIN seven_tv_media m ON m.catalog_id=c.id
   LEFT JOIN seven_tv_watch_progress p ON p.catalog_id=c.id AND p.account_id=$1 AND p.profile_id=$PROFILE
   WHERE c.id=$2 AND ${eligible} AND ${available}`,[account,id]);return rows[0]||null;
  },
  async save(account,id,position,profile=account){
   if(!UUID.test(id)||!Number.isSafeInteger(position)||position<0||position>86400)return false;
   const {rowCount}=await profileQuery(pool,profile,`INSERT INTO seven_tv_watch_progress(account_id,profile_id,catalog_id,position_seconds)
   SELECT $1,$PROFILE,c.id,$3 FROM seven_tv_catalog c JOIN seven_tv_media m ON m.catalog_id=c.id
   WHERE c.id=$2 AND ${eligible} AND ${available} AND $3<=m.duration_seconds
   ON CONFLICT(account_id,profile_id,catalog_id) DO UPDATE SET position_seconds=EXCLUDED.position_seconds,updated_at=now()`,[account,id,position]);
   return rowCount===1;
  },
  async recent(account,profile=account){
   const {rows}=await profileQuery(pool,profile,`WITH ranked AS (
     SELECT c.id,c.title,c.kind,m.duration_seconds AS duration,p.position_seconds AS position,p.updated_at,
       row_number() OVER (PARTITION BY coalesce(season.series_id,c.id)
         ORDER BY p.updated_at DESC,p.catalog_id) AS recency
     FROM seven_tv_watch_progress p
     JOIN seven_tv_catalog c ON c.id=p.catalog_id JOIN seven_tv_media m ON m.catalog_id=c.id
     LEFT JOIN seven_tv_episodes episode ON episode.catalog_id=c.id
     LEFT JOIN seven_tv_seasons season ON season.id=episode.season_id
     WHERE p.account_id=$1 AND p.profile_id=$PROFILE AND p.position_seconds>0 AND ${eligible} AND ${available}
   )
   SELECT id,title,kind,duration,position FROM ranked
   WHERE recency=1 AND position<duration*0.95
   ORDER BY updated_at DESC,id LIMIT 25`,[account]);return rows;
  }
 };
}
module.exports={createPlaybackStore,UUID};
