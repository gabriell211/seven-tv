(function(){'use strict';
var form=document.getElementById('subscribe'),status=document.getElementById('status'),pay=document.getElementById('pay');
var enabled=false;
// Only a configured server can explicitly advertise checkout readiness.
fetch('/api/subscriptions/readiness',{credentials:'same-origin',cache:'no-store'}).then(function(r){return r.ok?r.json():null}).then(function(r){if(r&&r.checkoutEnabled===true){enabled=true;pay.disabled=false;status.textContent='Pagamento processado pela InfinitePay.'}}).catch(function(){});
form.addEventListener('submit',function(event){
  event.preventDefault();
  if(!enabled||pay.disabled)return;
  var username=document.getElementById('username').value,password=document.getElementById('password').value;
  if(password!==document.getElementById('confirm').value){status.textContent='As senhas não coincidem.';return}
  var plan=form.querySelector('input[name=plan]:checked').value;
  pay.disabled=true;status.textContent='Preparando pagamento...';
  fetch('/api/subscriptions/checkout',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({username:username,password:password,plan:plan})}).then(function(r){if(!r.ok)throw Error('checkout');return r.json()}).then(function(r){var u=new URL(r.url);if(u.protocol!=='https:'||u.username||u.password||u.port||['checkout.infinitepay.io','checkout.infinitepay.com.br'].indexOf(u.hostname)<0)throw Error('url');form.reset();location.assign(u.href)}).catch(function(){status.textContent='Não foi possível preparar o pagamento. Nenhuma confirmação de pagamento foi recebida.';pay.disabled=false});
});
})();