'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../apps/web/tv.js'),'utf8');
const html=fs.readFileSync(require.resolve('../apps/web/tv.html'),'utf8');
const css=fs.readFileSync(require.resolve('../apps/web/tv.css'),'utf8');
function fixture(){
 const classes=new Set(['vod-cinema']),timers=new Map();let counter=0;
 const panel={classList:{contains:k=>classes.has(k),add:k=>classes.add(k),remove:k=>classes.delete(k),toggle(k,b){if(b)classes.add(k);else classes.delete(k)}},contains:()=>true};
 const video={hidden:false,duration:100,currentTime:50,paused:false,ended:false};
 const nodes={'player-panel':panel,'video-loader':{hidden:true},video};
 const ctx=vm.createContext({nodes,playingItem:{kind:'series'},vod:null,document:{},clearTimeout:id=>timers.delete(id),setTimeout(fn,ms){assert.equal(ms,3500);timers.set(++counter,fn);return counter}});
 vm.runInContext(source.slice(source.indexOf('var vodHideTimer'),source.indexOf('function closePlayer(')),ctx);
 return {ctx,video,classes,timers,fire(){const f=[...timers.values()];timers.clear();f.forEach(fn=>fn())}};
}
test('VOD timeline clamps seeks and formats duration without touching live streams',()=>{
 const f=fixture();assert.equal(f.ctx.seekVod(110),true);assert.equal(f.video.currentTime,100);assert.equal(f.ctx.seekVod(-10),true);assert.equal(f.video.currentTime,0);
 assert.equal(f.ctx.seekVod(NaN),false);assert.equal(f.ctx.vodTime(3661),'1:01:01');assert.equal(f.ctx.vodTime(Infinity),'--:--');
 f.ctx.playingItem={kind:'live'};assert.equal(f.ctx.seekVod(25),false);
});
test('cinema hides controls in playback and wakes without activating hidden focused control',()=>{
 const f=fixture();f.ctx.showVodControls();f.fire();assert.equal(f.classes.has('vod-idle'),true);
 let prevented=0,stopped=0;f.ctx.wakeVodControlsOnKey({keyCode:13,preventDefault(){prevented++},stopPropagation(){stopped++}});
 assert.equal(prevented,1);assert.equal(stopped,1);assert.equal(f.classes.has('vod-idle'),false);
 f.video.paused=true;f.fire();assert.equal(f.classes.has('vod-idle'),false);
 assert.match(css,/\.vod-cinema\.vod-idle \.vod-controls/);assert.match(html,/id="vod-seek"\s+type="range"/);
});

test('loading a series wakes the controls and keeps the next action reachable until playback resumes',()=>{
 const f=fixture();f.ctx.showVodControls();f.fire();assert.equal(f.classes.has('vod-idle'),true);
 f.ctx.showVideoLoader(true);f.fire();assert.equal(f.classes.has('vod-idle'),false);
 f.ctx.showVideoLoader(false);f.fire();assert.equal(f.classes.has('vod-idle'),true);
});
