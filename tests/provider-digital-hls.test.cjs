'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { createProviderNetwork } = require('../backend/provider/network.cjs');
const { createSources } = require('../backend/provider/sources.cjs');
const { openDigitalLive, mediaSegments, mediaUrl } = require('../backend/provider/digital-hls.cjs');

function fixture() {
  const calls = [];
  const token = 'abcdefghijklmnop';
  const common = {
    allowHttp: true,
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    requestImpl(url, _options, done) {
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.end = () => queueMicrotask(() => {
        calls.push(url.href);
        let body = Buffer.alloc(0), statusCode = 200, headers = {};
        if (url.hostname === 'media.test') {
          statusCode = 302;
          headers.location = `http://93.184.216.34/hls/${token}`;
        } else if (url.pathname === `/hls/${token}`) {
          body = Buffer.from(`#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXT-X-MEDIA-SEQUENCE:10\n#EXTINF:1,\n/hls/${token}segment\n#EXT-X-ENDLIST\n`);
          headers['content-type'] = 'application/x-mpegurl';
        } else {
          body = Buffer.alloc(188 * 3);
          body[0] = body[188] = body[376] = 0x47;
          headers['content-type'] = 'video/mp2t';
        }
        const response = Readable.from([body]);
        response.statusCode = statusCode;
        response.headers = headers;
        done(response);
      });
      return req;
    },
  };
  const primary = createProviderNetwork({ ...common, sourceOrigin: 'https://primary.test', mediaHosts: ['primary-media.test'] });
  const network = createSources(primary, [{ id: 'digital', label: 'Digital', origin: 'https://digital.test',
    type: 'ssiptv', mediaHosts: ['media.test'] }], common);
  return { network, calls };
}

test('Digital follows a validated media redirect and pipes HLS segments as MPEG-TS', async () => {
  const { network, calls } = fixture();
  assert.equal(network.sourceTypeForMedia('http://media.test/live/u/p/1.m3u8'), 'ssiptv');
  assert.equal(network.sourceTypeForMedia('https://primary-media.test/live/u/p/1.m3u8'), 'xtream');
  const stream = openDigitalLive({ network, url: 'http://media.test/live/u/p/1.m3u8' });
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const bytes = Buffer.concat(chunks);
  assert.equal(bytes.length, 564);
  assert.equal(bytes[0], 0x47);
  assert.equal(bytes[188], 0x47);
  assert.equal(calls.length, 3);
  assert.equal(new URL(calls[2]).hostname, '93.184.216.34');
});

test('only HLS media tokens from the confirmed public origin can be fetched', async () => {
  const { network, calls } = fixture();
  await assert.rejects(network.open('http://93.184.216.34/hls/abcdefghijklmnop'), { code: 'destination' });
  await assert.rejects(network.open('http://169.254.169.254/hls/abcdefghijklmnop',
    { trustedMediaOrigin: 'http://169.254.169.254', sourceHost: 'media.test' }), { code: 'destination' });
  await assert.rejects(network.open('http://93.184.216.34/private',
    { trustedMediaOrigin: 'http://93.184.216.34', sourceHost: 'media.test' }), { code: 'destination' });
  assert.equal(calls.length, 0);
  assert.throws(() => mediaUrl('http://other.test/hls/abcdefghijklmnop',
    'http://93.184.216.34/hls/abcdefghijklmnop'), { code: 'destination' });
  assert.throws(() => mediaUrl('/private', 'http://93.184.216.34/hls/abcdefghijklmnop'), { code: 'destination' });
  assert.throws(() => mediaSegments('#EXTM3U\n#EXT-X-KEY:METHOD=AES-128\n/hls/abcdefghijklmnop'),
    { code: 'stream' });
});

test('a segment token is never forwarded to a different redirect origin', async () => {
  const calls = [];
  const network = createProviderNetwork({
    sourceOrigin: 'https://digital.test', mediaHosts: ['media.test'], allowHttp: true,
    requestImpl(url, _options, done) {
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.end = () => queueMicrotask(() => {
        calls.push(url.hostname);
        const response = Readable.from([]);
        response.statusCode = 302;
        response.headers = { location: 'http://93.184.216.35/hls/abcdefghijklmnop' };
        done(response);
      });
      return req;
    },
  });
  await assert.rejects(network.open('http://93.184.216.34/hls/abcdefghijklmnop',
    { trustedMediaOrigin: 'http://93.184.216.34' }), { code: 'destination' });
  assert.deepEqual(calls, ['93.184.216.34']);
});
