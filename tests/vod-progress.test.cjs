'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../apps/web/vod-progress.js');
function video(){const events=new Map();return {currentTime:0,duration:600,ended:false,addEventListener(n,f){events.set(n,f)},removeEventListener(n){events.delete(n)},emit(n){events.get(n)?.()},events}}
const tick=()=>new Promise(r=>setImmediate(r));
test('progress is throttled during playback and flushed on pause, seek and finish',async()=>{
 let now=0;const sent=[],v=video(),c=create({video:v,now:()=>now,send:async b=>sent.push(b)});
 v.currentTime=12;v.emit('timeupdate');await tick();assert.equal(sent.length,1);
 now=5000;v.currentTime=17;v.emit('timeupdate');await tick();assert.equal(sent.length,1);
 v.emit('pause');await tick();assert.equal(sent.at(-1).position,17);
 v.currentTime=200;v.emit('seeked');await tick();assert.equal(sent.at(-1).position,200);
 v.currentTime=600;v.ended=true;v.emit('ended');await tick();assert.equal(sent.at(-1).completed,true);await c.close();assert.equal(v.events.size,0);
});
test('progress ignores unknown/live duration and a title that never started',async()=>{
 const sent=[],v=video(),c=create({video:v,send:async b=>sent.push(b)});await c.flush();v.duration=Infinity;v.currentTime=20;await c.flush();v.duration=NaN;await c.flush();assert.equal(sent.length,0);await c.close();
});
test('pending progress is serialized and only the newest position follows an in-flight update',async()=>{
 const sent=[],releases=[],v=video(),c=create({video:v,send:b=>{sent.push(b);return sent.length<3?new Promise(r=>releases.push(r)):Promise.resolve()}});
 v.currentTime=10;const first=c.flush();await tick();v.currentTime=20;c.flush();v.currentTime=30;c.flush();assert.deepEqual(sent.map(b=>b.position),[10]);releases.shift()();await tick();assert.deepEqual(sent.map(b=>b.position),[10,30]);releases.shift()();await first;await c.close();
});
test('failed progress can be retried and a closed tracker no longer reacts to media events',async()=>{
 let attempts=0;const v=video(),c=create({video:v,send:async()=>{if(++attempts===1)throw Error('offline')}});v.currentTime=30;await c.flush();assert.equal(attempts,1);await c.flush();assert.equal(attempts,2);await c.close();const count=attempts;v.emit('pause');v.emit('timeupdate');await tick();assert.equal(attempts,count);
});
test('closing sends the latest position even if the previous request fails',async()=>{
 const v=video(),sent=[];
 let rejectFirst;
 const tracker=create({video:v,send:body=>{
  sent.push(body.position);
  if(sent.length===1)return new Promise((_,reject)=>{rejectFirst=reject});
  throw Error('still offline');
 }});
 v.currentTime=15;v.emit('timeupdate');await tick();
 v.currentTime=90;
 const closed=tracker.close();
 rejectFirst(Error('interrupted'));
 await closed;
 assert.deepEqual(sent,[15,90]);
});
test('closing before the resume seek is possible does not overwrite the bookmark',async()=>{
 const sent=[],v=video(),tracker=create({video:v,canSave:()=>false,send:async body=>sent.push(body)});
 v.currentTime=2;v.emit('timeupdate');v.emit('pause');await tracker.close();
 assert.deepEqual(sent,[]);
});
test('the first watched frame of a new episode follows the final write of the previous one',async()=>{
 const v=video(),sent=[],pending=Promise.withResolvers();
 const old=create({video:v,series:true,send:async body=>{sent.push(body.position);await pending.promise}});
 v.currentTime=78;v.emit('timeupdate');await tick();
 v.currentTime=85;
 const saved=old.close();
 const current=create({video:v,series:true,previous:saved,send:async body=>sent.push(body.position)});
 v.currentTime=0;v.emit('timeupdate');
 v.currentTime=0.25;v.emit('timeupdate');await tick();
 assert.deepEqual(sent,[78]);
 pending.resolve();await saved;await tick();
 assert.deepEqual(sent,[78,85,0.25]);
 v.currentTime=300;await current.close();assert.equal(sent.at(-1),300);
});
