'use strict';
const {ageGate,profileQuery}=require('../parental/policy.cjs');
const fs=require('node:fs/promises'),{constants}=require('node:fs'),path=require('node:path');
const {UUID}=require('./store.cjs');
const allowed="c.published AND c.kind IN ('movies','series') AND c.rights_from<=now() AND c.rights_until>now() AND m.enabled AND EXISTS(SELECT 1 FROM seven_tv_sigma_memberships WHERE account_id=$1 AND remote_status='ACTIVE' AND expires_at>now() AND verified_at>now()-interval '5 minutes') AND "+ageGate('c',true);
const parentRights="NOT EXISTS(SELECT 1 FROM seven_tv_episodes e JOIN seven_tv_seasons s ON s.id=e.season_id JOIN seven_tv_catalog p ON p.id=s.series_id WHERE e.catalog_id=c.id AND (p.kind<>'series' OR NOT p.published OR p.rights_from>now() OR p.rights_until<=now() OR NOT ("+ageGate('p',true)+")))";
function createTrackStore(pool){
 return {
  async subtitles(account,id,profile=account){
   const {rows}=await profileQuery(pool,profile,`SELECT t.id,t.language,t.label,t.kind FROM seven_tv_subtitles t JOIN seven_tv_catalog c ON c.id=t.catalog_id JOIN seven_tv_media m ON m.catalog_id=c.id WHERE c.id=$2 AND t.enabled AND ${allowed} AND ${parentRights} ORDER BY t.language,t.id LIMIT 32`,[account,id]);return rows;
  },
  async subtitle(account,id,track,profile=account){
   const {rows}=await profileQuery(pool,profile,`SELECT t.id FROM seven_tv_subtitles t JOIN seven_tv_catalog c ON c.id=t.catalog_id JOIN seven_tv_media m ON m.catalog_id=c.id WHERE c.id=$2 AND t.id=$3 AND t.enabled AND ${allowed} AND ${parentRights}`,[account,id,track]);return rows[0]||null;
  },
  async next(account,id,profile=account){
   // Select the immediately following episode before checking its availability.
   // Do not silently skip episodes that are not licensed or not ready.
   const {rows}=await profileQuery(pool,profile,`WITH current_episode AS (
    SELECT s.series_id,s.number AS season_number,e.number AS episode_number
    FROM seven_tv_episodes e JOIN seven_tv_seasons s ON s.id=e.season_id
    JOIN seven_tv_catalog c ON c.id=e.catalog_id JOIN seven_tv_media m ON m.catalog_id=c.id
    WHERE e.catalog_id=$2 AND ${allowed} AND ${parentRights}
   ), following AS (
    SELECT e.catalog_id FROM current_episode cur
    JOIN seven_tv_seasons s ON s.series_id=cur.series_id
    JOIN seven_tv_episodes e ON e.season_id=s.id
    WHERE (s.number,e.number)>(cur.season_number,cur.episode_number)
    ORDER BY s.number,e.number LIMIT 1
   )
   SELECT c.id,c.title FROM following f JOIN seven_tv_catalog c ON c.id=f.catalog_id
   JOIN seven_tv_media m ON m.catalog_id=c.id WHERE ${allowed} AND ${parentRights}`,[account,id]);return rows[0]||null;
  }
 };
}
async function createSubtitleServer(root){
 if(!path.isAbsolute(root))throw Error('Absolute subtitle root required');
 const dir=await fs.realpath(root);if(dir==='/'||!(await fs.stat(dir)).isDirectory())throw Error('Dedicated subtitle root required');
 return async function stream(req,res,id,track){
  if(!UUID.test(id)||!UUID.test(track)){res.writeHead(404);return res.end()}
  let file;
  try{
   file=await fs.open(path.join(dir,id+'-'+track+'.vtt'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   const stat=await file.stat();
   if(!stat.isFile()||stat.size<6||stat.size>1048576){res.writeHead(404);return res.end()}
   const data=Buffer.alloc(stat.size),{bytesRead}=await file.read(data,0,stat.size,0);
   if(bytesRead!==stat.size||!/^(?:\uFEFF)?WEBVTT(?:[ \t][^\r\n]*)?\r?\n/.test(data.toString('utf8'))){res.writeHead(404);return res.end()}
   res.writeHead(200,{'Content-Type':'text/vtt; charset=utf-8','Content-Length':data.length,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
   res.end(req.method==='HEAD'?undefined:data);
  }catch(e){if(!res.headersSent){res.writeHead(['ENOENT','ELOOP','ENOTDIR'].includes(e.code)?404:503,{'Cache-Control':'no-store'});res.end()}else if(!res.destroyed)res.destroy()}
  finally{if(file)await file.close().catch(()=>{})}
 };
}
module.exports={createTrackStore,createSubtitleServer,parentRights};
