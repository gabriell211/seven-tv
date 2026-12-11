(function(){
'use strict';
function el(tag,text,cls){var n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n}
function image(item,cls){
 var box=el('span','',cls||'artwork'),fallback=el('span',item.kind==='live'?'▣':'7','artwork-fallback');fallback.appendChild(el('small','SEVEN TV'));box.appendChild(fallback);
 if(typeof item.artwork==='string'&&/^\/api\/provider\/items\/[a-f0-9-]{36}\/art$/.test(item.artwork)){var img=el('img');img.alt='';img.loading='lazy';img.decoding='async';img.referrerPolicy='no-referrer';img.onload=function(){fallback.hidden=true};img.onerror=function(){img.remove();fallback.hidden=false};img.src=item.artwork;box.appendChild(img)}return box;
}
var paths={home:'M3 10 12 3l9 7v10H5V10m4 10v-7h6v7',live:'M4 6h16v13H4zM8 2l4 4 4-4',movies:'M3 8h18v13H3zM3 8l-1-4 18-3 1 5M7 3l3 4m4-5 3 4',series:'M3 4h18v14H3zM8 22h8m-4-4v4',kids:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M8 9h.01M16 9h.01M7 14q5 6 10 0',sports:'M7 2h10v8q0 6-5 6t-5-6zM7 4H3v4q0 5 5 5m9-9h4v4q0 5-5 5m-4 3v5m-5 0h10',favorites:'M12 21 3 12C-3 4 7-1 12 6 17-1 27 4 21 12z',watchlist:'M12 3v18M3 12h18',settings:'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M9 2h6l1 4 4 1 2 5-3 3v5l-5 2-3-3H6l-4-5 2-4V5z',search:'M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16m6-2 6 6',bell:'M5 17h14l-2-4V8a5 5 0 0 0-10 0v5zM10 21h4',user:'M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10M3 22q0-9 9-9t9 9'};
function icon(name){var span=el('span','','nav-icon');span.setAttribute('aria-hidden','true');span.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[name]||paths.movies)+'"/></svg>';return span}
function render(data,callbacks){
 var root=document.getElementById('home-view');root.textContent='';
 var slides=data.movies.concat(data.series).filter(function(i){return i.artwork}).slice(0,6),selected=0;
 var hero=el('section','','home-hero'),art=el('div','','hero-art'),copy=el('div','','hero-copy'),dots=el('div','','hero-dots');hero.setAttribute('aria-label','Destaques');hero.appendChild(art);hero.appendChild(copy);
 function show(index){selected=(index+slides.length)%slides.length;var item=slides[selected];art.textContent='';copy.textContent='';dots.textContent='';
  if(!item){copy.appendChild(el('span','SEVEN TV','hero-tag'));copy.appendChild(el('h1','Seu próximo play começa aqui'));copy.appendChild(el('p',data.state==='loading'?'Preparando seus canais, filmes e séries...':'Explore a sua biblioteca.'));return}
  art.appendChild(image(item));copy.appendChild(el('span',item.kind==='series'?'Série em destaque':'Filme em destaque','hero-tag'));copy.appendChild(el('h1',item.title));copy.appendChild(el('p',item.category||'Disponível na sua biblioteca'));
  var actions=el('div','','hero-actions'),watch=el('button',item.episodeCount?'Ver episódios':'▶ Assistir agora','primary'),info=el('button','Mais informações','quiet');watch.type=info.type='button';watch.onclick=function(){callbacks.open(item,watch)};info.onclick=function(){details(item,callbacks,info)};actions.appendChild(watch);actions.appendChild(info);copy.appendChild(actions);
  slides.forEach(function(s,i){var dot=el('button','','hero-dot');dot.type='button';dot.setAttribute('aria-label','Destaque '+(i+1));dot.setAttribute('aria-pressed',String(i===selected));dot.onclick=function(){show(i)};dots.appendChild(dot)});
 }
 hero.appendChild(dots);if(slides.length>1){['Anterior','Próximo'].forEach(function(label,i){var arrow=el('button',i?'›':'‹','hero-arrow '+(i?'right':'left'));arrow.type='button';arrow.setAttribute('aria-label',label+' destaque');arrow.onclick=function(){show(selected+(i?1:-1))};hero.appendChild(arrow)})}show(0);root.appendChild(hero);
 var shortcuts=el('nav','','home-shortcuts');shortcuts.setAttribute('aria-label','Explorar');
 [['live','Canais ao vivo',data.counts.live+' canais'],['movies','Filmes',data.counts.movies+' títulos'],['series','Séries',data.counts.series+' séries'],['sports','Esportes','Canais e competições'],['kids','Infantil','Filmes e desenhos']].forEach(function(entry){var b=el('button','','shortcut '+entry[0]);b.type='button';b.appendChild(icon(entry[0]));var text=el('span');text.appendChild(el('strong',entry[1]));text.appendChild(el('small',entry[2]));b.appendChild(text);b.onclick=function(){callbacks.navigate(entry[0])};shortcuts.appendChild(b)});root.appendChild(shortcuts);
 function row(title,items,view,mode){if(!items.length)return;var section=el('section','','home-section'),heading=el('div','','home-section-heading');heading.appendChild(el('h2',title));if(view){var all=el('button','Ver todos ›','text-button');all.type='button';all.onclick=function(){callbacks.navigate(view)};heading.appendChild(all)}section.appendChild(heading);var rail=el('div','','home-rail '+(mode||''));
  items.forEach(function(item){var button=el('button','','home-card');button.type='button';button.appendChild(image(item));var caption=el('span','','home-card-caption');caption.appendChild(el('strong',mode==='continue'&&item.seriesTitle?item.seriesTitle:item.title));
   if(mode==='continue'){var progress=el('progress');progress.max=item.duration;progress.value=item.resumeAt;progress.setAttribute('aria-label','Progresso de '+item.title);caption.appendChild(progress);caption.appendChild(el('small',(item.episode?'T'+item.season+' · Episódio '+item.episode+' · ':'')+Math.floor(item.resumeAt/60)+' min assistidos'))}
   button.appendChild(caption);button.onclick=function(){callbacks.open(item,button)};rail.appendChild(button)});section.appendChild(rail);root.appendChild(section);
 }
 row('Canais em destaque',data.channels,'live','channels');row('Continuar assistindo',data.continueWatching||[],null,'continue');row('Filmes em alta',data.movies,'movies');row('Séries populares',data.series,'series');
 if(data.state==='loading')root.appendChild(el('p','Atualizando a biblioteca...','home-note'));
}
var dismissDetails=function(){return false};
function details(item,callbacks,previous){
 var dialog=document.getElementById('details-panel');dialog.textContent='';dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.appendChild(image(item));var text=el('div','','details-copy');text.appendChild(el('h2',item.title));text.appendChild(el('p',item.category||''));if(item.episodeCount)text.appendChild(el('p',item.episodeCount+' episódios na biblioteca'));
 var metadata=el('div','','title-metadata');metadata.setAttribute('aria-live','polite');metadata.appendChild(el('p','Carregando informações...'));text.appendChild(metadata);
 var cancelled=false,controller=new AbortController();function hide(){cancelled=true;controller.abort();dialog.hidden=true}
 var watch=el('button',item.episodeCount?'Ver episódios':'Assistir agora','primary'),close=el('button','Fechar informações','quiet');watch.type=close.type='button';watch.onclick=function(){hide();callbacks.open(item,previous)};close.onclick=function(){hide();if(previous&&document.contains(previous))previous.focus()};dismissDetails=function(){if(dialog.hidden)return false;close.onclick();return true};text.appendChild(watch);text.appendChild(close);dialog.appendChild(text);dialog.hidden=false;close.focus();
 fetch('/api/provider/items/'+encodeURIComponent(item.id)+'/info',{credentials:'same-origin',signal:controller.signal}).then(function(r){if(!r.ok)throw Error('metadata');return r.json()}).then(function(data){
  if(cancelled)return;metadata.textContent='';if(!data.available){metadata.appendChild(el('p','Este título ainda não tem informações adicionais no servidor.'));return}
  var badges=[];if(data.year)badges.push(data.year);if(data.durationMinutes)badges.push(data.durationMinutes+' min'+(item.episodeCount?' por episódio':''));if(data.rating)badges.push('★ '+data.rating+'/10');if(data.age)badges.push(data.age);if(badges.length)metadata.appendChild(el('p',badges.join(' · '),'metadata-badges'));
  if(data.synopsis)metadata.appendChild(el('p',data.synopsis,'metadata-synopsis'));
  [['Gênero',data.genre],['Elenco',data.cast],['Direção',data.director],['País',data.country]].forEach(function(entry){if(!entry[1])return;var line=el('p','');line.appendChild(el('strong',entry[0]+': '));line.appendChild(document.createTextNode(entry[1]));metadata.appendChild(line)});
 }).catch(function(){if(!cancelled)metadata.textContent='Não foi possível carregar as informações. Tente novamente.'});
}
window.SevenTVUI={image:image,icon:icon,renderHome:render,showDetails:details,dismissDetails:function(){return dismissDetails()}};
})();
