'use strict';
const {Pool}=require('pg');
const {createSigmaClient}=require('./client.cjs');
const {mapPlans}=require('./plans.cjs');
const {createServerDnsResolver}=require('./dns.cjs');
const {createProvisioner}=require('./provision.cjs');
const {createProvisionStore}=require('./provision-store.cjs');
const {createMembershipSync}=require('./sync.cjs');
const {createSyncStore}=require('./sync-store.cjs');
const {createWorkerStore}=require('./worker-store.cjs');
const {createWorker}=require('./worker.cjs');
async function main(){
 if(!process.env.DATABASE_URL)throw Error('Database not configured');
 const pool=new Pool({connectionString:process.env.DATABASE_URL,max:4,connectionTimeoutMillis:5000,statement_timeout:10000});
 try{
  const store=createWorkerStore(pool);
  if(process.argv.includes('--check')){if(!await store.ready())process.exitCode=1;return}
  if(process.env.SEVEN_TV_PROVISIONING_ENABLED!=='true')throw Error('Provisioning not enabled');
  const client=createSigmaClient(),plans=mapPlans(),dnsResolver=createServerDnsResolver({client});
  const provisioner=createProvisioner({client,plans,dnsResolver,store:createProvisionStore(pool)});
  const sync=createMembershipSync({client,store:createSyncStore(pool)});
  const worker=createWorker({client,plans,dnsResolver,provisioner,sync,store,logger:message=>console.error(message)});
  const controller=new AbortController(),stop=()=>{worker.stop();controller.abort()};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  try{await worker.run(controller.signal)}finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop)}
 }finally{await pool.end()}
}
if(require.main===module)main().catch(()=>{console.error('Seven TV worker startup failed');process.exitCode=1});
module.exports={main};
