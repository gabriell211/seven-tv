'use strict';
const BASE='https://painelinfinitytv.com.br/api/reseller-api/v1';
const KNOWN_ERRORS=new Set(['ip_not_allowed','insufficient_scope','permission_denied','panel_expired']);
class SigmaError extends Error{
  constructor(status,headers={},code=null){
    super('Sigma request failed ('+status+')');this.name='SigmaError';this.status=status;this.headers=headers;this.code=code;
  }
}
const nonempty=(v)=>typeof v==='string'&&v.trim().length>0&&v.length<=255;
function segment(v){if(!nonempty(v)||v==='.'||v==='..'||/[\/\\]/.test(v))throw Error('Invalid path parameter');return encodeURIComponent(v)}
function paging(page=1,perPage=25){
  if(!Number.isSafeInteger(page)||page<1||!Number.isSafeInteger(perPage)||perPage<1||perPage>100)throw Error('Invalid pagination');
  return '?'+new URLSearchParams({page:String(page),per_page:String(perPage)});
}
function quota(headers){
  const result={};
  for(const key of ['x-ratelimit-limit','x-ratelimit-remaining','x-ratelimit-reset','retry-after']){
    const value=headers.get(key);if(value!==null)result[key]=value;
  }
  return result;
}
function dataObject(result){if(!result.data||typeof result.data!=='object'||Array.isArray(result.data))throw Error('Invalid Sigma resource');return result}
function collection(result){
  if(!Array.isArray(result.data)||!result.meta||!Number.isSafeInteger(result.meta.current_page)||!Number.isSafeInteger(result.meta.last_page))throw Error('Invalid Sigma collection');
  return result;
}
function createSigmaClient({token=process.env.SIGMA_API_TOKEN,fetchImpl=fetch,clock=Date.now,delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),random=Math.random}={}){
  if(typeof token!=='string'||!token.trim()||/[\r\n]/.test(token))throw Error('Sigma token not configured');
  let tail=Promise.resolve(),nextAt=0;
  async function run(method,path,body){
    // One serial queue per client. A deployment must use a shared limiter across workers.
    const wait=nextAt-clock();if(wait>0)await delay(wait);
    nextAt=clock()+550;
    const response=await fetchImpl(BASE+path,{method,headers:{Authorization:'Bearer '+token,Accept:'application/json',...(body===undefined?{}:{'Content-Type':'application/json'})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000),redirect:'error'});
    const headers=quota(response.headers);
    const payload=await response.json().catch(()=>null);
    if(response.status===429){
      const seconds=headers['retry-after'];
      const value=seconds===undefined?NaN:Number(seconds);
      const reset=headers['x-ratelimit-reset']===undefined?NaN:Number(headers['x-ratelimit-reset']);
      const pause=Number.isFinite(value)&&value>=0?value*1000:2000+Math.floor(random()*1000);
      const resetPause=Number.isFinite(reset)?Math.max(0,reset*1000-clock()):0;
      nextAt=Math.max(nextAt,clock()+pause,clock()+resetPause);
    }
    if(response.status===401)nextAt=Math.max(nextAt,clock()+6500);
    if(!response.ok)throw new SigmaError(response.status,headers,KNOWN_ERRORS.has(payload?.error)?payload.error:null);
    if(headers['x-ratelimit-remaining']==='0')nextAt=Math.max(nextAt,clock()+60000);
    if(!payload||typeof payload!=='object'||Array.isArray(payload))throw Error('Invalid Sigma response');
    return {...payload,httpStatus:response.status,quota:headers};
  }
  function request(method,path,body){
    const task=tail.then(()=>run(method,path,body));
    tail=task.catch(()=>{});
    return task; // no automatic replays, including mutations
  }
  return {
    me:()=>request('GET','/me'),
    async packages(page,perPage){return collection(await request('GET','/packages'+paging(page,perPage)))},
    async servers(page,perPage){return collection(await request('GET','/servers'+paging(page,perPage)))},
    async ownDns(){
      const result=await request('GET','/me/dns');
      if(!Array.isArray(result.data))throw Error('Invalid Sigma DNS collection');
      return result;
    },
    async customerByUsername(username){return dataObject(await request('GET','/customers/by-username/'+segment(username)))},
    async customer(id){return dataObject(await request('GET','/customers/'+segment(id)))},
    async createCustomer({server_id,package_id,username,password,connections=1}={}){
      if(![server_id,package_id,username,password].every(nonempty)||!Number.isSafeInteger(connections)||connections<1)throw Error('Invalid customer creation');
      return dataObject(await request('POST','/customers',{server_id,package_id,username,password,connections}));
    },
    async renewCustomer(id,{package_id,connections}={}){
      const body={};
      if(package_id!==undefined){if(!nonempty(package_id))throw Error('Invalid package');body.package_id=package_id}
      if(connections!==undefined){if(!Number.isSafeInteger(connections)||connections<1)throw Error('Invalid connections');body.connections=connections}
      return dataObject(await request('POST','/customers/'+segment(id)+'/renew',body));
    },
  };
}
module.exports={createSigmaClient,SigmaError,BASE};
