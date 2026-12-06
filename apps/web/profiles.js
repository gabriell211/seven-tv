(function(){'use strict';
var list=document.getElementById('profiles'),status=document.getElementById('status'),create=document.getElementById('create-form'),select=document.getElementById('select-form'),password=document.getElementById('select-password'),pending=null,busy=false;
function el(tag,value){var node=document.createElement(tag);node.textContent=value;return node}
function post(url,body){return fetch(url,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()})}
function fail(e){status.textContent=e.message==='403'?'Senha inválida ou perfil indisponível.':e.message==='429'?'Muitas tentativas. Tente novamente em cinco minutos.':e.message==='409'?'Limite de perfis atingido ou cadastro em conflito.':'Não foi possível concluir.';busy=false}
function choose(item,secret){if(busy)return;busy=true;var body={id:item.id};if(secret!==undefined)body.password=secret;post('/api/profiles/select',body).then(function(){location.assign('biblioteca.html')}).catch(fail)}
function load(){
 fetch('/api/profiles',{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(data){
  list.textContent='';data.items.forEach(function(item){
   var b=el('button',item.name+(item.kids?' • Infantil':''));b.className='metric';b.type='button';
   b.setAttribute('aria-label',item.name+(item.kids?' — perfil infantil':' — perfil comum'));
   b.onclick=function(){if(busy)return;if(item.id===data.active){location.assign('biblioteca.html');return}if(item.kids){choose(item);return}pending=item;password.value='';document.getElementById('selected-name').textContent=item.name;select.hidden=false;password.focus()};list.appendChild(b);
  });create.hidden=data.items.length>=5;status.textContent='Escolha um perfil. '+data.items.length+' de 5 utilizados.';busy=false;
 }).catch(fail)
}
select.onsubmit=function(e){e.preventDefault();if(pending){var secret=password.value;password.value='';choose(pending,secret)}};
document.getElementById('cancel').onclick=function(){pending=null;password.value='';select.hidden=true};
create.onsubmit=function(e){e.preventDefault();if(busy)return;busy=true;var p=document.getElementById('password'),body={name:document.getElementById('name').value,kids:document.getElementById('kids').checked,password:p.value};p.value='';post('/api/profiles',body).then(function(){create.reset();load()}).catch(fail)};
load();
})();