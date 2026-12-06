(function(){'use strict';
var id=new URLSearchParams(location.search).get('id'),video=document.getElementById('video'),status=document.getElementById('status'),restart=document.getElementById('restart'),resume=document.getElementById('resume'),base,last=-1,ready=false,duration=0,position=0;
if(!id||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)){status.textContent='Título inválido.';return}
base='/api/playback/'+id;
function save(force,keepalive){
 if(!ready||!Number.isFinite(video.currentTime))return;
 var seconds=Math.min(duration,Math.max(0,Math.floor(video.currentTime)));
 if(seconds===last||(!force&&Math.abs(seconds-last)<15))return;
 last=seconds;
 fetch(base+'/progress',{method:'POST',credentials:'same-origin',keepalive:!!keepalive,headers:{'Content-Type':'application/json'},body:JSON.stringify({position:seconds})}).then(function(r){if(!r.ok&&last===seconds)last=-1}).catch(function(){if(last===seconds)last=-1});
}
function start(at){
 if(!ready)return;
 video.currentTime=at;restart.hidden=true;resume.hidden=true;
 video.play().catch(function(){status.textContent='Pressione reproduzir no player.'});
}
fetch(base+'/info',{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(item){
 duration=item.duration;position=item.position;
 document.getElementById('title').textContent=item.title;
 status.textContent='Carregando vídeo...';video.hidden=false;video.src=base+'/media';
}).catch(function(e){status.textContent=e.message==='401'?'Entre novamente na sua conta.':'Conteúdo não autorizado ou indisponível.'});
video.addEventListener('loadedmetadata',function(){
 if(!Number.isFinite(video.duration)||video.duration<=0||!duration)return;
 ready=true;status.textContent='Selecione uma opção ou use os controles do player.';restart.hidden=false;
 resume.hidden=!(position>0&&position<duration*.95&&position<video.duration);
 if(!resume.hidden){resume.textContent='Continuar assistindo ('+Math.floor(position/60)+' min)';resume.focus()}
});
restart.onclick=function(){start(0)};resume.onclick=function(){start(Math.min(position,video.duration))};
video.addEventListener('timeupdate',function(){if(!video.paused)save(false,false)});
video.addEventListener('pause',function(){save(true,false)});
video.addEventListener('ended',function(){save(true,false)});
video.addEventListener('error',function(){ready=false;status.textContent='Não foi possível reproduzir este conteúdo.'});
window.addEventListener('pagehide',function(){save(true,true)});
})();