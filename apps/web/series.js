(function(){'use strict';
var id=new URLSearchParams(location.search).get('id'),status=document.getElementById('status'),select=document.getElementById('season'),episodes=document.getElementById('episodes'),seasons=[];
function element(tag,value){var e=document.createElement(tag);e.textContent=value;return e}
function render(){
 episodes.textContent='';var season=seasons[Number(select.value)];if(!season)return;
 status.textContent=season.episodes.length?'Selecione um episódio.':'Nenhum episódio disponível.';
 season.episodes.forEach(function(ep){var card=element('article','');card.className='metric';card.appendChild(element('strong','Episódio '+ep.number+' — '+ep.title));card.appendChild(element('p',ep.description));if(ep.playable){var a=element('a','Assistir');a.href='player.html?id='+encodeURIComponent(ep.id);card.appendChild(a)}else card.appendChild(element('small','Reprodução indisponível'));episodes.appendChild(card)});
}
if(!id||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)){status.textContent='Série inválida.';return}
fetch('/api/series/'+id,{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(data){
 document.getElementById('title').textContent=data.title;seasons=data.seasons;
 if(!seasons.length){status.textContent='Nenhuma temporada disponível.';return}
 seasons.forEach(function(s,i){var o=element('option','Temporada '+s.number+(s.title?' — '+s.title:''));o.value=String(i);select.appendChild(o)});
 select.hidden=false;document.getElementById('season-label').hidden=false;select.onchange=render;render();
}).catch(function(){status.textContent='Série indisponível ou assinatura não liberada.'});
})();