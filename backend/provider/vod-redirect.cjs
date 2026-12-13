'use strict';
const { isIP } = require('node:net');

function dnsName(name) {
  return (
    name.length <= 253 &&
    !isIP(name) &&
    /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(name) &&
    !/\.(local|localhost|internal|arpa|home|lan|onion)$/i.test(name)
  );
}

function containsSubscriberHost(source, host) {
  const match = source && /^\/(?:(?:movie|series|live)\/)?([^/]+)\/([^/]+)\//i.exec(source.pathname);
  if (!match || host === source.hostname) return false;
  try {
    return match.slice(1).some((part) => {
      const secret = decodeURIComponent(part).toLowerCase();
      return secret.length >= 5 ? host.includes(secret) : host.split('.').includes(secret);
    });
  } catch {
    return true;
  }
}

function trustedOrigins(origins, approvedHosts, allowHttp, portAllowed) {
  if (!Array.isArray(origins) || origins.length > 20) throw Error('Invalid media relays');
  const trusted = new Set();
  for (const origin of origins) {
    const u = new URL(origin);
    if (
      u.origin !== origin ||
      !dnsName(u.hostname) ||
      !approvedHosts.includes(u.hostname) ||
      !portAllowed(u) ||
      !(u.protocol === 'https:' || (allowHttp && u.protocol === 'http:'))
    )
      throw Error('Invalid media relay origin');
    trusted.add(origin);
  }
  return trusted;
}

// Signed playback URLs may contain a CDN identifier, never the subscriber's login.
function protectsLogin(media, next) {
  try {
    const login = [decodeURIComponent(media[1]), decodeURIComponent(media[2])];
    const parts = [next.hostname, ...next.pathname.split('/').map(decodeURIComponent)];
    for (const [key, value] of next.searchParams) {
      if (/^(password|pass)$/i.test(key)) return false;
      if (/^(user|username)$/i.test(key) && !next.searchParams.get('token')) return false;
      parts.push(key, value);
    }
    return parts.every((part) => {
      let value = part;
      // A redirect may itself carry an encoded URL. Reject excessive nesting.
      for (let depth = 0; depth < 3; depth++) {
        if (login.some((secret) => value === secret ||
            (secret.length >= 5 && value.includes(secret)) ||
            value.split(/[/?&=]/).includes(secret))) return false;
        if (!/%[0-9a-f]{2}/i.test(value)) return true;
        value = decodeURIComponent(value);
      }
      return false;
    });
  } catch {
    return false;
  }
}

// The capability belongs to this single open() call. A CDN cannot become a
// catalog origin or authorize a later request, even when several hops rotate.
function createMediaRedirectPolicy(origins, mediaHosts, allowHttp, portAllowed) {
  const trusted = trustedOrigins(origins, mediaHosts, allowHttp, portAllowed);
  return function begin(source) {
    if (!trusted.has(source.origin)) return null;
    const media = /^\/(?:(?:movie|series|live)\/)?([^/]+)\/([^/]+)\/\d+(?:\.[a-z0-9]{1,6})?$/i.exec(source.pathname);
    if (!media) return null;
    return (next) => {
      const host = next.hostname.replace(/^\[|\]$/g, '');
      return (dnsName(host) || isIP(host)) && protectsLogin(media, next);
    };
  };
}

// Legacy mode permits exactly one terminal VOD hop.
function createVodRedirectPolicy(origins, approvedHosts, allowHttp, portAllowed) {
  const trusted = trustedOrigins(origins, approvedHosts, allowHttp, portAllowed);
  return function accepts(source, previous, next, approvedIpHop) {
    if (
      !source ||
      !previous ||
      (!approvedIpHop && (!trusted.has(previous.origin) || !dnsName(next.hostname) || next.port)) ||
      (previous.protocol === 'https:' && next.protocol !== 'https:')
    )
      return false;
    const media = /^\/(?:movie|series)\/([^/]+)\/([^/]+)\/\d+\.(mp4|mkv|avi|mov|m4v|webm)$/i.exec(
      source.pathname
    );
    return !!media && next.pathname.toLowerCase().endsWith('.' + media[3].toLowerCase()) &&
      protectsLogin(media, next);
  };
}
module.exports = { createVodRedirectPolicy, createMediaRedirectPolicy, containsSubscriberHost };
