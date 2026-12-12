(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.SevenTVVodBuffer=factory()})(typeof window==='undefined'?this:window,function(){
'use strict';
function ahead(video){
 try{for(var i=0;i<video.buffered.length;i++)if(video.buffered.start(i)<=video.currentTime+.05&&video.buffered.end(i)>video.currentTime)return Math.max(0,video.buffered.end(i)-video.currentTime)}catch{}
 return 0;
}
function hlsOptions(live){return {enableWorker:false,maxBufferLength:live?20:30,maxMaxBufferLength:live?40:45,maxBufferSize:32*1024*1024,backBufferLength:live?10:15}}
function create(options){
 var video=options.video,now=options.now||Date.now,schedule=options.setTimeout||setTimeout,cancel=options.clearTimeout||clearTimeout;
 var direct=options.direct===true;
 var active=true,wanted=true,pending=true,internalPause=false,failed=false,waitingSince=now(),goal=4,retries=0,retryTimer=null,timer=null,restoring=Number.isFinite(options.startPosition)&&options.startPosition>0?options.startPosition:null,reloading=false,phase='loading',handlers={};
 function emit(next){if(!active)return;if(next)phase=next;options.onState({phase:phase,ahead:ahead(video),target:goal,retries:retries})}
 function pause(){if(!video.paused){internalPause=true;video.pause()}}
 function fail(){failed=true;wanted=false;pending=false;reloading=false;pause();emit('error')}
 function attempt(){
  if(!active||!wanted)return;pending=false;
  try{var result=video.play();if(result&&result.catch)result.catch(function(){if(active){wanted=false;pending=false;emit('gesture')}})}catch{wanted=false;emit('gesture')}
 }
 function check(){
  if(!active)return;
  if(video.ended){wanted=false;pending=false;emit('ended');return}
  if(!reloading&&restoring!==null){if(video.readyState<1){emit();return}try{video.currentTime=Number.isFinite(video.duration)?Math.min(restoring,Math.max(0,video.duration-.1)):restoring;restoring=null}catch{emit();return}}
  if(!reloading&&pending&&wanted){
   var seconds=ahead(video),remaining=Number.isFinite(video.duration)?Math.max(0,video.duration-video.currentTime):Infinity;
   var target=Math.min(goal,Math.max(.1,remaining-.1));
   if(direct?video.readyState>=2:video.readyState>=3&&(seconds>=target||(now()-waitingSince>=8000&&seconds>=1)))attempt();
  }
  emit();
 }
 function wait(target){if(!active||!wanted)return;goal=target;pending=true;waitingSince=now();pause();emit(target===4?'loading':'buffering');check()}
 function loaded(){
  if(!active)return;reloading=false;
  check();
 }
 function recover(reason){
  if(!active||failed||video.ended||retryTimer!==null)return false;
  if(retries>=2||!options.reload){fail();return false}
  var position=video.currentTime||0;retries++;pending=wanted;reloading=true;goal=8;pause();emit('recovering');
  if(options.restorePosition)restoring=position;
  retryTimer=schedule(function(){retryTimer=null;if(!active)return;waitingSince=now();try{options.reload(position,reason)}catch{recover(reason)}},Math.min(4000,1000*Math.pow(2,retries-1)));
  return true;
 }
 handlers.loadedmetadata=loaded;
 handlers.progress=check;handlers.canplay=check;handlers.canplaythrough=check;handlers.durationchange=check;
 handlers.play=function(){if(!active)return;wanted=true;if(pending)check()};
 handlers.playing=function(){if(!active)return;if(pending){pause();check()}else emit('playing')};
 handlers.pause=function(){if(!active)return;if(internalPause){internalPause=false;return}if(video.error||reloading)return;wanted=false;pending=false;if(retryTimer!==null){cancel(retryTimer);retryTimer=null;reloading=false}emit('paused')};
 handlers.waiting=function(){if(direct){if(wanted&&!failed&&!reloading)emit('buffering')}else wait(8)};
 handlers.seeking=function(){if(wanted){if(direct)emit('buffering');else wait(4)}};
 handlers.seeked=check;
 handlers.ended=function(){wanted=false;pending=false;emit('ended')};
 handlers.error=function(){if(video.error&&video.error.code===2)recover('network');else fail()};
 Object.keys(handlers).forEach(function(name){video.addEventListener(name,handlers[name])});
 video.preload='auto';
 function tick(){if(!active)return;check();timer=schedule(tick,500)}
 function requestPause(){if(!active)return;wanted=false;pending=false;pause();emit('paused')}
 function requestPlay(){if(!active||failed)return;wanted=true;if(reloading){pending=true;emit('recovering');return}attempt()}
 return {wantsPlayback:function(){return active&&wanted&&!video.ended},requestPause:requestPause,requestPlay:requestPlay,start:function(){if(timer===null){emit('loading');tick()}},check:check,loaded:loaded,recover:recover,fail:fail,dispose:function(){active=false;if(timer!==null)cancel(timer);if(retryTimer!==null)cancel(retryTimer);Object.keys(handlers).forEach(function(name){video.removeEventListener(name,handlers[name])})}};
}
return {ahead:ahead,hlsOptions:hlsOptions,create:create};
});
