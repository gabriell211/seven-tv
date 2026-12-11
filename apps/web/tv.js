(function(){
'use strict';
var kind='live',query='',category='',series='',cursor='',history=[],nextCursor=null,busy=false,loadingTimer=null,hls=null,stopUrl=null,lastFocus=null,playSequence=0;
var nodes={};['summary','status','results','q','category','search','section-title','back-series','prev','next','page','player-panel','player-title','player-status','video','close-player','logout'].forEach(function(id){nodes[id]=document.getElementById(id)});
var names={live:'Canais ao vivo',movies:'Filmes',series:'Séries'};
function el(tag,text){var node=document.createElement(tag);node.textContent=text;return node}
function closePlayer(){
 playSequence++;
 if(hls){hls.destroy();hls=null}nodes.video.pause();nodes.video.removeAttribute('src');nodes.video.load();nodes.video.hidden=true;
 if(stopUrl){fetch(stopUrl,{method:'POST',credentials:'same-origin',keepalive:true}).catch(function(){});stopUrl=null}
 nodes['player-panel'].hidden=true;if(lastFocus)lastFocus.focus();
}
function play(item,button){
 closePlayer();var sequence=++playSequence;lastFocus=button;nodes['player-panel'].hidden=false;nodes['player-title'].textContent=item.title;nodes['player-status'].textContent='Preparando reprodução...';nodes['close-player'].focus();
 fetch('/api/provider/items/'+encodeURIComponent(item.id)+'/play',{method:'POST',credentials:'same-origin'}).then(function(r){if(r.status===410||r.status===404)throw Error('unavailable');if(!r.ok)throw Error('play');return r.json()}).then(function(data){
  if(sequence!==playSequence||nodes['player-panel'].hidden){if(data.stop)fetch(data.stop,{method:'POST',credentials:'same-origin'}).catch(function(){});return}
  if(!/^\/api\/provider\/(?:items|streams)\/[a-f0-9-]{36}\/(?:media|index\.m3u8)$/.test(data.url))throw Error('source');
  stopUrl=data.stop||null;nodes.video.hidden=false;
  if(data.type==='hls'&&window.Hls&&window.Hls.isSupported()){
   hls=new window.Hls({enableWorker:false,maxBufferLength:20});hls.loadSource(data.url);hls.attachMedia(nodes.video);
   hls.on(window.Hls.Events.ERROR,function(event,error){if(error.fatal)nodes['player-status'].textContent='A transmissão foi interrompida. Feche e tente abrir novamente.'});
  }else if(data.type==='hls'&&!nodes.video.canPlayType('application/vnd.apple.mpegurl'))throw Error('format');
  else nodes.video.src=data.url;
  nodes['player-status'].textContent='Pressione reproduzir para começar.';nodes.video.play().catch(function(){});
 }).catch(function(error){if(sequence!==playSequence)return;if(error.message==='unavailable'){closePlayer();load();return}nodes['player-status'].textContent='Não foi possível iniciar este conteúdo. Confira sua conexão ou tente outro título.'});
}
function reset(){cursor='';history=[];nextCursor=null;load()}
function load(){
 if(busy)return;busy=true;clearTimeout(loadingTimer);nodes.prev.disabled=true;nodes.next.disabled=true;nodes.status.textContent='Carregando...';nodes.results.textContent='';
 var params=new URLSearchParams({kind:kind,query:query,category:category,cursor:cursor,series:series,groups:nodes.category.options.length===1?'1':'0'});
 fetch('/api/provider/catalog?'+params.toString(),{credentials:'same-origin',cache:'no-store'}).then(function(r){if(r.status===401){location.replace('acesso.html');throw Error('session')}if(!r.ok)throw Error('catalog');return r.json()}).then(function(data){
  if(data.groups&&nodes.category.options.length===1)data.groups.forEach(function(group){var option=el('option',group);option.value=group;nodes.category.appendChild(option)});
  nodes.summary.textContent=data.total?Number(data.total).toLocaleString('pt-BR')+' títulos na sua biblioteca.':'Sua biblioteca está sendo preparada.';
  if(data.state==='loading'&&!data.items.length){nodes.status.textContent='Estamos carregando seus canais, filmes e séries. Isso pode levar alguns instantes no primeiro acesso.';loadingTimer=setTimeout(load,2500);return}
  if(data.state==='error'&&!data.items.length){nodes.status.textContent='Não foi possível carregar sua biblioteca. Saia e entre novamente para tentar outra vez.';return}
  data.items.forEach(function(item){
   var button=el('button','');button.type='button';button.className='tv-card';
   button.appendChild(el('span',item.kind==='live'?'▣':item.seriesTitle&&!series?'▤':'▷')).className='symbol';
   button.appendChild(el('span',item.kind==='live'?'AO VIVO':item.seriesTitle&&!series?'SÉRIE':names[item.kind]||'VÍDEO')).className='kind';
   button.appendChild(el('strong',item.title));button.appendChild(el('small',item.category||''));
   if(item.episodeCount>1&&!series)button.appendChild(el('small',item.episodeCount+' episódios'));
   button.onclick=function(){if(item.seriesTitle&&!series){series=item.seriesTitle;nodes['section-title'].textContent=series;nodes['back-series'].hidden=false;reset()}else play(item,button)};
   nodes.results.appendChild(button);
  });
  nodes.status.textContent=data.items.length?'':'Nenhum título encontrado.';nextCursor=data.next;nodes.prev.disabled=!history.length;nodes.next.disabled=!nextCursor;nodes.page.textContent='Página '+(history.length+1);
 }).catch(function(e){if(e.message!=='session')nodes.status.textContent='Não foi possível consultar a biblioteca. Tente buscar novamente.'}).then(function(){busy=false});
}
Array.prototype.forEach.call(document.querySelectorAll('[data-kind]'),function(button){button.onclick=function(){if(busy)return;kind=button.getAttribute('data-kind');series='';query='';nodes.q.value='';nodes['section-title'].textContent=names[kind];nodes['back-series'].hidden=true;Array.prototype.forEach.call(document.querySelectorAll('[data-kind]'),function(b){b.setAttribute('aria-pressed',String(b===button))});reset()}});
nodes.search.onsubmit=function(event){event.preventDefault();if(busy)return;query=nodes.q.value;category=nodes.category.value;reset()};
nodes['back-series'].onclick=function(){if(busy)return;series='';nodes['back-series'].hidden=true;nodes['section-title'].textContent=names[kind];reset()};
nodes.prev.onclick=function(){if(busy||!history.length)return;cursor=history.pop();load()};nodes.next.onclick=function(){if(busy||!nextCursor)return;history.push(cursor);cursor=nextCursor;load()};
nodes['close-player'].onclick=closePlayer;nodes.video.addEventListener('error',function(){nodes['player-status'].textContent='Este conteúdo não pôde ser reproduzido neste aparelho.';if(!nodes['player-panel'].hidden)load()});
nodes.logout.onclick=function(){closePlayer();fetch('/api/provider/logout',{method:'POST',credentials:'same-origin'}).then(function(){location.replace('acesso.html')}).catch(function(){nodes.status.textContent='Não foi possível sair. Tente novamente.'})};
window.SevenTVClosePlayer=function(){if(nodes['player-panel'].hidden)return false;closePlayer();return true};
window.addEventListener('pagehide',function(){clearTimeout(loadingTimer);closePlayer()});document.addEventListener('keydown',function(event){if(event.key==='Escape'&&!nodes['player-panel'].hidden){event.preventDefault();closePlayer()}});load();
})();
