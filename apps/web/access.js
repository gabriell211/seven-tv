(function(){'use strict';
var qr=document.getElementById('subscribe-qr'),status=document.getElementById('qr-status'),form=document.getElementById('login');
function ready(){if(qr.naturalWidth>0){qr.hidden=false;status.textContent='Escaneie com seu celular e escolha sua assinatura.'}}
qr.addEventListener('load',ready);if(qr.complete)ready();
qr.addEventListener('error',function(){qr.hidden=true});
form.addEventListener('submit',function(e){e.preventDefault()});
})();