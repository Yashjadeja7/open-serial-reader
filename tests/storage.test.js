// Offline copies on the device (file-store.js, offline.js): IndexedDB in browsers, memory here.
// The device database is replaced by small stand-ins with the same four operations.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFileStore, memoryBackend, usageSummary, formatBytes, byteSize, LEGACY_PREFIX, openDeviceBackend } from '../app/js/file-store.js';
import { spaceToFree, savedCount, saveNovelOffline, savableChapters } from '../app/js/offline.js';
import { cacheFile, cachedFile, forgetFile } from '../app/js/store.js';

// A localStorage stand-in.
function fakeLocalStorage(items = {}) {
  const map = new Map(Object.entries(items));
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    keys: () => [...map.keys()],
  };
}

test('a saved copy can be read straight away, before the device has finished writing it', async () => {
  let release;
  const slow = memoryBackend();
  const put = slow.put;
  slow.put = (r) => new Promise((ok) => (release = () => put(r).then(ok)));
  const store = createFileStore({ backend: slow });
  const writing = store.save('https://a.example/1.md', 'Chapter one');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal((await store.load('https://a.example/1.md')).text, 'Chapter one');
  release();
  assert.equal(await writing, true);
  assert.equal((await store.load('https://a.example/1.md')).text, 'Chapter one');
});

test('copies keep what they belong to, their size and when they were saved', async () => {
  const store = createFileStore({ backend: memoryBackend(), now: () => 42 });
  await store.save('https://a.example/c/1.md', 'héllo', { novel: 'https://a.example/novel.json', entry: 'c1' });
  const copy = await store.load('https://a.example/c/1.md');
  assert.deepEqual({ ...copy }, { address: 'https://a.example/c/1.md', text: 'héllo', at: 42, size: 6, novel: 'https://a.example/novel.json', entry: 'c1' });
  const [info] = await store.list();
  assert.equal(info.text, undefined, 'listing never carries the texts');
  assert.equal(info.size, byteSize('héllo'));
});

test('without IndexedDB (private windows, tests) copies are kept in memory and everything still works', async () => {
  assert.equal(await openDeviceBackend({ idb: null }), null);
  const store = createFileStore({ backend: Promise.resolve(null) });
  assert.equal(await store.kind(), 'memory');
  await store.save('https://a.example/x', 'x');
  assert.equal((await store.load('https://a.example/x')).text, 'x');
});

test('a database that never answers falls back to memory after the timeout', async () => {
  const silent = { open: () => ({}) }; // no events ever fire
  assert.equal(await openDeviceBackend({ idb: silent, timeout: 5 }), null);
});

test('copies an older version kept in localStorage move to the device store once, then leave localStorage', async () => {
  const legacy = fakeLocalStorage({
    'osr.library': '{"kind":"library"}',
    [LEGACY_PREFIX + 'https://a.example/novel.json']: JSON.stringify({ text: '{"kind":"novel"}', at: 5 }),
    [LEGACY_PREFIX + 'https://a.example/archive-1.json']: JSON.stringify({ text: '{}', at: 6, updated: '2026-01-01T00:00:00Z', hash: 'sha256-x' }),
  });
  const backend = memoryBackend();
  const store = createFileStore({ backend, legacy });
  await store.ready;
  assert.deepEqual(legacy.keys(), ['osr.library'], 'only the Library and settings stay in localStorage');
  const archive = await store.load('https://a.example/archive-1.json');
  assert.equal(archive.hash, 'sha256-x', 'extra details survive the move');
  assert.equal(archive.at, 6);
  assert.equal((await store.load('https://a.example/novel.json')).text, '{"kind":"novel"}');
  // A second start finds nothing more to move.
  await createFileStore({ backend, legacy }).ready;
  assert.equal((await store.list()).length, 2);
});

test('a copy that fails to move stays in localStorage, to try again next time', async () => {
  const legacy = fakeLocalStorage({ [LEGACY_PREFIX + 'https://a.example/n.json']: JSON.stringify({ text: 'n', at: 1 }) });
  const backend = memoryBackend();
  backend.put = async () => {
    throw new Error('disk error');
  };
  await createFileStore({ backend, legacy }).ready;
  assert.equal(legacy.keys().length, 1);
});

test('device full: the oldest third of the copies make room, and the new copy is written', async () => {
  const backend = memoryBackend();
  const put = backend.put;
  let full = false;
  backend.put = async (r) => {
    if (full) {
      full = false;
      throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    }
    return put(r);
  };
  let t = 0;
  const store = createFileStore({ backend, now: () => ++t });
  for (const n of [1, 2, 3, 4, 5, 6]) await store.save(`https://a.example/${n}`, String(n));
  full = true;
  assert.equal(await store.save('https://a.example/new', 'new'), true);
  const left = (await store.list()).map((i) => i.address).sort();
  assert.deepEqual(left, ['https://a.example/3', 'https://a.example/4', 'https://a.example/5', 'https://a.example/6', 'https://a.example/new']);
});

