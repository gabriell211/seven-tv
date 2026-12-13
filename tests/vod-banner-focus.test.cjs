'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const tv=fs.readFileSync(require.resolve('../apps/web/tv-library.js'),'utf8');
const home=fs.readFileSync(require.resolve('../apps/web/home.js'),'utf8').replace(/\s/g,'');
const binder=tv.slice(tv.indexOf('function bindCatalogCard('),tv.indexOf('function loadCatalog('));
function fixture(){
 let catalog=true,restoring=false;const calls=[],actions=[],nodes={'player-panel':{hidden:true}};
 const ctx=vm.createContext({nodes,previewCollapsed:false,captionFor:require('../apps/web/tv-library.js').captionFor,isVodCatalog:()=>catalog,window:{SevenTVUI:{showDetails:(item,opts,button,focusPrimary)=>{calls.push([item.id,opts.inline,button,focusPrimary]);actions.push(opts.open)},isRestoringDetailsFocus:()=>restoring}},play:item=>calls.push(['play',item.id])});
 vm.runInContext(binder,ctx);
 function card(id,kind){const events={},button={addEventListener:(name,fn)=>events[name]=fn};ctx.bindCatalogCard(button,{id,kind});return {button,focus:()=>events.focus?.(),click:()=>button.onclick()}}
 return {card,calls,actions,nodes,setCatalog:v=>catalog=v,setRestoring:v=>restoring=v};
}
test('moving focus across movie and series cards updates the corresponding inline preview without playback',()=>{
 const f=fixture(),a=f.card('a','movies'),b=f.card('b','series');a.focus();b.focus();assert.deepEqual(f.calls,[['a',true,a.button,false],['b',true,b.button,false]]);
});
test('live channels do not change on focus, and still play on click',()=>{
 const f=fixture(),a=f.card('channel','live');a.focus();assert.equal(f.calls.length,0);a.click();assert.deepEqual(f.calls,[['play','channel']]);
});
test('restored focus and active playback do not reopen previews; other catalogs preserve click behavior',()=>{
 const f=fixture(),a=f.card('film','movies');f.setRestoring(true);a.focus();f.setRestoring(false);f.nodes['player-panel'].hidden=false;a.focus();assert.equal(f.calls.length,0);
 f.setCatalog(false);const b=f.card('saved','movies');b.focus();assert.equal(f.calls.length,0);b.click();assert.deepEqual(f.calls,[['saved',false,b.button,true]]);
});
test('preview replacement cancels old requests without restoring focus and ignores same visible card',()=>{
 assert.match(home,/if\(inline&&previous&&activeInlineSource===previous&&!dialog.hidden\)\{if\(focusPrimary&&activePrimary\)activePrimary.focus\(\);return;\}/);
 assert.match(home,/dismissDetails\(false\);activeInlineSource=inline\?previous:null/);
 assert.match(home,/cancelled=true;activeInlineSource=null;activePrimary=null;controller.abort\(\);if\(episodeController\)episodeController.abort\(\)/);
 assert.match(home,/restoringDetailsFocus=true;try\{previous.focus\(\);?\}finally\{restoringDetailsFocus=false;?\}/);
});

test('OK moves focus to primary action without starting playback',()=>{
 const f=fixture(),a=f.card('series','series');a.focus();a.click();assert.deepEqual(f.calls,[['series',true,a.button,false],['series',true,a.button,true]]);
});

test('movie OK focuses Assistir agora and only the primary action opens the correct film',()=>{
 const f=fixture(),a=f.card('movie-a','movies'),b=f.card('movie-b','movies');
 a.focus();b.focus();b.click();
 assert.deepEqual(f.calls,[['movie-a',true,a.button,false],['movie-b',true,b.button,false],['movie-b',true,b.button,true]]);
 f.actions.at(-1)();
 assert.deepEqual(f.calls.at(-1),['play','movie-b']);
 assert.match(home,/grouped\?'Verepisódios':'Assistiragora'/);
 assert.match(home,/hide\(false\);callbacks.open\(item,previous\)/);
});

test('catalog captions only remove a trailing year and decorative category markers', () => {
  const { captionFor } = require('../apps/web/tv-library.js');
  assert.deepEqual(captionFor({ title: '1917 (2019)', category: 'Filmes | ✨ Guerra' }),
    { title: '1917', year: '2019', category: 'Guerra' });
  assert.deepEqual(captionFor({title: 'Aventura (Parte II)', category: 'Filmes | [18+] Adultos' }),
    { title: 'Aventura (Parte II)', year: '', category: '[18+] Adultos' });
  assert.deepEqual(captionFor({title:null,category:null}), {title:'',year:'',category:''});
});
