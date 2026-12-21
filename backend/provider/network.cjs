'use strict';
const http = require('node:http'),
  https = require('node:https'),
  dns = require('node:dns/promises');
const { isIP, BlockList } = require('node:net');
const { setTimeout: wait } = require('node:timers/promises');
const { createVodRedirectPolicy, createMediaRedirectPolicy, containsSubscriberHost } = require('./vod-redirect.cjs');
const blocked = new BlockList();
for (const [ip, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['192.88.99.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
])
  blocked.addSubnet(ip, bits, 'ipv4');
const v6Global = new BlockList();
v6Global.addSubnet('2000::', 3, 'ipv6');
for (const [ip, bits] of [
  ['2001:db8::', 32],
  ['2001::', 32],
  ['2002::', 16],
  ['2001:20::', 28],
])
  blocked.addSubnet(ip, bits, 'ipv6');
function publicAddress(address) {
  const family = isIP(address);
  return family === 4
    ? !blocked.check(address, 'ipv4')
    : family === 6 && v6Global.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}
class ProviderError extends Error {
  constructor(code = 'unavailable', status = null) {
    super('Provider request unavailable');
    this.code = code;
    this.status = status;
  }
}
function hostMatches(host, rule) {
  return rule.startsWith('*.') ? host.endsWith('.' + rule.slice(2)) : host === rule;
}
function createProviderNetwork({
  sourceOrigin,
  accountOrigin,
  playlistHosts = [],
  mediaHosts = [],
  redirectHosts = [],
  vodRelays = [],
  dynamicMediaOrigins = [],
  liveRelayOrigins = [],
  liveDiscoveryOrigins = [],
  artworkHosts = [],
  allowedPorts = [80, 443],
  allowHttp = false,
  lookup = dns.lookup,
  requestImpl = null,
  logger = () => {},
} = {}) {
  if (
    !Array.isArray(allowedPorts) ||
    !allowedPorts.length ||
    allowedPorts.length > 20 ||
    allowedPorts.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)
  )
    throw Error('Invalid provider ports');
  const portAllowed = (u) =>
    allowedPorts.includes(u.port ? Number(u.port) : u.protocol === 'https:' ? 443 : 80);
  const source = new URL(sourceOrigin);
  if (
    !['http:', 'https:'].includes(source.protocol) ||
    source.username ||
    source.password ||
    source.search ||
    source.hash ||
    source.pathname !== '/' ||
    !portAllowed(source) ||
    (!allowHttp && source.protocol !== 'https:')
  )
    throw Error('Invalid provider origin');
  // The historic origin is an HMAC namespace only. It must not grant network access.
  const identity = accountOrigin == null || accountOrigin === '' ? source.origin : accountOrigin;
  if (typeof identity !== 'string' || !/^https?:\/\/[^\s/?#@\\]+$/.test(identity) ||
      !URL.canParse(identity) || new URL(identity).origin !== identity)
    throw Error('Invalid provider account origin');
  const roots = [source.hostname, ...playlistHosts],
    media = [...roots, ...mediaHosts];
  const beginRedirects = createMediaRedirectPolicy(dynamicMediaOrigins, mediaHosts, allowHttp, portAllowed);
  if (!Array.isArray(liveRelayOrigins) || liveRelayOrigins.length > 50) throw Error('Invalid live relays');
  const liveRelays = new Set(liveRelayOrigins.map((origin) => {
    const url = new URL(origin);
    if (url.origin !== origin || !publicAddress(url.hostname.replace(/^\[|\]$/g, '')) ||
        !portAllowed(url) || !(url.protocol === 'https:' || (allowHttp && url.protocol === 'http:')))
      throw Error('Invalid live relay origin');
    return origin;
  }));
  if (!Array.isArray(liveDiscoveryOrigins) || liveDiscoveryOrigins.length > 20 ||
      liveDiscoveryOrigins.some(origin => !dynamicMediaOrigins.includes(origin) ||
        !origin.startsWith('http://') || !allowedPorts.includes(443)))
    throw Error('Invalid live discovery origins');
  const discovery = new Set(liveDiscoveryOrigins);

  function matchesLiveRelay(source, next) {
    if (!publicAddress(next.hostname.replace(/^\[|\]$/g, '')) || next.username || next.password || next.hash ||
        source.search || source.protocol !== next.protocol || source.port !== next.port ||
        !/^\/(?:live\/)?[^/]+\/[^/]+\/\d+(?:\.ts)?$/.test(source.pathname)) return false;
    const expected = '/live' + source.pathname.replace(/^\/live\//, '/').replace(/(?:\.ts)?$/, '.ts');
    return next.pathname === expected && /^\?token=[\w-]{16,512}$/.test(next.search);
  }
  const canDelegate = createVodRedirectPolicy(
    vodRelays,
    [...media, ...redirectHosts],
    allowHttp,
    portAllowed
  );
  const diagnosticTimes = new Map();
  function record(line, extra = '') {
    const now = Date.now(),
      previous = diagnosticTimes.get(line);
    if (previous !== undefined && now - previous < 60000) return;
    if (diagnosticTimes.size >= 128) diagnosticTimes.delete(diagnosticTimes.keys().next().value);
    diagnosticTimes.set(line, now);
    try {
      logger(line + extra);
    } catch {}
  }
  function rejectDestination(kind, reason, u, redirect) {
    if (kind === 'media') {
      const host = u?.hostname?.replace(/^\[|\]$/g, '').toLowerCase() || 'invalid';
      const safeHost = host.length <= 253 && (/^[a-z0-9.-]+$/.test(host) || isIP(host)) ? host : 'invalid';
      const port =
        u && ['http:', 'https:'].includes(u.protocol)
          ? u.port || (u.protocol === 'https:' ? '443' : '80')
          : 'unknown';
      const line =
        'seven_tv_provider_media_destination_rejected reason=' +
        reason +
        ' host=' +
        safeHost +
        ' port=' +
        port +
        ' stage=' +
        (redirect ? 'redirect' : 'initial');
      record(line);
    }
    throw new ProviderError('destination');
  }
  function validate(value, kind, redirect = false) {
    return inspect(value, kind, redirect).url;
  }
  function inspect(value, kind, redirect, chain = {}) {
    const { initial, previous, acceptsRedirect, rotated, trustedMediaOrigin } = chain;
    let u;
    try {
      u = new URL(value);
    } catch {
      return rejectDestination(kind, 'invalid_url', null, redirect);
    }
    const host = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const vod = kind === 'media' && initial && /^\/(?:movie|series)\//i.test(initial.pathname);
    if (kind === 'media' && containsSubscriberHost(initial, host))
      return rejectDestination(kind, 'subscriber_in_host', null, redirect);
    if (
      !['http:', 'https:'].includes(u.protocol) ||
      (!allowHttp && u.protocol !== 'https:') ||
      u.username ||
      u.password ||
      u.hash
    )
      return rejectDestination(kind, 'url_policy', u, redirect);
    if (!portAllowed(u)) return rejectDestination(kind, 'port', u, redirect);
    if (isIP(host) && !publicAddress(host)) return rejectDestination(kind, 'nonpublic_ip', u, redirect);
    if (trustedMediaOrigin && (kind !== 'media' || u.origin !== trustedMediaOrigin ||
        !/^\/hls\/[A-Za-z0-9_-]{16,2048}$/.test(u.pathname) || u.search))
      return rejectDestination(kind, 'segment_scope', u, redirect);
    if (kind === 'artwork' && u.port && !['80', '443'].includes(u.port))
      throw new ProviderError('destination');
    const rules =
      kind === 'artwork'
        ? artworkHosts
        : kind === 'playlist'
          ? roots
          : redirect
            ? [...media, ...redirectHosts]
            : media;
    const approved = rules.some((rule) => hostMatches(host, rule));
    if (acceptsRedirect) {
      if (previous.protocol === 'https:' && u.protocol !== 'https:')
        return rejectDestination(kind, 'downgrade', u, true);
      if (initial === previous && matchesLiveRelay(initial, u)) {
        if (liveRelays.has(u.origin)) return { url: u, delegated: true, terminal: true };
        if (chain.discover) return { url: u, delegated: true, terminal: true, confirm: true };
      }
      // Once a chain leaves the fixed list, keep checking every hop even on
      // return to a known host. Never fall through to the legacy IP exception.
      if (rotated || !approved) {
        if (!acceptsRedirect(u)) return rejectDestination(kind, 'unsafe_redirect', u, true);
        return { url: u, delegated: true };
      }
    }
    if (
      approved ||
      (kind === 'media' && !redirect && trustedMediaOrigin === u.origin &&
        isIP(host) && publicAddress(host) && /^\/hls\/[A-Za-z0-9_-]{16,2048}$/.test(u.pathname) && !u.search) ||
      (kind === 'media' && redirect && !(vod && vodRelays.length) && isIP(host) && publicAddress(host))
    )
      return { url: u, delegated: false };
    // A configured CDN may already use a public IP and a configured media port.
    // Apply the same terminal-hop restrictions without granting this to new hosts.
    const approvedIpHop =
      vod &&
      previous &&
      isIP(host) &&
      publicAddress(host) &&
      redirectHosts.some((rule) => hostMatches(previous.hostname, rule));
    if (kind === 'media' && redirect && canDelegate(initial, previous, u, approvedIpHop))
      return { url: u, delegated: true };
    return rejectDestination(kind, 'host_not_allowed', u, redirect);
  }
  function requestOnce(u, pinned, method, signal, range) {
    const headers = { 'User-Agent': 'SevenTV/0.1', Accept: '*/*', ...(range ? { Range: range } : {}) };
    return new Promise((resolve, reject) => {
      const request = (requestImpl || (u.protocol === 'https:' ? https.request : http.request))(
        u,
        {
          method,
          headers,
          agent: false,
          rejectUnauthorized: true,
          signal,
          lookup: (_name, options, cb) =>
            options?.all ? cb(null, [pinned]) : cb(null, pinned.address, pinned.family),
        },
        resolve
      );
      request.on('error', () => reject(new ProviderError()));
      request.setTimeout(15000, () => request.destroy());
      request.end();
    });
  }
  // An HTTP Location and its opaque token cannot authenticate a new delivery IP.
  // Ask the configured media host over TLS, never the proposed destination.
  async function confirmLiveRelay({ initial, sourceAddress }, candidate, signal) {
    const check = new URL(initial.href);
    check.protocol = 'https:';
    check.port = '';
    const deadline = AbortSignal.timeout(4500);
    const cancel = signal ? AbortSignal.any([signal, deadline]) : deadline;
    for (let attempt = 0; attempt < 2; attempt++) {
      if (cancel.aborted) throw new ProviderError();
      const response = await requestOnce(check, sourceAddress, 'HEAD', cancel);
      const { statusCode, headers } = response;
      response.destroy();
      if (statusCode === 401 || statusCode === 403) throw new ProviderError('denied', statusCode);
      if (statusCode === 429 || statusCode >= 500) throw new ProviderError('unavailable', statusCode);
      if (![301, 302, 303, 307, 308].includes(statusCode) || !headers.location) return false;
      let observed;
      try { observed = new URL(headers.location); } catch { return false; }
      if (!matchesLiveRelay(initial, observed)) return false;
      // The provider may rotate tokens and balance the two calls across different IPs.
      if (observed.origin === candidate.origin) return true;
      if (headers['retry-after'] !== undefined) return false;
    }
    return false;
  }
  async function open(value, { kind = 'media', range, method = 'GET', signal, live = false, acceptPlaylistHop, trustedMediaOrigin } = {}) {
    if (
      !['GET', 'HEAD'].includes(method) ||
      (range !== undefined && !/^bytes=(?:\d{1,16}-\d{0,16}|-\d{1,16})$/.test(range))
    )
      throw new ProviderError('range');
    if (trustedMediaOrigin !== undefined) {
      let trusted;
      try { trusted = new URL(trustedMediaOrigin); } catch { throw new ProviderError('destination'); }
      const host = trusted.hostname.replace(/^\[|\]$/g, '');
      if (kind !== 'media' || trusted.origin !== trustedMediaOrigin || !isIP(host) ||
          !publicAddress(host) || !portAllowed(trusted) ||
          !(trusted.protocol === 'https:' || (allowHttp && trusted.protocol === 'http:')))
        throw new ProviderError('destination');
    }
    let target = value;
    let chain = { trustedMediaOrigin }, retried = false;
    for (let hop = 0; hop <= 6; hop++) {
      const redirect = !!chain.previous;
      const { url: u, delegated, terminal, confirm } = inspect(target, kind, redirect, chain),
        host = u.hostname.replace(/^\[|\]$/g, '');
      if (kind === 'playlist' && chain.previous?.protocol === 'https:' && u.protocol !== 'https:')
        throw new ProviderError('destination');
      if (kind === 'playlist' && acceptPlaylistHop && !acceptPlaylistHop(u, chain.previous))
        throw new ProviderError('destination');
      if (!redirect) {
        chain.initial = u;
        if (kind === 'media') chain.acceptsRedirect = beginRedirects(u);
        chain.discover = !!chain.acceptsRedirect && live === true && method === 'GET' &&
          range === undefined && discovery.has(u.origin);
      }
      chain.rotated = delegated;
      let addresses;
      try {
        addresses = isIP(host)
          ? [{ address: host, family: isIP(host) }]
          : await lookup(host, { all: true, verbatim: true });
      } catch {
        throw new ProviderError();
      }
      if (!addresses.length || addresses.some((a) => !publicAddress(a.address)))
        return rejectDestination(kind, 'nonpublic_dns', u, redirect);
      const pinned = addresses.find((a) => a.family === 4) || addresses[0];
      if (!redirect && chain.discover) chain.sourceAddress = pinned;
      if (confirm && !await confirmLiveRelay(chain, u, signal))
        return rejectDestination(kind, 'unconfirmed_live_relay', u, true);
      const response = await requestOnce(u, pinned, method, signal, range);
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        const location = response.headers.location;
        response.destroy();
        if (terminal || (delegated && !chain.acceptsRedirect)) return rejectDestination(kind, 'terminal_redirect', u, true);
        chain.previous = u;
        if (!location || hop === 6) throw new ProviderError('redirect');
        try {
          target = new URL(location, u).href;
        } catch {
          throw new ProviderError('redirect');
        }
        continue;
      }
      if (![200, 206, 416].includes(response.statusCode)) {
        const status = response.statusCode;
        response.destroy();
        // A failed delivery edge may be replaced by the source. Restart once
        // before exposing any bytes, sharing the same hop and cancellation budget.
        if (chain.acceptsRedirect && redirect && !retried && hop <= 4 &&
            [502, 503, 504].includes(status) && response.headers['retry-after'] === undefined) {
          retried = true;
          target = value;
          chain = { trustedMediaOrigin };
          try {
            await wait(500, undefined, { signal });
          } catch {
            throw new ProviderError();
          }
          continue;
        }
        if (kind === 'media' && status === 403) {
          const ray = response.headers['cf-ray'];
          const suffix =
            typeof ray === 'string' && /^[a-f0-9]{12,32}-[a-z]{3}$/i.test(ray) ? ' ray=' + ray : '';
          record(
            'seven_tv_provider_media_upstream_denied status=403 host=' +
              host +
              ' stage=' +
              (redirect ? 'redirect' : 'initial'),
            suffix
          );
        }
        throw new ProviderError([401, 403, 404].includes(status) ? 'denied' : 'unavailable', status);
      }
      if (
        delegated &&
        response.statusCode !== 416 &&
        !/^(video\/[a-z0-9.+-]+|application\/(?:octet-stream|mp2t)|binary\/octet-stream)(?:;|$)/i.test(
          response.headers['content-type'] || ''
        )
      ) {
        response.destroy();
        throw new ProviderError('stream');
      }
      if (kind === 'media') Object.defineProperty(response, 'sevenTvFinalUrl', { value: u.href });
      return response;
    }
    throw new ProviderError('redirect');
  }
  function allowsMediaHost(host) {
    return media.some((rule) => hostMatches(host, rule));
  }
  return { open, validate, allowsMediaHost, sourceOrigin: source.origin, accountOrigin: identity };
}
module.exports = { createProviderNetwork, ProviderError, publicAddress };
