'use strict';
const http = require('node:http');
const { pipeline } = require('node:stream/promises');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { ProviderError } = require('./network.cjs');

// MP4 files can carry their index at the end. Give the MOV demuxer a seekable,
// single-file input. Only the existing provider client can reach the source.
async function openVodInput(network, source, signal) {
  const route = '/' + randomUUID() + '.mp4';
  let failure = null;
  const server = http.createServer(async (req, res) => {
    if (req.url !== route || req.method !== 'GET' || signal.aborted) {
      res.writeHead(404).end();
      return;
    }
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close', abort);
    signal.addEventListener('abort', abort, { once: true });
    let stream;
    try {
      stream = await network.open(source, {
        kind: 'media',
        range: req.headers.range,
        signal: controller.signal,
      });
      const type = (stream.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (
        ![200, 206].includes(stream.statusCode) ||
        !['video/mp4', 'application/octet-stream', 'binary/octet-stream'].includes(type)
      )
        throw new ProviderError(stream.statusCode === 416 ? 'range' : 'stream');
      const headers = { 'Content-Type': 'video/mp4', Connection: 'close' };
      const size = stream.headers['content-length'],
        range = stream.headers['content-range'];
      if (/^\d{1,16}$/.test(size || '')) headers['Content-Length'] = size;
      if (stream.statusCode === 206) {
        if (!/^bytes \d{1,16}-\d{1,16}\/\d{1,16}$/.test(range || '')) throw new ProviderError('range');
        headers['Content-Range'] = range;
        headers['Accept-Ranges'] = 'bytes';
      }
      res.writeHead(stream.statusCode, headers);
      await pipeline(stream, res);
    } catch (error) {
      if (!controller.signal.aborted && error instanceof ProviderError) failure = error;
      if (!res.headersSent) res.writeHead(502).end();
      else res.destroy();
    } finally {
      signal.removeEventListener('abort', abort);
      res.removeListener('close', abort);
      stream?.destroy();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    server.close();
    server.closeAllConnections();
  }
  if (signal.aborted) {
    close();
    throw new ProviderError('stream');
  }
  signal.addEventListener('abort', close, { once: true });
  return { url: 'http://127.0.0.1:' + server.address().port + route, close, failure: () => failure };
}
module.exports = { openVodInput };
