(function(){
'use strict';
var form=document.getElementById('subscribe'),status=document.getElementById('status'),pay=document.getElementById('pay');
var enabled=false;
function unavailable(message){enabled=false;pay.disabled=true;status.textContent=message}
function retryable(message){status.textContent=message;pay.disabled=false}
function checkoutUrl(value){
  if(typeof value!=='string'||!value.trim())throw Error('url');
  var u=new URL(value);
  if(u.protocol!=='https:'||u.username||u.password||u.port||['checkout.infinitepay.io','checkout.infinitepay.com.br'].indexOf(u.hostname)<0)throw Error('url');
  return u.href;
}
pay.disabled=true;
fetch('/api/subscriptions/readiness',{credentials:'same-origin',cache:'no-store'})
  .then(function(r){return r.ok?r.json():null})
  .then(function(r){
    if(r&&r.checkoutEnabled===true){enabled=true;pay.disabled=false;status.textContent='Pagamento processado pela InfinitePay.'}
    else unavailable('Assinaturas ainda não habilitadas. Nenhum pagamento será solicitado.');
  })
  .catch(function(){unavailable('Não foi possível verificar a disponibilidade das assinaturas. Atualize a página para consultar novamente.')});
form.addEventListener('submit',async function(event){
  event.preventDefault();
  if(!enabled||pay.disabled)return;
  var username=document.getElementById('username').value,password=document.getElementById('password').value;
  if(password!==document.getElementById('confirm').value){status.textContent='As senhas não coincidem.';return}
  var selected=form.querySelector('input[name=plan]:checked');
  if(!selected||['monthly','semiannual','annual'].indexOf(selected.value)<0){status.textContent='Escolha um plano válido.';return}
  pay.disabled=true;status.textContent='Preparando pagamento...';
  try{
    var r=await fetch('/api/subscriptions/checkout',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({username:username,password:password,plan:selected.value})});
    if(r.status===422){retryable('Confira os dados informados e tente novamente.');return}
    if(r.status===409){retryable('Não foi possível utilizar esta conta. Confira os dados de acesso.');return}
    if(r.status===429){unavailable('Limite de tentativas atingido. Aguarde antes de consultar novamente.');return}
    if(!r.ok)throw Error('checkout');
    var result=await r.json(),url=checkoutUrl(result.url);
    enabled=false;form.reset();location.assign(url);
  }catch(error){
    unavailable('Não foi possível confirmar a criação do checkout. Se você já recebeu um link de pagamento, não faça outro pedido antes de verificar a situação.');
  }
});
})();
