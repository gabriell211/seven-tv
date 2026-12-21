(function(){'use strict';
var params=new URLSearchParams(location.search),id=params.get('id'),video=document.getElementById('video'),status=document.getElementById('status'),restart=document.getElementById('restart'),resume=document.getElementById('resume'),nextButton=document.getElementById('next-episode'),auto=document.getElementById('auto-next'),audio=document.getElementById('audio'),subtitles=document.getElementById('subtitles'),base,last=-1,ready=false,duration=0,position=0,next=null,profileId='';
var loader=document.getElementById('video-loader'),art=document.getElementById('playback-error-art'),kind='movie';
function failureArt(type){art.src='/error-'+type+'.jpg';art.alt=type==='network'?'Rede indisponível':type==='episode'?'Episódio indisponível':'Filme indisponível';art.hidden=false;video.hidden=true;loader.hidden=true}
function networkFailure(e){return e&&(e.name==='TypeError'||e.name==='AbortError'||!navigator.onLine)}
var uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
if(!id||!uuid.test(id)){status.textContent='Título inválido.';return}
base='/api/playback/'+id;
auto.checked=true;
try{auto.checked=sessionStorage.getItem('seven-tv-auto-next')!=='no'}catch(e){}
auto.onchange=function(){try{sessionStorage.setItem('seven-tv-auto-next',auto.checked?'yes':'no')}catch(e){}};
function option(select,value,label){var o=document.createElement('option');o.value=value;o.textContent=label;select.appendChild(o)}
function save(force,keepalive){
 if(!ready||!Number.isFinite(video.currentTime))return;
 var seconds=Math.min(duration,Math.max(0,Math.floor(video.currentTime)));
 if(seconds===0||seconds===last||(!force&&Math.abs(seconds-last)<15))return;
 last=seconds;
 fetch(base+'/progress',{method:'POST',credentials:'same-origin',keepalive:!!keepalive,headers:{'Content-Type':'application/json','X-Seven-TV-Profile':profileId},body:JSON.stringify({position:seconds})}).then(function(r){if(!r.ok&&last===seconds)last=-1}).catch(function(){if(last===seconds)last=-1});
}
function start(at){
 if(!ready)return;
 art.hidden=true;video.currentTime=at;restart.hidden=true;resume.hidden=true;
 video.play().catch(function(){status.textContent='Pressione reproduzir no player.'});
}
function navigate(){if(!next)return;var target=next;next=null;save(true,true);location.assign('player.html?id='+encodeURIComponent(target.id)+'&autoplay=1')}
function loadSubtitles(items){
 option(subtitles,'off','Desativadas');
 items.forEach(function(item){
  if(!uuid.test(item.id)||['subtitles','captions'].indexOf(item.kind)<0)return;
  var track=document.createElement('track');track.kind=item.kind;track.label=item.label;track.srclang=item.language;track.src=base+'/subtitle/'+item.id;
  video.appendChild(track);option(subtitles,String(video.textTracks.length-1),item.label);
 });
 if(subtitles.options.length>1)document.getElementById('subtitle-label').hidden=false;
}
subtitles.onchange=function(){for(var i=0;i<video.textTracks.length;i++)video.textTracks[i].mode=String(i)===subtitles.value?'showing':'disabled'};
function loadAudio(){
 var tracks=video.audioTracks;if(!tracks||tracks.length<2){document.getElementById('audio-label').hidden=true;return}
 audio.textContent='';
 for(var i=0;i<tracks.length;i++){option(audio,String(i),tracks[i].label||tracks[i].language||('Faixa '+(i+1)));if(tracks[i].enabled)audio.value=String(i)}
 document.getElementById('audio-label').hidden=false;
}
audio.onchange=function(){var tracks=video.audioTracks;if(!tracks)return;for(var i=0;i<tracks.length;i++)tracks[i].enabled=String(i)===audio.value};
fetch(base+'/info',{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(item){
 duration=item.duration;position=item.position;profileId=item.profileId||'';kind=item.kind==='series'||item.next?'episode':'movie';
 document.getElementById('title').textContent=item.title;
 if(item.next&&item.next.id!==id&&uuid.test(item.next.id)){next=item.next;nextButton.hidden=false;nextButton.textContent='Próximo episódio: '+next.title;document.getElementById('auto-label').hidden=false}
 loadSubtitles(Array.isArray(item.subtitles)?item.subtitles:[]);
 status.textContent='';art.hidden=true;loader.hidden=false;video.hidden=false;video.src=base+'/media';
}).catch(function(e){if(networkFailure(e)){failureArt('network');status.textContent=''}else if(e.message==='401'||e.message==='403'||e.message==='429'){status.textContent=e.message==='401'?'Entre novamente na sua conta.':'Conteúdo não autorizado ou temporariamente limitado.'}else{failureArt(kind);status.textContent=''}});
video.addEventListener('waiting',function(){if(!video.paused)loader.hidden=false});
['loadedmetadata','playing','pause','error','ended'].forEach(function(name){
 video.addEventListener(name,function(){loader.hidden=true});
});
video.addEventListener('loadedmetadata',function(){
 if(!Number.isFinite(video.duration)||video.duration<=0||!duration)return;
 ready=true;loadAudio();status.textContent='Selecione uma opção ou use os controles do player.';restart.hidden=false;
 resume.hidden=!(position>0&&position<duration*.95&&position<video.duration);
 if(!resume.hidden){resume.textContent='Continuar assistindo ('+Math.floor(position/60)+' min)';resume.focus()}
 if(params.get('autoplay')==='1')start(0);
});
if(video.audioTracks&&video.audioTracks.addEventListener){video.audioTracks.addEventListener('addtrack',loadAudio);video.audioTracks.addEventListener('removetrack',loadAudio)}
restart.onclick=function(){start(0)};resume.onclick=function(){start(Math.min(position,video.duration))};
nextButton.onclick=navigate;
video.addEventListener('timeupdate',function(){if(!video.paused&&!video.seeking)save(last<0,false)});
video.addEventListener('pause',function(){save(true,true)});
video.addEventListener('ended',function(){save(true,true);if(auto.checked&&next)navigate()});
video.addEventListener('error',function(){ready=false;failureArt(navigator.onLine?kind:'network');status.textContent=''});
window.addEventListener('pagehide',function(){save(true,true)});
})();