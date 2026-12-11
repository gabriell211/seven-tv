(function(){
'use strict';
var kind='live',query='',category='',series='',cursor='',history=[],nextCursor=null,busy=false,loadingTimer=null,hls=null,vod=null,stopUrl=null,lastFocus=null,playSequence=0,groupsKind=null;
var nodes={};['summary','status','category-list','preview-placeholder','results','q','category','search','section-title','back-series','prev','next','page','player-panel','player-title','player-status','buffer-info','video','close-player','logout'].forEach(function(id){nodes[id]=document.getElementById(id)});
var names={live:'Canais ao vivo',movies:'Filmes',series:'Séries'};
function el(tag,text){var node=document.createElement(tag);node.textContent=text;return node}
function closePlayer(){
 playSequence++;if(vod){vod.dispose();vod=null}nodes['buffer-info'].hidden=true;
 if(hls){hls.destroy();hls=null}nodes.video.pause();nodes.video.removeAttribute('src');nodes.video.load();nodes.video.hidden=true;
 if(stopUrl){fetch(stopUrl,{method:'POST',credentials:'same-origin',keepalive:true}).catch(function(){});stopUrl=null}
 nodes['player-panel'].hidden=true;nodes['preview-placeholder'].hidden=kind!=='live';if(lastFocus&&document.contains(lastFocus))lastFocus.focus();
}
function play(item,button){
 closePlayer();if(item.kind==='live')nodes['player-panel'].removeAttribute('data-focus-scope');var sequence=++playSequence;lastFocus=button;nodes['player-panel'].hidden=false;nodes['preview-placeholder'].hidden=true;nodes['player-panel'].scrollTop=0;nodes['player-title'].textContent=item.title;nodes['player-status'].textContent='Preparando reprodução...';nodes['close-player'].focus();
 fetch('/api/provider/items/'+encodeURIComponent(item.id)+'/play',{method:'POST',credentials:'same-origin'}).then(function(r){if(r.status===410||r.status===404)throw Error('unavailable');if(!r.ok)throw Error('play');return r.json()}).then(function(data){
  if(sequence!==playSequence||nodes['player-panel'].hidden){if(data.stop)fetch(data.stop,{method:'POST',credentials:'same-origin'}).catch(function(){});return}
  if(!/^\/api\/provider\/(?:items|streams)\/[a-f0-9-]{36}\/(?:media|index\.m3u8)$/.test(data.url))throw Error('source');
  stopUrl=data.stop||null;nodes.video.hidden=false;
  var isLive=item.kind==='live',currentHls=null;
  nodes.video.preload=isLive?'metadata':'auto';if(isLive)nodes['player-panel'].removeAttribute('data-focus-scope');else nodes['player-panel'].setAttribute('data-focus-scope','');
  nodes['buffer-info'].hidden=isLive;
  if(!isLive)vod=window.SevenTVVodBuffer.create({video:nodes.video,restorePosition:data.type==='mp4',onState:function(state){
   if(sequence!==playSequence)return;
   nodes['buffer-info'].textContent='Vídeo pré-carregado: '+Math.floor(state.ahead)+'s';
   var messages={loading:'Preparando o vídeo...',buffering:'Repondo a reserva de vídeo...',recovering:'Reconectando o vídeo...',playing:'Reproduzindo',paused:'Pausado',gesture:'Pressione reproduzir para começar.',ended:'Reprodução concluída.',error:'Não foi possível recuperar o vídeo. Feche e tente abrir novamente.'};
   var text=messages[state.phase]||'';if(nodes['player-status'].textContent!==text)nodes['player-status'].textContent=text;
  },reload:function(position,reason){
   if(sequence!==playSequence)return;
   if(currentHls){if(reason==='media')currentHls.recoverMediaError();else currentHls.startLoad(position);return}
   fetch('/api/provider/items/'+encodeURIComponent(item.id)+'/play',{method:'POST',credentials:'same-origin'}).then(function(r){
    if(sequence!==playSequence)return null;
    if(r.status===410||r.status===404){closePlayer();load();return null}
    if(!r.ok)throw Error('reload');return r.json();
   }).then(function(next){if(!next)return;if(sequence!==playSequence){if(next.stop)fetch(next.stop,{method:'POST',credentials:'same-origin'}).catch(function(){});return}if(!/^\/api\/provider\/(?:items|streams)\/[a-f0-9-]{36}\/(?:media|index\.m3u8)$/.test(next.url))throw Error('source');stopUrl=next.stop||null;data.url=next.url;nodes.video.src=next.url;nodes.video.load()}).catch(function(){if(sequence===playSequence&&vod)vod.recover('network')});
  }});
  if(data.type==='hls'&&window.Hls&&window.Hls.isSupported()){
   hls=currentHls=new window.Hls(window.SevenTVVodBuffer.hlsOptions(isLive));hls.loadSource(data.url);hls.attachMedia(nodes.video);
   hls.on(window.Hls.Events.BUFFER_APPENDED,function(){if(sequence===playSequence&&vod)vod.loaded()});
   hls.on(window.Hls.Events.ERROR,function(event,error){if(!error.fatal||sequence!==playSequence)return;if(vod){if(error.type===window.Hls.ErrorTypes.NETWORK_ERROR)vod.recover('network');else if(error.type===window.Hls.ErrorTypes.MEDIA_ERROR)vod.recover('media');else vod.fail()}else nodes['player-status'].textContent='A transmissão foi interrompida. Feche e tente abrir novamente.'});
  }else if(data.type==='hls'&&!nodes.video.canPlayType('application/vnd.apple.mpegurl'))throw Error('format');
  else{nodes.video.src=data.url;nodes.video.load()}
  if(vod)vod.start();else{nodes['player-status'].textContent='Pressione reproduzir para começar.';nodes.video.play().catch(function(){})}
 }).catch(function(error){if(sequence!==playSequence)return;if(error.message==='unavailable'){closePlayer();load();return}nodes['player-status'].textContent='Não foi possível iniciar este conteúdo. Confira sua conexão ou tente outro título.'});
}
function renderGroups(groups){
 nodes.category.textContent='';nodes['category-list'].textContent='';
 var all=el('option','Todas as categorias');all.value='';nodes.category.appendChild(all);
 function add(value,label){var button=el('button',label);button.type='button';button.setAttribute('aria-pressed',String(category===value));button.onclick=function(){if(busy)return;category=value;nodes.category.value=value;updateCategory();reset()};button.setAttribute('data-category',value);nodes['category-list'].appendChild(button)}
 add('','Todas as categorias');groups.forEach(function(group){var option=el('option',group);option.value=group;nodes.category.appendChild(option);add(group,group)});nodes.category.value=category;
}
function updateCategory(){Array.prototype.forEach.call(nodes['category-list'].querySelectorAll('button'),function(button){button.setAttribute('aria-pressed',String(button.getAttribute('data-category')===category))})}
function reset(){cursor='';history=[];nextCursor=null;load()}
function load(){
 if(busy)return;busy=true;clearTimeout(loadingTimer);nodes.prev.disabled=true;nodes.next.disabled=true;nodes.status.textContent='Carregando...';nodes.results.textContent='';
 var params=new URLSearchParams({kind:kind,query:query,category:category,cursor:cursor,series:series,groups:groupsKind===kind?'0':'1'});
 fetch('/api/provider/catalog?'+params.toString(),{credentials:'same-origin',cache:'no-store'}).then(function(r){if(r.status===401){location.replace('acesso.html');throw Error('session')}if(!r.ok)throw Error('catalog');return r.json()}).then(function(data){
  if(data.groups){groupsKind=kind;renderGroups(data.groups)}
  nodes.summary.textContent=data.total?Number(data.total).toLocaleString('pt-BR')+' títulos na sua biblioteca.':'Sua biblioteca está sendo preparada.';
  if(data.state==='loading'&&!data.items.length){nodes.status.textContent='Estamos carregando seus canais, filmes e séries. Isso pode levar alguns instantes no primeiro acesso.';loadingTimer=setTimeout(load,2500);return}
  if(data.state==='error'&&!data.items.length){nodes.status.textContent='Não foi possível carregar sua biblioteca. Saia e entre novamente para tentar outra vez.';return}
  data.items.forEach(function(item){
   var button=el('button','');button.type='button';button.className='tv-card '+(item.kind==='live'?'channel-card':'poster-card');
   var artwork=el('span','');artwork.className='artwork';
   var fallback=el('span',item.kind==='live'?'▣':item.seriesTitle&&!series?'▤':'▷');fallback.className='artwork-fallback';fallback.appendChild(el('small','SEVEN TV'));artwork.appendChild(fallback);
   if(typeof item.artwork==='string'&&/^\/api\/provider\/items\/[a-f0-9-]{36}\/art$/.test(item.artwork)){
    var img=el('img','');img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';img.onload=function(){fallback.hidden=true};img.onerror=function(){img.remove();fallback.hidden=false};img.src=item.artwork;artwork.appendChild(img);
   }
   button.appendChild(artwork);var caption=el('span','');caption.className='card-caption';
   caption.appendChild(el('span',item.kind==='live'?'AO VIVO':item.seriesTitle&&!series?'SÉRIE':names[item.kind]||'VÍDEO')).className='kind';
   caption.appendChild(el('strong',item.title));caption.appendChild(el('small',item.category||''));
   if(item.episodeCount>1&&!series)caption.appendChild(el('small',item.episodeCount+' episódios')).className='episode-count';
   button.appendChild(caption);
   button.onclick=function(){if(item.seriesTitle&&!series){series=item.seriesTitle;nodes['section-title'].textContent=series;nodes['back-series'].hidden=false;reset()}else play(item,button)};
   nodes.results.appendChild(button);
  });
  nodes.status.textContent=data.items.length?'':'Nenhum título encontrado.';nextCursor=data.next;nodes.prev.disabled=!history.length;nodes.next.disabled=!nextCursor;nodes.page.textContent='Página '+(history.length+1);
 }).catch(function(e){if(e.message!=='session')nodes.status.textContent='Não foi possível consultar a biblioteca. Tente buscar novamente.'}).then(function(){busy=false});
}
Array.prototype.forEach.call(document.querySelectorAll('[data-kind]'),function(button){button.onclick=function(){if(busy)return;closePlayer();kind=button.getAttribute('data-kind');document.body.setAttribute('data-view',kind);nodes['preview-placeholder'].hidden=kind!=='live';series='';query='';category='';groupsKind=null;nodes.q.value='';nodes['section-title'].textContent=names[kind];nodes['back-series'].hidden=true;Array.prototype.forEach.call(document.querySelectorAll('[data-kind]'),function(b){b.setAttribute('aria-pressed',String(b===button))});reset()}});
nodes.search.onsubmit=function(event){event.preventDefault();if(busy)return;query=nodes.q.value;category=nodes.category.value;updateCategory();reset()};
nodes.category.onchange=function(){if(busy)return;category=nodes.category.value;updateCategory();reset()};
nodes['back-series'].onclick=function(){if(busy)return;series='';nodes['back-series'].hidden=true;nodes['section-title'].textContent=names[kind];reset()};
nodes.prev.onclick=function(){if(busy||!history.length)return;cursor=history.pop();load()};nodes.next.onclick=function(){if(busy||!nextCursor)return;history.push(cursor);cursor=nextCursor;load()};
nodes['close-player'].onclick=closePlayer;nodes.video.addEventListener('error',function(){if(!vod)nodes['player-status'].textContent='Este conteúdo não pôde ser reproduzido neste aparelho.';if(!nodes['player-panel'].hidden)load()});
nodes.logout.onclick=function(){closePlayer();fetch('/api/provider/logout',{method:'POST',credentials:'same-origin'}).then(function(){location.replace('acesso.html')}).catch(function(){nodes.status.textContent='Não foi possível sair. Tente novamente.'})};
window.SevenTVClosePlayer=function(){if(nodes['player-panel'].hidden)return false;closePlayer();return true};
window.addEventListener('pagehide',function(){clearTimeout(loadingTimer);closePlayer()});document.addEventListener('keydown',function(event){if(event.key==='Escape'&&!nodes['player-panel'].hidden){event.preventDefault();closePlayer()}});load();
})();
