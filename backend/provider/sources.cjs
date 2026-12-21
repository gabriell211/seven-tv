'use strict';
const { createProviderNetwork, ProviderError } = require('./network.cjs');

function domains(value, required = false) {
  if (!Array.isArray(value) || value.length > 50 || (required && !value.length) ||
      value.some((host) => typeof host !== 'string' || host.length > 253 ||
        !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)))
    throw Error('Invalid source domains');
  return value;
}

// Only server settings may supply URLs. Each playlist has its own redirect policy.
function createSources(primary, definitions = [], common = {}) {
  if (!Array.isArray(definitions) || definitions.length > 5) throw Error('Invalid provider sources');
  const choices = [], byId = new Map(), media = new Map(), mixed = new Set();
  for (const definition of definitions) {
    const { id, label, origin, type = 'xtream', playlistHosts = [], mediaHosts, redirectHosts = [], vodRelays = [], dynamicMediaOrigins = [], liveRelayOrigins = [] } = definition;
    if (typeof id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(id) || byId.has(id) ||
        typeof label !== 'string' || !/^[\p{L}\p{N} ._-]{1,28}$/u.test(label) || !label.trim() ||
        !['xtream', 'ssiptv'].includes(type))
      throw Error('Invalid provider source');
    const network = createProviderNetwork({
      ...common, sourceOrigin: origin, playlistHosts: domains(playlistHosts),
      mediaHosts: domains(mediaHosts, true), redirectHosts: domains(redirectHosts), vodRelays, dynamicMediaOrigins, liveRelayOrigins,
    });
    network.type = type;
    if (network.sourceOrigin !== origin || [primary.sourceOrigin, primary.accountOrigin].includes(origin) ||
        [...byId.values()].some((n) => n.sourceOrigin === origin)) throw Error('Duplicate source origin');
    for (const host of mediaHosts) {
      if (definition.detectTransport === true) mixed.add(host);
      if (media.has(host)) throw Error('Ambiguous media host');
      if (primary.allowsMediaHost(host)) throw Error('Overlapping media host');
      media.set(host, network);
    }
    byId.set(id, {
      ...network,
      type,
      validate(url, kind) {
        const checked = network.validate(url, kind);
        if (kind === 'media' && !mediaHosts.includes(checked.hostname)) throw new ProviderError('destination');
        return checked;
      },
    });
    choices.push({ id, label });
  }
  return {
    ...primary,
    choices,
    select(id) {
      if (id === undefined) return primary;
      const selected = byId.get(id);
      if (!selected) throw new ProviderError('credentials');
      return selected;
    },
    detectTransport(url) {
      return mixed.size > 0 && mixed.has(new URL(url).hostname);
    },
    sourceTypeForMedia(url) {
      let host;
      try { host = new URL(url).hostname; } catch { return null; }
      return media.get(host)?.type || 'xtream';
    },
    async open(url, options = {}) {
      if (options.kind && options.kind !== 'media') return primary.open(url, options);
      let host;
      try { host = new URL(url).hostname; } catch { throw new ProviderError('destination'); }
      const source = media.get(host) ||
        (options.trustedMediaOrigin && options.sourceHost && media.get(options.sourceHost));
      return (source || primary).open(url, options);
    },
  };
}

function selectSource(network, source) {
  if (source === undefined) return network.select ? network.select() : network;
  if (!network.select) throw new ProviderError('credentials');
  return network.select(source);
}

function storedSource(network, credentials) {
  const selected = selectSource(network, credentials.source);
  if (credentials.source !== undefined ? selected.sourceOrigin !== credentials.origin : credentials.origin !== undefined)
    throw new ProviderError('destination');
  return selected;
}
module.exports = { createSources, selectSource, storedSource };
