'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../apps/web/tv.js'),'utf8');
const css=fs.readFileSync(require.resolve('../apps/web/tv.css'),'utf8');
const functions=source.slice(source.indexOf('function canHideLiveControls(){'),source.indexOf('function syncLiveControls(){'));
function fixture(){
 const classes=new Set(),timers=new Map();let next=0,active=true,fullscreen=false,focus=0;
 const button={},stage={classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},contains:el=>el===button};
 const document={activeElement:button};
 const nodes={'video-stage':stage,'live-toggle':{focus(){focus++;document.activeElement=button}},'live-settings-panel':{hidden:true},video:{paused:false,ended:false}};
 const ctx=vm.createContext({nodes,document,liveHideTimer:null,liveActive:()=>active,liveFullscreen:()=>fullscreen,clearTimeout:id=>timers.delete(id),setTimeout(fn,ms){assert.equal(ms,3500);timers.set(++next,fn);return next}});
 vm.runInContext(functions,ctx);
 const fire=()=>{const pending=[...timers.values()];timers.clear();pending.forEach(fn=>fn())};
 return {classes,timers,nodes,document,ctx,fire,fullscreen:()=>{fullscreen=true},focusCount:()=>focus,setInactive:()=>{active=false}};
}
test('live overlay hides after 3.5s even while a remote button retains focus',()=>{
 const f=fixture();f.ctx.showLiveControls();assert.equal(f.timers.size,1);f.fire();assert.equal(f.classes.has('live-controls-idle'),true);
 assert.match(css,/\.live-stage\.live-controls-idle \.live-controls\{opacity:0;pointer-events:none\}/);
 assert.doesNotMatch(css,/live-controls-idle:not\(:focus-within\)/);
});
test('paused, ended, open settings and stopped player do not hide controls',()=>{
 for(const type of ['paused','ended','settings','stopped']){
  const f=fixture();f.ctx.showLiveControls();if(type==='settings')f.nodes['live-settings-panel'].hidden=false;else if(type==='stopped')f.setInactive();else f.nodes.video[type]=true;
  f.fire();assert.equal(f.classes.has('live-controls-idle'),false);
  f.ctx.showLiveControls();assert.equal(f.timers.size,0);
 }
});
test('first remote key reveals hidden controls without activating focused button',()=>{
 const f=fixture();f.ctx.showLiveControls();f.fire();
 let prevented=0,stopped=0;
 const event={keyCode:13,preventDefault(){prevented++},stopPropagation(){stopped++}};
 f.ctx.wakeLiveControlsOnKey(event);assert.equal(f.classes.has('live-controls-idle'),false);assert.equal(prevented,1);assert.equal(stopped,1);assert.equal(f.timers.size,1);
 f.ctx.wakeLiveControlsOnKey(event);assert.equal(prevented,1);assert.equal(stopped,1);
 f.fire();f.document.activeElement={};f.ctx.wakeLiveControlsOnKey(event);assert.equal(f.classes.has('live-controls-idle'),true);
 f.fullscreen();f.ctx.wakeLiveControlsOnKey(event);assert.equal(f.focusCount(),1);assert.equal(f.classes.has('live-controls-idle'),false);
});
