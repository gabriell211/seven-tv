'use strict';
const fs=require('node:fs/promises');
const {createVault}=require('./vault.cjs');
const {createDeviceSessions}=require('./device-session.cjs');
const {createProviderNetwork}=require('./network.cjs');
const {createSources}=require('./sources.cjs');
const {createProviderStore}=require('./store.cjs');
const {createProviderService}=require('./service.cjs');
const {configuredSigmaPlaylist}=require('../sigma/playlist.cjs');
const {createProviderHls}=require('./hls.cjs');
const {createArtwork}=require('./artwork.cjs');
const {createMetadata}=require('./metadata.cjs');
const {createProviderHandler}=require('./handler.cjs');
function hostList(value){const list=JSON.parse(value||'[]');if(!Array.isArray(list)||list.length>50||list.some(v=>typeof v!=='string'||!/^\*?\.?[a-z0-9.-]+$/.test(v)||v.includes('..')))throw Error('Invalid provider hosts');return list}
async function createProviderRuntime(pool,{origin,env=process.env,logger=()=>{}}){
 if(!env.SEVEN_TV_PROVIDER_ORIGIN)return null;
 if(!env.SEVEN_TV_PROVIDER_KEY_FILE)throw Error('Provider key not configured');
 const raw=(await fs.readFile(env.SEVEN_TV_PROVIDER_KEY_FILE,'utf8')).trim();if(!/^[a-f0-9]{64}$/.test(raw))throw Error('Invalid provider key');
 const vault=createVault(Buffer.from(raw,'hex'));
 const common={artworkHosts:hostList(env.SEVEN_TV_PROVIDER_ARTWORK_HOSTS),allowedPorts:JSON.parse(env.SEVEN_TV_PROVIDER_PORTS||'[80,443]'),allowHttp:env.SEVEN_TV_PROVIDER_ALLOW_HTTP==='true',logger};
 const primary=createProviderNetwork({...common,sourceOrigin:env.SEVEN_TV_PROVIDER_ORIGIN,accountOrigin:env.SEVEN_TV_PROVIDER_ACCOUNT_ORIGIN,playlistHosts:hostList(env.SEVEN_TV_PROVIDER_PLAYLIST_HOSTS),mediaHosts:hostList(env.SEVEN_TV_PROVIDER_MEDIA_HOSTS),redirectHosts:hostList(env.SEVEN_TV_PROVIDER_REDIRECT_HOSTS),vodRelays:JSON.parse(env.SEVEN_TV_PROVIDER_VOD_RELAYS||'[]'),
  dynamicMediaOrigins:JSON.parse(env.SEVEN_TV_PROVIDER_DYNAMIC_MEDIA_ORIGINS||'[]'),
  liveDiscoveryOrigins:JSON.parse(env.SEVEN_TV_PROVIDER_LIVE_DISCOVERY_ORIGINS||'[]'),
  liveRelayOrigins:JSON.parse(env.SEVEN_TV_PROVIDER_LIVE_RELAY_ORIGINS||'[]')});
 const network=createSources(primary,JSON.parse(env.SEVEN_TV_PROVIDER_SOURCES||'[]'),common);
 const maxImports=Number(env.SEVEN_TV_PROVIDER_MAX_IMPORTS||2),maxJobs=Number(env.SEVEN_TV_PROVIDER_MAX_STREAMS||4);
 if(!Number.isInteger(maxImports)||maxImports<1||maxImports>4||!Number.isInteger(maxJobs)||maxJobs<1||maxJobs>16)throw Error('Invalid provider capacity');
 if(!env.SEVEN_TV_PROVIDER_HLS_DIR)throw Error('Provider HLS storage not configured');
 const maxVodBytes=Number(env.SEVEN_TV_PROVIDER_HLS_MAX_BYTES||6*1024**3);
 const sigma=configuredSigmaPlaylist({env,network:primary,pool,logger});
 const store=createProviderStore(pool,vault),service=createProviderService({network,store,vault,logger,maxImports,sigma,requireSource:env.SEVEN_TV_PROVIDER_REQUIRE_SOURCE==='true'});
 const hls=createProviderHls({network,liveAlternate:store.liveAlternate,maxJobs,directory:env.SEVEN_TV_PROVIDER_HLS_DIR,maxVodBytes}),artwork=createArtwork({network,directory:env.SEVEN_TV_PROVIDER_ARTWORK_DIR});
 await artwork.ready;
 const metadata=createMetadata({network,store});
 await pool.query("UPDATE seven_tv_provider_accounts SET state='error' WHERE state='loading'");
 return {choices:network.choices,handle:createProviderHandler({origin,service,store,devices:createDeviceSessions(vault,store),network,hls,artwork,metadata,logger}),async close(){await service.close();await hls.close();await artwork.close();await metadata.close()}};
}
module.exports={createProviderRuntime,hostList};
