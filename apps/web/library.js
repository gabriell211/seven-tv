(function(){'use strict';
var kind='',query='',page=1,busy=false,status=document.getElementById('status'),results=document.getElementById('results'),prev=document.getElementById('prev'),next=document.getElementById('next'),pageLabel=document.getElementById('page');
function element(tag,value){var e=document.createElement(tag);e.textContent=value;return e}
function load(){
 if(busy)return;busy=true;prev.disabled=true;next.disabled=true;results.textContent='';status.textContent='Carregando...';
 fetch('/api/catalog?kind='+encodeURIComponent(kind)+'&q='+encodeURIComponent(query)+'&page='+page,{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(data){
  data.items.forEach(function(item){var card=element('article','');card.className='metric';card.appendChild(element('strong',item.title));card.appendChild(element('p',item.category));card.appendChild(element('p',item.description));if(item.playable===true){var link=element('a','Assistir');link.href='player.html?id='+encodeURIComponent(item.id);card.appendChild(link)}else{card.appendChild(element('small','Reprodução ainda indisponível'))};results.appendChild(card)});
  status.textContent=data.items.length?'Catálogo autorizado.':'Nenhum título disponível.';pageLabel.textContent='Página '+page;prev.disabled=page<=1;next.disabled=!data.hasNext||page>=1000;
 }).catch(function(e){status.textContent=e.message==='401'?'Entre com seu usuário e senha.':e.message==='403'?'Sua assinatura ainda não está liberada ou precisa ser renovada.':'Não foi possível consultar a biblioteca.';pageLabel.textContent=''}).then(function(){busy=false});
}
Array.prototype.forEach.call(document.querySelectorAll('[data-kind]'),function(b){b.onclick=function(){if(busy)return;kind=b.getAttribute('data-kind');page=1;load()}});
document.getElementById('search').onsubmit=function(e){e.preventDefault();if(busy)return;query=document.getElementById('q').value;page=1;load()};
fetch('/api/playback/recent',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(data){if(!data||!data.items.length)return;var list=document.getElementById('recent');data.items.forEach(function(item){var card=element('article','');card.className='metric';card.appendChild(element('strong',item.title));card.appendChild(element('p','Posição: '+Math.floor(item.position/60)+' min'));var link=element('a','Continuar');link.href='player.html?id='+encodeURIComponent(item.id);card.appendChild(link);list.appendChild(card)});document.getElementById('continue-section').hidden=false}).catch(function(){});
prev.onclick=function(){if(!busy&&page>1){page--;load()}};next.onclick=function(){if(!busy&&!next.disabled){page++;load()}};load();
})();