'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const connectionString=process.env.SEVEN_TV_TEST_DATABASE_URL;
test('PostgreSQL: payment, exclusive provisioning, reconciliation and worker health',{skip:!connectionString},async t=>{
 // Fail before connecting unless the caller explicitly selects a disposable test DB.
 const url=new URL(connectionString);
 assert.match(url.pathname,/^\/seven_tv_test(?:_[a-z0-9]+)?$/);
 const {Pool}=require('../../backend/node_modules/pg');
 const {migrate}=require('../../backend/db/migrate.cjs');
 const {createPostgresOrders}=require('../../backend/payments/postgres-orders.cjs');
 const {createPaymentService}=require('../../backend/payments/payment-service.cjs');
 const {createProvisioner}=require('../../backend/sigma/provision.cjs');
 const {createProvisionStore}=require('../../backend/sigma/provision-store.cjs');
 const {createMembershipSync}=require('../../backend/sigma/sync.cjs');
 const {createSyncStore}=require('../../backend/sigma/sync-store.cjs');
 const {createWorkerStore}=require('../../backend/sigma/worker-store.cjs');
 const {createOrderStatus}=require('../../backend/payments/order-status.cjs');
 const {createCatalog}=require('../../backend/catalog/read-model.cjs');
 const {SigmaError}=require('../../backend/sigma/client.cjs');
 const previous=process.env.DATABASE_URL;process.env.DATABASE_URL=connectionString;
 try{await migrate();await migrate()}finally{if(previous===undefined)delete process.env.DATABASE_URL;else process.env.DATABASE_URL=previous}
 const pool=new Pool({connectionString,max:8});t.after(()=>pool.end());
 const orders=createPostgresOrders(pool),status=createOrderStatus(pool);
 const plans=Object.fromEntries(['monthly','semiannual','annual'].map((code,i)=>[code,{serverId:'s',packageId:'p'+i,duration:i+1,durationIn:'unit'}]));
 const remote=new Map();let mutations=0;
 const client={
  packages:async()=>({data:Object.values(plans).map(p=>({id:p.packageId,server_id:'s',status:'ACTIVE',is_trial:'NO',is_adult:false,duration:p.duration,duration_in:'unit',connections:1})),meta:{current_page:1,last_page:1}}),
  servers:async()=>({data:[{id:'s',status:'ACTIVE'}],meta:{current_page:1,last_page:1}}),
  ownDns:async()=>({data:[{server_id:'s',dns:'https://stream.example.com',inherited_dns:'https://general.example.com'}]}),
  customerByUsername:async()=>{throw new SigmaError(404)},
  createCustomer:async body=>{mutations++;const m={id:randomUUID(),username:body.username,server_id:'s',package_id:body.package_id,status:'ACTIVE',is_trial:'NO',package_is_adult:false,expires_at:new Date(Date.now()+86400000).toISOString()};remote.set(m.id,m);return {data:m}},
  customer:async id=>({data:remote.get(id)})
 };
 const makeProvisioner=(overrides={})=>createProvisioner({client:{...client,...overrides},plans,store:createProvisionStore(pool)});
 async function account(){const id=randomUUID();await pool.query('INSERT INTO seven_tv_accounts(id,username,password_hash) VALUES($1,$2,$3)',[id,'u'+id.replaceAll('-','').slice(0,20),'test-only']);return id}
 async function paid(accountId){const id='seventv_'+randomUUID().replaceAll('-','');await orders.insert({id,accountId,plan:'monthly',amount:2500});await orders.recordVerifiedPayment({orderId:id,transactionId:randomUUID(),slug:randomUUID(),expectedAmount:2500});return id}
 await t.test('verified webhook queues once, activation grants access, status stays account scoped',async()=>{
  const accountId=await account();let paymentChecks=0;
  const service=createPaymentService({orders,credentials:{apiKey:'test-not-real',handle:'test',siteUrl:'https://tv.example.test'},fetchImpl:async endpoint=>({ok:true,json:async()=>endpoint.endsWith('/links')?{url:'https://checkout.infinitepay.io/test'}:(paymentChecks++,{success:true,paid:true,amount:2500})})});
  const order=await service.checkout({accountId,plan:'monthly'});
  assert.equal((await status.latest(accountId)).state,'awaiting_payment');
  const event={orderId:order.orderId,transactionId:randomUUID(),slug:'test-invoice'};
  assert.deepEqual(await service.reconcile(event),{verified:true});assert.deepEqual(await service.reconcile(event),{verified:true});
  assert.equal(paymentChecks,2);assert.equal((await status.latest(accountId)).state,'activating');
  assert.equal((await makeProvisioner().runOnce()).state,'completed');assert.equal(mutations,1);
  assert.equal((await makeProvisioner().runOnce()).state,'idle');
  assert.equal((await status.latest(accountId)).state,'active');assert.equal((await createCatalog(pool).membership(accountId)).eligible,true);
  assert.deepEqual(await status.latest(await account()),{state:'none'});
  const membership=(await pool.query('SELECT * FROM seven_tv_sigma_memberships WHERE account_id=$1',[accountId])).rows[0];
  assert.equal(membership.remote_status,'ACTIVE');assert.ok(membership.verified_at);assert.equal('password' in membership,false);
 });
 await t.test('profile history ranks episodes by latest watch and preserves profile isolation',async()=>{
  const {createPlaybackStore}=require('../../backend/playback/store.cjs');
  const store=createPlaybackStore(pool),owner=await account(),profile=randomUUID(),show=randomUUID(),season=randomUUID(),a=randomUUID(),b=randomUUID();
  await pool.query("INSERT INTO seven_tv_sigma_memberships(account_id,sigma_customer_id,sigma_username,server_id,package_id,expires_at,remote_status,verified_at) VALUES($1,$2,$2,'s','p',now()+interval '1 day','ACTIVE',now())",[owner,randomUUID()]);
  await pool.query("INSERT INTO seven_tv_profiles(id,account_id,slot,name) VALUES($1,$2,2,'Outro')",[profile,owner]);
  for(const id of [show,a,b])await pool.query("INSERT INTO seven_tv_catalog(id,kind,title,rights_reference,published,rights_from,rights_until) VALUES($1,'series','Sul','test',true,now()-interval '1 day',now()+interval '1 day')",[id]);
  await pool.query("INSERT INTO seven_tv_seasons(id,series_id,number) VALUES($1,$2,1)",[season,show]);
  await pool.query("INSERT INTO seven_tv_episodes(catalog_id,season_id,number) VALUES ($1,$3,2),($2,$3,3)",[a,b,season]);
  await pool.query("INSERT INTO seven_tv_media(catalog_id,duration_seconds,enabled) VALUES($1,1800,true),($2,1800,true)",[a,b]);
  await store.save(owner,a,80);await store.save(owner,b,300);await store.save(owner,a,35,profile);
  assert.deepEqual((await store.recent(owner)).map(x=>[x.id,x.position]),[[b,300]]);
  assert.deepEqual((await store.recent(owner,profile)).map(x=>[x.id,x.position]),[[a,35]]);
  await store.save(owner,b,1800);assert.deepEqual(await store.recent(owner),[]);
 });
 await t.test('two workers cannot create the same paid subscription concurrently',async()=>{
  await paid(await account());let started,release;const entered=new Promise(resolve=>started=resolve),held=new Promise(resolve=>release=resolve);
  const worker=makeProvisioner({createCustomer:async body=>{started();await held;return client.createCustomer(body)}});
  const first=worker.runOnce();await entered;
  try{assert.equal((await makeProvisioner().runOnce()).state,'busy')}finally{release()}
  assert.equal((await first).state,'completed');assert.equal(mutations,2);
 });
 await t.test('interrupted operations become review and block another purchase for that account',async()=>{
  const accountId=await account(),id=await paid(accountId);
  await pool.query("UPDATE seven_tv_provisioning_queue SET state='processing' WHERE order_id=$1",[id]);await paid(accountId);
  assert.equal((await makeProvisioner().runOnce()).state,'idle');assert.equal(mutations,2);
  assert.equal((await pool.query('SELECT state FROM seven_tv_provisioning_queue WHERE order_id=$1',[id])).rows[0].state,'review');
 });
 await t.test('failed membership refresh does not starve the next account or extend freshness',async()=>{
  await pool.query('UPDATE seven_tv_sigma_memberships SET verified_at=NULL');
  const attempted=[];
  const sync=createMembershipSync({store:createSyncStore(pool),client:{customer:async id=>{attempted.push(id);throw Error('offline')}}});
  await sync.runOnce();await sync.runOnce();assert.equal(new Set(attempted).size,2);
  assert.equal((await pool.query('SELECT count(*)::int AS n FROM seven_tv_sigma_memberships WHERE verified_at IS NOT NULL')).rows[0].n,0);
 });
 await t.test('stale heartbeat, graceful shutdown and competing turns close checkout',async()=>{
  const store=createWorkerStore(pool),other=createWorkerStore(pool);assert.equal(await store.ready(),false);
  await store.exclusive(async db=>{await db.report(true);assert.equal((await other.exclusive(()=>{throw Error('must not enter')})).state,'busy')});
  assert.equal(await store.ready(),true);await other.stop();assert.equal(await store.ready(),true);
  await pool.query("UPDATE seven_tv_worker_health SET checked_at=now()-interval '31 seconds'");assert.equal(await store.ready(),false);
  await store.exclusive(db=>db.report(true));await store.stop();assert.equal(await store.ready(),false);
 });
});
