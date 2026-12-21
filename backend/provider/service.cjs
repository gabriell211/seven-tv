'use strict';
const { parseM3u, sameCredentials } = require('./m3u.cjs');
const { ProviderError } = require('./network.cjs');
const { digitalPrimaryUrl, digitalEntries, digitalEpisodes } = require('./digital.cjs');

const { selectSource, storedSource } = require('./sources.cjs');

function validCredentials(username, password) {
  return [username, password].every(
    (v) =>
      typeof v === 'string' &&
      v.length > 0 &&
      Buffer.byteLength(v) <= 128 &&
      !/[\u0000-\u001f\u007f]/.test(v),
  );
}
function primaryUrl(network, { username, password }) {
  if (network.type === 'ssiptv') return digitalPrimaryUrl(network, { username, password });
  const source = new URL('/get.php', network.sourceOrigin);
  source.search = new URLSearchParams({ username, password, type: 'm3u_plus', output: 'mpegts' }).toString();
  return source.href;
}
function videoKey(entry) {
  const id = /\/(\d{1,16})(?:\.[a-z0-9]{1,6})?$/i.exec(new URL(entry.url).pathname)?.[1];
  return id ? entry.kind + ':' + id : null;
}

function createProviderService({
  network,
  store,
  vault,
  sigma = null,
  maxImports = 2,
  requireSource = false,
  logger = () => {},
  clock = Date.now,
}) {
  const imports = new Map(),
    refreshAfter = new Map(),episodeLoads=new Map(),episodeControllers=new Set();
  let closing = false,
    pending = 0;
  const accountIdFor = (credentials) => {
    const source = storedSource(network, credentials);
    return vault.id((source.accountOrigin || source.sourceOrigin) + ':' + credentials.username);
  };
  function remember(accountId, ttl = 6 * 3600000) {
    if (!sigma) return;
    refreshAfter.delete(accountId);
    refreshAfter.set(accountId, clock() + ttl);
    if (refreshAfter.size > 5000) refreshAfter.delete(refreshAfter.keys().next().value);
  }
  function start(accountId, controller, work, version = null) {
    const previous = imports.get(accountId);
    previous?.controller.abort();
    remember(accountId);
    const job = (async () => {
      if (previous) await previous.job;
      await work();
    })()
      .catch(() => {
        if (!controller.signal.aborted) {
          remember(accountId, 60000);
          logger('seven_tv_provider_import_failed');
        }
      })
      .finally(() => {
        controller.abort();
        if (imports.get(accountId)?.controller === controller) imports.delete(accountId);
      });
    imports.set(accountId, { job, controller, version });
  }
  async function resolve(accountId, credentials, url) {
    const urls = await sigma.resolve(credentials, url);
    if (urls === null) remember(accountId, 60000);
    return urls;
  }
  async function openPrimary(credentials, signal) {
    const selected = storedSource(network, credentials);
    const url = primaryUrl(selected, credentials);
    const response = await selected.open(url, { kind: 'playlist', signal });
    try {
      const iterator = parseM3u(response, {
        validateUrl: (value) => selected.validate(value, selected.type==='ssiptv'?'playlist':'media'),
        validateArtwork: (value) => selected.validate(value, 'artwork'),
      });
      const first = await iterator.next();
      if (first.done || !sameCredentials(first.value.url, credentials.username, credentials.password))
        throw new ProviderError('credentials');
      return { url, response, iterator, first: first.value };
    } catch (error) {
      response.destroy();
      throw error;
    }
  }
  async function importCatalog(accountId, credentials, primary, signal, knownUrls) {
    const selected=storedSource(network,credentials);
    if(selected.type==='ssiptv'){
      try{
        return await store.import(accountId,digitalEntries({network:selected,credentials,signal,primary}),{
          credentialVersion:vault.version(JSON.stringify(credentials)),
        });
      }finally{primary.response.destroy()}
    }
    // A reseller lookup is never proof of the subscriber's password.
    const supplement = sigma && credentials.source === undefined;
    const lookup = knownUrls ?? (supplement && resolve(accountId, credentials, primary.url));
    const seen = new Set();
    async function* entries() {
      let current = primary.first;
      while (current) {
        if (supplement && current.kind !== 'live') {
          const key = videoKey(current);
          if (key) seen.add(key);
        }
        yield current;
        current = (await primary.iterator.next()).value;
      }
    }
    async function* extras() {
      for (const url of (await lookup) ?? []) {
        const added = new Set();
        async function* unique() {
          for await (const item of sigma.videos(url, credentials, signal)) {
            const key = videoKey(item);
            if (key && (seen.has(key) || added.has(key))) continue;
            if (key) added.add(key);
            yield item;
          }
        }
        yield unique();
      }
    }
    try {
      const result = await store.import(accountId, entries(), {
        extraSources: supplement ? extras() : null,
        credentialVersion: vault.version(JSON.stringify(credentials)),
      });
      if (result?.extraSource) logger('seven_tv_sigma_playlist_' + result.extraSource);
    } finally {
      primary.response.destroy();
    }
  }
  return {
    async ensureEpisodes(account,item){
      if(item.kind!=='series'||item.extension!=='index')return;
      if(closing)throw new ProviderError('busy');
      const key=account.id+':'+account.generation+':'+item.id;
      const cached=episodeLoads.get(key);
      if(cached&&cached.expires>clock())return cached.promise;
      if(episodeLoads.size>=256)episodeLoads.delete(episodeLoads.keys().next().value);
      const active=[...episodeLoads.values()].filter(entry=>entry.running).length;
      if(active>=4)throw new ProviderError('busy');
      const controller=new AbortController();episodeControllers.add(controller);
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]);
      const entry={running:true,expires:clock()+600000,promise:null};
      entry.promise=(async()=>{
        const credentials=await store.credentials(account),selected=storedSource(network,credentials);
        if(selected.type!=='ssiptv')throw new ProviderError('destination');
        return store.insertEpisodes(account,item,digitalEpisodes({network:selected,credentials,signal,summary:{...item,digitalSummary:true}}));
      })().catch(error=>{episodeLoads.delete(key);throw error}).finally(()=>{
        entry.running=false;controller.abort();episodeControllers.delete(controller);
      });
      episodeLoads.set(key,entry);
      return entry.promise;
    },
    async login(username, password, source) {
      if (!validCredentials(username, password)) throw new ProviderError('credentials');
      if (requireSource && source === undefined) throw new ProviderError('credentials');
      if (closing || pending + imports.size >= maxImports) throw new ProviderError('busy');
      const selected = source === undefined ? network : selectSource(network, source);
      const credentials = source === undefined ? { username, password }
        : { username, password, source, origin: selected.sourceOrigin };
      const accountId = accountIdFor(credentials);
      const controller = new AbortController(),
        signal = AbortSignal.any([controller.signal, AbortSignal.timeout(selected.type === 'ssiptv' ? 900000 : source === undefined ? 180000 : 360000)]);
      let primary,
        handedOff = false;
      pending++;
      try {
        primary = await openPrimary(credentials, signal);
        const cookie = await store.issue(accountId, credentials);
        const version = vault.version(JSON.stringify(credentials));
        if (!closing && imports.get(accountId)?.version !== version) {
          start(accountId, controller, () => importCatalog(accountId, credentials, primary, signal), version);
          handedOff = true;
        }
        return { cookie };
      } catch (error) {
        if (error instanceof ProviderError) throw error;
        throw new ProviderError();
      } finally {
        pending--;
        if (!handedOff) {
          controller.abort();
          primary?.response.destroy();
        }
      }
    },
    refresh(account) {
      if (imports.has(account.id)) return true;
      if (
        !sigma ||
        closing ||
        pending + imports.size >= maxImports ||
        (refreshAfter.get(account.id) || 0) > clock()
      )
        return false;
      const controller = new AbortController(),
        signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)]);
      start(account.id, controller, async () => {
        const credentials = await store.credentials(account);
        if (
          !validCredentials(credentials.username, credentials.password) ||
          credentials.source !== undefined ||
          accountIdFor(credentials) !== account.id
        )
          return;
        const urls = await resolve(account.id, credentials, primaryUrl(network, credentials));
        if (urls === null || signal.aborted) return;
        const primary = await openPrimary(credentials, signal);
        await importCatalog(account.id, credentials, primary, signal, urls);
      });
      return true;
    },
    async close() {
      closing = true;
      for (const entry of imports.values()) entry.controller.abort();
      for(const controller of episodeControllers)controller.abort();
      await Promise.allSettled([...imports.values()].map((entry) => entry.job).concat([...episodeLoads.values()].map(entry=>entry.promise)));
    },
  };
}
module.exports = { createProviderService, validCredentials };
