'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {observeManifest}=require('../backend/provider/live-status.cjs');
const {parseGuide}=require('../backend/provider/epg.cjs');
function manifest(seq,end=false){return '#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXT-X-MEDIA-SEQUENCE:'+seq+'\n#EXTINF:4.0,\nseg-'+seq+'.ts\n'+(end?'#EXT-X-ENDLIST\n':'')}
test('initial manifest is not live until segments advance, stale streams interrupt, ended streams are not live',()=>{
 let s=observeManifest(null,manifest(1),0);assert.equal(s.state,'checking');
 s=observeManifest(s,manifest(1),5000);assert.equal(s.state,'checking');
 s=observeManifest(s,manifest(2),10000);assert.equal(s.state,'live');
 s=observeManifest(s,manifest(2),25000);assert.equal(s.state,'interrupted');
 s=observeManifest(s,manifest(3),30000);assert.equal(s.state,'live');
 s=observeManifest(s,manifest(4,true),35000);assert.equal(s.state,'ended');
 assert.throws(()=>observeManifest(null,'invalid',0));
});
test('guide decodes provider titles, chooses current and next, rejects malformed timestamps and does not invent programs',()=>{
 const now=1700000000000, row=(title,start,end)=>({title,start_timestamp:String(start/1000),stop_timestamp:String(end/1000)});
 const current=Buffer.from('Notícias do dia').toString('base64');
 const result=parseGuide({epg_listings:[row('Próximo programa',now+1000,now+2000),row(current,now-1000,now+1000),row('Expired',now-2000,now-1000),row('Bad',now+5000,now+4000)]},now);
 assert.equal(result.current.title,'Notícias do dia');assert.equal(result.next.title,'Próximo programa');assert.equal(result.available,true);
 assert.deepEqual(parseGuide({},now),{available:false,current:null,next:null,upcoming:[]});
 assert.equal(parseGuide({epg_listings:[row('Expired',now-10000,now-1000)]},now).available,false);
});

test('stream status and EPG require an authenticated account and selected live item',async t=>{
 const http=require('node:http'),{createProviderHandler}=require('../backend/provider/handler.cjs');
 const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',account={id:'owner',sessionId:'session'};
 const handler=createProviderHandler({origin:'https://tv.example.test',service:{},store:{find:async h=>h==='owner'?account:h==='other'?{id:'other',sessionId:'other'}:null,item:async(a,key)=>a===account&&key===id?{id,kind:'live'}:null},network:{},hls:{status:async(a,key)=>a===account&&key===id?{state:'live'}:null},metadata:{guide:async(a,item)=>{assert.equal(a,account);assert.equal(item.id,id);return {available:false,current:null,next:null}}}});
 const server=http.createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const request=(route,cookie)=>fetch('http://127.0.0.1:'+server.address().port+'/api/provider/'+route,{headers:cookie?{Cookie:cookie}:{}});
 for(const route of ['streams/'+id+'/status','items/'+id+'/epg']){
  assert.equal((await request(route)).status,401);
  assert.equal((await request(route,'other')).status,404);
  assert.equal((await request(route,'owner')).status,200);
 }
});

test('only a confirmed active channel displays the live indicator',()=>{
 const vm=require('node:vm'),fs=require('node:fs');
 const source=fs.readFileSync(require.resolve('../apps/web/tv.js'),'utf8');
 const start=source.indexOf('function renderLiveState('),end=source.indexOf('function resetLiveMonitoring(',start);
 const badge=()=>({hidden:true,textContent:'',setAttribute(){}});
 const a=badge(),b=badge(),label=badge(),edge=badge();
 const buttons=[['selected',a],['other',b]].map(([id,entry])=>({getAttribute:()=>id,querySelector:()=>entry}));
 const context=vm.createContext({liveActive:()=>true,playingItem:{id:'selected'},nodes:{'player-label':label,'live-edge':edge,results:{querySelectorAll:()=>buttons}}});
 vm.runInContext(source.slice(start,end),context);
 for(const state of ['checking','live','interrupted','ended','unavailable','unknown','live']){
  context.renderLiveState(state);const confirmed=state==='live';
  assert.equal(a.hidden,!confirmed);assert.equal(a.textContent,confirmed?'● AO VIVO':'');
  assert.equal(label.hidden,!confirmed);assert.equal(edge.hidden,!confirmed);
  assert.equal(b.hidden,true);assert.equal(b.textContent,'');
 }
});

test('guide preserves the next entry and keeps a bounded, ordered schedule across midnight', () => {
  const now = Date.parse('2026-12-13T23:40:00-03:00');
  const row = (title, from, to) => ({
    title, start_timestamp: now / 1000 + from * 60, stop_timestamp: now / 1000 + to * 60,
  });
  const data = { epg_listings: [
    row('Depois', 50, 100), row('Agora', -10, 20), row('Duplicado', -10, 20),
    row('Sobreposto', 10, 30), row('À meia-noite', 20, 45), row('Duplicado', 20, 45),
    row('Overlap', 40, 60), row('Sem duração', 60, 60), row('', 45, 50), null,
  ] };
  const result = parseGuide(data, now);
  assert.equal(result.current.title, 'Agora');
  assert.equal(result.next, result.upcoming[0]);
  assert.deepEqual(result.upcoming.map(p => p.title), ['À meia-noite', 'Depois']);
  const gap = parseGuide({epg_listings: [row('À meia-noite', 20, 45), row('Depois', 50, 100)]}, now + 46 * 60000);
  assert.equal(gap.current, null);
  assert.equal(gap.next.title, 'Depois');
  const future = parseGuide({epg_listings:[row('Depois', 10, 20)]}, now);
  assert.equal(future.current, null);
  assert.equal(future.next.title, 'Depois');
  const many = Array.from({length:20}, (_, i) => row('Programa ' + i, i + 1, i + 2));
  assert.equal(parseGuide({epg_listings:many}, now).upcoming.length, 8);
});
