'use strict';
const {usernameFor,validPassword}=require('../auth/accounts.cjs');
const {planFor}=require('../payments/infinitepay.cjs');
const {pageNumber}=require('../admin/read-model.cjs');
const {kinds}=require('../catalog/read-model.cjs');
const {UUID}=require('../playback/store.cjs');
const {deviceKind}=require('../auth/devices.cjs');
const {codeValid,secretValid}=require('../auth/pairing.cjs');
const {digest}=require('../auth/sessions.cjs');
class HttpError extends Error{constructor(status,message){super(message);this.status=status}}
function send(res,status,body,headers={}){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});
  res.end(JSON.stringify(body));
}
async function readJson(req){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw new HttpError(415,'Formato inválido');
  const chunks=[];let size=0;
  for await(const chunk of req){
    size+=chunk.length;if(size>8192)throw new HttpError(413,'Solicitação muito grande');chunks.push(chunk);
  }
  try{const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!body||typeof body!=='object'||Array.isArray(body))throw Error();return body}catch{throw new HttpError(400,'JSON inválido')}
}
function createLimiter({limit=10,windowMs=60000,maxKeys=4096,clock=Date.now}={}){
  const buckets=new Map();
  return key=>{
    const now=clock();
    for(const [k,v] of buckets)if(v.until<=now)buckets.delete(k);
    let bucket=buckets.get(key);
    if(!bucket){if(buckets.size>=maxKeys)return false;bucket={until:now+windowMs,count:0};buckets.set(key,bucket)}
    if(bucket.count>=limit)return false;bucket.count++;return true;
  };
}
function createHandler({origin,accounts,sessions,payments=null,orderStatus=null,admin=null,catalog=null,playback=null,streamMedia=null,live=null,streamHls=null,library=null,tracks=null,streamSubtitle=null,parental=null,profiles=null,devices=null,pairing=null,pairPollLimit=createLimiter({limit:15}),pairIpLimit=createLimiter({limit:180}),parentalLimit=createLimiter({limit:5,windowMs:300000}),checkoutReady=()=>false,limit=createLimiter(),webhookLimit=createLimiter({limit:60}),logger=()=>{}}){
  const site=new URL(origin);if(site.protocol!=='https:'||site.origin!==origin)throw Error('Canonical HTTPS origin required');
  const ready=async()=>Boolean(payments&&await checkoutReady()===true);
  function sameOrigin(req){if(req.headers.origin!==origin)throw new HttpError(403,'Origem não autorizada')}
  function attempt(req,route,limiter=limit){if(!limiter(route+':'+(req.socket.remoteAddress||'unknown')))throw new HttpError(429,'Muitas tentativas')}
  return async function(req,res){
    try{
      const path=new URL(req.url,origin).pathname,method=req.method;
      if(path.startsWith('/api/pairing/')){
        if(method!=='POST')return send(res,404,{error:'Não encontrado'});
        if(!pairing)return send(res,503,{error:'Ativação indisponível'});
        if(path==='/api/pairing/start'){
          attempt(req,'pair-start');await readJson(req);
          return send(res,201,await pairing.start());
        }
        if(path==='/api/pairing/poll'){
          attempt(req,'pair-poll',pairIpLimit);const b=await readJson(req);
          if(!secretValid(b.secret))return send(res,422,{error:'Ativação inválida'});
          if(!pairPollLimit(digest(b.secret)))return send(res,429,{error:'Aguarde'},{'Retry-After':'60'});
          return send(res,200,await pairing.poll(b.secret));
        }
        if(path==='/api/pairing/approve'){
          sameOrigin(req);
          const account=await sessions.find(req.headers.cookie);
          if(!account)return send(res,401,{error:'Não autenticado'});
          if(!parentalLimit('account:'+account.id)||!parentalLimit('ip:'+(req.socket.remoteAddress||'unknown')))return send(res,429,{error:'Muitas tentativas'},{'Retry-After':'300'});
          const b=await readJson(req);
          if(!codeValid(b.code))return send(res,422,{error:'Código inválido'});
          const owner=await accounts.authenticate(account.username,b.password);
          if(!owner||owner.id!==account.id)return send(res,403,{error:'Senha inválida'});
          return await pairing.approve(account.id,account.profileId,b.code)?send(res,200,{ok:true}):send(res,404,{error:'Código indisponível'});
        }
        return send(res,404,{error:'Não encontrado'});
      }
      if(path==='/api/devices'||path==='/api/devices/revoke'){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(account.kids)return send(res,403,{error:'Acesso restrito'});
        if(!devices)return send(res,503,{error:'Dispositivos indisponíveis'});
        if(method==='GET'&&path==='/api/devices'){
          const page=pageNumber(new URL(req.url,origin).searchParams.get('page')??'1');
          if(page===null)return send(res,422,{error:'Página inválida'});
          return send(res,200,await devices.list(account.id,req.headers.cookie,page));
        }
        if(method==='POST'&&path==='/api/devices/revoke'){
          sameOrigin(req);const b=await readJson(req);
          if(!(b.allOthers===true&&b.id===undefined)&&!(b.allOthers===undefined&&typeof b.id==='string'&&UUID.test(b.id)))return send(res,422,{error:'Sessão inválida'});
          if(!parentalLimit('account:'+account.id)||!parentalLimit('ip:'+(req.socket.remoteAddress||'unknown')))return send(res,429,{error:'Muitas tentativas'},{'Retry-After':'300'});
          const owner=await accounts.authenticate(account.username,b.password);
          if(!owner||owner.id!==account.id)return send(res,403,{error:'Senha inválida'});
          if(b.allOthers===true)return send(res,200,{revoked:await devices.revokeOthers(account.id,req.headers.cookie)});
          return await devices.revoke(account.id,req.headers.cookie,b.id)?send(res,200,{revoked:1}):send(res,404,{error:'Sessão indisponível'});
        }
        return send(res,404,{error:'Não encontrado'});
      }
      if(path==='/api/profiles'||path==='/api/profiles/select'){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(!profiles)return send(res,503,{error:'Perfis indisponíveis'});
        if(method==='GET'&&path==='/api/profiles')return send(res,200,{items:await profiles.list(account.id),active:account.profileId});
        if(method==='POST'){
          sameOrigin(req);
          const b=await readJson(req);
          if(path==='/api/profiles/select'&&!UUID.test(typeof b.id==='string'?b.id:''))return send(res,422,{error:'Perfil inválido'});
          let owner=false;
          if(path==='/api/profiles'||b.password!==undefined){
            if(!parentalLimit('account:'+account.id)||!parentalLimit('ip:'+(req.socket.remoteAddress||'unknown')))return send(res,429,{error:'Muitas tentativas'},{'Retry-After':'300'});
            const verified=await accounts.authenticate(account.username,b.password);
            owner=verified?.id===account.id;
            if(!owner)return send(res,403,{error:'Senha inválida'});
          }
          if(path==='/api/profiles/select'){
            return await profiles.select(account.id,req.headers.cookie,b.id,owner)?send(res,200,{active:b.id}):send(res,403,{error:'Perfil indisponível ou senha necessária'});
          }
          if(typeof b.name!=='string'||!b.name.trim()||b.name.trim().length>32||typeof b.kids!=='boolean')return send(res,422,{error:'Perfil inválido'});
          const result=await profiles.create(account.id,b.name,b.kids);
          return result?send(res,201,result):send(res,409,{error:'Limite de perfis ou configuração inválida'});
        }
        return send(res,404,{error:'Não encontrado'});
      }
      if(path==='/api/parental'){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(!parental)return send(res,503,{error:'Controle parental indisponível'});
        if(method==='GET')return send(res,200,await parental.settings(account.id));
        if(method==='PUT'){
          sameOrigin(req);
          if(!parentalLimit('account:'+account.id)||!parentalLimit('ip:'+(req.socket.remoteAddress||'unknown')))return send(res,429,{error:'Muitas tentativas'},{'Retry-After':'300'});
          const b=await readJson(req);
          const owner=await accounts.authenticate(account.username,b.password);
          if(!owner||owner.id!==account.id)return send(res,403,{error:'Credenciais inválidas'});
          const result=await parental.configure(account.id,b);
          if(result.status==='denied')return send(res,403,{error:'Credenciais inválidas'});
          if(result.status==='invalid')return send(res,422,{error:'Configuração inválida'});
          if(result.status!=='ok')return send(res,409,{error:'Configuração alterada, tente novamente'});
          return send(res,200,await parental.settings(account.id));
        }
        return send(res,404,{error:'Não encontrado'});
      }
      if(path==='/api/favorites'||path.startsWith('/api/favorites/')||path.startsWith('/api/series/')){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(!library)return send(res,503,{error:'Biblioteca indisponível'});
        if(method==='GET'&&path==='/api/favorites'){
          const page=pageNumber(new URL(req.url,origin).searchParams.get('page')??'1');
          if(page===null)return send(res,422,{error:'Página inválida'});
          return send(res,200,{...await library.favorites(account.id,page,account.profileId),profileId:account.profileId});
        }
        const parts=path.split('/'),id=parts[3];
        if(parts.length!==4||!UUID.test(id))return send(res,404,{error:'Não encontrado'});
        if(parts[2]==='series'&&method==='GET'){
          const result=await library.series(account.id,id,account.profileId);
          return result?send(res,200,result):send(res,404,{error:'Série indisponível'});
        }
        if(parts[2]==='favorites'&&['PUT','DELETE'].includes(method)){
          sameOrigin(req);attempt(req,'favorites');
          if(account.profileId&&req.headers['x-seven-tv-profile']!==account.profileId)return send(res,409,{error:'Perfil alterado; recarregue a biblioteca'});
          if(method==='DELETE'){await library.remove(account.id,id,account.profileId);return send(res,200,{ok:true})}
          return await library.add(account.id,id,account.profileId)?send(res,200,{ok:true}):send(res,404,{error:'Título indisponível'});
        }
        return send(res,404,{error:'Não encontrado'});
      }
      if(path.startsWith('/api/live/')){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(!live)return send(res,503,{error:'TV ao vivo indisponível'});
        const parts=path.split('/'),id=parts[3],operation=parts[4];
        if(parts.length!==5||!UUID.test(id)||!['GET','HEAD'].includes(method))return send(res,404,{error:'Não encontrado'});
        if(method==='GET'&&operation==='guide'){
          const guide=await live.guide(account.id,id,account.profileId);return guide?send(res,200,guide):send(res,404,{error:'Canal indisponível'});
        }
        if(!streamHls)return send(res,503,{error:'Transmissão indisponível'});
        if(!await live.channel(account.id,id,account.profileId))return send(res,404,{error:'Canal indisponível'});
        return await streamHls(req,res,id,operation);
      }
      if(path.startsWith('/api/playback/')){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(!playback||!streamMedia)return send(res,503,{error:'Reprodução indisponível'});
        if(method==='GET'&&path==='/api/playback/recent')return send(res,200,{items:await playback.recent(account.id,account.profileId)});
        const parts=path.split('/');
        const id=parts[3],operation=parts[4];
        if(parts.length===6&&operation==='subtitle'&&UUID.test(id)&&UUID.test(parts[5])&&['GET','HEAD'].includes(method)){
          if(!tracks||!streamSubtitle)return send(res,503,{error:'Legendas indisponíveis'});
          if(!await tracks.subtitle(account.id,id,parts[5],account.profileId))return send(res,404,{error:'Legenda indisponível'});
          return await streamSubtitle(req,res,id,parts[5]);
        }
        if(parts.length!==5||!UUID.test(id))return send(res,404,{error:'Não encontrado'});
        if(method==='POST'&&operation==='progress'){
          sameOrigin(req);const b=await readJson(req);
          if(account.profileId&&req.headers['x-seven-tv-profile']!==account.profileId)return send(res,409,{error:'Perfil alterado; recarregue o player'});
          if(!Number.isSafeInteger(b.position)||b.position<0||b.position>86400)return send(res,422,{error:'Posição inválida'});
          return await playback.save(account.id,id,b.position,account.profileId)?send(res,200,{ok:true}):send(res,403,{error:'Reprodução não autorizada'});
        }
        if((method==='GET'&&operation==='info')||(['GET','HEAD'].includes(method)&&operation==='media')){
          const item=await playback.item(account.id,id,account.profileId);
          if(!item)return send(res,404,{error:'Conteúdo indisponível'});
          if(operation==='info'){
            const subtitles=tracks&&streamSubtitle?await tracks.subtitles(account.id,id,account.profileId):[];
            const next=tracks?await tracks.next(account.id,id,account.profileId):null;
            return send(res,200,{id:item.id,title:item.title,duration:item.duration,position:item.position,subtitles,next,profileId:account.profileId});
          }
          return await streamMedia(req,res,id);
        }
        return send(res,404,{error:'Não encontrado'});
      }
      if(method==='GET'&&(path==='/api/catalog'||path==='/api/subscriptions/me')){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(!catalog)return send(res,503,{error:'Catálogo indisponível'});
        if(path==='/api/subscriptions/me')return send(res,200,await catalog.membership(account.id));
        const params=new URL(req.url,origin).searchParams;
        const kind=params.get('kind')??'',query=params.get('q')??'',page=pageNumber(params.get('page')??'1');
        if((kind&&!kinds.has(kind))||query.length>100||page===null)return send(res,422,{error:'Filtro inválido'});
        const result=await catalog.list(account.id,{kind,query,page},account.profileId);
        return result.eligible?send(res,200,{...result,profileId:account.profileId}):send(res,403,{error:'Assinatura não liberada'});
      }
      if(method==='GET'&&path.startsWith('/api/admin/')){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(account.kids||!admin||!await admin.permitted(account.id))return send(res,403,{error:'Acesso administrativo necessário'});
        const kind=path.slice('/api/admin/'.length);
        if(kind==='overview')return send(res,200,await admin.overview());
        if(!['accounts','orders','review'].includes(kind))return send(res,404,{error:'Não encontrado'});
        const page=pageNumber(new URL(req.url,origin).searchParams.get('page')??'1');
        if(page===null)return send(res,422,{error:'Página inválida'});
        return send(res,200,await admin.list(kind,page));
      }
      if(method==='GET'&&path==='/api/subscriptions/orders/latest'){
        const account=await sessions.find(req.headers.cookie);
        if(!account)return send(res,401,{error:'Não autenticado'});
        if(account.kids)return send(res,403,{error:'Acesso restrito'});
        if(!orderStatus)return send(res,503,{error:'Consulta indisponível'});
        return send(res,200,await orderStatus.latest(account.id));
      }
      if(method==='GET'&&path==='/api/subscriptions/readiness')return send(res,200,{checkoutEnabled:await ready()});
      if(method==='GET'&&path==='/api/auth/readiness')return send(res,200,{loginEnabled:true});
      if(method==='GET'&&path==='/api/auth/me'){
        const account=await sessions.find(req.headers.cookie);
        return account?send(res,200,{account,streamingEnabled:false}):send(res,401,{error:'Não autenticado'});
      }
      if(method==='POST'&&path==='/api/auth/login'){
        sameOrigin(req);attempt(req,'login');
        const b=await readJson(req);
        const account=await accounts.authenticate(b.username,b.password);
        if(!account)return send(res,401,{error:'Usuário ou senha inválidos'});
        if(req.headers.cookie)await sessions.revoke(req.headers.cookie);
        return send(res,200,{account,streamingEnabled:false},{'Set-Cookie':await sessions.issue(account.id,deviceKind(req.headers['user-agent']))});
      }
      if(method==='POST'&&path==='/api/auth/logout'){
        sameOrigin(req);return send(res,200,{ok:true},{'Set-Cookie':await sessions.revoke(req.headers.cookie)});
      }
      if(method==='POST'&&path==='/api/subscriptions/checkout'){
        sameOrigin(req);if(!await ready())return send(res,503,{error:'Assinaturas indisponíveis'});
        attempt(req,'checkout');const b=await readJson(req);
        let username;try{username=usernameFor(b.username);planFor(b.plan);if(!validPassword(b.password))throw Error()}catch{throw new HttpError(422,'Dados inválidos')}
        let account=await accounts.authenticate(username,b.password);
        if(!account){
          try{account=await accounts.register(username,b.password)}catch(e){if(e?.code==='23505')throw new HttpError(409,'Não foi possível utilizar esta conta');throw e}
        }
        const result=await payments.checkout({accountId:account.id,plan:b.plan});
        return send(res,201,result,{'Set-Cookie':await sessions.issue(account.id,deviceKind(req.headers['user-agent']))});
      }
      if(method==='POST'&&path==='/api/infinitepay-webhook'){
        if(!payments)return send(res,503,{error:'Pagamento indisponível'});
        attempt(req,'webhook',webhookLimit);const b=await readJson(req);
        if(typeof b.order_nsu!=='string'||!/^seventv_[a-f0-9]{32}$/.test(b.order_nsu)||typeof b.transaction_nsu!=='string'||!b.transaction_nsu.trim()||b.transaction_nsu.length>255||typeof b.invoice_slug!=='string'||!b.invoice_slug.trim()||b.invoice_slug.length>255)throw new HttpError(422,'Evento inválido');
        const result=await payments.reconcile({orderId:b.order_nsu,transactionId:b.transaction_nsu,slug:b.invoice_slug});
        return send(res,result.verified?200:409,{verified:result.verified===true});
      }
      return send(res,404,{error:'Não encontrado'});
    }catch(error){
      if(error instanceof HttpError)return send(res,error.status,{error:error.message},error.status===429?{'Retry-After':'60'}:{});
      logger('seven_tv_http_error');return send(res,503,{error:'Serviço temporariamente indisponível'});
    }
  };
}
module.exports={createHandler,createLimiter,send,readJson,HttpError};
