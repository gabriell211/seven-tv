'use strict';
const { Readable } = require('node:stream');
const { setTimeout: wait } = require('node:timers/promises');
const { ProviderError, publicAddress } = require('./network.cjs');
const { isIP } = require('node:net');

const MAX_MANIFEST = 64 * 1024;
const MAX_SEGMENT = 16 * 1024 * 1024;
const SEGMENT_PATH = /^\/hls\/[A-Za-z0-9_-]{16,2048}$/;

async function readManifest(response) {
  let bytes = 0;
  const chunks = [];
  try {
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > MAX_MANIFEST) throw new ProviderError('size');
      chunks.push(chunk);
    }
    const content = Buffer.concat(chunks).toString('utf8');
    if (!content.startsWith('#EXTM3U')) throw new ProviderError('stream');
    return content;
  } finally { response.destroy(); }
}

function mediaSegments(manifest) {
  const lines = manifest.replace(/\r/g, '').split('\n').map(line => line.trim()).filter(Boolean);
  if (lines[0] !== '#EXTM3U' || lines.some(line => /^#EXT-X-(?:KEY|MAP|BYTERANGE|STREAM-INF|I-FRAME-STREAM-INF)/.test(line)))
    throw new ProviderError('stream');
  const sequenceLine = lines.find(line => line.startsWith('#EXT-X-MEDIA-SEQUENCE:'));
  const durationLine = lines.find(line => line.startsWith('#EXT-X-TARGETDURATION:'));
  const sequence = sequenceLine ? Number(sequenceLine.split(':')[1]) : 0;
  const duration = durationLine ? Number(durationLine.split(':')[1]) : 4;
  if (!Number.isSafeInteger(sequence) || sequence < 0 || !Number.isInteger(duration) || duration < 1 || duration > 60)
    throw new ProviderError('stream');
  const urls = lines.filter(line => !line.startsWith('#'));
  if (urls.length > 30) throw new ProviderError('size');
  return { sequence, duration, urls, ended: lines.includes('#EXT-X-ENDLIST') };
}

function mediaUrl(value, manifestUrl) {
  let source, target;
  try { source = new URL(manifestUrl); target = new URL(value, source); } catch { throw new ProviderError('destination'); }
  if (target.origin !== source.origin || !['http:', 'https:'].includes(target.protocol) ||
      target.username || target.password || target.hash || target.search ||
      !SEGMENT_PATH.test(target.pathname)) throw new ProviderError('destination');
  return target.href;
}

function scopedOptions(url, sourceHost, signal) {
  const origin = new URL(url);
  const host = origin.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !publicAddress(host)) throw new ProviderError('destination');
  return { kind: 'media', signal, sourceHost,
    ...(isIP(host) ? { trustedMediaOrigin: origin.origin } : {}) };
}

function openDigitalLive({ network, url, signal }) {
  const sourceHost = new URL(url).hostname;
  async function* segments() {
    let lastSequence = -1;
    let lastMedia = Date.now();
    while (!signal?.aborted) {
      // Fetch the configured media address again: the provider may rotate its
      // public delivery IP and opaque HLS token between playlist refreshes.
      const response = await network.open(url, { kind: 'media', signal, live: true });
      const manifestUrl = response.sevenTvFinalUrl;
      if (!manifestUrl) { response.destroy(); throw new ProviderError('stream'); }
      const manifest = mediaSegments(await readManifest(response));
      const start = lastSequence < 0 ? Math.max(0, manifest.urls.length - 3) : 0;
      for (let index = start; index < manifest.urls.length; index++) {
        const number = manifest.sequence + index;
        if (number <= lastSequence) continue;
        const segmentUrl = mediaUrl(manifest.urls[index], manifestUrl);
        const upstream = await network.open(segmentUrl, scopedOptions(manifestUrl, sourceHost, signal));
        try {
          if (new URL(upstream.sevenTvFinalUrl).origin !== new URL(manifestUrl).origin ||
              upstream.statusCode !== 200 ||
              !/^(?:video\/mp2t|application\/(?:mp2t|octet-stream))(?:;|$)/i.test(upstream.headers['content-type'] || ''))
            throw new ProviderError('stream');
          let bytes = 0;
          for await (const chunk of upstream) {
            bytes += chunk.length;
            if (bytes > MAX_SEGMENT) throw new ProviderError('size');
            yield chunk;
          }
          if (!bytes) throw new ProviderError('stream');
        } finally { upstream.destroy(); }
        lastSequence = number;
        lastMedia = Date.now();
      }
      if (manifest.ended) return;
      if (Date.now() - lastMedia > 45000) throw new ProviderError('stream');
      try { await wait(Math.min(4000, Math.max(1000, manifest.duration * 500)), undefined, { signal }); }
      catch { if (signal?.aborted) return; throw new ProviderError('stream'); }
    }
  }
  return Readable.from(segments(), { highWaterMark: 128 * 1024 });
}

module.exports = { openDigitalLive, mediaSegments, mediaUrl };
