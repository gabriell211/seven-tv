'use strict';
const { setTimeout: wait } = require('node:timers/promises');
const { createSigmaClient, SigmaError } = require('./client.cjs');
const { createWorkerStore } = require('./worker-store.cjs');
const { parseM3u } = require('../provider/m3u.cjs');
const { ProviderError } = require('../provider/network.cjs');

function matchesQuery(url, { username, password }) {
  for (const [key, value] of [
    ['username', username],
    ['password', password],
  ]) {
    const params = url.searchParams.getAll(key);
    if (params.length && (params.length !== 1 || params[0] !== value)) return false;
  }
  return true;
}

function subscriberPath(url, { username, password }) {
  const parts = url.pathname.split('/');
  const offset = ['movie', 'series', 'live'].includes(parts[1]) ? 2 : 1;
  try {
    return (
      parts.length === offset + 3 &&
      decodeURIComponent(parts[offset]) === username &&
      decodeURIComponent(parts[offset + 1]) === password
    );
  } catch {
    return false;
  }
}

function activeCustomer(customer, credentials, now) {
  return (
    !!customer &&
    customer.username === credentials.username &&
    typeof customer.id === 'string' &&
    !!customer.id.trim() &&
    customer.status === 'ACTIVE' &&
    customer.deleted_at == null &&
    (customer.password == null || customer.password === credentials.password) &&
    (customer.expires_at == null ||
      (typeof customer.expires_at === 'string' && Date.parse(customer.expires_at) > now))
  );
}

function candidates(customer, credentials, network, direct) {
  const result = new Set();
  const canonical = (value) => {
    const url = new URL(value);
    url.searchParams.sort();
    return url.href;
  };
  const primary = canonical(direct);
  for (const field of ['m3u_url', 'playlist', 'm3u_url_short']) {
    const raw = customer[field];
    if (
      typeof raw !== 'string' ||
      raw.length > 4096 ||
      !/^https?:\/\//i.test(raw) ||
      /[\s\\\x00-\x1f]/.test(raw)
    )
      continue;
    try {
      const url = network.validate(raw, 'playlist');
      if (!matchesQuery(url, credentials)) continue;
      // Do not resolve a redirect or fetch the same feed again via a short link.
      if (canonical(url) === primary) break;
      result.add(url.href);
    } catch {
      /* Untrusted origin, port or syntax. */
    }
  }
  return [...result];
}

function createSigmaPlaylist({
  client,
  network,
  gate,
  serverId,
  logger = () => {},
  clock = Date.now,
  pause = wait,
}) {
  let blockedUntil = 0;
  // null is temporary (retain the current generation). [] is an authoritative
  // base-only result and must also remove any past additions on a refresh.
  async function resolve(credentials, direct) {
    if (clock() < blockedUntil) return null;
    try {
      const response = await gate.exclusive(async () => {
        if (clock() < blockedUntil) return null;
        try {
          return await client.customerByUsername(credentials.username);
        } finally {
          // Use the same turn boundary as the payment worker, including across replicas.
          await pause(550);
        }
      });
      if (response?.httpStatus !== 200) return null;
      if (serverId && response.data?.server_id !== serverId) return [];
      if (!activeCustomer(response.data, credentials, clock())) return [];
      return candidates(response.data, credentials, network, direct);
    } catch (error) {
      const status = error instanceof SigmaError ? error.status : 0;
      if ([404, 409].includes(status)) return [];
      if ([401, 402, 403].includes(status)) blockedUntil = clock() + 60000;
      if (status === 429) {
        const retry = Number(error.headers['retry-after']) || 0;
        const reset = Number(error.headers['x-ratelimit-reset']) || 0;
        blockedUntil = Math.max(clock() + Math.max(2, retry) * 1000, reset * 1000);
      }
      logger('seven_tv_sigma_lookup_failed status=' + (Number.isInteger(status) ? status : 0));
      return null;
    }
  }

  async function* videos(url, credentials, signal) {
    const response = await network.open(url, {
      kind: 'playlist',
      signal,
      acceptPlaylistHop: (next, previous) =>
        !(previous?.protocol === 'https:' && next.protocol !== 'https:') && matchesQuery(next, credentials),
    });
    try {
      if (response.statusCode !== 200) throw new ProviderError('invalid_playlist');
      const entries = parseM3u(response, {
        validateUrl: (value) => network.validate(value, 'media'),
        validateArtwork: (value) => network.validate(value, 'artwork'),
      });
      let count = 0;
      for await (const item of entries) {
        if (item.kind === 'live') continue;
        const media = new URL(item.url);
        if (!matchesQuery(media, credentials) || !subscriberPath(media, credentials))
          throw new ProviderError('credentials');
        count++;
        yield item;
      }
      if (!count) throw new ProviderError('invalid_playlist');
    } finally {
      response.destroy();
    }
  }
  return { resolve, videos };
}

function configuredSigmaPlaylist({ env, network, pool, logger }) {
  if (env.SEVEN_TV_SIGMA_PLAYLIST_ENABLED !== 'true') return null;
  if (!env.SIGMA_API_TOKEN?.trim() || /[\r\n]/.test(env.SIGMA_API_TOKEN)) {
    logger('seven_tv_sigma_playlist_not_configured');
    return null;
  }
  const client = createSigmaClient({
    token: env.SIGMA_API_TOKEN,
    // Never hold a database turn waiting for a previous rate-limit window.
    delay: async (ms) => {
      if (ms > 550) throw new Error('Sigma quota');
      await wait(ms);
    },
    fetchImpl: (url, options) => fetch(url, { ...options, signal: AbortSignal.timeout(6000) }),
  });
  return createSigmaPlaylist({
    client,
    network,
    logger,
    serverId: env.SEVEN_TV_SIGMA_SERVER_ID,
    gate: createWorkerStore(pool),
  });
}

module.exports = { createSigmaPlaylist, configuredSigmaPlaylist };
