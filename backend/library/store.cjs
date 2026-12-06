'use strict';
const {ageGate,profileQuery}=require('../parental/policy.cjs');
const eligible="EXISTS(SELECT 1 FROM seven_tv_sigma_memberships WHERE account_id=$1 AND remote_status='ACTIVE' AND expires_at>now() AND verified_at>now()-interval '5 minutes')";
const parentGate=alias=>"NOT EXISTS(SELECT 1 FROM seven_tv_episodes e JOIN seven_tv_seasons s ON s.id=e.season_id JOIN seven_tv_catalog p ON p.id=s.series_id WHERE e.catalog_id="+alias+".id AND (p.kind<>'series' OR NOT p.published OR p.rights_from>now() OR p.rights_until<=now() OR NOT ("+ageGate('p',true)+")))";
const published=alias=>alias+".published AND "+alias+".rights_from<=now() AND "+alias+".rights_until>now() AND "+ageGate(alias,true)+" AND "+parentGate(alias);
function createLibraryStore(pool){
 return {
  async series(account,id,profile=account){
   const {rows}=await profileQuery(pool,profile,`SELECT c.id,c.title,COALESCE((
     SELECT json_agg(s ORDER BY s.number) FROM (
       SELECT season.id,season.number,season.title,COALESCE((
         SELECT json_agg(e ORDER BY e.number) FROM (
           SELECT ec.id,episode.number,ec.title,ec.description,
             EXISTS(SELECT 1 FROM seven_tv_media m WHERE m.catalog_id=ec.id AND m.enabled) AS playable
           FROM seven_tv_episodes episode JOIN seven_tv_catalog ec ON ec.id=episode.catalog_id
           WHERE episode.season_id=season.id AND ec.kind='series' AND ec.id<>c.id AND ${published('ec')}
           ORDER BY episode.number LIMIT 250
         ) e
       ),'[]'::json) AS episodes
       FROM seven_tv_seasons season WHERE season.series_id=c.id ORDER BY season.number LIMIT 100
     ) s
   ),'[]'::json) AS seasons
   FROM seven_tv_catalog c WHERE c.id=$2 AND c.kind='series' AND ${published('c')} AND ${eligible}
    AND NOT EXISTS(SELECT 1 FROM seven_tv_episodes e WHERE e.catalog_id=c.id)`,[account,id]);
   return rows[0]||null;
  },
  async favorites(account,page=1,profile=account){
   const {rows}=await profileQuery(pool,profile,`SELECT c.id,c.title,c.kind,c.description,c.category,c.age_rating,
     (c.kind IN ('movies','series') AND EXISTS(SELECT 1 FROM seven_tv_media m WHERE m.catalog_id=c.id AND m.enabled)
      OR c.kind='live' AND EXISTS(SELECT 1 FROM seven_tv_live_channels l WHERE l.catalog_id=c.id AND l.enabled)) AS playable,
     EXISTS(SELECT 1 FROM seven_tv_seasons s WHERE s.series_id=c.id) AS has_seasons
     FROM seven_tv_favorites f JOIN seven_tv_catalog c ON c.id=f.catalog_id
     WHERE f.account_id=$1 AND f.profile_id=$PROFILE AND ${eligible} AND ${published('c')}
     ORDER BY f.created_at DESC,c.id LIMIT 26 OFFSET $2`,[account,(page-1)*25]);
   return {items:rows.slice(0,25),page,hasNext:rows.length>25};
  },
  async add(account,id,profile=account){
   const {rows}=await profileQuery(pool,profile,`WITH allowed AS (
     SELECT c.id FROM seven_tv_catalog c WHERE c.id=$2 AND ${published('c')} AND ${eligible}
   ), saved AS (
     INSERT INTO seven_tv_favorites(account_id,profile_id,catalog_id) SELECT $1,$PROFILE,id FROM allowed
     ON CONFLICT(account_id,profile_id,catalog_id) DO NOTHING RETURNING catalog_id
   ) SELECT EXISTS(SELECT 1 FROM allowed) AS allowed`,[account,id]);
   return rows[0]?.allowed===true;
  },
  async remove(account,id,profile=account){
   await profileQuery(pool,profile,'DELETE FROM seven_tv_favorites WHERE account_id=$1 AND catalog_id=$2 AND profile_id=$PROFILE',[account,id]);
  }
 };
}
module.exports={createLibraryStore};
