'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createProviderStore}=require('../backend/provider/store.cjs');
const id=n=>'aaaaaaaa-aaaa-4aaa-aaaa-'+String(n).padStart(12,'0');
test('episode pagination uses numeric season and episode order and stable validated cursor',async()=>{
 const calls=[],rows=Array.from({length:41},(_,i)=>({id:id(i+1),season:1,episode:i+1,title:'Episode '+(i+1),artworkId:null}));
 const store=createProviderStore({query:async(sql,args)=>{calls.push({sql,args});return {rows:sql.includes('GROUP BY season')?[{season:1,count:41}]:args[4]===null?rows:[rows[40]]}}},{});
 const account={id:'owner',generation:'generation'};
 const first=await store.episodes(account,'Series',{season:'1'});assert.equal(first.items.length,40);
 assert.deepEqual(JSON.parse(Buffer.from(first.next,'base64url')),[1,40,'Episode 40',id(40)]);
 assert.match(calls[0].sql,/ORDER BY coalesce\(season,2147483647\),coalesce\(episode,2147483647\),title,id/);
 const second=await store.episodes(account,'Series',{season:'1',cursor:first.next});assert.equal(second.items[0].episode,41);assert.equal(second.next,null);assert.deepEqual(calls[2].args.slice(4),[1,40,'Episode 40',id(40)]);
 await assert.rejects(store.episodes(account,'Series',{cursor:'invalid'}),/Invalid cursor/);
});
