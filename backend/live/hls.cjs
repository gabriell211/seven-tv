'use strict';
const fs=require('node:fs/promises'),{constants}=require('node:fs'),path=require('node:path');
const {UUID}=require('../playback/store.cjs');
const {pipeline}=require('node:stream/promises');
const {parseRange}=require('../playback/media.cjs');
const segment=/^seg-[0-9]{1,15}\.ts$/;
// Deliberately small supported HLS subset: one MPEG-TS media playlist, local segments only.
const tag=/^#(?:EXTM3U|EXT-X-VERSION:[1-9][0-9]*|EXT-X-TARGETDURATION:[1-9][0-9]*|EXT-X-MEDIA-SEQUENCE:[0-9]+|EXT-X-PLAYLIST-TYPE:EVENT|EXT-X-DISCONTINUITY-SEQUENCE:[0-9]+|EXT-X-DISCONTINUITY|EXT-X-INDEPENDENT-SEGMENTS|EXT-X-ENDLIST|EXTINF:[0-9]+(?:\.[0-9]+)?,[^\r\n]*)$/;
function validatePlaylist(text){
 if(typeof text!=='string'||Buffer.byteLength(text)>262144||text.includes('\0'))throw Error('Invalid HLS manifest');
 const lines=text.split(/\r?\n/);
 if(lines[0]!=='#EXTM3U'||!lines.some(l=>/^#EXT-X-TARGETDURATION:/.test(l)))throw Error('Invalid HLS manifest');
 let count=0,pending=false;
 for(const line of lines.slice(1)){
  if(line==='')continue;
  if(line.startsWith('#')){
   if(!tag.test(line)||line==='#EXTM3U')throw Error('Unsupported HLS tag');
   if(line.startsWith('#EXTINF:')){if(pending)throw Error('Missing segment');pending=true}
  }else{
   if(!segment.test(line)||!pending)throw Error('Invalid segment reference');pending=false;count++;
  }
 }
 if(pending||count===0||count>10000)throw Error('Invalid segment list');
 return lines.join('\n');
}
async function createHlsServer(root){
 if(!path.isAbsolute(root))throw Error('Absolute HLS root required');
 const dir=await fs.realpath(root);if(dir==='/'||!(await fs.stat(dir)).isDirectory())throw Error('Dedicated HLS root required');
 return async function stream(req,res,id,name){
  if(!UUID.test(id)||!(name==='index.m3u8'||segment.test(name))){res.writeHead(404);return res.end()}
  let file;
  try{
   file=await fs.open(path.join(dir,id+'-'+name),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   const stat=await file.stat();if(!stat.isFile()||!stat.size||stat.size>64*1024*1024){res.writeHead(404);return res.end()}
   const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'};
   if(name==='index.m3u8'){
    if(stat.size>262144)throw Error('Manifest too large');
    const buffer=Buffer.alloc(stat.size),{bytesRead}=await file.read(buffer,0,stat.size,0);
    if(bytesRead!==stat.size)throw Error('Manifest changed');
    const body=Buffer.from(validatePlaylist(buffer.toString('utf8')));
    res.writeHead(200,{...headers,'Content-Type':'application/vnd.apple.mpegurl','Content-Length':body.length});
    return res.end(req.method==='HEAD'?undefined:body);
   }
   const range=parseRange(req.headers.range,stat.size);
   const h={...headers,'Content-Type':'video/mp2t','Accept-Ranges':'bytes'};
   if(range===false){res.writeHead(416,{...h,'Content-Range':'bytes */'+stat.size});return res.end()}
   const start=range?range.start:0,end=range?range.end:stat.size-1;
   res.writeHead(range?206:200,{...h,'Content-Length':end-start+1,...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+stat.size}:{})});
   if(req.method==='HEAD')return res.end();
   await pipeline(file.createReadStream({start,end,autoClose:false}),res);
  }catch(e){if(!res.headersSent){res.writeHead(['ENOENT','ELOOP','ENOTDIR'].includes(e.code)?404:503,{'Cache-Control':'no-store'});res.end()}else if(!res.destroyed)res.destroy()}
  finally{if(file)await file.close().catch(()=>{})}
 };
}
module.exports={createHlsServer,validatePlaylist};
