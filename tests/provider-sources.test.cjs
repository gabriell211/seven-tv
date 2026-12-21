'use strict';
const { Readable } = require('node:stream');
const { EventEmitter } = require('node:events');
const { randomBytes } = require('node:crypto');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSources, selectSource, storedSource } = require('../backend/provider/sources.cjs');
const { createProviderNetwork } = require('../backend/provider/network.cjs');
const { createProviderService } = require('../backend/provider/service.cjs');
const { createVault } = require('../backend/provider/vault.cjs');
const { parseM3u } = require('../backend/provider/m3u.cjs');
const { startVideo } = require('../backend/provider/start-video.cjs');
const definition = {
  id: 'second', label: 'Outro', origin: 'https://second.test',
  playlistHosts: ['catalog.test'], mediaHosts: ['files.test'], detectTransport: true,
};
function fixture() {
  const calls = [];
  const common = {
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    requestImpl(url, options, done) {
      const req = new EventEmitter();
      req.setTimeout = () => {};
      req.end = () => {
        calls.push(url.hostname);
        const host = url.hostname === 'second.test' ? 'files.test' : 'video.test';
        const res = Readable.from([Buffer.from('#EXTM3U\n#EXTINF:-1,Movie\nhttps://' + host + '/movie/u/p/1.mp4\n')]);
        res.statusCode = 200;
        res.headers = {};
        done(res);
      };
      return req;
    },
  };
  const primary = createProviderNetwork({
    ...common, sourceOrigin: 'https://primary.test', accountOrigin: 'https://original.test',
    mediaHosts: ['video.test'],
  });
  return { primary, network: createSources(primary, [definition], common), calls };
}
test('source choice isolates both identical logins, keeps old credential JSON and only publishes labels', async () => {
  const { network, calls } = fixture(), issued = [], vault = createVault(randomBytes(32));
  const store = {
    async issue(id, data) { issued.push({id, data}); return 'cookie'; },
    async import(id, entries) { for await (const entry of entries) assert.equal(entry.title, 'Movie'); },
  };
  const service = createProviderService({ network, store, vault });
  await Promise.all([service.login('u','p'), service.login('u','p','second')]);
  await service.close();
  assert.deepEqual(network.choices, [{id:'second', label:'Outro'}]);
  assert.deepEqual(calls.sort(), ['primary.test','second.test']);
  assert.deepEqual(issued.find(x => x.id === vault.id('https://original.test:u')).data, {username:'u',password:'p'});
  const second = issued.find(x => x.id === vault.id('https://second.test:u')).data;
  assert.equal(storedSource(network, second).sourceOrigin, definition.origin);
  assert.throws(() => storedSource(network, {...second,origin:'https://other.test'}));
  assert.throws(() => storedSource(fixture().primary, second));
  assert.equal(network.detectTransport('https://files.test/a'),true);
  assert.equal(network.detectTransport('https://video.test/a'),false);
});
test('explicit source mode rejects the retired default before an upstream request', async () => {
  const { network, calls } = fixture();
  const service = createProviderService({ network, vault:createVault(randomBytes(32)), requireSource:true });
  await assert.rejects(service.login('u','p'), error => error.code === 'credentials');
  assert.deepEqual(calls, []);
  await service.close();
});
test('a URL, an unknown alias or a cross-source redirect never receives credentials', async () => {
  const { network, primary, calls } = fixture();
  for (const alias of ['https://evil.test', 'constructor', null, {}, ['second']])
    assert.throws(() => selectSource(network, alias));
  const second = selectSource(network, 'second');
  assert.throws(() => second.validate('https://second.test/secret', 'media'));
  assert.throws(() => second.validate('https://primary.test/secret', 'playlist'));
  assert.throws(() => primary.validate('https://catalog.test/secret','playlist'));
  assert.throws(() => createSources(primary,[{...definition,mediaHosts:['video.test']}]));
  await assert.rejects(network.open('https://files.test/secret',{kind:'playlist'}));
  assert.deepEqual(calls,[]);
  (await network.open('https://files.test/video.mp4', {kind:'media'})).destroy();
  assert.deepEqual(calls,['files.test']);
});
test('pending logins reserve shared capacity before DNS, also across sources', async () => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const network = { sourceOrigin:'https://one.test', async open() { await wait; throw Error(); } };
  const service = createProviderService({ network, vault:createVault(randomBytes(32)), maxImports:1 });
  const first = service.login('u','p');
  await assert.rejects(service.login('u','p','second'), e => e.code === 'busy');
  release();
  await assert.rejects(first);
  await service.close();
});
async function parse(body, options) {
  const items = [];
  for await (const item of parseM3u(Readable.from([Buffer.from('#EXTM3U\n' + body)]),options)) items.push(item);
  return items;
}
test('large exports recover embedded quotes and tvg-name without trusting anonymous URLs', async () => {
  const blank = '#EXTINF:-1 tvg-name="",\nhttps://files.test/movie/u/p/1.mp4\n';
  const other = '#EXTINF:-1 tvg-name="Outro",\nhttps://files.test/movie/u/p/2.mp4\n';
  const quoted = '#EXTINF:-1 tvg-name="Com "aspas" group-title="Drama, TV",Com "aspas\nhttps://files.test/movie/u/p/3.mp4\n';
  const result = await parse(blank+other+quoted);
  assert.deepEqual(result.map(i=>i.title), ['Outro','Com "aspas']);
  assert.equal(result[1].category,'Drama, TV');
  const damaged = '#EXTINF:-1 type="playlist" tvg-id="Esse Amor é Para \'Você"" tvg-logo="https://images.test/1.jpg" description="",Esse Amor é Para \'Você"\nhttps://panel.test/ssiptv/get/u/p/list_episodes/3/\n';
  const recovered = await parse(damaged);
  assert.equal(recovered[0].title,"Esse Amor é Para 'Você\"");
  await assert.rejects(parse(blank));
  await assert.rejects(parse(blank+other, {maxEntries:1}), e=>e.code==='size');
  await assert.rejects(parse(blank+other, {validateUrl(){throw Error();}}), e=>e.code==='destination');
});
test('mislabelled transport is handed to HLS once, genuine MP4 stays seekable and denied admission frees the stream', async () => {
  for (const type of ['video/MP2T','application/mp2t; charset=binary','video/mp4','busy']) {
    let calls = 0;
    const res = new EventEmitter(), stream = Readable.from([]);
    stream.statusCode = 206;
    stream.headers = {'content-type':type==='busy'?'video/mp2t':type,'content-range':'bytes 0-31/32'};
    const options = {res, account:{id:'a'}, item:{id:'m',kind:'movies',extension:'mp4',url:'https://files.test/m.mp4'},
      network: {detectTransport:()=>true, async open(url,opts){calls++;assert.equal(opts.range,'bytes=0-');return stream;}},
      hls: {async start(account, item, input) {
        assert.equal(input,stream);assert.equal(item.transport,true);assert.equal(item.extension,'ts');
        if(type==='busy')throw Error('busy');
        return 'hls-id';
      }},
    };
    if(type==='busy')await assert.rejects(startVideo(options),/busy/);
    else assert.equal((await startVideo(options)).type,type==='video/mp4'?'mp4':'hls');
    assert.equal(calls,1);assert.equal(stream.destroyed,type==='video/mp4'||type==='busy');
    stream.destroy();
  }
});
