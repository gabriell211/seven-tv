'use strict';
const {TextDecoder}=require('node:util');
function title(value){
 if(typeof value!=='string'||value.length>2048)return '';
 let result=value;
 if(/^[A-Za-z0-9+/]+={0,2}$/.test(value)&&value.length%4===0){
  try{const b=Buffer.from(value,'base64');if(b.toString('base64')===value){const decoded=new TextDecoder('utf-8',{fatal:true}).decode(b);if(decoded.trim()&&!/[\x00-\x1f\x7f]/.test(decoded))result=decoded}}catch{}
 }
 return result.replace(/[\x00-\x1f\x7f]/g,' ').replace(/<[^>]*>/g,' ').trim().slice(0,300);
}
function parseGuide(payload,now=Date.now()){
 const rows=Array.isArray(payload?.epg_listings)?payload.epg_listings:[];
 const programs=rows.slice(0,100).map(row=>{
  if(!row||typeof row!=='object')return null;
  const start=Number(row.start_timestamp)*1000,end=Number(row.stop_timestamp)*1000,name=title(row.title);
  return name&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>0&&end>start&&end<=8640000000000000&&end-start<=86400000?{title:name,start,end}:null;
 }).filter(Boolean).sort((a,b)=>a.start-b.start);
 const current=programs.find(p=>p.start<=now&&p.end>now)||null;
 const upcoming=[];
 let after=current?.end??now;
 for(const program of programs){
  if(program.start<after)continue;
  upcoming.push(program);
  after=program.end;
  if(upcoming.length===8)break;
 }
 // Keep the single next entry for Roku and clients with an older guide.
 const next=upcoming[0]??null;
 return {available:!!(current||next),current,next,upcoming};
}
module.exports={parseGuide};
