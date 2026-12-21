'use strict';

const {createHash,randomBytes,randomInt}=require('node:crypto');
const {createLimiter,send,readJson,HttpError}=require('../http/handler.cjs');
const {tokenFrom,cookie}=require('./store.cjs');
const {loginOriginAllowed}=require('./handler.cjs');

const TTL=180;
const MAX_PENDING=512;
const digest=value=>createHash('sha256').update(value).digest('hex');
const generate=()=>randomInt(10_000_000_000).toString().padStart(10,'0');

// One web session can authorize one pending TV at a time. Only hashes are kept.
function createRokuLinkHandler({pool,origin,clock=Date.now,randomCode=generate}){
  const pending=new Map();
  const generateLimit=createLimiter({limit:5,clock});
  const claimLimit=createLimiter({limit:5,clock});
  const globalLimit=createLimiter({limit:90,clock});

  function expire(now,sessionId){
    for(const [key,row] of pending){
      if(row.until<=now||row.sessionId===sessionId)pending.delete(key);
    }
  }
  function throttled(res){
    return send(res,429,{ok:false},{'Retry-After':'60'});
  }

  async function issue(req,res){
    const token=tokenFrom(req.headers.cookie);
    if(!token)return send(res,401,{ok:false});
    const sessionId=digest(token);
    if(!generateLimit(sessionId))return throttled(res);
    const {rows}=await pool.query(`SELECT s.token_hash AS "sessionId"
      FROM seven_tv_provider_sessions s
      JOIN seven_tv_provider_accounts a ON a.id=s.account_id AND a.credential_version=s.credential_version
      WHERE s.token_hash=$1 AND s.expires_at>now()+interval '1 second'`,[sessionId]);
    if(!rows.length)return send(res,401,{ok:false});
    const now=clock();
    expire(now,sessionId);
    if(pending.size>=MAX_PENDING)return send(res,503,{ok:false});
    for(let i=0;i<5;i++){
      const code=randomCode(),key=digest(code);
      if(pending.has(key))continue;
      pending.set(key,{sessionId,until:now+TTL*1000});
      return send(res,200,{code,expiresIn:TTL});
    }
    return send(res,503,{ok:false});
  }

  async function claim(req,res,body){
    if(!claimLimit(req.socket.remoteAddress||'unknown')||!globalLimit('all'))return throttled(res);
    if(typeof body.code!=='string'||!/^\d{10}$/.test(body.code))return send(res,422,{ok:false});
    const key=digest(body.code),entry=pending.get(key);
    // Consume before any await so concurrent redemptions cannot share a code.
    pending.delete(key);
    if(!entry||entry.until<=clock())return send(res,401,{ok:false});
    const token=randomBytes(32).toString('hex');
    // Recheck logout, credential changes and expiration in the same statement.
    const {rows}=await pool.query(`INSERT INTO seven_tv_provider_sessions
        (token_hash,account_id,credential_version,expires_at)
      SELECT $1,s.account_id,s.credential_version,s.expires_at
      FROM seven_tv_provider_sessions s
      JOIN seven_tv_provider_accounts a ON a.id=s.account_id AND a.credential_version=s.credential_version
      WHERE s.token_hash=$2 AND s.expires_at>now()+interval '1 second'
      RETURNING floor(extract(epoch FROM expires_at-now()))::int AS remaining`,[digest(token),entry.sessionId]);
    if(!rows.length||!(rows[0].remaining>0))return send(res,401,{ok:false});
    return send(res,200,{ok:true},{'Set-Cookie':cookie(token,rows[0].remaining)});
  }

  return async function handle(req,res,pathname){
    try{
      const generating=pathname==='/api/provider/roku/code';
      if(req.method!=='POST'||(!generating&&pathname!=='/api/provider/roku/claim'))return send(res,404,{ok:false});
      if(!loginOriginAllowed(req.headers,origin)||req.headers['x-seven-tv-login']!=='1'||
         (generating&&req.headers.origin!==origin))return send(res,403,{ok:false});
      const body=await readJson(req);
      if(generating)return await issue(req,res);
      return await claim(req,res,body);
    }catch(error){
      if(!res.headersSent)return send(res,error instanceof HttpError?error.status:503,{ok:false});
      res.destroy();
    }
  };
}
module.exports={createRokuLinkHandler};
