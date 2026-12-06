'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const {Client}=require('pg');
async function migrate(){
 const client=new Client({connectionString:process.env.DATABASE_URL,connectionTimeoutMillis:5000});
 await client.connect();
 try{
  await client.query('SELECT pg_advisory_lock(71570192)');
  await client.query('CREATE TABLE IF NOT EXISTS seven_tv_schema_migrations(name text PRIMARY KEY,checksum text NOT NULL,applied_at timestamptz NOT NULL DEFAULT now())');
  const names=(await fs.readdir(__dirname)).filter(n=>/^\d{3}_[a-z_]+\.sql$/.test(n)).sort();
  for(const name of names){
   const raw=await fs.readFile(path.join(__dirname,name),'utf8');
   const checksum=createHash('sha256').update(raw).digest('hex');
   const {rows}=await client.query('SELECT checksum FROM seven_tv_schema_migrations WHERE name=$1',[name]);
   if(rows.length){if(rows[0].checksum!==checksum)throw Error('Migration checksum mismatch: '+name);continue}
   const match=/^\s*BEGIN;([\s\S]*)COMMIT;\s*$/.exec(raw);
   if(!match)throw Error('Invalid migration envelope: '+name);
   await client.query('BEGIN');
   try{await client.query(match[1]);await client.query('INSERT INTO seven_tv_schema_migrations(name,checksum) VALUES($1,$2)',[name,checksum]);await client.query('COMMIT');console.log('Applied '+name)}
   catch(e){await client.query('ROLLBACK');throw Error('Migration failed: '+name)}
  }
 }finally{await client.end()}
}
if(require.main===module)migrate().catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={migrate};
