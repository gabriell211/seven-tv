'use strict';
const http=require('node:http');
const fs=require('node:fs/promises');
const path=require('node:path');
const {Pool}=require('pg');
const {createAccounts}=require('./auth/accounts.cjs');
const {createParental}=require('./parental/policy.cjs');
const {createProfiles}=require('./profiles/store.cjs');
const {createSessions}=require('./auth/sessions.cjs');
const {createDevices}=require('./auth/devices.cjs');
const {createPairing}=require('./auth/pairing.cjs');
const {createHandler}=require('./http/handler.cjs');
const {createAdminReadModel}=require('./admin/read-model.cjs');
const {createCatalog}=require('./catalog/read-model.cjs');
const {createPlaybackStore}=require('./playback/store.cjs');
const {createMediaServer}=require('./playback/media.cjs');
const {createTrackStore,createSubtitleServer}=require('./playback/tracks.cjs');
const {createLiveStore}=require('./live/store.cjs');
const {createLibraryStore}=require('./library/store.cjs');
const {createHlsServer}=require('./live/hls.cjs');
const {createPostgresOrders}=require('./payments/postgres-orders.cjs');
const {createPaymentService}=require('./payments/payment-service.cjs');
const {paymentCredentials}=require('./payments/infinitepay.cjs');
const {createOrderStatus}=require('./payments/order-status.cjs');
const {createWorkerStore}=require('./sigma/worker-store.cjs');
const {createProviderRuntime}=require('./provider/runtime.cjs');
const {createRokuLinkHandler}=require('./provider/roku-link.cjs');
const origin=process.env.SEVEN_TV_SITE_URL;
if(!origin||!process.env.DATABASE_URL)throw Error('Configure site origin and database');
const pool=new Pool({connectionString:process.env.DATABASE_URL,max:10,connectionTimeoutMillis:5000,statement_timeout:10000});
const payments=process.env.INFINITEPAY_API_KEY_FILE?createPaymentService({orders:createPostgresOrders(pool),credentials:paymentCredentials()}):null;
// New paid checkouts require an explicit gate and a recently verified worker.
const workerHealth=createWorkerStore(pool);
let handler,provider;
const rokuLink=createRokuLinkHandler({pool,origin});
const handlerOptions=({origin,accounts:createAccounts(pool),sessions:createSessions(pool),payments,orderStatus:createOrderStatus(pool),admin:createAdminReadModel(pool),catalog:createCatalog(pool),playback:createPlaybackStore(pool),tracks:createTrackStore(pool),live:createLiveStore(pool),library:createLibraryStore(pool),parental:createParental(pool),profiles:createProfiles(pool),devices:createDevices(pool),pairing:createPairing(pool),checkoutReady:()=>process.env.SEVEN_TV_CHECKOUT_ENABLED==='true'?workerHealth.ready():false,logger:message=>console.error(message)});
const web=path.resolve(__dirname,'../apps/web');
const allowed=new Set(['index.html','acesso.html','tv.html','tv.js','roku-link.js','tv-library.js','vod-buffer.js','vod-progress.js','home.js','seven-logo.svg','water.svg','video-loader.css','tv.css','hls.min.js','assinar.html','assinatura.html','order-status.js','pagamento-retorno.html','app.js','catalog.js','style.css','access.js','tv-session.js','access.css','subscription.js','subscription.css','subscription-qr.svg','admin.html','admin.css','admin.js','biblioteca.html','library.js','player.html','player.js','player.css','live.html','live.js','series.html','series.js','parental.html','parental.js','profiles.html','profiles.js','devices.html','devices.js','tv-navigation.js','ativar.html','ativar.js','error-network.jpg','error-channel.jpg','error-movie.jpg','error-episode.jpg']);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg'};
const server=http.createServer(async(req,res)=>{
  let pathname;try{pathname=new URL(req.url,origin).pathname}catch{res.writeHead(400);return res.end()}
  if(pathname.startsWith('/api/provider/')){
    if(provider&&pathname.startsWith('/api/provider/roku/'))return rokuLink(req,res,pathname);
    if(provider)return provider.handle(req,res);
    res.writeHead(503,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify({error:'Acesso por servidor indisponível.'}));
  }
  if(pathname==='/api/auth/readiness'&&req.method==='GET'&&provider){res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});return res.end(JSON.stringify({loginEnabled:true,providerLoginEnabled:true,providerRokuLink:true,providerSources:provider.choices}))}
  if(pathname.startsWith('/api/'))return handler(req,res);
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end()}
  const filename=pathname==='/'?'acesso.html':pathname==='/pagamento-retorno'?'pagamento-retorno.html':pathname.slice(1);
  if(!allowed.has(filename)){res.writeHead(404);return res.end()}
  try{const data=await fs.readFile(filename==='hls.min.js'?require.resolve('hls.js/dist/hls.min.js'):path.join(web,filename));res.writeHead(200,{'Content-Type':types[path.extname(filename)],'Content-Length':data.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob: https://interactive-examples.mdn.mozilla.net; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});res.end(req.method==='HEAD'?undefined:data)}catch{res.writeHead(404);res.end()}
});
server.requestTimeout=20000;server.headersTimeout=10000;
async function start(){await pool.query('SELECT 1 FROM seven_tv_sessions LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_admins LIMIT 1');await pool.query('SELECT verified_at FROM seven_tv_sigma_memberships LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_catalog LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_watch_progress LIMIT 1');const streamMedia=process.env.SEVEN_TV_MEDIA_ROOT?await createMediaServer(process.env.SEVEN_TV_MEDIA_ROOT):null;await pool.query('SELECT 1 FROM seven_tv_live_channels LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_programmes LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_favorites LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_seasons LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_episodes LIMIT 1');const streamHls=process.env.SEVEN_TV_HLS_ROOT?await createHlsServer(process.env.SEVEN_TV_HLS_ROOT):null;await pool.query('SELECT 1 FROM seven_tv_subtitles LIMIT 1');const streamSubtitle=process.env.SEVEN_TV_SUBTITLE_ROOT?await createSubtitleServer(process.env.SEVEN_TV_SUBTITLE_ROOT):null;await pool.query('SELECT 1 FROM seven_tv_parental_settings LIMIT 1');await pool.query('SELECT age_rating FROM seven_tv_catalog LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_profiles LIMIT 1');await pool.query('SELECT profile_id,session_id,device_kind FROM seven_tv_sessions LIMIT 1');await pool.query('SELECT 1 FROM seven_tv_pairing LIMIT 1');provider=await createProviderRuntime(pool,{origin,logger:message=>console.error(message)});handler=createHandler({...handlerOptions,streamMedia,streamHls,streamSubtitle});server.listen(Number(process.env.PORT||8080),process.env.SEVEN_TV_BIND_HOST==='0.0.0.0'?'0.0.0.0':'127.0.0.1')}
start().catch(()=>{console.error('Seven TV startup failed');pool.end();process.exitCode=1});
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{if(provider)await provider.close().catch(()=>{});server.close(()=>pool.end())});
