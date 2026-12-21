'use strict';
const {randomBytes,randomUUID,createHash}=require('node:crypto');
const {normalize}=require('./m3u.cjs');
const {createFirstLibrary}=require('./first-library.cjs');
const {UUID}=require('../playback/store.cjs');
const SESSION_SECONDS=30*24*60*60;
const NAME='__Host-seven_tv_provider';
const digest=value=>createHash('sha256').update(value).digest('hex');
function tokenFrom(header){const tokens=typeof header==='string'?header.split(';').map(v=>v.trim()).filter(v=>v.startsWith(NAME+'=')):[];const token=tokens[0]?.slice(NAME.length+1);return tokens.length===1&&/^[a-f0-9]{64}$/.test(token||'')?token:null}
function cookie(token,ttl=SESSION_SECONDS){return NAME+'='+token+'; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age='+ttl+'; Expires='+new Date(ttl?Date.now()+ttl*1000:0).toUTCString()}
function cursorFor(row){return Buffer.from(JSON.stringify([row.title,row.id])).toString('base64url')}
function cursorFrom(value){if(!value)return null;if(typeof value!=='string'||value.length>2000)throw Error('Invalid cursor');let r;try{r=JSON.parse(Buffer.from(value,'base64url').toString('utf8'))}catch{throw Error('Invalid cursor')}if(!Array.isArray(r)||r.length!==2||typeof r[0]!=='string'||r[0].length>300||!UUID.test(r[1]))throw Error('Invalid cursor');return r}
const episodeOrder=row=>[row.season??2147483647,row.episode??2147483647,row.title,row.id];
function episodeCursorFrom(value){
 if(!value)return null;
 if(typeof value!=='string'||value.length>2000)throw Error('Invalid cursor');
 let r;try{r=JSON.parse(Buffer.from(value,'base64url').toString('utf8'))}catch{throw Error('Invalid cursor')}
 if(!Array.isArray(r)||r.length!==4||!r.slice(0,2).every(n=>Number.isInteger(n)&&n>=0&&n<=2147483647)||typeof r[2]!=='string'||r[2].length>300||!UUID.test(r[3]))throw Error('Invalid cursor');
 return r;
}
function collectionFilter(param){return `(${param}='' OR (${param}='featured' AND category !~* '(adult|xxx|private)') OR (${param}='kids' AND category ~* '(infanti|desenho|anima[çc]|fam[ií]lia)') OR (${param}='sports' AND category ~* '(esport|sport|espn|premiere|nba|futebol|cazetv|zapping)') OR (${param} IN ('favorites','watchlist') AND EXISTS(SELECT 1 FROM seven_tv_provider_saved saved WHERE saved.account_id=seven_tv_provider_items.account_id AND saved.item_id=seven_tv_provider_items.id AND saved.collection=${param})))`}
function artworkPage(rows){return rows.map(row=>{const {artworkId,...item}=row;const target=artworkId||(['movies','series'].includes(item.kind)?item.id:null);return {...item,artwork:target?'/api/provider/items/'+target+'/art':null}})}
function createProviderStore(pool,vault){
 const firstLibrary=createFirstLibrary();
 const homeCache=new Map();function invalidateHome(id){for(const key of homeCache.keys())if(key.startsWith(id+':'))homeCache.delete(key)}
 return {
  async credentials(account){const {rows}=await pool.query('SELECT credentials_cipher FROM seven_tv_provider_accounts WHERE id=$1',[account.id]);return JSON.parse(vault.open(rows[0].credentials_cipher,account.id+':credentials'))},
  async metadataRead(account,key){const {rows}=await pool.query('SELECT payload,extract(epoch FROM updated_at)*1000 AS updated FROM seven_tv_provider_metadata WHERE account_id=$1 AND item_key=$2',[account.id,key]);return rows[0]?{data:rows[0].payload,expires:Number(rows[0].updated)+86400000}:null},
  async metadataWrite(account,key,data){await pool.query('INSERT INTO seven_tv_provider_metadata(account_id,item_key,payload) VALUES($1,$2,$3::jsonb) ON CONFLICT(account_id,item_key) DO UPDATE SET payload=EXCLUDED.payload,updated_at=now()',[account.id,key,JSON.stringify(data)])},
  async issue(accountId,credentials){
   const version=vault.version(JSON.stringify(credentials)),token=randomBytes(32).toString('hex');
   await pool.query(`INSERT INTO seven_tv_provider_accounts(id,credentials_cipher,credential_version) VALUES($1,$2,$3)
    ON CONFLICT(id) DO UPDATE SET credentials_cipher=EXCLUDED.credentials_cipher,credential_version=EXCLUDED.credential_version,updated_at=now(),
      generation=CASE WHEN seven_tv_provider_accounts.credential_version=EXCLUDED.credential_version THEN seven_tv_provider_accounts.generation END,
      item_count=CASE WHEN seven_tv_provider_accounts.credential_version=EXCLUDED.credential_version THEN seven_tv_provider_accounts.item_count ELSE 0 END,
      state=CASE WHEN seven_tv_provider_accounts.credential_version=EXCLUDED.credential_version THEN seven_tv_provider_accounts.state ELSE 'loading' END`,[accountId,vault.seal(JSON.stringify(credentials),accountId+':credentials'),version]);
   await pool.query("INSERT INTO seven_tv_provider_sessions(token_hash,account_id,credential_version,expires_at) VALUES($1,$2,$3,now()+$4 * interval '1 second')",[digest(token),accountId,version,SESSION_SECONDS]);
   return cookie(token);
  },
  async find(header){
   const token=tokenFrom(header);if(!token)return null;
   const {rows}=await pool.query(`SELECT a.id,a.state,a.credential_version AS version,a.item_count-(SELECT count(*)::int FROM seven_tv_provider_exclusions e JOIN seven_tv_provider_items i
     ON i.account_id=e.account_id AND i.id=e.item_id AND i.generation=a.generation WHERE e.account_id=a.id) AS total,a.generation,s.token_hash AS "sessionId",floor(extract(epoch FROM s.expires_at-now()))::int AS remaining
    FROM seven_tv_provider_sessions s JOIN seven_tv_provider_accounts a ON a.id=s.account_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND s.credential_version=a.credential_version`,[digest(token)]);
   if(!rows[0])return null;
   const {version,...account}=rows[0];
   return firstLibrary.forSession(account,version);
  },
  async revoke(header){const token=tokenFrom(header);if(token)await pool.query('DELETE FROM seven_tv_provider_sessions WHERE token_hash=$1',[digest(token)]);return cookie('',0)},
  async import(accountId,entries,{extraSources=null,credentialVersion=null}={}){
   const conn=await pool.connect(),generation=randomUUID();
   let locked=false,broken=false,inTransaction=false,committed=false,preview;
   try{
    const r=await conn.query('SELECT pg_try_advisory_lock(hashtextextended($1,71570194)) AS locked',[accountId]);
    locked=r.rows[0]?.locked===true;
    if(!locked)return {state:'busy'};
    const started=await conn.query(`UPDATE seven_tv_provider_accounts SET state='loading',updated_at=now()
      WHERE id=$1 AND ($2::text IS NULL OR credential_version=$2) RETURNING generation,credential_version`,[accountId,credentialVersion]);
    if(!started.rowCount)throw Error('Stale import');
    credentialVersion=started.rows[0].credential_version;
    if(!started.rows[0].generation)preview=firstLibrary.begin(accountId,generation,credentialVersion);
    await conn.query('BEGIN');inTransaction=true;
    let batch=[],total=0,extraSource=null;
    const flush=async(extra=false)=>{
     if(!batch.length)return;
     const inserted=await conn.query(`INSERT INTO seven_tv_provider_items(account_id,generation,id,title,kind,category,search,extension,series_title,season,episode,url_cipher,artwork_cipher)
       SELECT $1,$2,x.id,x.title,x.kind,x.category,x.search,x.extension,x.series_title,x.season,x.episode,x.url_cipher,x.artwork_cipher
       FROM jsonb_to_recordset($3::jsonb) AS x(id uuid,title text,kind text,category text,search text,extension text,series_title text,season integer,episode integer,url_cipher text,artwork_cipher text)
       ON CONFLICT(account_id,generation,id) DO NOTHING`,[accountId,generation,JSON.stringify(batch)]);
     total+=inserted.rowCount;
     if(!extra && preview && batch.length===500 && preview.shouldPublish(batch,total)){
      await conn.query('COMMIT');inTransaction=false;
      preview.publish(total);
      await conn.query('BEGIN');inTransaction=true;
     }
     batch=[];
    };
    const consume=async(source,extra=false)=>{
     for await(const entry of source){
     if(extra&&!['movies','series'].includes(entry.kind))throw Error('Unexpected Sigma entry');
     const id=vault.id(accountId+':item:'+entry.url);
     batch.push({id,title:entry.title,kind:entry.kind,category:entry.category,
       search:normalize(entry.title+' '+entry.category),extension:entry.extension,
       series_title:entry.seriesTitle,season:entry.season,episode:entry.episode,
       url_cipher:vault.seal(entry.url,accountId+':'+id),
       artwork_cipher:entry.artworkUrl?vault.seal(entry.artworkUrl,accountId+':'+id+':artwork'):null});
     if(batch.length>=500)await flush(extra);
     }
     await flush(extra);
    };
    await consume(entries);
    if(!total)throw Error('Empty provider catalog');
    // A partial secondary feed must never displace the subscriber's verified catalog.
    if(extraSources)for await(const source of extraSources){
      const baseline=total;
      await conn.query('SAVEPOINT sigma_feed');
      try{
        await consume(source,true);
        extraSource=total===baseline?'unchanged':'added';
      }catch{
        batch=[];
        total=baseline;
        await conn.query('ROLLBACK TO SAVEPOINT sigma_feed');
        extraSource='rejected';
      }
      await conn.query('RELEASE SAVEPOINT sigma_feed');
      if(extraSource!=='rejected')break;
    }
    const changed=await conn.query(`UPDATE seven_tv_provider_accounts SET generation=$2,state='ready',item_count=$3,updated_at=now()
      WHERE id=$1 AND credential_version=$4`,[accountId,generation,total,credentialVersion]);
    if(!changed.rowCount)throw Error('Stale import');
    await conn.query('COMMIT');inTransaction=false;committed=true;
    preview?.close();
    await conn.query('DELETE FROM seven_tv_provider_items WHERE account_id=$1 AND generation<>$2',[accountId,generation]);
    await conn.query('DELETE FROM seven_tv_provider_sessions WHERE expires_at<now()');
    return {state:'ready',total,extraSource};
   }catch(error){
    preview?.close();
    if(inTransaction)await conn.query('ROLLBACK').catch(()=>{broken=true});
    if(locked&&!committed){
     if(preview)await conn.query(`DELETE FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2
       AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_accounts WHERE id=$1 AND generation=$2)`,[accountId,generation]).catch(()=>{broken=true});
     await conn.query("UPDATE seven_tv_provider_accounts SET state='error',updated_at=now() WHERE id=$1 AND credential_version=$2",[accountId,credentialVersion]).catch(()=>{broken=true});
    }
    throw error;
   }finally{
    if(locked)await conn.query('SELECT pg_advisory_unlock(hashtextextended($1,71570194))',[accountId]).catch(()=>{broken=true});
    conn.release(broken);
   }
  },
  async insertEpisodes(account,summary,entries){
   if(summary.kind!=='series'||summary.extension!=='index'||!summary.seriesTitle||!account.generation)throw Error('Invalid series index');
   const batch=[];
   for await(const entry of entries){
    if(entry.kind!=='series'||entry.seriesTitle!==summary.seriesTitle||!['mp4','ts','m3u8'].includes(entry.extension)||batch.length>=1000)
     throw Error('Invalid series episode');
    const id=vault.id(account.id+':item:'+entry.url);
    batch.push({id,title:entry.title,kind:'series',category:entry.category,
     search:normalize(entry.title+' '+entry.category),extension:entry.extension,
     series_title:entry.seriesTitle,season:entry.season,episode:entry.episode,
     url_cipher:vault.seal(entry.url,account.id+':'+id),
     artwork_cipher:entry.artworkUrl?vault.seal(entry.artworkUrl,account.id+':'+id+':artwork'):null});
   }
   if(!batch.length)return 0;
   const result=await pool.query(`INSERT INTO seven_tv_provider_items(account_id,generation,id,title,kind,category,search,extension,series_title,season,episode,url_cipher,artwork_cipher)
     SELECT a.id,a.generation,x.id,x.title,x.kind,x.category,x.search,x.extension,x.series_title,x.season,x.episode,x.url_cipher,x.artwork_cipher
     FROM seven_tv_provider_accounts a CROSS JOIN jsonb_to_recordset($3::jsonb) AS x(id uuid,title text,kind text,category text,search text,extension text,series_title text,season integer,episode integer,url_cipher text,artwork_cipher text)
     WHERE a.id=$1 AND a.generation=$2 ON CONFLICT(account_id,generation,id) DO NOTHING`,[account.id,account.generation,JSON.stringify(batch)]);
   if(result.rowCount)invalidateHome(account.id);
   return result.rowCount;
  },
  async list(account,{kind='',query='',category='',cursor='',series='',collection='',groupSeries=false}={}){
   const after=cursorFrom(cursor),params=[account.id,account.generation,kind,'%'+normalize(query).replace(/[\\%_]/g,'\\$&')+'%',category,after?.[0]??null,after?.[1]??null,series,collection];
   if(groupSeries&&!kind&&!series&&!collection&&query.trim()){
    // Keep distinct channels and films with identical titles. Only series are grouped.
    const {rows}=await pool.query(`WITH matches AS (
     SELECT min(id::text)::uuid AS id,kind,coalesce(series_title,title) AS title,
       min(category) AS category,max(series_title) AS "seriesTitle",
       CASE WHEN kind='series' THEN count(*) FILTER (WHERE extension<>'index')::int END AS "episodeCount",
       CASE WHEN kind='series' THEN count(DISTINCT season)::int END AS "seasonCount",
       min(id::text) FILTER (WHERE artwork_cipher IS NOT NULL) AS "artworkId"
     FROM seven_tv_provider_items
     WHERE account_id=$1 AND generation=$2 AND search LIKE $3 AND ($4='' OR category=$4)
       AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
     GROUP BY kind,coalesce(series_title,title),CASE WHEN kind='series' THEN NULL ELSE id END
    ) SELECT * FROM matches WHERE ($5::text IS NULL OR (title,id)>($5,$6::uuid))
      ORDER BY title,id LIMIT 41`,[account.id,account.generation,...params.slice(3,7)]);
    const items=artworkPage(rows.slice(0,40));
    return {items,next:rows.length>40?cursorFor(items.at(-1)):null};
   }
   if(kind==='series'&&!series){
    const {rows}=await pool.query(`WITH folders AS (
     SELECT min(id::text)::uuid AS id,coalesce(series_title,title) AS title,'series'::text AS kind,min(category) AS category,
      max(extension) AS extension,max(series_title) AS "seriesTitle",count(*) FILTER (WHERE extension<>'index')::int AS "episodeCount",count(DISTINCT season)::int AS "seasonCount",min(id::text) FILTER(WHERE artwork_cipher IS NOT NULL) AS "artworkId"
     FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND kind=$3 AND search LIKE $4 AND ($5='' OR category=$5) AND ${collectionFilter('$8')}
      AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
     GROUP BY coalesce(series_title,title)
    ) SELECT * FROM folders WHERE ($8<>'featured' OR "artworkId" IS NOT NULL OR NOT EXISTS(SELECT 1 FROM folders pictured WHERE pictured."artworkId" IS NOT NULL)) AND ($6::text IS NULL OR (title,id)>($6,$7::uuid)) ORDER BY title,id LIMIT 41`,params.slice(0,7).concat(collection));
    const items=artworkPage(rows.slice(0,40));return {items,next:rows.length>40?cursorFor(items.at(-1)):null};
   }
   const {rows}=await pool.query(`SELECT id,title,kind,category,extension,EXISTS(SELECT 1 FROM seven_tv_provider_saved saved WHERE saved.account_id=$1 AND saved.item_id=seven_tv_provider_items.id AND saved.collection='favorites') AS favorite,EXISTS(SELECT 1 FROM seven_tv_provider_saved saved WHERE saved.account_id=$1 AND saved.item_id=seven_tv_provider_items.id AND saved.collection='watchlist') AS listed,series_title AS "seriesTitle",season,episode,CASE WHEN artwork_cipher IS NOT NULL THEN id ELSE (SELECT cover.id FROM seven_tv_provider_items cover
     WHERE cover.account_id=$1 AND cover.generation=$2 AND cover.series_title=seven_tv_provider_items.series_title AND cover.artwork_cipher IS NOT NULL
      AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions hidden WHERE hidden.account_id=$1 AND hidden.item_id=cover.id) ORDER BY cover.id LIMIT 1) END AS "artworkId" FROM seven_tv_provider_items
    WHERE account_id=$1 AND generation=$2 AND ($3='' OR kind=$3) AND search LIKE $4 AND ($5='' OR category=$5)
     AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
     AND ($6::text IS NULL OR (title,id)>($6,$7::uuid)) AND ($8='' OR series_title=$8) AND ($9<>'featured' OR artwork_cipher IS NOT NULL OR NOT EXISTS(SELECT 1 FROM seven_tv_provider_items pictured WHERE pictured.account_id=$1 AND pictured.generation=$2 AND pictured.kind=$3 AND pictured.artwork_cipher IS NOT NULL)) AND ${collectionFilter('$9')}
    ORDER BY title,id LIMIT 41`,params);
   const items=artworkPage(rows.slice(0,40));return {items,next:rows.length>40?cursorFor(items.at(-1)):null};
  },
  async episodes(account,seriesTitle,{season='',cursor=''}={}){
   const after=episodeCursorFrom(cursor);
   const [page,seasons]=await Promise.all([
    pool.query(`SELECT id,title,kind,category,series_title AS "seriesTitle",season,episode,CASE WHEN artwork_cipher IS NOT NULL THEN id END AS "artworkId"
     FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND kind='series' AND extension<>'index' AND series_title=$3
     AND ($4='' OR ($4='unknown' AND season IS NULL) OR season::text=$4)
     AND ($5::integer IS NULL OR (coalesce(season,2147483647),coalesce(episode,2147483647),title,id)>($5,$6::integer,$7::text,$8::uuid))
     AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
     ORDER BY coalesce(season,2147483647),coalesce(episode,2147483647),title,id LIMIT 41`,[account.id,account.generation,seriesTitle,season,after?.[0]??null,after?.[1]??null,after?.[2]??null,after?.[3]??null]),
    pool.query(`SELECT season,count(*)::int AS count FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND kind='series' AND extension<>'index' AND series_title=$3
     AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
     GROUP BY season ORDER BY season NULLS LAST`,[account.id,account.generation,seriesTitle])
   ]);
   const items=artworkPage(page.rows.slice(0,40));return {items,next:page.rows.length>40?Buffer.from(JSON.stringify(episodeOrder(items.at(-1)))).toString('base64url'):null,seasons:seasons.rows};
  },
  async categoryCounts(account,kind,collection=''){
   const {rows}=await pool.query(`SELECT category, count(DISTINCT CASE WHEN $3='series' THEN coalesce(series_title,title) ELSE id::text END)::int AS count
    FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND kind=$3 AND ${collectionFilter('$4')}
    AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
    GROUP BY GROUPING SETS ((category),()) ORDER BY category NULLS LAST`,[account.id,account.generation,kind,collection]);
   return {total:rows.find(row=>row.category===null)?.count||0,groups:rows.filter(row=>row.category!==null).slice(0,300)};
  },
  async groups(account,kind='',collection=''){const {rows}=await pool.query(`SELECT DISTINCT category FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND ($3='' OR kind=$3) AND ${collectionFilter('$4')} AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id) ORDER BY category LIMIT 300`,[account.id,account.generation,kind,collection]);return rows.map(r=>r.category)},
  async progress(account,id,position,duration,ended=false){
   if(!UUID.test(id)||!Number.isFinite(position)||!Number.isFinite(duration)||position<0||duration<=0||duration>172800||position>duration+1||typeof ended!=='boolean')throw Error('Invalid progress');
   const completed=ended||position>=duration-1;
   await pool.query(`INSERT INTO seven_tv_provider_progress(account_id,item_id,position_seconds,duration_seconds,completed) VALUES($1,$2,$3,$4,$5) ON CONFLICT(account_id,item_id) DO UPDATE SET position_seconds=EXCLUDED.position_seconds,duration_seconds=EXCLUDED.duration_seconds,completed=EXCLUDED.completed,updated_at=now()`,[account.id,id,Math.min(position,duration),duration,completed]);
  },
  async continueWatching(account){
   // Rank before removing finished titles. Otherwise an older skipped episode
   // resurfaces after the viewer finishes the most recently watched one.
   const {rows}=await pool.query(`WITH ranked AS (
     SELECT i.id,i.title,i.kind,i.category,i.series_title,i.season,i.episode,
       i.artwork_cipher IS NOT NULL AS has_cover,p.position_seconds,p.duration_seconds,p.completed,p.updated_at,
       row_number() OVER (
         PARTITION BY i.kind,CASE WHEN i.kind='series' AND i.series_title<>''
           THEN 'series:'||i.series_title ELSE 'item:'||i.id::text END
         ORDER BY p.updated_at DESC,i.id
       ) AS recency
     FROM seven_tv_provider_progress p
     JOIN seven_tv_provider_items i ON i.account_id=p.account_id AND i.id=p.item_id AND i.generation=$2
     WHERE p.account_id=$1 AND i.extension='mp4' AND i.kind<>'live'
       AND (p.completed OR (i.kind='series' AND p.position_seconds>0) OR p.position_seconds>=5)
       AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=i.id)
   ), recent AS (
     SELECT * FROM ranked WHERE recency=1 AND NOT completed ORDER BY updated_at DESC,id LIMIT 12
   )
   SELECT i.id,i.title,i.kind,i.category,i.series_title AS "seriesTitle",i.season,i.episode,
     i.position_seconds AS "resumeAt",i.duration_seconds AS duration,
     CASE WHEN i.has_cover THEN i.id ELSE (
       SELECT cover.id FROM seven_tv_provider_items cover
       WHERE cover.account_id=$1 AND cover.generation=$2 AND cover.series_title=i.series_title
         AND cover.artwork_cipher IS NOT NULL
         AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=cover.id)
       ORDER BY cover.id LIMIT 1
     ) END AS "artworkId"
   FROM recent i ORDER BY i.updated_at DESC,i.id`,[account.id,account.generation]);
   return artworkPage(rows);
  },
  async save(account,id,collection,enabled){
   if(!UUID.test(id)||!['favorites','watchlist'].includes(collection)||typeof enabled!=='boolean')throw Error('Invalid collection');
   if(enabled)await pool.query('INSERT INTO seven_tv_provider_saved(account_id,collection,item_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[account.id,collection,id]);
   else await pool.query('DELETE FROM seven_tv_provider_saved WHERE account_id=$1 AND collection=$2 AND item_id=$3',[account.id,collection,id]);
   invalidateHome(account.id);
  },
  async home(account){
   if(!account.generation)return {state:account.state,total:0,counts:{},movies:[],series:[],channels:[],continueWatching:[]};
   const key=account.id+':'+account.generation+(account.preview?':preview:'+account.total:'');let entry=homeCache.get(key);
   if(!entry||entry.expires<Date.now()){
    entry={expires:Date.now()+60000,promise:(async()=>{
   const [movies,series,live,stats]=await Promise.all([
    this.list(account,{kind:'movies',collection:'featured'}),this.list(account,{kind:'series',collection:'featured'}),
    pool.query(`SELECT id,title,kind,category,CASE WHEN artwork_cipher IS NOT NULL THEN id END AS "artworkId" FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND kind='live' AND category !~* '(adult|xxx|private)' AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id) ORDER BY title,id LIMIT 1500`,[account.id,account.generation]),
    pool.query(`WITH visible AS (SELECT account_id,id,kind,title,series_title FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)) SELECT (SELECT count(*)::int FROM visible WHERE kind='live') AS live,(SELECT count(*)::int FROM visible WHERE kind='movies') AS movies,(SELECT count(DISTINCT coalesce(series_title,title))::int FROM visible WHERE kind='series') AS series,(SELECT count(*)::int FROM seven_tv_provider_saved s JOIN visible i ON i.account_id=s.account_id AND i.id=s.item_id WHERE s.collection='favorites') AS favorites,(SELECT count(*)::int FROM seven_tv_provider_saved s JOIN visible i ON i.account_id=s.account_id AND i.id=s.item_id WHERE s.collection='watchlist') AS watchlist`,[account.id,account.generation])
   ]);
   const channels=[],used=new Set();for(const brand of ['globo','sbt','record','band','cnn','sportv','espn','tnt','discovery']){const row=live.rows.find(r=>normalize(r.title).includes(brand)&&!used.has(r.id));if(row){used.add(row.id);channels.push(row)}}
   for(const row of live.rows)if(channels.length<10&&!used.has(row.id)){used.add(row.id);channels.push(row)}
   const curated=items=>items.filter(i=>!/(adult|xxx|private)/i.test(i.category)).slice(0,10);
   return {counts:stats.rows[0],channels:artworkPage(channels),movies:curated(movies.items),series:curated(series.items)};

    })()};homeCache.set(key,entry);
    while(homeCache.size>50)homeCache.delete(homeCache.keys().next().value);
    entry.promise.catch(()=>{if(homeCache.get(key)===entry)homeCache.delete(key)});
   }
   const [data,continueWatching]=await Promise.all([entry.promise,this.continueWatching(account)]);
   return {...data,state:account.state,total:account.total,continueWatching};
  },
  async alternateArtwork(account,item){
   if(item.kind!=='series'||!item.seriesTitle)return [];
   const {rows}=await pool.query(`SELECT id,artwork_cipher FROM seven_tv_provider_items WHERE account_id=$1 AND generation=$2 AND kind='series' AND series_title=$3 AND id<>$4 AND artwork_cipher IS NOT NULL
    AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=seven_tv_provider_items.id)
    ORDER BY season NULLS LAST,episode NULLS LAST,id LIMIT 6`,[account.id,account.generation,item.seriesTitle,item.id]);
   const urls=new Set();for(const row of rows){try{const url=vault.open(row.artwork_cipher,account.id+':'+row.id+':artwork');if(url!==item.artworkUrl)urls.add(url)}catch{}}
   return [...urls].slice(0,2);
  },
  async liveAlternate(account,item){
   if(item.kind!=='live'||item.extension!=='ts')return null;
   const match=/^(.+) (HD\+|HD|UHD|FHD|SD)$/i.exec(item.title);
   if(!match)return null;
   const titles=['HD','HD+','SD','FHD','UHD'].filter(q=>q!==match[2].toUpperCase()).map(q=>match[1]+' '+q);
   const {rows}=await pool.query(`SELECT alt.id,alt.url_cipher
    FROM seven_tv_provider_items src
    JOIN seven_tv_provider_items alt ON alt.account_id=src.account_id AND alt.generation=src.generation
      AND alt.category=src.category AND alt.kind=src.kind AND alt.extension='ts' AND alt.id<>src.id
    WHERE src.account_id=$1 AND src.generation=$2 AND src.id=$3 AND src.kind='live'
      AND alt.title=ANY($4::text[])
      AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e
        WHERE e.account_id=src.account_id AND e.item_id IN (src.id,alt.id))
    ORDER BY array_position($4::text[],alt.title),alt.id LIMIT 12`,[account.id,account.generation,item.id,titles]);
   const origin=new URL(item.url).origin;
   for(const row of rows){
    const value=vault.open(row.url_cipher,account.id+':'+row.id);
    if(value!==item.url&&new URL(value).origin===origin)return value;
   }
   return null;
  },
  async item(account,id,{includeNextEpisode=false}={}){
   if(!UUID.test(id))return null;
   // Resolve the successor only for /play. A strict numeric pair skips alternate
   // encodes of the same episode and crosses page and season boundaries.
   const successor=includeNextEpisode?`CASE WHEN i.kind='series' AND i.series_title<>''
     AND i.season IS NOT NULL AND i.episode IS NOT NULL THEN (
       SELECT json_build_object('id',n.id,'kind',n.kind,'title',n.title,'seriesTitle',n.series_title,
         'season',n.season,'episode',n.episode)
       FROM seven_tv_provider_items n
       WHERE n.account_id=i.account_id AND n.generation=i.generation
         AND n.kind='series' AND n.series_title=i.series_title
         AND n.season IS NOT NULL AND n.episode IS NOT NULL
         AND (n.season,n.episode)>(i.season,i.episode)
         AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=n.account_id AND e.item_id=n.id)
       ORDER BY n.season,n.episode,n.id LIMIT 1
     ) END AS "nextEpisode",`:'';
   const {rows}=await pool.query(`SELECT ${successor}id,title,kind,extension,url_cipher,artwork_cipher,series_title AS "seriesTitle",EXISTS(SELECT 1 FROM seven_tv_provider_saved saved WHERE saved.account_id=$1 AND saved.item_id=$3 AND saved.collection='favorites') AS favorite,EXISTS(SELECT 1 FROM seven_tv_provider_saved saved WHERE saved.account_id=$1 AND saved.item_id=$3 AND saved.collection='watchlist') AS listed,coalesce((SELECT p.position_seconds FROM seven_tv_provider_progress p WHERE p.account_id=$1 AND p.item_id=$3 AND NOT p.completed),0) AS "resumeAt" FROM seven_tv_provider_items i WHERE account_id=$1 AND generation=$2 AND id=$3 AND NOT EXISTS(SELECT 1 FROM seven_tv_provider_exclusions e WHERE e.account_id=$1 AND e.item_id=i.id)`,[account.id,account.generation,id]);
   const item=rows[0];if(!item)return null;
   return {id:item.id,title:item.title,kind:item.kind,extension:item.extension,resumeAt:item.resumeAt,nextEpisode:item.nextEpisode,favorite:item.favorite,listed:item.listed,seriesTitle:item.seriesTitle,url:vault.open(item.url_cipher,account.id+':'+id),artworkUrl:item.artwork_cipher?vault.open(item.artwork_cipher,account.id+':'+id+':artwork'):null};
  }
 };
}
module.exports={createProviderStore,tokenFrom,cookie,cursorFrom};
