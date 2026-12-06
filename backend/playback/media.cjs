'use strict';
const fs=require('node:fs/promises');
const {constants}=require('node:fs');
const path=require('node:path');
const {pipeline}=require('node:stream/promises');
const {UUID}=require('./store.cjs');
function parseRange(value,size){
 if(value===undefined)return null;
 if(typeof value!=='string'||!Number.isSafeInteger(size)||size<1)return false;
 const match=/^bytes=(\d*)-(\d*)$/.exec(value);
 if(!match||(!match[1]&&!match[2]))return false;
 let start,end;
 if(!match[1]){
  const suffix=Number(match[2]);if(!Number.isSafeInteger(suffix)||suffix<1)return false;
  start=Math.max(0,size-suffix);end=size-1;
 }else{
  start=Number(match[1]);end=match[2]?Number(match[2]):size-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>=size||end<start)return false;
  end=Math.min(end,size-1);
 }
 return {start,end};
}
async function createMediaServer(root){
 if(!path.isAbsolute(root))throw Error('Absolute media directory required');
 const dir=await fs.realpath(root);
 if(dir==='/'||!(await fs.stat(dir)).isDirectory())throw Error('Dedicated media directory required');
 return async function stream(req,res,id){
  if(!UUID.test(id)){res.writeHead(404);return res.end()}
  let file;
  try{
   // Files are named solely by internal UUID. Reject symbolic links and nonregular files.
   file=await fs.open(path.join(dir,id+'.mp4'),constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
   const stat=await file.stat();
   if(!stat.isFile()||stat.size===0||!Number.isSafeInteger(stat.size)){res.writeHead(404);return res.end()}
   const range=parseRange(req.headers.range,stat.size);
   const headers={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Content-Disposition':'inline'};
   if(range===false){res.writeHead(416,{...headers,'Content-Range':'bytes */'+stat.size});return res.end()}
   const start=range?range.start:0,end=range?range.end:stat.size-1;
   res.writeHead(range?206:200,{...headers,'Content-Length':end-start+1,...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+stat.size}:{})});
   if(req.method==='HEAD')return res.end();
   await pipeline(file.createReadStream({start,end,autoClose:false}),res);
  }catch(e){if(!res.headersSent){res.writeHead(['ENOENT','ELOOP','ENOTDIR'].includes(e.code)?404:503,{'Cache-Control':'no-store'});res.end()}else if(!res.destroyed){res.destroy()}}
  finally{if(file)await file.close().catch(()=>{})}
 };
}
module.exports={createMediaServer,parseRange};
