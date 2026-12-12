'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync(require.resolve('../apps/web/tv-navigation.js'),'utf8');
test('LG remote moves through login inputs and invokes official media keys',()=>{
 const handlers=[],actions=[];
 const document={body:{getAttribute:()=> 'home'},addEventListener:(_name,fn)=>handlers.push(fn),querySelector:()=>null,querySelectorAll:selector=>selector.startsWith('[data-focus-scope]')?[]:items};
 const make=(tag,y,type)=>({tagName:tag,type,tabIndex:0,disabled:false,closest:()=>null,getClientRects:()=>[{}],getBoundingClientRect:()=>({left:0,right:100,top:y,bottom:y+20}),focus(){document.activeElement=this},scrollIntoView(){},click(){actions.push('click')}});
 const items=[make('INPUT',0,'text'),make('INPUT',40,'password'),make('BUTTON',80)];
 document.activeElement=items[0];
 const window={SevenTVRemoteMedia:key=>{actions.push(key);return true},SevenTVClosePlayer:()=>{actions.push('back');return true}};
 vm.runInNewContext(source,{navigator:{userAgent:'webOS'},window,document});
 function key(code){const e={key:'Unidentified',keyCode:code,preventDefault(){this.defaultPrevented=true}};handlers.forEach(fn=>fn(e));return e}
 key(40);assert.equal(document.activeElement,items[1]);
 key(40);assert.equal(document.activeElement,items[2]);
 key(13);key(415);key(19);key(417);key(412);key(413);key(461);
 assert.deepEqual(actions,['click','play','pause','forward','rewind','stop','back']);
 key(38);assert.equal(document.activeElement,items[1]);
});
