'use strict';
const { ProviderError } = require('./network.cjs');

// Certain playlists say MP4 even for MPEG-TS. Only check explicitly configured
// sources and hand the same transport stream to FFmpeg, without a second login.
async function startVideo({ account, item, mode, hls, network, res }) {
  let transport;
  try {
    if (item.extension === 'mp4' && mode !== 'tv') {
      await hls.prepareDirect?.(account);
      if (item.kind !== 'live' && network.detectTransport?.(item.url)) {
        const controller = new AbortController();
        const abort = () => controller.abort();
        res.once('close', abort);
        try {
          transport = await network.open(item.url, {
            kind: 'media', range: 'bytes=0-', signal: controller.signal,
          });
          // A client can disconnect during disk admission, before pipeline() attaches.
          transport.on('error', () => {});
          const type = (transport.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
          if (transport.statusCode !== 200 &&
              !(transport.statusCode === 206 && /^bytes 0-\d+\/\d+$/.test(transport.headers['content-range'] || '')))
            throw new ProviderError('range');
          if (type !== 'video/mp2t' && type !== 'application/mp2t') {
            transport.destroy();
            transport = null;
          }
        } finally {
          res.removeListener('close', abort);
        }
      }
      if (!transport)
        return { type: 'mp4', url: '/api/provider/items/' + item.id + '/media', resumeAt: item.resumeAt || 0 };
    }
    const next = transport ? { ...item, extension: 'ts', transport: true }
      : mode === 'tv' ? { ...item, compatibility: true } : item;
    const id = await hls.start(account, next, transport);
    transport = null;
    return { type: 'hls', url: '/api/provider/streams/' + id + '/index.m3u8',
      stop: '/api/provider/streams/' + id + '/stop' };
  } finally {
    transport?.destroy();
  }
}
module.exports = { startVideo };
