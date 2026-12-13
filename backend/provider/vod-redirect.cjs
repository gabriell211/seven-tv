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
  const match = source && /^\/(?:movie|series)\/([^/]+)\/([^/]+)\//i.exec(source.pathname);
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

// Only exact, independently approved origins may choose the last VOD hop.
// A newly selected CDN is never added to the server's trusted origins.
function createVodRedirectPolicy(origins, approvedHosts, allowHttp, portAllowed) {
  if (!Array.isArray(origins) || origins.length > 20) throw Error('Invalid VOD relays');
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
      throw Error('Invalid VOD relay origin');
    trusted.add(origin);
  }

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
    if (!media || !next.pathname.toLowerCase().endsWith('.' + media[3].toLowerCase())) return false;
    // Do not propagate a subscriber's playlist login to another hostname.
    try {
      const login = [decodeURIComponent(media[1]), decodeURIComponent(media[2])];
      const parts = [next.hostname, ...next.pathname.split('/').map(decodeURIComponent)];
      for (const [key, value] of next.searchParams) {
        // A CDN can include its own identifier alongside the playback token.
        // It must not carry either part of the subscriber's actual login.
        if (/^(password|pass)$/i.test(key)) return false;
        if (/^(user|username)$/i.test(key) && !next.searchParams.get('token')) return false;
        parts.push(key, value);
      }
      return !login.some((secret) =>
        parts.some(
          (value) =>
            value === secret ||
            (secret.length >= 5 && value.includes(secret)) ||
            value.split(/[/?&=]/).includes(secret)
        )
      );
    } catch {
      return false;
    }
  };
}
module.exports = { createVodRedirectPolicy, containsSubscriberHost };
