(function(){'use strict';
var qr=document.getElementById('subscribe-qr'),status=document.getElementById('qr-status'),form=document.getElementById('login'),submit=document.getElementById('login-submit'),loginStatus=document.getElementById('login-status'),enabled=false,provider=false;
function ready(){if(qr.naturalWidth>0){qr.hidden=false;status.textContent='Escaneie com seu celular para falar pelo WhatsApp e assinar o Seven TV.'}}
qr.addEventListener('load',ready);if(qr.complete)ready();
qr.addEventListener('error',function(){qr.hidden=true});
function showAccount(data){
  loginStatus.textContent=data.streamingEnabled?'Conta conectada.':'Conta conectada. A liberação do conteúdo ainda não está disponível.';
  form.reset();
  fetch('/api/subscriptions/me',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(m){if(m&&m.eligible===true){var a=document.createElement('a');a.href='profiles.html';a.textContent='Escolher perfil';loginStatus.textContent='Assinatura verificada. ';loginStatus.appendChild(a)}else if(m){loginStatus.textContent='Conta conectada. Assinatura ainda não liberada.'}}).catch(function(){});
}
fetch('/api/auth/readiness',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(r){if(r&&r.loginEnabled===true){provider=r.providerLoginEnabled===true;enabled=true;submit.disabled=false;loginStatus.textContent='Informe seu usuário e senha.';form.action=provider?'/api/provider/login':'/api/auth/login';return fetch(provider?'/api/provider/me':'/api/auth/me',{credentials:'same-origin',cache:'no-store'}).then(function(m){return m.ok?m.json():null}).then(function(m){if(m){if(provider)location.replace('tv.html');else showAccount(m)}})}}).catch(function(){});
form.addEventListener('submit',function(e){
  e.preventDefault();if(!enabled||submit.disabled)return;
  submit.disabled=true;loginStatus.textContent='';
  var username=document.getElementById('username').value,password=document.getElementById('password').value;
  fetch(provider?'/api/provider/login':'/api/auth/login',{method:'POST',mode:'same-origin',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Seven-TV-Login':'1'},body:JSON.stringify({username:username,password:password})}).then(function(r){
    if(!r.ok){
      var message=r.status===401?'Usuário ou senha inválidos.':r.status===429?'Muitas tentativas. Aguarde um minuto.':r.status===403?'Não foi possível validar a origem do aplicativo.':'Acesso temporariamente indisponível (HTTP '+r.status+').';
      return r.json().catch(function(){return null}).then(function(body){
        if(body&&body.code==='provider_denied')message='O servidor do fornecedor recusou o acesso. Contate o suporte.';
        if(body&&body.code==='provider_busy')message='Servidor ocupado. Tente novamente em instantes.';
        loginStatus.textContent=message;return null;
      });
    }return r.json()
  }).then(function(r){if(r){if(provider){form.reset();location.replace('tv.html')}else showAccount(r)}}).catch(function(){loginStatus.textContent='Não foi possível conectar.'}).then(function(){submit.disabled=false});
});
})();
