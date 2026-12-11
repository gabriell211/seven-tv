(function(){'use strict';
var ua=navigator.userAgent||'';
if(!/SevenTV Android TV|Tizen|webOS|web0s|Smart-TV|NetCast|Android TV|Google TV|AFT[A-Z0-9]+/i.test(ua))return;
if(/webOS|web0s|NetCast/i.test(ua))document.addEventListener('keydown',function(e){
 if(e.keyCode!==461)return;
 if(window.SevenTVUI&&window.SevenTVUI.dismissDetails&&window.SevenTVUI.dismissDetails()){e.preventDefault();return}
 if(window.SevenTVClosePlayer&&window.SevenTVClosePlayer()){e.preventDefault();return}
 var home=document.querySelector('[data-nav="home"]');
 if(home&&document.body.getAttribute('data-view')!=='home'){e.preventDefault();home.click();home.focus();return}
 e.preventDefault();window.close();
},true);
function nodes(){var scope=document.querySelector('[data-focus-scope]:not([hidden])')||document;return Array.prototype.filter.call(scope.querySelectorAll('a[href],button,input,select,textarea,video[controls],[tabindex="0"]'),function(el){return !el.disabled&&!el.closest('[hidden]')&&el.getClientRects().length>0&&el.tabIndex>=0})}
function center(el){var r=el.getBoundingClientRect();return {x:(r.left+r.right)/2,y:(r.top+r.bottom)/2}}
document.addEventListener('keydown',function(e){
 if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey)return;
 var directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]},direction=directions[e.key];if(!direction)return;
 var active=document.activeElement;
 if(active&&/^(INPUT|TEXTAREA|SELECT|VIDEO)$/.test(active.tagName)){
  if(active.tagName!=='INPUT'||['text','password','search','number','email','tel','url',''].indexOf(active.type)>=0)return;
 }
 var items=nodes();
 if(items.indexOf(active)<0){if(items[0]){e.preventDefault();items[0].focus()}return}
 var start=center(active),best=null,score=Infinity;
 items.forEach(function(item){
  if(item===active)return;var c=center(item),dx=c.x-start.x,dy=c.y-start.y,forward=dx*direction[0]+dy*direction[1],cross=Math.abs(dx*direction[1]-dy*direction[0]);
  if(forward<=1)return;var distance=forward+cross*2.5;if(distance<score){score=distance;best=item}
 });
 if(best){e.preventDefault();best.focus();best.scrollIntoView({block:'nearest',inline:'nearest'})}
});
if(document.activeElement===document.body){var first=nodes()[0];if(first)first.focus()}
})();
