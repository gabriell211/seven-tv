'use strict';
const {isIP}=require('node:net');

function normalizeOrigin(value){
  if(typeof value!=='string'||!value.trim()||value.length>255||/[\s\\]/.test(value))throw Error('Invalid Sigma server DNS');
  let url;
  try{url=new URL(value)}catch{throw Error('Invalid Sigma server DNS')}
  const hostname=url.hostname.toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/'||
    isIP(hostname.replace(/^\[|\]$/g,''))||!hostname.includes('.')||hostname.endsWith('.')||
    /\.(localhost|local|internal|test|invalid|example|onion)$/.test(hostname))throw Error('Invalid Sigma server DNS');
  return url.origin;
}

// Explicit operator-approved origins are keyed by the exact provider server ID.
// Never use inherited_dns automatically: it may point to the general DNS.
function readApprovedOrigins(raw){
  if(raw===undefined||raw==='')return new Map();
  let value;
  try{value=JSON.parse(raw)}catch{throw Error('Invalid SIGMA_SERVER_DNS_JSON')}
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid SIGMA_SERVER_DNS_JSON');
  return new Map(Object.entries(value).map(([id,origin])=>{
    if(!id||id.trim()!==id||id.length>255)throw Error('Invalid Sigma server ID');
    return [id,normalizeOrigin(origin)];
  }));
}

function createServerDnsResolver({client,approvedOrigins=readApprovedOrigins(process.env.SIGMA_SERVER_DNS_JSON)}){
  return {
    async resolve(serverId){
      if(typeof serverId!=='string'||!serverId||serverId.trim()!==serverId)throw Error('Invalid Sigma server ID');
      const response=await client.ownDns();
      if(!Array.isArray(response?.data))throw Error('Invalid Sigma DNS collection');
      const rows=response.data.filter(row=>row?.server_id===serverId);
      if(rows.length!==1)throw Error('Sigma server DNS missing or ambiguous');
      const approved=approvedOrigins.get(serverId);
      const candidate=approved??rows[0].dns;
      if(candidate===null||candidate===undefined)throw Error('Specific Sigma DNS not configured');
      const origin=normalizeOrigin(candidate);
      let inheritedOrigin;
      try{inheritedOrigin=normalizeOrigin(rows[0].inherited_dns)}catch{/* Invalid inherited values are never selected. */}
      if(origin===inheritedOrigin)throw Error('Specific Sigma DNS matches inherited DNS');
      return origin;
    }
  };
}
module.exports={createServerDnsResolver,readApprovedOrigins};
