'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, generateKeyPairSync, sign } = require('node:crypto');
const { createDeviceSessions } = require('../backend/provider/device-session.cjs');
const { createVault } = require('../backend/provider/vault.cjs');
const { cookie, tokenFrom } = require('../backend/provider/store.cjs');

test('TV proof is bound to its key, ticket and active session, expires and cannot be replayed', async () => {
  const token = randomBytes(32).toString('hex');
  const header = cookie(token);
  assert.match(header, /HttpOnly; Secure; SameSite=Strict; Max-Age=2592000; Expires=/);
  let remaining = 4321,
    now = 0;
  const store = { find: async (h) => (tokenFrom(h) === token && remaining ? { remaining } : null) };
  const devices = createDeviceSessions(createVault(randomBytes(32)), store, () => now);
  const key = () => generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pair = key();
  const publicKey = pair.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
  const ticket = devices.bind(header, publicKey);
  assert.equal(devices.bind(header, 'invalid'), undefined);
  assert.ok(ticket && !ticket.includes(token));
  function proof(privateKey = pair.privateKey, payload = ticket) {
    const challenge = devices.challenge();
    const message = Buffer.from('seven-tv:provider-device:v1:' + challenge + ':' + payload);
    const signature = sign('sha256', message, { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString(
      'base64'
    );
    return { challenge, signature, ticket: payload };
  }
  const first = proof();
  const response = await devices.resume(first);
  assert.equal(response.status, 200);
  assert.equal(tokenFrom(response.cookie), token);
  assert.match(response.cookie, /Max-Age=4321;/);
  assert.equal((await devices.resume(first)).status, 409);
  assert.equal((await devices.resume(proof(key().privateKey))).status, 401);
  assert.equal((await devices.resume(proof(pair.privateKey, 'bad-ticket'))).status, 401);
  const later = proof();
  now += 60000;
  assert.equal((await devices.resume(later)).status, 409);
  remaining = 0;
  assert.equal((await devices.resume(proof())).status, 401);
});
