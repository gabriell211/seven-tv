'use strict';
const { randomBytes, randomUUID, scrypt, timingSafeEqual }=require('node:crypto');
const { promisify }=require('node:util');
const derive=promisify(scrypt);
function usernameFor(raw) {
  if(typeof raw!=='string')throw new Error('Invalid username');
  const value=raw.trim().toLowerCase();
  if(!/^[a-z0-9_.-]{3,32}$/.test(value))throw new Error('Invalid username');
  return value;
}
function validPassword(password) {
  return typeof password==='string' && password.length>=10 && Buffer.byteLength(password,'utf8')<=128;
}
async function passwordHash(password) {
  if(!validPassword(password))throw new Error('Invalid password');
  const salt=randomBytes(16);
  const digest=await derive(password,salt,64);
  return 'scrypt:'+salt.toString('hex')+':'+digest.toString('hex');
}
async function matches(password, encoded) {
  if(!validPassword(password)||typeof encoded!=='string'||!/^scrypt:[a-f0-9]{32}:[a-f0-9]{128}$/.test(encoded))return false;
  const [,salt,digest]=encoded.split(':');
  const result=await derive(password,Buffer.from(salt,'hex'),64);
  return timingSafeEqual(result,Buffer.from(digest,'hex'));
}
function createAccounts(pool) {
  return {
    async register(username,password) {
      username=usernameFor(username);
      const id=randomUUID(),hash=await passwordHash(password);
      await pool.query('INSERT INTO seven_tv_accounts(id,username,password_hash) VALUES ($1,$2,$3)',[id,username,hash]);
      return {id,username};
    },
    async authenticate(username,password) {
      try{username=usernameFor(username)}catch{return null}
      if(!validPassword(password))return null;
      const {rows}=await pool.query('SELECT id, username, password_hash FROM seven_tv_accounts WHERE username=$1',[username]);
      const account=rows[0];
      // Perform equivalent password work for an unknown user.
      const dummy='scrypt:'+'0'.repeat(32)+':'+'0'.repeat(128);
      const valid=await matches(password,account?.password_hash||dummy);
      return account&&valid?{id:account.id,username:account.username}:null;
    }
  };
}
module.exports={usernameFor,validPassword,passwordHash,matches,createAccounts};
