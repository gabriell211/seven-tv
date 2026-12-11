'use strict';
const fs=require('node:fs/promises'),{constants}=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn}=require('node:child_process'),{randomUUID}=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const {setTimeout:wait}=require('node:timers/promises');
const {validatePlaylist}=require('../live/hls.cjs');
const {parseRange}=require('../playback/media.cjs');
const {ProviderError}=require('./network.cjs');
const HEADERS={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
function ffmpegArgs(item,dir){
 const live=item.kind==='live';
 const args=['-hide_banner','-loglevel','error','-nostdin','-protocol_whitelist','pipe'];
 // Live follows the source clock; VOD reads ahead for a seekable event playlist.
 if(live)args.push('-re','-f','mpegts');else args.push('-readrate','2');
 args.push('-i','pipe:0','-map','0:v:0','-map','0:a:0?','-c:v','copy','-c:a','aac','-b:a','128k','-f','hls','-hls_time','4');
 if(live)args.push('-hls_list_size','8','-hls_flags','delete_segments+temp_file');
 else args.push('-hls_playlist_type','event','-hls_flags','temp_file');
 args.push('-hls_segment_filename',path.join(dir,'seg-%d.ts'),path.join(dir,'index.m3u8'));
 return args;
}
function createProviderHls({network,maxJobs=4,spawnImpl=spawn,clock=Date.now}={}){
 const jobs=new Map();let closing=false;
 async function stop(job){
  if(!job||job.stopping)return;
  job.stopping=true;jobs.delete(job.id);job.controller.abort();job.response?.destroy();job.child?.stdin?.destroy();
  if(job.child&&job.child.exitCode===null){job.child.kill('SIGTERM');const timer=setTimeout(()=>job.child.kill('SIGKILL'),4000);timer.unref();job.child.once('exit',()=>clearTimeout(timer))}
  await job.pipe?.catch(()=>{});
  if(job.dir&&path.dirname(job.dir)===os.tmpdir()&&path.basename(job.dir).startsWith('seven-tv-hls-'))await fs.rm(job.dir,{recursive:true,force:true});
 }
 const gc=setInterval(()=>{for(const job of jobs.values())if(clock()-job.touched>60000)stop(job).catch(()=>{})},5000);gc.unref();
 return {
  async start(account,item){
   if(closing)throw new ProviderError('busy');
   const current=[...jobs.values()].find(j=>j.accountId===account.id);
   if(current?.itemId===item.id&&!current.failed){current.touched=clock();await current.ready;return current.id}
   if(current)await stop(current);
   if(jobs.size>=maxJobs)throw new ProviderError('busy');
   const job={id:randomUUID(),accountId:account.id,sessionId:account.sessionId,itemId:item.id,touched:clock(),controller:new AbortController()};jobs.set(job.id,job);
   job.ready=(async()=>{
    try{
     job.dir=await fs.mkdtemp(path.join(os.tmpdir(),'seven-tv-hls-'));await fs.chmod(job.dir,0o700);
     job.response=await network.open(item.url,{kind:'media',signal:job.controller.signal});
     if(job.response.statusCode!==200)throw new ProviderError();
     const args=ffmpegArgs(item,job.dir);
     // Upstream URLs and credentials never enter the child process arguments.
     job.child=spawnImpl('ffmpeg',args,{stdio:['pipe','ignore','ignore'],windowsHide:true});
     job.child.on('error',()=>{job.failed=true;job.response.destroy()});
     job.child.on('exit',code=>{if(code!==0)job.failed=true;job.response.destroy()});
     job.pipe=pipeline(job.response,job.child.stdin).catch(()=>{});
     const deadline=clock()+30000;
     while(clock()<deadline&&!job.failed&&!job.stopping){
      try{validatePlaylist(await fs.readFile(path.join(job.dir,'index.m3u8'),'utf8'));return}catch{}
      await wait(200);
     }
     throw new ProviderError('stream');
    }catch(error){job.failed=true;await stop(job);throw error instanceof ProviderError?error:new ProviderError('stream')}
   })();
   await job.ready;return job.id;
  },
  async serve(req,res,account,id,name){
   const job=jobs.get(id);
   if(!job||job.accountId!==account.id||job.failed||!(name==='index.m3u8'||/^seg-\d{1,15}\.ts$/.test(name)))return false;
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
  async stop(account,id){const job=jobs.get(id);if(job&&job.accountId===account.id&&job.sessionId===account.sessionId)await stop(job)},
  async logout(account){await Promise.all([...jobs.values()].filter(j=>j.accountId===account.id&&j.sessionId===account.sessionId).map(stop))},
  async prepareDirect(account){await Promise.all([...jobs.values()].filter(j=>j.accountId===account.id).map(stop))},
  async close(){closing=true;clearInterval(gc);await Promise.all([...jobs.values()].map(stop))}
 };
}
module.exports={createProviderHls,HEADERS,ffmpegArgs};
