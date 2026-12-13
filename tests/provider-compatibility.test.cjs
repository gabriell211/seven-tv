'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync, execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { Readable, Writable } = require('node:stream');
const { createProviderHls } = require('../backend/provider/hls.cjs');
const { ProviderError } = require('../backend/provider/network.cjs');
const { parseRange } = require('../backend/playback/media.cjs');

const ffmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', windowsHide: true }).status === 0;
const owner = { id: 'owner', sessionId: 'tv' };
const movie = {
  id: 'movie',
  kind: 'movies',
  extension: 'mp4',
  compatibility: true,
  url: 'https://media.test/private/movie.mp4',
};
const busy = (error) => error instanceof ProviderError && error.code === 'busy';

async function setup(t, open) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'seven-tv-compat-test-'));
  const directory = path.join(root, 'streams');
  const hls = createProviderHls({
    directory,
    network: { open },
    maxJobs: 4,
    freeSpace: async () => 32 * 1024 ** 3,
  });
  t.after(async () => {
    try {
      await hls.close();
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
  return { root, directory, hls };
}

async function makeMovie(root) {
  const file = path.join(root, 'movie.mp4');
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=320x180:rate=15',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440',
      '-t',
      '3',
      '-c:v',
      'mpeg4',
      '-q:v',
      '3',
      '-c:a',
      'libmp3lame',
      '-ac',
      '1',
      file,
    ],
    { timeout: 15000, windowsHide: true }
  );
  const bytes = await fs.readFile(file);
  assert.ok(bytes.indexOf('mdat') > 0 && bytes.indexOf('moov') > bytes.indexOf('mdat'));
  return bytes;
}

async function readHls(hls, id, name) {
  const chunks = [];
  const res = new Writable({
    write(chunk, encoding, done) {
      chunks.push(chunk);
      done();
    },
  });
  res.writeHead = (status) => {
    res.statusCode = status;
  };
  assert.equal(await hls.serve({ method: 'GET', headers: {} }, res, owner, id, name), true);
  assert.equal(res.statusCode, 200);
  return Buffer.concat(chunks);
}

test(
  'MP4 compatibility seeks a trailing index and serves isolated H.264/AAC HLS',
  { skip: !ffmpeg },
  async (t) => {
    const requests = [];
    const { root, directory, hls } = await setup(t, async (url, options) => {
      const range = parseRange(options.range, movieBytes.length);
      requests.push({ url, kind: options.kind, range });
      if (!range) throw new ProviderError('range');
      const { start, end } = range;
      const stream = Readable.from([movieBytes.subarray(start, end + 1)]);
      stream.statusCode = 206;
      stream.headers = {
        'content-type': 'video/mp4',
        'content-range': `bytes ${start}-${end}/${movieBytes.length}`,
        'content-length': String(end - start + 1),
      };
      return stream;
    });
    const movieBytes = await makeMovie(root);
    const starting = hls.start(owner, movie);
    await assert.rejects(hls.start({ id: 'another', sessionId: 'phone' }, movie), busy);
    const id = await starting;
    assert.ok(
      requests.some((request) => request.range.start > 0),
      'FFmpeg must seek within the MP4'
    );
    assert.ok(requests.every((request) => request.url === movie.url && request.kind === 'media'));

    const other = { ...owner, sessionId: 'different-device' };
    await assert.rejects(hls.start(other, movie), busy);
    assert.equal(await hls.serve({}, {}, other, id, 'index.m3u8'), false);
    await hls.stop(other, id);
    const manifest = (await readHls(hls, id, 'index.m3u8')).toString();
    assert.doesNotMatch(manifest, /private|media\.test|127\.0\.0\.1/);
    const segment = manifest.split('\n').find((line) => /^seg-\d+\.ts$/.test(line));
    assert.ok(segment);
    assert.equal(await hls.serve({}, {}, other, id, segment), false);
    const bytes = await readHls(hls, id, segment);
    const { streams } = JSON.parse(
      execFileSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_entries',
          'stream=codec_type,codec_name,pix_fmt,channels',
          '-of',
          'json',
          'pipe:0',
        ],
        { input: bytes, encoding: 'utf8', timeout: 15000, windowsHide: true }
      )
    );
    const video = streams.find((stream) => stream.codec_type === 'video');
    const audio = streams.find((stream) => stream.codec_type === 'audio');
    assert.equal(video.codec_name, 'h264');
    assert.equal(video.pix_fmt, 'yuv420p');
    assert.equal(audio.codec_name, 'aac');
    assert.equal(audio.channels, 2);
    await hls.stop(owner, id);
    assert.equal(await hls.serve({}, {}, owner, id, segment), false);
    assert.deepEqual(await fs.readdir(directory), []);
  }
);

test(
  'MP4 compatibility preserves upstream 403 and releases the conversion slot',
  { skip: !ffmpeg },
  async (t) => {
    const { directory, hls } = await setup(t, async () => {
      throw new ProviderError('denied', 403);
    });
    for (const account of [owner, { id: 'another', sessionId: 'phone' }]) {
      await assert.rejects(
        hls.start(account, movie),
        (error) => error instanceof ProviderError && error.code === 'denied' && error.status === 403
      );
      assert.deepEqual(await fs.readdir(directory), []);
    }
  }
);
