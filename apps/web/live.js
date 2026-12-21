(function(){'use strict';
var id=new URLSearchParams(location.search).get('id'),status=document.getElementById('status'),video=document.getElementById('video'),guide=document.getElementById('guide');
if(!id||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)){status.textContent='Canal inválido.';return}
var base='/api/live/'+id,art=document.getElementById('playback-error-art');
function failureArt(type){art.src='/error-'+type+'.jpg';art.alt=type==='network'?'Rede indisponível':'Canal indisponível';art.hidden=false;video.hidden=true;status.textContent=''}
fetch(base+'/guide',{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(data){
 if(!data.programmes.length){guide.textContent='Programação indisponível.'}
 data.programmes.forEach(function(p){var section=document.createElement('section'),h=document.createElement('h3'),time=document.createElement('p'),description=document.createElement('p');h.textContent=p.title;time.textContent=new Date(p.starts_at).toLocaleString('pt-BR')+' — '+new Date(p.ends_at).toLocaleString('pt-BR');description.textContent=p.description;section.appendChild(h);section.appendChild(time);section.appendChild(description);guide.appendChild(section)});
 if(!video.canPlayType('application/vnd.apple.mpegurl')&&!video.canPlayType('application/x-mpegURL')){status.textContent='Este dispositivo ainda precisa de suporte HLS compatível.';return}
 art.hidden=true;video.hidden=false;video.src=base+'/index.m3u8';status.textContent='Ao vivo • pressione reproduzir.';
}).catch(function(e){if(e.name==='TypeError'||e.name==='AbortError'||!navigator.onLine)failureArt('network');else if(['401','403','429'].includes(e.message))status.textContent='Canal indisponível ou assinatura não liberada.';else failureArt('channel')});
video.addEventListener('error',function(){failureArt(navigator.onLine?'channel':'network')});
})();