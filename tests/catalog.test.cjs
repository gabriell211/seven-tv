const test=require('node:test'),assert=require('node:assert/strict'),C=require('../apps/web/catalog.js');
test('categorias',()=>{assert.ok(C.filter(C.items,'live','',[]).every(i=>i.type==='live'));assert.ok(C.filter(C.items,'kids','',[]).every(i=>i.group==='kids'))});
test('busca com acentos',()=>assert.equal(C.filter(C.items,'search','noticias',[])[0].id,'live-1'));
test('favoritos e remoção',()=>{const list=C.toggle([],'movie-1');assert.equal(C.filter(C.items,'favorites','',list).length,1);assert.deepEqual(C.toggle(list,'movie-1'),[])});
test('armazenamento inválido',()=>{assert.deepEqual(C.readFavorites('{'),[]);assert.deepEqual(C.readFavorites('["missing",1,"movie-1"]'),['movie-1'])});
test('somente demonstração tem URL',()=>assert.equal(C.items.filter(i=>i.url).length,1));