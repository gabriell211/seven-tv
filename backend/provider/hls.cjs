'use strict';
const fs=require('node:fs/promises'),{constants}=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process'),{randomUUID}=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const {setTimeout:wait}=require('node:timers/promises');
const {validatePlaylist}=require('../live/hls.cjs');
const {observeManifest}=require('./live-status.cjs');
const {parseRange}=require('../playback/media.cjs');
const {ProviderError}=require('./network.cjs');
const {openVodInput}=require('./vod-input.cjs');
const {openDigitalLive}=require('./digital-hls.cjs');
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
const MIN_FREE_BYTES=1024*1024*1024;
function ffmpegArgs(item,dir,input){
 const live=item.kind==='live';
 const convert=!live&&item.compatibility===true;
 if(input&&(!convert||item.extension!=='mp4'||!/^http:\/\/127\.0\.0\.1:\d{1,5}\/[a-f0-9-]{36}\.mp4$/.test(input)))throw new ProviderError('destination');
 const args=['-hide_banner','-loglevel','error','-nostdin','-protocol_whitelist',input?'http,tcp':'pipe'];
 // Live follows the source clock; VOD reads ahead for a seekable event playlist.
 if(live)args.push('-re','-f','mpegts');else args.push('-readrate','2');
 if(!live&&item.transport)args.push('-f','mpegts');
 if(input)args.push('-f','mov','-enable_drefs','0','-use_absolute_path','0','-rw_timeout','20000000');
 if(convert)args.push('-threads','2','-filter_threads','1');
 args.push('-i',input||'pipe:0','-map','0:v:0','-map','0:a:0?');
 if(convert){
  args.push('-c:v','libx264','-preset','veryfast','-threads','2','-pix_fmt','yuv420p','-profile:v','main',
   '-vf',"scale=w='min(iw,1280)':h='min(ih,720)':force_original_aspect_ratio=decrease:force_divisible_by=2",
   '-fpsmax','30','-crf','22','-maxrate','3500k','-bufsize','7000k','-force_key_frames','expr:gte(t,n_forced*4)','-ac','2','-ar','48000');
 }else args.push('-c:v','copy');
 args.push('-c:a','aac','-b:a','128k','-f','hls','-hls_time','4');
 if(live)args.push('-hls_list_size','8','-hls_flags','delete_segments+temp_file');
 else args.push('-hls_playlist_type','event','-hls_flags','temp_file');
 args.push('-hls_segment_filename',path.join(dir,'seg-%d.ts'),path.join(dir,'index.m3u8'));
 return args;
}
function createProviderHls({network,liveAlternate,maxJobs=4,directory=os.tmpdir(),maxVodBytes=6*1024**3,freeSpace=async dir=>{const stat=await fs.statfs(dir);return stat.bavail*stat.bsize},spawnImpl=spawn,clock=Date.now}={}){
 if(!path.isAbsolute(directory)||!Number.isSafeInteger(maxVodBytes)||maxVodBytes<1024**3||maxVodBytes>16*1024**3)throw Error('Invalid provider HLS storage');
 const root=path.resolve(directory);
 const jobs=new Map(),pendingAccounts=new Set();let closing=false,pendingReservations=0,pendingJobs=0,converting=false,storageReady;
 function owns(job,account){
  return !!job && job.accountId===account.id && job.sessionId===account.sessionId;
 }
 async function openMedia(account,item,signal){
  const options={kind:'media',signal,live:item.kind==='live'&&item.extension==='ts'};
  try{return await network.open(item.url,options)}
  catch(error){
   // A missing rendition can be replaced once. Never retry an authorization failure.
   if(!liveAlternate||signal.aborted||item.kind!=='live'||!(error instanceof ProviderError)||
      (error.status!==404&&error.code!=='destination'))throw error;
   const alternate=await liveAlternate(account,item);
   if(!alternate||signal.aborted)throw error;
   return network.open(alternate,options);
  }
 }
 // An active HLS slot belongs to its session, even on a shared account.
 function currentJob(account){
  const job=[...jobs.values()].find(entry=>entry.accountId===account.id);
  if(pendingAccounts.has(account.id)||(job&&!owns(job,account)))throw new ProviderError('busy');
  return job;
 }
 async function ensureStorage(){
  if(!storageReady)storageReady=(async()=>{
   await fs.mkdir(root,{recursive:true,mode:0o700});
   for(const entry of await fs.readdir(root,{withFileTypes:true})){
    if(!entry.isDirectory()||!entry.name.startsWith('seven-tv-hls-'))continue;
    const dir=path.join(root,entry.name),stat=await fs.stat(dir);
    if(Date.now()-stat.mtimeMs>24*60*60*1000)await fs.rm(dir,{recursive:true,force:true});
   }
  })();
  await storageReady;
 }
 async function freeBytes(){return freeSpace(root)}
 async function usage(job){let bytes=0;for(const entry of await fs.readdir(job.dir,{withFileTypes:true})){
  if(entry.isFile())bytes+=(await fs.stat(path.join(job.dir,entry.name))).size;
 }return bytes}
 async function checkBudget(job){
  if(job.stopping||!job.dir)return;
  if(await usage(job)>maxVodBytes||await freeBytes()<MIN_FREE_BYTES)await stop(job);
 }
 async function stop(job){
  if(!job||job.stopping)return;
  job.stopping=true;jobs.delete(job.id);job.controller.abort();job.response?.destroy();job.child?.stdin?.destroy();
  // FFmpeg can write a final segment after stdin closes. Wait before removing its directory.
  const child=job.child;
  const exited=child&&child.exitCode===null&&!child.signalCode&&!job.exited?new Promise(resolve=>{
   const timer=setTimeout(()=>{child.kill('SIGKILL');resolve()},4000);
   timer.unref();
   child.once('exit',()=>{clearTimeout(timer);resolve()});
   child.kill('SIGTERM');
  }):null;
  await Promise.all([exited,job.pipe?.catch(()=>{})]);
  if(job.dir&&path.dirname(job.dir)===root&&path.basename(job.dir).startsWith('seven-tv-hls-'))await fs.rm(job.dir,{recursive:true,force:true,maxRetries:3});
 }
 const gc=setInterval(()=>{for(const job of jobs.values()){
  if(clock()-job.touched>60000)stop(job).catch(()=>{});
  else if(job.kind!=='live'&&clock()-(job.budgetChecked||0)>15000){job.budgetChecked=clock();checkBudget(job).catch(()=>stop(job).catch(()=>{}))}
 }},5000);gc.unref();
 return {
  async start(account,item,transport){
   if(closing)throw new ProviderError('busy');
   const current=currentJob(account),convert=item.kind!=='live'&&item.compatibility===true;
   // A finished VOD remains seekable. A live retry needs a fresh upstream instead.
   const staleLive=current?.kind==='live'&&(current.exited||['ended','interrupted'].includes(current.observation?.state));
   if(current?.itemId===item.id&&current.convert===convert&&!current.failed&&!staleLive){transport?.destroy();current.touched=clock();await current.ready;return current.id}
   if(current)await stop(current);
   if(jobs.size+pendingJobs>=maxJobs||pendingAccounts.has(account.id))throw new ProviderError('busy');
   if(convert&&(converting||[...jobs.values()].some(job=>job.convert)))throw new ProviderError('busy');
   if(convert)converting=true;
   pendingJobs++;pendingAccounts.add(account.id);
   const vod=item.kind!=='live';
   const reserved=[...jobs.values()].filter(j=>j.kind!=='live'&&!j.stopping).length*maxVodBytes+pendingReservations;
   if(vod)pendingReservations+=maxVodBytes;
   let job;
   try{
    await ensureStorage();
    if(closing)throw new ProviderError('busy');
    if(vod&&await freeBytes()-reserved<maxVodBytes+MIN_FREE_BYTES)throw new ProviderError('busy');
    if(closing)throw new ProviderError('busy');
    job={id:randomUUID(),convert,accountId:account.id,sessionId:account.sessionId,itemId:item.id,kind:item.kind,touched:clock(),controller:new AbortController()};jobs.set(job.id,job);
   }finally{if(convert)converting=false;if(vod)pendingReservations-=maxVodBytes;pendingJobs--;pendingAccounts.delete(account.id)}
   job.ready=(async()=>{
    try{
     job.dir=await fs.mkdtemp(path.join(root,'seven-tv-hls-'));
     if(job.stopping){await fs.rm(job.dir,{recursive:true,force:true});throw new ProviderError('stream')}
     await fs.chmod(job.dir,0o700);
     if(transport){
      job.response=transport;
     }else if(convert&&item.extension==='mp4'){
      job.input=await openVodInput(network,item.url,job.controller.signal);
     }else if(item.kind==='live'&&item.extension==='m3u8'&&network.sourceTypeForMedia?.(item.url)==='ssiptv'){
      job.response=await openDigitalLive({network,url:item.url,signal:job.controller.signal});
     }else{
      job.response=await openMedia(account,item,job.controller.signal);
      if(job.response.statusCode!==200)throw new ProviderError();
     }
     if(job.stopping){job.response?.destroy();job.input?.close();throw new ProviderError('stream')}
     const args=ffmpegArgs(item,job.dir,job.input?.url);
     // The source and its credentials stay in the provider client.
     job.child=spawnImpl('ffmpeg',args,{stdio:[job.input?'ignore':'pipe','ignore','ignore'],windowsHide:true});
     function finished(code){job.exited=true;if(code!==0)job.failed=true;job.response?.destroy();job.input?.close()}
     job.child.on('error',()=>finished(-1));
     job.child.on('exit',finished);
     if(job.response)job.pipe=pipeline(job.response,job.child.stdin).catch(()=>{});
     const deadline=clock()+30000;
     while(clock()<deadline&&!job.failed&&!job.stopping){
      try{const manifest=validatePlaylist(await fs.readFile(path.join(job.dir,'index.m3u8'),'utf8'));if(job.kind==='live')job.observation=observeManifest(null,manifest,clock());return}catch{}
      await wait(200);
     }
     throw job.input?.failure()||new ProviderError('stream');
    }catch(error){job.failed=true;await stop(job);throw error instanceof ProviderError?error:new ProviderError('stream')}
   })();
   await job.ready;return job.id;
  },
  async status(account,id){
   const job=jobs.get(id);
   if(!owns(job,account)||job.kind!=='live')return null;
   if(job.failed||job.stopping)return {state:'interrupted'};
   let file;
   try{
    file=await fs.open(path.join(job.dir,'index.m3u8'),constants.O_RDONLY|constants.O_NOFOLLOW);
    const stat=await file.stat();if(!stat.isFile()||stat.size>262144)throw Error('manifest');
    const manifest=await file.readFile('utf8');
    job.observation=observeManifest(job.observation,manifest,clock());
    return {state:job.observation.state};
   }catch{return {state:'interrupted'}}finally{await file?.close().catch(()=>{})}
  },
  async serve(req,res,account,id,name){
   const job=jobs.get(id);
   if(!owns(job,account)||job.failed||!(name==='index.m3u8'||/^seg-\d{1,15}\.ts$/.test(name)))return false;
   job.touched=clock();let file;
   try{
    file=await fs.open(path.join(job.dir,name),constants.O_RDONLY|constants.O_NOFOLLOW);
    const stat=await file.stat();if(!stat.isFile()||stat.size>32*1024*1024)throw Error();
    if(name==='index.m3u8'){
     if(stat.size>262144)throw Error();const body=Buffer.from(validatePlaylist(await file.readFile('utf8')));
     res.writeHead(200,{...HEADERS,'Content-Type':'application/vnd.apple.mpegurl','Content-Length':body.length});res.end(req.method==='HEAD'?undefined:body);return true;
    }
    const range=parseRange(req.headers.range,stat.size);if(range===false){res.writeHead(416,{...HEADERS,'Content-Range':'bytes */'+stat.size});res.end();return true}
    const start=range?.start||0,end=range?.end??stat.size-1;
    res.writeHead(range?206:200,{...HEADERS,'Content-Type':'video/mp2t','Content-Length':end-start+1,'Accept-Ranges':'bytes',...(range?{'Content-Range':`bytes ${start}-${end}/${stat.size}`}:{})});
    if(req.method==='HEAD')res.end();else await pipeline(file.createReadStream({start,end,autoClose:false}),res);
    return true;
   }catch{if(res.headersSent){res.destroy();return true}return false}finally{await file?.close().catch(()=>{})}
  },
  async stop(account,id){const job=jobs.get(id);if(owns(job,account))await stop(job)},
  async logout(account){await Promise.all([...jobs.values()].filter(j=>owns(j,account)).map(stop))},
  async prepareDirect(account){await stop(currentJob(account))},
  async close(){closing=true;clearInterval(gc);await Promise.all([...jobs.values()].map(stop))}
 };
}
module.exports={createProviderHls,HEADERS,ffmpegArgs};
