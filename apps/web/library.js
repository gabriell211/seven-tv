(function(){'use strict';
var kind='',query='',page=1,busy=false,status=document.getElementById('status'),results=document.getElementById('results'),prev=document.getElementById('prev'),next=document.getElementById('next'),pageLabel=document.getElementById('page'),search=document.getElementById('search');
function element(tag,value){var e=document.createElement(tag);e.textContent=value;return e}
function cardFor(item,profileId){
 var card=element('article','');card.className='metric';card.appendChild(element('strong',item.title));card.appendChild(element('small',item.age_rating==null?'Classificação não informada':item.age_rating===0?'Livre':item.age_rating+' anos'));card.appendChild(element('p',item.category||''));card.appendChild(element('p',item.description||''));
 if(item.has_seasons||item.playable===true){var link=element('a',item.has_seasons?'Ver episódios':'Assistir');link.href=(item.has_seasons?'series.html?id=':item.kind==='live'?'live.html?id=':'player.html?id=')+encodeURIComponent(item.id);card.appendChild(link)}else card.appendChild(element('small','Reprodução ainda indisponível'));
 var favorite=kind==='favorites'||item.favorite===true,button=element('button',favorite?'Remover dos favoritos':'Adicionar aos favoritos');button.type='button';button.setAttribute('aria-pressed',String(favorite));
 button.onclick=function(){button.disabled=true;fetch('/api/favorites/'+encodeURIComponent(item.id),{method:favorite?'DELETE':'PUT',credentials:'same-origin',headers:{'X-Seven-TV-Profile':profileId||''}}).then(function(r){if(!r.ok)throw Error(String(r.status));favorite=!favorite;button.setAttribute('aria-pressed',String(favorite));button.textContent=favorite?'Remover dos favoritos':'Adicionar aos favoritos';if(kind==='favorites'&&!favorite)load()}).catch(function(){status.textContent='Não foi possível atualizar os favoritos.'}).then(function(){button.disabled=false})};
 card.appendChild(button);return card;
}
function load(){
 if(busy)return;busy=true;prev.disabled=true;next.disabled=true;results.textContent='';status.textContent='Carregando...';
 var url=kind==='favorites'?'/api/favorites?page='+page:'/api/catalog?kind='+encodeURIComponent(kind)+'&q='+encodeURIComponent(query)+'&page='+page;
 fetch(url,{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(data){
  data.items.forEach(function(item){results.appendChild(cardFor(item,data.profileId))});
  status.textContent=data.items.length?(kind==='favorites'?'Seus favoritos.':'Catálogo autorizado.'):'Nenhum título disponível.';pageLabel.textContent='Página '+page;prev.disabled=page<=1;next.disabled=!data.hasNext||page>=1000;
 }).catch(function(e){status.textContent=e.message==='401'?'Entre com seu usuário e senha.':e.message==='403'?'Sua assinatura ainda não está liberada ou precisa ser renovada.':'Não foi possível consultar a biblioteca.';pageLabel.textContent=''}).then(function(){busy=false});
}
Array.prototype.forEach.call(document.querySelectorAll('[data-kind]'),function(b){b.onclick=function(){if(busy)return;kind=b.getAttribute('data-kind');page=1;search.hidden=kind==='favorites';load()}});
search.onsubmit=function(e){e.preventDefault();if(busy||kind==='favorites')return;query=document.getElementById('q').value;page=1;load()};
fetch('/api/playback/recent',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(data){if(!data||!data.items.length)return;var list=document.getElementById('recent');data.items.forEach(function(item){var card=element('article','');card.className='metric';card.appendChild(element('strong',item.title));card.appendChild(element('p','Posição: '+Math.floor(item.position/60)+' min'));var link=element('a','Continuar');link.href='player.html?id='+encodeURIComponent(item.id);card.appendChild(link);list.appendChild(card)});document.getElementById('continue-section').hidden=false}).catch(function(){});
prev.onclick=function(){if(!busy&&page>1){page--;load()}};next.onclick=function(){if(!busy&&!next.disabled){page++;load()}};load();
})();