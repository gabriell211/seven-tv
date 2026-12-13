'use strict';
const { createPublicKey, randomBytes, verify } = require('node:crypto');
const { cookie, tokenFrom } = require('./store.cjs');
const context = 'seven-tv:provider-device:v1';

// The ticket alone cannot authenticate a request. Only the TV holds the signing key.
function deviceKey(encoded) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]{122}==$/.test(encoded)) return null;
  try {
    const key = createPublicKey({ type: 'spki', format: 'der', key: Buffer.from(encoded, 'base64') });
    if (key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1') return key;
  } catch {}
  return null;
}

function createDeviceSessions(vault, store, clock = Date.now) {
  // Single backend replica. A restart only requires a new challenge.
  const pending = new Map();
  return {
    bind(header, publicKey) {
      const token = tokenFrom(header);
      if (!token || !deviceKey(publicKey)) return undefined;
      return vault.seal(JSON.stringify({ token, publicKey }), context);
    },
    challenge() {
      const now = clock();
      for (const [id, until] of pending) {
        if (until > now) break;
        pending.delete(id);
      }
      if (pending.size >= 2048) return null;
      const challenge = randomBytes(32).toString('hex');
      pending.set(challenge, now + 60000);
      return challenge;
    },
    async resume({ ticket, challenge, signature }) {
      const expires = pending.get(challenge);
      pending.delete(challenge);
      if (!expires || expires <= clock()) return { status: 409 };
      if (
        typeof ticket !== 'string' ||
        ticket.length > 512 ||
        typeof signature !== 'string' ||
        !/^[A-Za-z0-9+/]{86}==$/.test(signature)
      )
        return { status: 401 };
      let token;
      try {
        const data = JSON.parse(vault.open(ticket, context));
        const key = deviceKey(data.publicKey);
        if (
          !key ||
          !verify(
            'sha256',
            Buffer.from(context + ':' + challenge + ':' + ticket),
            { key, dsaEncoding: 'ieee-p1363' },
            Buffer.from(signature, 'base64'),
          )
        )
          return { status: 401 };
        token = data.token;
      } catch {
        return { status: 401 };
      }
      // Consult the original row: expiry, logout and password changes still apply.
      const account = await store.find(cookie(token));
      if (!account || !(account.remaining > 0)) return { status: 401 };
      return { status: 200, cookie: cookie(token, account.remaining) };
    },
  };
}
module.exports = { createDeviceSessions };
