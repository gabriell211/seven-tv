'use strict';
const {createCipheriv,createDecipheriv,createHmac,randomBytes}=require('node:crypto');
function createVault(key){
 if(!Buffer.isBuffer(key)||key.length!==32)throw Error('Provider key required');
 const mac=value=>createHmac('sha256',key).update(value).digest('hex');
 return {
  id(value){const h=mac(value);return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20,32)},
  version:value=>mac('version:'+value),
  seal(value,context){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(Buffer.from(context));return Buffer.concat([iv,c.update(value,'utf8'),c.final(),c.getAuthTag()]).toString('base64')},
  open(value,context){const b=Buffer.from(value,'base64');if(b.length<28)throw Error('Invalid encrypted source');const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12));d.setAAD(Buffer.from(context));d.setAuthTag(b.subarray(-16));return Buffer.concat([d.update(b.subarray(12,-16)),d.final()]).toString('utf8')}
 };
}
module.exports={createVault};
