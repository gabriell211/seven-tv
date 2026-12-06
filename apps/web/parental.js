(function(){'use strict';
var form=document.getElementById('parental'),enabled=document.getElementById('enabled'),age=document.getElementById('age'),pin=document.getElementById('pin'),password=document.getElementById('password'),newPin=document.getElementById('new-pin'),save=document.getElementById('save'),status=document.getElementById('status'),hasPin=false;
function render(data){
 hasPin=data.hasPin===true;enabled.checked=hasPin?data.enabled:true;enabled.disabled=!hasPin;age.value=String(data.maxAge);
 document.getElementById('pin-label').textContent=hasPin?'PIN atual':'Crie um PIN de seis dígitos';
 document.getElementById('new-label').hidden=!hasPin;newPin.hidden=!hasPin;
 password.value='';pin.value='';newPin.value='';save.disabled=false;
}
fetch('/api/parental',{credentials:'same-origin',cache:'no-store'}).then(function(r){if(!r.ok)throw Error();return r.json()}).then(function(data){render(data);status.textContent='Informe suas credenciais para alterar as restrições.'}).catch(function(){status.textContent='Entre novamente na sua conta.'});
form.onsubmit=function(e){
 e.preventDefault();if(save.disabled)return;
 var body={enabled:enabled.checked,maxAge:Number(age.value),password:password.value,pin:pin.value};
 if(hasPin&&newPin.value)body.newPin=newPin.value;
 save.disabled=true;status.textContent='Salvando...';
 fetch('/api/parental',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(function(r){if(!r.ok)throw Error(String(r.status));return r.json()}).then(function(data){render(data);status.textContent='Restrições salvas.'}).catch(function(e){password.value='';pin.value='';newPin.value='';save.disabled=false;status.textContent=e.message==='429'?'Muitas tentativas. Tente em cinco minutos.':e.message==='403'?'Senha ou PIN inválido.':'Não foi possível salvar as restrições.'});
};
})();