'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createSigmaClient}=require('../backend/sigma/client.cjs');
const {diagnose}=require('../backend/sigma/diagnose.cjs');
test('Sigma diagnostic uses only four documented GET routes and never exposes private fields',async()=>{
 const routes=[];
 const client=createSigmaClient({token:'test-only-token',delay:async()=>{},fetchImpl:async(url,options)=>{
  routes.push(new URL(url).pathname);assert.equal(options.method,'GET');
  return {ok:true,status:200,headers:new Headers(),json:async()=>({data:[],meta:{current_page:1,last_page:1},password:'private',token:'private',playlist:'private'})};
 }});
 const report=await diagnose(client);assert.equal(report.ok,true);assert.equal(routes.length,4);
 assert.deepEqual(routes.map(p=>p.split('/').pop()),['me','dns','servers','packages']);assert.doesNotMatch(JSON.stringify(report),/private|password|token|playlist/);
});
test('diagnostic reports known status only, preserves failed outcome and omits network error details',async()=>{
 const client=createSigmaClient({token:'test-only-token',delay:async()=>{},fetchImpl:async()=>{throw Error('secret upstream detail')}});
 const result=await diagnose(client);assert.equal(result.ok,false);assert.equal(result.checks.length,4);assert.doesNotMatch(JSON.stringify(result),/secret|upstream/);
});