test('a copy that still cannot be written is kept for this visit', async () => {
  const backend = memoryBackend();
  backend.put = async () => {
    throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  };
  const store = createFileStore({ backend });
  assert.equal(await store.save('https://a.example/1', 'one'), false);
  assert.equal((await store.load('https://a.example/1')).text, 'one');
  assert.equal((await store.list()).length, 1);
});

test('forgetting and removing by a rule', async () => {
  const store = createFileStore({ backend: memoryBackend() });
  await store.save('https://a.example/1', 'aaaa', { novel: 'A' });
  await store.save('https://a.example/2', 'bb', { novel: 'B' });
  await store.save('https://a.example/3', 'c');
  await store.forget('https://a.example/3');
  assert.equal(await store.load('https://a.example/3'), null);
  assert.deepEqual(await store.removeWhere((i) => i.novel === 'A'), { count: 1, bytes: 4 });
  assert.deepEqual((await store.list()).map((i) => i.address), ['https://a.example/2']);
});

test('the app-wide store keeps copies for the service code (memory under Node)', async () => {
  await cacheFile('https://z.example/novel.json', '{"a":1}', { novel: 'https://z.example/novel.json' });
  assert.equal((await cachedFile('https://z.example/novel.json')).text, '{"a":1}');
  await forgetFile('https://z.example/novel.json');
  assert.equal(await cachedFile('https://z.example/novel.json'), null);
});

test('usage is summed per novel, biggest first; sizes are shown in plain words', () => {
  const sum = usageSummary([
    { address: '1', size: 1000, novel: 'A' },
    { address: '2', size: 5000, novel: 'B' },
    { address: '3', size: 2000, novel: 'A' },
    { address: '4', size: 10 },
  ]);
  assert.equal(sum.bytes, 8010);
  assert.equal(sum.count, 4);
  assert.deepEqual(sum.novels.map((g) => [g.novel, g.bytes, g.count]), [['B', 5000, 1], ['A', 3000, 2], [null, 10, 1]]);
  assert.equal(formatBytes(0), 'nothing');
  assert.equal(formatBytes(512), '512 bytes');
  assert.equal(formatBytes(850_000), '850 KB');
  assert.equal(formatBytes(12_400_000), '12.4 MB');
  assert.equal(formatBytes(1_500_000_000), '1.5 GB');
});

test('"Free up space" removes finished chapters and novels not followed; keeps unread, unlocked and lists', () => {
  const infos = [
    { address: 'A/novel.json', novel: 'A' },
    { address: 'A/1.md', novel: 'A', entry: 'a1' },
    { address: 'A/2.md', novel: 'A', entry: 'a2' },
    { address: 'A/3.md', novel: 'A', entry: 'a3', owned: true },
    { address: 'B/novel.json', novel: 'B' },
    { address: 'B/1.md', novel: 'B', entry: 'b1' },
    { address: 'list.json' },
  ];
  const out = spaceToFree(infos, { isFollowed: (n) => n === 'A', isFinished: (n, e) => e === 'a1' || e === 'a3' });
  assert.deepEqual(out.map((i) => i.address), ['A/1.md', 'B/novel.json', 'B/1.md']);
});

test('saving a novel for offline downloads only chapters that can be read and are not saved yet', async () => {
  const chapters = [
    { id: 'c1', contentAddress: 'https://a.example/1.md' },
    { id: 'c2', contentAddress: 'https://a.example/2.md' },
    { id: 'c3', contentAddress: null }, // locked
    { id: 'c4', contentAddress: 'https://a.example/4.md' },
  ];
  assert.equal(savableChapters(chapters).length, 3);
  const infos = [{ address: 'https://a.example/1.md' }];
  assert.equal(savedCount(chapters, infos), 1);
  const asked = [];
  const progress = [];
  const result = await saveNovelOffline('https://a.example/novel.json', chapters, infos, {
    load: async (c, opts) => {
      asked.push([c.id, opts.novel]);
      return c.id === 'c4' ? { error: 'fetch-failed' } : { text: 'x' };
    },
    onProgress: (d, t) => progress.push(`${d}/${t}`),
  });
  assert.deepEqual(asked, [['c2', 'https://a.example/novel.json'], ['c4', 'https://a.example/novel.json']]);
  assert.deepEqual(result, { saved: 1, failed: 1, total: 2 });
  assert.deepEqual(progress, ['0/2', '1/2', '2/2']);
});

test('saving for offline stops when asked', async () => {
  const controller = new AbortController();
  const chapters = [1, 2, 3].map((n) => ({ id: 'c' + n, contentAddress: `https://a.example/${n}.md` }));
  let calls = 0;
  const r = await saveNovelOffline('N', chapters, [], {
    signal: controller.signal,
    load: async () => {
      calls++;
      controller.abort();
      return { text: 'x' };
    },
  });
  assert.equal(calls, 1);
  assert.equal(r.saved, 1);
});
