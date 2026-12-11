'use strict';
const {randomBytes,randomUUID,createHash}=require('node:crypto');
const {normalize}=require('./m3u.cjs');
const {UUID}=require('../playback/store.cjs');
const NAME='__Host-seven_tv_provider';
const digest=value=>createHash('sha256').update(value).digest('hex');
function tokenFrom(header){const tokens=typeof header==='string'?header.split(';').map(v=>v.trim()).filter(v=>v.startsWith(NAME+'=')):[];const token=tokens[0]?.slice(NAME.length+1);return tokens.length===1&&/^[a-f0-9]{64}$/.test(token||'')?token:null}
function cookie(token,ttl=43200){return NAME+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+ttl}
function cursorFor(row){return Buffer.from(JSON.stringify([row.title,row.id])).toString('base64url')}
function cursorFrom(value){if(!value)return null;if(typeof value!=='string'||value.length>2000)throw Error('Invalid cursor');let r;try{r=JSON.parse(Buffer.from(value,'base64url').toString('utf8'))}catch{throw Error('Invalid cursor')}if(!Array.isArray(r)||r.length!==2||typeof r[0]!=='string'||r[0].length>300||!UUID.test(r[1]))throw Error('Invalid cursor');return r}
function createProviderStore(pool,vault){
 return {
  async issue(accountId,credentials){
   const version=vault.version(JSON.stringify(credentials)),token=randomBytes(32).toString('hex');
   await pool.query(`INSERT INTO seven_tv_provider_accounts(id,credentials_cipher,credential_version) VALUES($1,$2,$3)
    ON CONFLICT(id) DO UPDATE SET credentials_cipher=EXCLUDED.credentials_cipher,credential_version=EXCLUDED.credential_version,updated_at=now()`,[accountId,vault.seal(JSON.stringify(credentials),accountId+':credentials'),version]);
   await pool.query("INSERT INTO seven_tv_provider_sessions(token_hash,account_id,credential_version,expires_at) VALUES($1,$2,$3,now()+interval '12 hours')",[digest(token),accountId,version]);
   return cookie(token);
  },
  async find(header){
   const token=tokenFrom(header);if(!token)return null;
   const {rows}=await pool.query(`SELECT a.id,a.state,a.item_count-(SELECT count(*)::int FROM seven_tv_provider_exclusions e JOIN seven_tv_provider_items i
     ON i.account_id=e.account_id AND i.id=e.item_id AND i.generation=a.generation WHERE e.account_id=a.id) AS total,a.generation,s.token_hash AS "sessionId"
    FROM seven_tv_provider_sessions s JOIN seven_tv_provider_accounts a ON a.id=s.account_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND s.credential_version=a.credential_version`,[digest(token)]);
   return rows[0]||null;
  },
  async revoke(header){const token=tokenFrom(header);if(token)await pool.query('DELETE FROM seven_tv_provider_sessions WHERE token_hash=$1',[digest(token)]);return cookie('',0)},
  async import(accountId,entries){
   const conn=await pool.connect(),generation=randomUUID();let locked=false,broken=false,inTransaction=false;
   try{
    const r=await conn.query('SELECT pg_try_advisory_lock(hashtextextended($1,71570194)) AS locked',[accountId]);locked=r.rows[0]?.locked===true;
    if(!locked)return {state:'busy'};
    await conn.query("UPDATE seven_tv_provider_accounts SET state='loading',updated_at=now() WHERE id=$1",[accountId]);
    await conn.query('BEGIN');inTransaction=true;
    let batch=[],total=0;
    const flush=async()=>{if(!batch.length)return;await conn.query(`INSERT INTO seven_tv_provider_items(account_id,generation,id,title,kind,category,search,extension,series_title,season,episode,url_cipher,artwork_cipher)
     SELECT $1,$2,x.id,x.title,x.kind,x.category,x.search,x.extension,x.series_title,x.season,x.episode,x.url_cipher,x.artwork_cipher
     FROM jsonb_to_recordset($3::jsonb) AS x(id uuid,title text,kind text,category text,search text,extension text,series_title text,season integer,episode integer,url_cipher text,artwork_cipher text)
     ON CONFLICT(account_id,generation,id) DO UPDATE SET title=EXCLUDED.title,category=EXCLUDED.category,search=EXCLUDED.search,artwork_cipher=coalesce(EXCLUDED.artwork_cipher,seven_tv_provider_items.artwork_cipher)`,[accountId,generation,JSON.stringify(batch)]);batch=[]};
    for await(const entry of entries){const id=vault.id(accountId+':item:'+entry.url);batch.push({id,title:entry.title,kind:entry.kind,category:entry.category,search:normalize(entry.title+' '+entry.category),extension:entry.extension,series_title:entry.seriesTitle,season:entry.season,episode:entry.episode,url_cipher:vault.seal(entry.url,accountId+':'+id),artwork_cipher:entry.artworkUrl?vault.seal(entry.artworkUrl,accountId+':'+id+':artwork'):null});total++;if(batch.length>=500)await flush()}
    await flush();if(!total)throw Error('Empty provider catalog');
    const count=await conn.query('SELECT count(*)::int AS n FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2',[accountId,generation]);
    await conn.query("UPDATE seven_tv_provider_accounts SET generation=$2,state='ready',item_count=$3,updated_at=now() WHERE id=$1",[accountId,generation,count.rows[0].n]);
    await conn.query('COMMIT');inTransaction=false;
    await conn.query('DELETE FROM seven_tv_provider_items WHERE account_id=$1 AND generation<>$2',[accountId,generation]);
    await conn.query('DELETE FROM seven_tv_provider_sessions WHERE expires_at<now()');
    return {state:'ready',total:count.rows[0].n};
   }catch(error){
    if(inTransaction)await conn.query('ROLLBACK').catch(()=>{broken=true});
    await conn.query("UPDATE seven_tv_provider_accounts SET state='error',updated_at=now() WHERE id=$1",[accountId]).catch(()=>{broken=true});throw error;
   }finally{if(locked)await conn.query('SELECT pg_advisory_unlock(hashtextextended($1,71570194))',[accountId]).catch(()=>{broken=true});conn.release(broken)}
  },
  async list(account,{kind='',query='',category='',cursor='',series=''}={}){
   const after=cursorFrom(cursor),params=[account.id,account.generation,kind,'%'+normalize(query).replace(/[\\%_]/g,'\\$&')+'%',category,after?.[0]??null,after?.[1]??null,series];
   if(kind==='series'&&!series){
    const {rows}=await pool.query(`WITH folders AS (
     SELECT min(id::text)::uuid AS id,coalesce(series_title,title) AS title,'series'::text AS kind,min(category) AS category,
      max(extension) AS extension,max(series_title) AS "seriesTitle",count(*)::int AS "episodeCount",min(id::text) FILTER(WHERE artwork_cipher IS NOT NULL) AS "artworkId"
     FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND kind=$3 AND search LIKE $4 AND ($5='' OR category=$5)
      AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
     GROUP BY coalesce(series_title,title)
    ) SELECT * FROM folders WHERE ($6::text IS NULL OR (title,id)>($6,$7::uuid)) ORDER BY title,id LIMIT 41`,params.slice(0,7));
    const items=rows.slice(0,40).map(row=>{const {artworkId,...item}=row;return {...item,artwork:artworkId?'/api/provider/items/'+artworkId+'/art':null}});return {items,next:rows.length>40?cursorFor(items.at(-1)):null};
   }
   const {rows}=await pool.query(`SELECT id,title,kind,category,extension,series_title AS "seriesTitle",season,episode,CASE WHEN artwork_cipher IS NOT NULL THEN id ELSE (SELECT cover.id FROM seven_tv_provider_items cover
     WHERE cover.account_id=$1 AND cover.generation=$2 AND cover.series_title=seven_tv_provider_items.series_title AND cover.artwork_cipher IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions hidden WHERE hidden.account_id=$1 AND hidden.item_id=cover.id) ORDER BY cover.id LIMIT 1) END AS "artworkId" FROM seven_tv_provider_items
    WHERE account_id=$1 AND generation=$2 AND ($3='' OR kind=$3) AND search LIKE $4 AND ($5='' OR category=$5)
     AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
     AND ($6::text IS NULL OR (title,id)>($6,$7::uuid)) AND ($8='' OR series_title=$8)
    ORDER BY title,id LIMIT 41`,params);
   const items=rows.slice(0,40).map(row=>{const {artworkId,...item}=row;return {...item,artwork:artworkId?'/api/provider/items/'+artworkId+'/art':null}});return {items,next:rows.length>40?cursorFor(items.at(-1)):null};
  },
  async groups(account,kind=''){const {rows}=await pool.query(`SELECT DISTINCT category FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND ($3='' OR kind=$3) AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id) ORDER BY category LIMIT 300`,[account.id,account.generation,kind]);return rows.map(r=>r.category)},
  async exclude(account,id){
   if(!UUID.test(id))throw Error('Invalid provider item');
   await pool.query('INSERT INTO seven_tv_provider_exclusions(account_id,item_id,status) VALUES($1,$2,403) ON CONFLICT(account_id,item_id) DO NOTHING',[account.id,id]);
  },
  async item(account,id){
   if(!UUID.test(id))return null;
   const {rows}=await pool.query('SELECT id,title,kind,extension,url_cipher,artwork_cipher FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND id=$3 AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)',[account.id,account.generation,id]);
   const item=rows[0];if(!item)return null;
   return {id:item.id,title:item.title,kind:item.kind,extension:item.extension,url:vault.open(item.url_cipher,account.id+':'+id),artworkUrl:item.artwork_cipher?vault.open(item.artwork_cipher,account.id+':'+id+':artwork'):null};
  }
 };
}
module.exports={createProviderStore,tokenFrom,cookie,cursorFrom};
