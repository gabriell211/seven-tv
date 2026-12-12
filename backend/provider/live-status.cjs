'use strict';
const {validatePlaylist}=require('../live/hls.cjs');
// Observes the local remux, not a claim that the original broadcast is happening in real time.
function observeManifest(previous,text,now){
 const lines=validatePlaylist(text).split('\n'),last=lines.filter(x=>/^seg-\d+\.ts$/.test(x)).at(-1);
 const sequence=lines.find(x=>x.startsWith('#EXT-X-MEDIA-SEQUENCE:'))||'0';
 const target=Number(lines.find(x=>x.startsWith('#EXT-X-TARGETDURATION:')).split(':')[1]);
 const key=sequence+':'+last,advanced=!!previous&&previous.key!==key;
 const lastAdvance=advanced||!previous?now:previous.lastAdvance;
 const confirmed=advanced||!!previous?.confirmed;
 const staleAfter=Math.max(15000,Math.min(90000,target*3000));
 const state=lines.includes('#EXT-X-ENDLIST')?'ended':now-lastAdvance>=staleAfter?'interrupted':confirmed?'live':'checking';
 return {key,lastAdvance,confirmed,state};
}
module.exports={observeManifest};
