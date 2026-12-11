(function(){
'use strict';
var status=document.getElementById('status'),refresh=document.getElementById('refresh'),library=document.getElementById('library'),busy=false,timer=null,polls=0;
var messages={
 none:'Nenhum pedido encontrado nesta conta.',
 awaiting_payment:'Aguardando confirmação da InfinitePay. Não faça outro pagamento enquanto confere a situação do pedido.',
 activating:'Pagamento confirmado. Estamos ativando sua assinatura.',
 review:'Pagamento confirmado. A ativação precisa de uma conferência pelo atendimento. Não faça outro pagamento.',
 active:'Sua assinatura está ativa. Você já pode abrir a biblioteca.',
 inactive:'A ativação foi processada, mas o acesso ainda não está disponível. Consulte novamente ou fale com o atendimento.'
};
async function load(){
 if(busy)return;
 clearTimeout(timer);busy=true;refresh.disabled=true;library.hidden=true;
 try{
  var response=await fetch('/api/subscriptions/orders/latest',{credentials:'same-origin',cache:'no-store'});
  if(response.status===401){status.textContent='Entre com a conta usada na assinatura para consultar seu pedido.';return}
  if(!response.ok)throw Error('status');
  var result=await response.json();
  if(!Object.prototype.hasOwnProperty.call(messages,result.state))throw Error('state');
  status.textContent=messages[result.state];
  library.hidden=result.state!=='active';
  if(['awaiting_payment','activating','inactive'].indexOf(result.state)>=0&&polls++<18)timer=setTimeout(load,10000);
 }catch{status.textContent='Não foi possível consultar seu pedido. Tente consultar novamente. Esta mensagem não confirma nem cancela um pagamento.'}
 finally{busy=false;refresh.disabled=false}
}
refresh.addEventListener('click',function(){polls=0;load()});
window.addEventListener('pagehide',function(){clearTimeout(timer)});
load();
})();
