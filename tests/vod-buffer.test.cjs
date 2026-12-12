'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {ahead,create}=require('../apps/web/vod-buffer.js');
function fixture(t,extra={}){
 let time=0,next=0;const timers=new Map(),events=new Map(),states=[];
 const video={currentTime:0,duration:100,readyState:3,paused:true,ended:false,error:null,ranges:[],plays:0,
  addEventListener(n,f){if(!events.has(n))events.set(n,new Set());events.get(n).add(f)},removeEventListener(n,f){events.get(n)?.delete(f)},
  dispatch(n){for(const f of [...(events.get(n)||[])])f()},
  play(){this.plays++;this.paused=false;this.dispatch('play');this.dispatch('playing');return Promise.resolve()},
  pause(){if(!this.paused){this.paused=true;this.dispatch('pause')}},
  get buffered(){return {length:this.ranges.length,start:i=>this.ranges[i][0],end:i=>this.ranges[i][1]}}
 };
 const scheduler={setTimeout(f,delay){const id=++next;timers.set(id,{f,at:time+delay});return id},clearTimeout(id){timers.delete(id)}};
 function advance(ms){const end=time+ms;for(;;){const task=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!task)break;time=task[1].at;timers.delete(task[0]);task[1].f()}time=end}
 const controller=create({video,onState:s=>states.push(s),now:()=>time,...scheduler,...extra});t.after(()=>controller.dispose());
 return {video,controller,advance,states,timers,events};
}
test('buffer starts with a reserve and uses a larger refill threshold after starvation',t=>{
 const f=fixture(t),v=f.video;f.controller.start();v.ranges=[[0,3.9]];v.dispatch('progress');assert.equal(v.plays,0);
 v.ranges=[[0,4.2]];v.dispatch('canplay');assert.equal(v.plays,1);
 v.currentTime=4;v.ranges=[[0,4.1]];v.dispatch('waiting');assert.equal(v.paused,true);
 v.ranges=[[0,11.9]];v.dispatch('progress');assert.equal(v.plays,1);
 v.ranges=[[0,12.1]];v.dispatch('progress');assert.equal(v.plays,2);assert.equal(f.states.at(-1).phase,'playing');
});
test('buffer counts the current range, supports short endings and avoids waiting forever for native preload caps',t=>{
 const f=fixture(t),v=f.video;v.currentTime=3;v.ranges=[[0,2],[5,20]];assert.equal(ahead(v),0);
 f.controller.start();f.advance(9000);assert.equal(v.plays,0);
 v.ranges=[[3,4.1]];v.dispatch('progress');assert.equal(v.plays,1);
 const short=fixture(t);short.video.duration=2;short.video.ranges=[[0,2]];short.controller.start();assert.equal(short.video.plays,1);
});
test('user pause and seeking while paused never cause an automatic resume',t=>{
 const f=fixture(t),v=f.video;v.ranges=[[0,20]];f.controller.start();v.pause();const count=v.plays;
 v.currentTime=10;v.dispatch('seeking');v.ranges=[[0,40]];v.dispatch('progress');v.dispatch('seeked');f.advance(3000);
 assert.equal(v.paused,true);assert.equal(v.plays,count);assert.equal(f.states.at(-1).phase,'paused');
});
test('network recovery preserves MP4 position and is limited to two delayed retries',t=>{
 let f,reloads=0;f=fixture(t,{restorePosition:true,reload(position){reloads++;assert.equal(position,32);f.video.currentTime=0;f.video.readyState=0;f.video.ranges=[];f.video.error=null;f.video.dispatch('pause')}});
 const v=f.video;v.currentTime=32;v.ranges=[[32,45]];f.controller.start();v.error={code:2};v.dispatch('error');f.advance(999);assert.equal(reloads,0);f.advance(1);assert.equal(reloads,1);
 v.readyState=3;v.ranges=[[32,45]];v.dispatch('loadedmetadata');assert.equal(v.currentTime,32);assert.equal(v.paused,false);
 v.error={code:2};v.dispatch('error');f.advance(2000);assert.equal(reloads,2);
 v.error={code:2};v.dispatch('error');assert.equal(f.states.at(-1).phase,'error');f.advance(10000);assert.equal(reloads,2);
});
test('autoplay rejection waits for user input and decoder errors do not trigger network retries',async t=>{
 let reloads=0;const f=fixture(t,{reload(){reloads++}}),v=f.video;v.ranges=[[0,10]];v.play=function(){this.plays++;return Promise.reject(Error('gesture'))};
 f.controller.start();await Promise.resolve();assert.equal(f.states.at(-1).phase,'gesture');const count=v.plays;v.dispatch('progress');assert.equal(v.plays,count);
 v.error={code:4};v.dispatch('error');f.advance(10000);assert.equal(reloads,0);assert.equal(f.states.at(-1).phase,'error');
});
test('closing the player cancels recovery and releases all listeners and timers',t=>{
 let reloads=0;const f=fixture(t,{reload(){reloads++}});f.controller.start();f.controller.recover('network');f.controller.dispose();f.advance(10000);
 assert.equal(reloads,0);assert.equal(f.timers.size,0);assert.equal([...f.events.values()].reduce((n,s)=>n+s.size,0),0);
});
test('resume waits for metadata and restores the saved position before starting',t=>{
 const f=fixture(t,{startPosition:32}),v=f.video;v.readyState=0;f.controller.start();assert.equal(v.plays,0);assert.equal(v.currentTime,0);
 v.readyState=3;v.ranges=[[32,45]];v.dispatch('loadedmetadata');assert.equal(v.currentTime,32);assert.equal(v.paused,false);
});

test('explicit pause during initial buffering prevents autoplay until user resumes',t=>{
 const f=fixture(t),v=f.video;f.controller.start();assert.equal(f.controller.wantsPlayback(),true);
 f.controller.requestPause();v.ranges=[[0,20]];v.dispatch('progress');f.advance(1000);
 assert.equal(v.plays,0);assert.equal(f.controller.wantsPlayback(),false);
 f.controller.requestPlay();assert.equal(v.plays,1);assert.equal(f.controller.wantsPlayback(),true);
 f.controller.requestPause();assert.equal(v.paused,true);assert.equal(f.controller.wantsPlayback(),false);
});

test('native MP4 starts without a fixed buffer reserve and does not pause on waiting or seek',t=>{
 const f=fixture(t,{direct:true}),v=f.video;v.readyState=2;v.ranges=[];f.controller.start();
 assert.equal(v.plays,1);assert.equal(v.paused,false);
 v.dispatch('waiting');v.dispatch('seeking');assert.equal(v.paused,false);assert.equal(v.plays,1);
 f.controller.requestPause();v.dispatch('progress');assert.equal(v.paused,true);assert.equal(v.plays,1);
});
