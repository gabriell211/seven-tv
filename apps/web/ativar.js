(function(){'use strict';
var form=document.getElementById('activate'),status=document.getElementById('status'),button=document.getElementById('submit'),password=document.getElementById('password'),code=document.getElementById('code');
fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error();button.disabled=false;status.textContent='Confira o código exibido na TV.'}).catch(function(){status.textContent='Entre na sua conta primeiro.'});
form.onsubmit=function(e){
 e.preventDefault();if(button.disabled)return;button.disabled=true;
 var body={code:code.value.trim().toUpperCase(),password:password.value};password.value='';
 fetch('/api/pairing/approve',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){if(!r.ok)throw Error(String(r.status));status.textContent='Televisão autorizada. Aguarde a confirmação no aparelho.';code.value=''}).catch(function(e){button.disabled=false;status.textContent=e.message==='429'?'Muitas tentativas. Aguarde cinco minutos.':e.message==='403'?'Senha inválida.':'Código inválido, expirado ou indisponível.'});
};
})();