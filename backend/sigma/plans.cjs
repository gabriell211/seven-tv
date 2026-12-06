'use strict';
const PLAN_CODES=['monthly','semiannual','annual'];
function required(v){return typeof v==='string'&&v.trim()!==''}
function mapPlans(env=process.env){
  const result={};
  for(const code of PLAN_CODES){
    const prefix='SIGMA_'+code.toUpperCase();
    const serverId=env[prefix+'_SERVER_ID'],packageId=env[prefix+'_PACKAGE_ID'];
    const duration=Number(env[prefix+'_DURATION']),durationIn=env[prefix+'_DURATION_IN'];
    if(!required(serverId)||!required(packageId)||!Number.isSafeInteger(duration)||duration<1||!required(durationIn))throw Error('Incomplete Sigma mapping for '+code);
    result[code]={serverId,packageId,duration,durationIn};
  }
  if(new Set(Object.values(result).map(p=>p.packageId)).size!==3)throw Error('Plan packages must be distinct');
  return result;
}
async function allPages(load){
  const items=[];
  for(let page=1;page<=100;page++){
    const r=await load(page,100);
    if(r.meta.current_page!==page||r.meta.last_page<1||r.meta.last_page<page)throw Error('Invalid Sigma pagination');
    items.push(...r.data);
    if(page===r.meta.last_page)return items;
  }
  throw Error('Sigma pagination limit exceeded');
}
async function verifyMappings(client,plans){
  const packages=await allPages(client.packages),servers=await allPages(client.servers);
  for(const code of PLAN_CODES){
    const map=plans[code];
    if(!map)throw Error('Missing plan mapping');
    const p=packages.find(v=>v.id===map.packageId),s=servers.find(v=>v.id===map.serverId);
    if(!p||!s||p.server_id!==s.id||p.status!=='ACTIVE'||s.status!=='ACTIVE'||p.is_trial!=='NO'||p.is_adult!==false||p.duration!==map.duration||p.duration_in!==map.durationIn||!Number.isSafeInteger(p.connections)||p.connections<1)throw Error('Sigma package incompatible with '+code);
  }
  return true;
}
module.exports={mapPlans,verifyMappings,allPages};
