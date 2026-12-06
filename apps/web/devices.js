(function(){'use strict';
var status=document.getElementById('status'),panel=document.getElementById('panel'),list=document.getElementById('devices'),form=document.getElementById('confirm'),password=document.getElementById('password'),submit=document.getElementById('submit'),prev=document.getElementById('prev'),next=document.getElementById('next'),all=document.getElementById('all'),page=1,busy=false,target=null;
var names={'android-tv':'Android TV / Google TV',android:'Android','fire-tv':'Fire TV',roku:'Roku','samsung-tv':'Samsung TV','lg-tv':'LG TV',windows:'Windows',macos:'macOS',linux:'Linux',other:'Outro dispositivo',unknown:'Dispositivo não identificado'};
function el(tag,value){var e=document.createElement(tag);e.textContent=value;return e}
function date(value){var d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('pt-BR'):'—'}
function choose(value,title){if(busy)return;target=value;document.getElementById('confirm-title').textContent=title;password.value='';form.hidden=false;password.focus()}
function load(){
 if(busy)return;busy=true;prev.disabled=true;next.disabled=true;all.disabled=true;status.textContent='Carregando sessões...';
 fetch('/api/devices?page='+page,{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(data){
  list.textContent='';data.items.forEach(function(item){var card=el('article','');card.className='metric';card.appendChild(el('strong',names[item.kind]||names.unknown));card.appendChild(el('p','Perfil: '+item.profile_name));card.appendChild(el('p','Entrada: '+date(item.created_at)));card.appendChild(el('p','Válida até: '+date(item.expires_at)));
  if(item.current)card.appendChild(el('span','Sessão atual'));else{var b=el('button','Encerrar sessão');b.type='button';b.onclick=function(){choose({id:item.id},'Encerrar sessão neste dispositivo?')};card.appendChild(b)}list.appendChild(card)});
  panel.hidden=false;status.textContent=data.items.length?'Sessões conectadas.':'Nenhuma sessão nesta página.';document.getElementById('page').textContent='Página '+page;prev.disabled=page<=1;next.disabled=!data.hasNext||page>=1000;all.disabled=false;
 }).catch(function(e){panel.hidden=true;status.textContent=e.message==='401'?'Entre novamente na sua conta.':e.message==='403'?'Acesse um perfil comum para gerenciar sessões.':'Não foi possível carregar as sessões.'}).then(function(){busy=false});
}
all.onclick=function(){choose({allOthers:true},'Encerrar todas as outras sessões?')};
document.getElementById('cancel').onclick=function(){if(!busy){form.hidden=true;target=null;password.value=''}};
form.onsubmit=function(e){e.preventDefault();if(busy||!target)return;busy=true;submit.disabled=true;var body=Object.assign({},target,{password:password.value});password.value='';
 fetch('/api/devices/revoke',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(){target=null;form.hidden=true;page=1;busy=false;load()}).catch(function(e){status.textContent=e.message==='403'?'Senha inválida ou acesso restrito.':e.message==='429'?'Muitas tentativas. Aguarde cinco minutos.':'Não foi possível encerrar a sessão.';busy=false}).then(function(){submit.disabled=false});
};
prev.onclick=function(){if(!busy&&page>1){page--;load()}};next.onclick=function(){if(!busy&&!next.disabled){page++;load()}};load();
})();