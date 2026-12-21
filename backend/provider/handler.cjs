'use strict';
const {pipeline}=require('node:stream/promises');
const {send,readJson,HttpError,createLimiter}=require('../http/handler.cjs');
const {UUID}=require('../playback/store.cjs');
const {ProviderError}=require('./network.cjs');
const {parseGuide}=require('./epg.cjs');
const {HEADERS}=require('./hls.cjs');
const {startVideo}=require('./start-video.cjs');
const {createMediaAttempts}=require('./media-attempts.cjs');
// Legacy hosted TV browsers may omit Origin or serialize it as null.
 // A non-safelisted header plus JSON requires a CORS preflight from another origin.
 // This service must never grant cross-origin preflight access to this route.
function loginOriginAllowed(headers,origin){
 const supplied=headers.origin,site=headers['sec-fetch-site'];
 if(site&&site!=='same-origin')return false;
 if(supplied===origin)return true;
 if(supplied!==undefined&&supplied!=='null')return false;
 return headers['x-seven-tv-login']==='1'&&/^application\/json(?:\s*;|$)/i.test(headers['content-type']||'');
}
const loginFailureCodes=new Set(['credentials','invalid_playlist','busy','destination','redirect','denied','unavailable']);
function createProviderHandler({origin,service,store,network,hls,artwork,metadata,devices,deviceLimit=createLimiter({limit:60}),limit=createLimiter({limit:5}),playLimit=createLimiter({limit:30}),logger=()=>{}}){
 const attempts=createMediaAttempts();
 function sameOrigin(req){if(!loginOriginAllowed(req.headers,origin))throw new HttpError(403,'Origem não autorizada')}
 return async function(req,res){
  let upstream,playbackRequest=false,loginRequest=false,playbackStage='';
  try{
   const url=new URL(req.url,origin),route=url.pathname;
   if(route==='/api/provider/login'&&req.method==='POST'){
    loginRequest=true;
    if(!loginOriginAllowed(req.headers,origin))throw new HttpError(403,'Origem não autorizada');
    if(!limit(req.socket.remoteAddress||'unknown'))return send(res,429,{error:'Muitas tentativas. Aguarde um minuto.'},{'Retry-After':'60'});
    const body=await readJson(req),result=await service.login(body.username,body.password,body.source);
    const ticket=devices?.bind(result.cookie,body.publicKey);
    return send(res,200,{ok:true,redirect:'/tv.html',ticket},{'Set-Cookie':result.cookie});
   }
   if(devices&&req.method==='POST'&&(route==='/api/provider/challenge'||route==='/api/provider/resume')){
    sameOrigin(req);
    if(!deviceLimit(req.socket.remoteAddress||'unknown'))return send(res,429,{ok:false},{'Retry-After':'60'});
    const body=await readJson(req);
    if(route==='/api/provider/challenge'){
     const challenge=devices.challenge();
     return challenge?send(res,200,{challenge}):send(res,503,{ok:false});
    }
    const result=await devices.resume(body);
    if(result.status!==200)return send(res,result.status,{ok:false});
    return send(res,200,{ok:true},{'Set-Cookie':result.cookie});
   }
   const account=await store.find(req.headers.cookie);
   if(!account)return send(res,401,{error:'Entre com seu usuário e senha.'});
   if(route==='/api/provider/me'&&req.method==='GET'){
    // A cached Home can skip /home entirely. Keep serving the last committed generation.
    if(account.generation)service?.refresh?.(account);
    return send(res,200,{state:account.state,total:account.total,libraryId:account.id,generation:account.generation});
   }
   if(route==='/api/provider/logout'&&req.method==='POST'){
    sameOrigin(req);await hls.logout(account);return send(res,200,{ok:true},{'Set-Cookie':await store.revoke(req.headers.cookie)});
   }
   if(route==='/api/provider/home'&&req.method==='GET'){
    const refreshing=service?.refresh?.(account);
    const home=await store.home(account);
    return send(res,200,refreshing?{...home,state:'loading'}:home);
   }
   if(route==='/api/provider/catalog'&&req.method==='GET'){
    const filters=Object.fromEntries(['kind','query','category','cursor','series','collection'].map(k=>[k,url.searchParams.get(k)||'']));
    if(!['','kids','sports','favorites','watchlist'].includes(filters.collection)||!['','live','movies','series'].includes(filters.kind)||filters.query.length>100||filters.category.length>120||filters.series.length>300||filters.cursor.length>2000)return send(res,422,{error:'Filtro inválido'});
    if(!account.generation)return send(res,200,{state:account.state,total:account.total,items:[],next:null,groups:[]});
    if(url.searchParams.get('groupSeries')==='1'&&!filters.kind&&filters.query.trim()&&!filters.collection&&!filters.series)filters.groupSeries=true;
    let page;try{page=await store.list(account,filters)}catch(e){if(e.message==='Invalid cursor')return send(res,422,{error:'Página inválida'});throw e}
    const includeGroups=url.searchParams.get('groups')==='1';
    const counts=includeGroups&&url.searchParams.get('counts')==='1'&&['movies','series'].includes(filters.kind)?await store.categoryCounts(account,filters.kind,filters.collection):null;
    return send(res,200,{...page,state:account.state,total:account.total,groups:includeGroups?(counts?counts.groups.map(group=>group.category):await store.groups(account,filters.kind,filters.collection)):undefined,categoryCounts:counts||undefined});
   }
   const parts=route.split('/');
   if(parts.length===6&&parts[3]==='streams'&&UUID.test(parts[4])){
    if(parts[5]==='status'&&req.method==='GET'){const status=await hls.status?.(account,parts[4]);return status?send(res,200,status):send(res,404,{state:'unavailable'})}
    if(parts[5]==='stop'&&req.method==='POST'){sameOrigin(req);await hls.stop(account,parts[4]);return send(res,200,{ok:true})}
    if(['GET','HEAD'].includes(req.method)&&await hls.serve(req,res,account,parts[4],parts[5]))return;
    return send(res,404,{error:'Transmissão indisponível'});
   }
   if(parts.length===6&&parts[3]==='items'&&UUID.test(parts[4])){
    const item=await store.item(account,parts[4],{includeNextEpisode:parts[5]==='play'&&req.method==='POST'});if(!item)return send(res,404,{error:'Título indisponível'});
    if(parts[5]==='epg'&&req.method==='GET'){if(item.kind!=='live')return send(res,404,{error:'Canal indisponível'});return send(res,200,metadata?.guide?await metadata.guide(account,item):parseGuide())}
    if(parts[5]==='info'&&req.method==='GET')return send(res,200,{...(metadata?await metadata.get(account,item):{available:false}),favorite:!!item.favorite,listed:!!item.listed});
    if(parts[5]==='episodes'&&req.method==='GET'){
     if(item.kind!=='series'||!item.seriesTitle)return send(res,404,{error:'Série indisponível'});
     const season=url.searchParams.get('season')||'',cursor=url.searchParams.get('cursor')||'';
     if(!/^(?:|unknown|[0-9]{1,9})$/.test(season)||cursor.length>2000)return send(res,422,{error:'Filtro inválido'});
     await service.ensureEpisodes?.(account,item);
     try{return send(res,200,await store.episodes(account,item.seriesTitle,{season,cursor}))}catch(e){if(e.message==='Invalid cursor')return send(res,422,{error:'Página inválida'});throw e}
    }
    if(parts[5]==='art'&&['GET','HEAD'].includes(req.method)){
     if(!artwork)return send(res,404,{error:'Imagem indisponível'});
     const seen=new Set();
     async function tryCover(url){if(!url||seen.has(url))return null;seen.add(url);try{return await artwork.get(url)}catch{return null}}
     let art=await tryCover(item.artworkUrl);
     if(!art&&metadata?.cover&&item.kind!=='live')try{art=await tryCover(await metadata.cover(account,item))}catch{}
     if(!art&&store.alternateArtwork&&item.kind==='series')try{for(const url of await store.alternateArtwork(account,item)){art=await tryCover(url);if(art)break}}catch{}
     if(!art)return send(res,404,{error:'Imagem indisponível'});
     // The URL includes the catalog generation on the client. Cookies remain part of the
     // cache key so a shared device cannot reuse another account's private artwork.
     res.writeHead(200,{...HEADERS,'Cache-Control':'private, max-age=86400','Vary':'Cookie','Content-Type':art.type,'Content-Length':art.body.length});return res.end(req.method==='HEAD'?undefined:art.body)
    }
    if(parts[5]==='progress'&&req.method==='POST'){
     sameOrigin(req);const b=await readJson(req);
     if(item.kind==='live'||item.extension!=='mp4'||!Number.isFinite(b.position)||!Number.isFinite(b.duration)||b.position<0||b.duration<=0||b.duration>172800||b.position>b.duration+1||typeof b.completed!=='boolean')return send(res,422,{error:'Progresso inválido'});
     await store.progress(account,item.id,b.position,b.duration,b.completed);return send(res,200,{ok:true});
    }
    if(parts[5]==='save'&&req.method==='POST'){
     sameOrigin(req);const body=await readJson(req);
     if(!['favorites','watchlist'].includes(body.collection)||typeof body.enabled!=='boolean')return send(res,422,{error:'Lista inválida'});
     await store.save(account,item.id,body.collection,body.enabled);return send(res,200,{ok:true});
    }
    playbackRequest=['play','media'].includes(parts[5]);if(playbackRequest)playbackStage=parts[5];
    if(parts[5]==='play'&&req.method==='POST'){
     sameOrigin(req);if(!playLimit(account.id)){logger('seven_tv_provider_playback_play_rate_limit');return send(res,429,{code:'play_rate_limit',error:'Aguarde antes de abrir outra transmissão.'},{'Retry-After':'60'})}
     if(item.extension==='index')return send(res,404,{error:'Escolha um episódio para reproduzir.'});
     const mode=url.searchParams.get('mode');
     if(mode!==null){
      if(!['tv','check'].includes(mode)||!['movies','series'].includes(item.kind))return send(res,422,{error:'Modo inválido'});
      attempts.check(account,item,url.searchParams.get('attempt'));
      if(mode==='check')return send(res,415,{code:'format'});
     }
     const result=await startVideo({account,item,mode,hls,network,res});
     return send(res,200,{title:item.title,...result,favorite:!!item.favorite,listed:!!item.listed,
      nextEpisode:item.kind==='series'?(item.nextEpisode??null):undefined});
    }
    if(parts[5]==='media'&&['GET','HEAD'].includes(req.method)){
     if(item.extension!=='mp4')return send(res,404,{error:'Formato indisponível'});
     const record=attempts.begin(account,item,url.searchParams.get('attempt'));
     const controller=new AbortController(),abort=()=>controller.abort();res.once('close',abort);
     try{
      upstream=await network.open(item.url,{kind:'media',range:req.headers.range,method:req.method,signal:controller.signal});
      const contentType=(upstream.headers['content-type']||'').split(';')[0].trim().toLowerCase();
      if(upstream.statusCode!==416&&!['video/mp4','application/octet-stream','binary/octet-stream'].includes(contentType)){upstream.destroy();throw new ProviderError('stream')}
      record?.(upstream.statusCode===416?new ProviderError('range',416):null);
      if(upstream.statusCode===416)logger('seven_tv_provider_playback_media_range_416');
      const headers={...HEADERS,'Content-Type':'video/mp4'};
      if(upstream.statusCode===206||upstream.headers['accept-ranges']==='bytes')headers['Accept-Ranges']='bytes';
      if(upstream.statusCode===416)headers['Content-Length']='0';
      else if(/^\d{1,16}$/.test(upstream.headers['content-length']||''))headers['Content-Length']=upstream.headers['content-length'];
      if(/^bytes (?:\d+-\d+|\*)\/\d+$/.test(upstream.headers['content-range']||''))headers['Content-Range']=upstream.headers['content-range'];
      res.writeHead(upstream.statusCode,headers);if(req.method==='HEAD'||upstream.statusCode===416){upstream.destroy();return res.end()}
      await pipeline(upstream,res);return;
     }catch(error){
      if(!res.headersSent&&!controller.signal.aborted&&error instanceof ProviderError)record?.(error);
      throw error;
     }finally{res.removeListener('close',abort);controller.abort();upstream?.destroy()}
    }
   }
   return send(res,404,{error:'Não encontrado'});
  }catch(error){
   upstream?.destroy();if(playbackRequest){const known=['denied','destination','redirect','range','busy','stream','unavailable'];const reason=error instanceof HttpError?'request_'+error.status:error instanceof ProviderError?(known.includes(error.code)?error.code:'provider_error'):'internal';const status=error instanceof ProviderError&&Number.isInteger(error.status)&&error.status>=400&&error.status<=599?'_'+error.status:'';logger('seven_tv_provider_playback_'+playbackStage+'_'+reason+status)}if(res.headersSent){res.destroy();return}
   if(loginRequest){
    const reason=error instanceof HttpError?'request_'+error.status:error instanceof ProviderError?(loginFailureCodes.has(error.code)?error.code:'provider_error'):'internal';
    const status=error instanceof ProviderError&&Number.isInteger(error.status)&&error.status>=400&&error.status<=599?'_'+error.status:'';
    logger('seven_tv_provider_login_'+reason+status);
    if(error instanceof HttpError&&error.status===403)return send(res,403,{code:'login_origin',error:'Origem não autorizada'});
    if(error instanceof ProviderError&&error.code==='denied')return send(res,503,{code:'provider_denied',error:'O servidor do fornecedor recusou a consulta.'});
    if(error instanceof ProviderError&&error.code==='busy')return send(res,503,{code:'provider_busy',error:'Servidor ocupado.'});
   }
   if(error instanceof HttpError)return send(res,error.status,{error:error.message});
   if(error instanceof ProviderError){
    if(playbackRequest&&['denied','destination','redirect','range','busy','stream','unavailable'].includes(error.code)){const denied=error.code==='denied'&&[401,403,404].includes(error.status);const code=denied?'provider_denied':'play_'+(error.code==='denied'?'unavailable':error.code);return send(res,error.code==='busy'||error.status===503?503:error.code==='range'?416:502,{code,error:'Não foi possível acessar o conteúdo.'})}
    if(['credentials','invalid_playlist'].includes(error.code))return send(res,401,{error:'Não foi possível validar este usuário e senha.'});
    if(error.code==='range')return send(res,416,{error:'Intervalo inválido'});
    return send(res,503,{error:error.code==='busy'?'Aguarde um momento e tente novamente.':'Não foi possível acessar o conteúdo. Tente novamente.'});
   }
   logger('seven_tv_provider_request_failed');return send(res,503,{error:'Serviço temporariamente indisponível.'});
  }
 };
}
module.exports={createProviderHandler,loginOriginAllowed};
