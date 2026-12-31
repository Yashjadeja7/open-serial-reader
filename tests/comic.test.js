// Comics that scroll (a draft: spec drafts D10): the picture list, fingerprints, words, and keeping the
// pictures on this device. How they look on screen is checked by hand in a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { picturesOf, wordsOf, pageDirection, sheetsOf } from '../app/js/lib/pictures.js';
import { singles, fit, zoomAt, keepInside } from '../app/js/comic-pager.js';
import { plainText, parse } from '../app/js/lib/serial-markdown.js';
import { buildEntries, isComic, comicLayout } from '../app/js/novel.js';
import { loadChapterText, loadPictureList, keepPictures, keptPictureOf, fetchPicture, keepOwned } from '../app/js/service.js';
import { savedCount, picturesToSave, saveNovelOffline, spaceToFree, copiesToRemove } from '../app/js/offline.js';
import { createFileStore, memoryBackend } from '../app/js/file-store.js';
import { savedFiles, removeFiles, cachedFile } from '../app/js/store.js';
import { buildText, speakableText } from '../app/js/text-view.js';
import { buildTextMap } from '../app/js/text-map.js';
import { collectPublicFiles, verifyCopy } from '../app/js/copies.js';
import { hash } from '../app/js/permanence.js';
import { fakeDocument } from './fake-dom.js';
import { fakeFetch } from './helpers.js';

const VECTORS = JSON.parse(fs.readFileSync(new URL('./vectors/pictures.json', import.meta.url), 'utf8'));
for (const c of VECTORS.cases) {
  test(`picture list: ${c.name}`, () => {
    const got = picturesOf(c.text, c.chapter, c.list, c.listAddress);
    assert.deepEqual(got, c.expect);
    assert.deepEqual(got.map(wordsOf), c.say);
  });
}

let web = {};
let asked = [];
globalThis.fetch = async (address, how = {}) => {
  asked.push(how.cache === 'reload' ? `${address} (past caches)` : address);
  const f = web[address];
  if (web === null || f === 'offline') throw new TypeError('offline');
  return new Response(f === undefined ? 'no' : f, { status: f === undefined ? 404 : 200 });
};
const bytesOf = (x) => (typeof x === 'string' ? new TextEncoder().encode(x) : x);
const print = (x) => hash(bytesOf(x));

let n = 0;
// A comic with `count` chapters of three pictures; the last one is the same in every chapter.
async function comic({ count = 1, folder = '', fromPrivate = false, owned = false } = {}) {
  const host = `https://comic${++n}.example`;
  const at = `${host}/${folder}novel.json`;
  const entries = [];
  web = {};
  const put = async (path, content) => ((web[`${host}/${folder}${path}`] = content), print(content));
  const last = await put('p/end.webp', new Uint8Array(50).fill(9));
  for (let i = 1; i <= count; i++) {
    const text = `![One](../p/${i}a.webp)\n\n![Two](../p/${i}b.webp)\n\n![End](../p/end.webp)\n`;
    const list = JSON.stringify({ spec: '1.0', kind: 'pictures', items: [
      { url: `../p/${i}a.webp`, width: 800, height: 1280, hash: await put(`p/${i}a.webp`, new Uint8Array(300).fill(i)), transcript: [{ who: 'Pim', text: 'Hello?' }] },
      { url: `../p/${i}b.webp`, width: 800, height: 640, hash: await put(`p/${i}b.webp`, new Uint8Array(200).fill(i)), transcript: [] },
      { url: '../p/end.webp', width: 800, height: 400, hash: last },
    ] });
    entries.push({ id: `c${i}`, number: i, title: `Chapter ${i}`, access: 'free', published: `2026-01-0${i}T00:00:00Z`, content: `c/${i}.md`, content_hash: await put(`c/${i}.md`, text), pictures: { url: `c/${i}.json`, hash: await put(`c/${i}.json`, list), size: 550 } });
  }
  const data = { spec: '1.0', kind: 'novel', layout: 'strip', id: `urn:uuid:c${n}`, self: at, title: 'A comic', updated: '2026-02-01T00:00:00Z', entries };
  await put('novel.json', JSON.stringify(data));
  asked = [];
  const files = fromPrivate ? [{ address: at, data: { ...data, entries: entries.map(({ content, content_hash, pictures, ...e }) => ({ ...e, access: 'locked' })) } }] : [{ address: at, data }];
  const mine = fromPrivate ? { address: at, data: { entries: entries.map((e) => ({ id: e.id, content: e.content, pictures: { url: e.pictures.url }, owned })) } } : null;
  return { host, at, data, all: buildEntries(files, mine), chapters: buildEntries(files, mine).chapters };
}

test('layout "strip" and "pages" are comics; anything else is a text', () => {
  for (const layout of ['strip', 'pages']) assert.deepEqual([isComic({ layout }), comicLayout({ layout })], [true, layout]);
  for (const layout of [undefined, 'something-new', 5]) assert.deepEqual([isComic({ layout }), comicLayout({ layout })], [false, null], String(layout));
});

const PAGES = JSON.parse(fs.readFileSync(new URL('./vectors/comic-pages.json', import.meta.url), 'utf8'));
for (const c of PAGES.cases) test(`pages side by side: ${c.name}`, () => assert.deepEqual(sheetsOf(c.items, c.direction), c.expect));
test('which way pages turn, and one page at a time', () => {
  for (const c of PAGES.directions) assert.equal(pageDirection(c.novel), c.expect, JSON.stringify(c.novel));
  const p = { width: 800, height: 1200 };
  assert.deepEqual(singles([p, p, { ...p, page: 'left' }, null, null, p]), [[0], [1], [2], [3, 4], [5]]);
});

test('two pages are as high as each other, and fill the box without leaving it', () => {
  const box = { width: 1200, height: 900 };
  assert.deepEqual(fit([{ width: 800, height: 1200 }, { width: 400, height: 600 }], box), [{ width: 600, height: 900 }, { width: 600, height: 900 }]);
  const [wide] = fit([{ width: 1600, height: 800 }], box);
  assert.deepEqual(wide, { width: 1200, height: 600 });
});

test('zoom keeps the point under the finger, stays between 1 and 5 times, and never leaves the picture', () => {
  const box = { width: 400, height: 800 };
  const none = { scale: 1, x: 0, y: 0 };
  const z = zoomAt(none, 2.5, 100, 600, box);
  assert.deepEqual([(100 - z.x) / z.scale, (600 - z.y) / z.scale], [100, 600]);
  assert.equal(zoomAt(z, 99, 0, 0, box).scale, 5);
  assert.deepEqual(zoomAt(z, 0.2, 300, 10, box), none);
  assert.deepEqual(keepInside({ scale: 2, x: 50, y: -5000 }, box), { scale: 2, x: 0, y: -800 });
});

test('a picture list counts on the chapter’s own host, and never on a locked chapter of the public file', () => {
  const at = 'https://a.example/novel.json';
  const list = (e) => buildEntries([{ address: at, data: { entries: [{ id: 'x', access: 'free', content: 'c/1.md', ...e }] } }], null).chapters[0].pictureList;
  assert.deepEqual(list({ pictures: { url: 'c/1.json', hash: 'sha256-x', size: 12 } }), { address: 'https://a.example/c/1.json', hash: 'sha256-x', size: 12 });
  assert.equal(list({ pictures: { url: 'https://b.example/1.json' } }), null);
  assert.equal(list({ access: 'locked', content: undefined, pictures: { url: 'c/1.json' } }), null);
  for (const pictures of [undefined, null, 'c/1.json', {}, { url: 5 }]) assert.equal(list({ pictures }), null);
});

test('the list is checked, kept, and not asked for again', async () => {
  const { at, chapters } = await comic();
  const got = await loadPictureList(chapters[0], { novel: at });
  assert.equal(got.list.items.length, 3);
  assert.equal(asked.length, 1);
  assert.equal((await loadPictureList(chapters[0], { novel: at })).address, chapters[0].pictureList.address);
  assert.equal(asked.length, 1);
});

test('a list that isn’t the author’s is never used; a missing or broken one is no list', async () => {
  const { at, chapters: [c] } = await comic();
  web[c.pictureList.address] = JSON.stringify({ spec: '1.0', kind: 'pictures', items: [] });
  assert.deepEqual(await loadPictureList(c, { novel: at }), { list: null, altered: true });
  assert.match(asked.at(-1), /past caches/, 'asked once more first (4.9)');
  delete web[c.pictureList.address];
  assert.equal(await loadPictureList(c, { novel: at }), null);
  web[c.pictureList.address] = 'not json';
  assert.equal(await loadPictureList({ ...c, pictureList: { address: c.pictureList.address } }, { novel: at }), null);
  assert.equal(await loadPictureList({ ...c, pictureList: null }, { novel: at }), null);
});

test('one swapped picture is noticed, also when only a cache on the way was old', async () => {
  const { host } = await comic();
  const p = { address: `${host}/p/1a.webp`, hash: await print(new Uint8Array(300).fill(1)) };
  assert.equal((await fetchPicture(p)).bytes.length, 300);
  web[p.address] = new Uint8Array(300).fill(7);
  assert.deepEqual(await fetchPicture(p), { error: 'altered' });
  web[p.address] = 'offline';
  assert.deepEqual(await fetchPicture(p), { error: 'offline' });
  delete web[p.address];
  assert.deepEqual(await fetchPicture(p), { error: 'fetch-failed' });
});

test('saving a comic keeps its pictures as the files they are, and says first how big they are', async () => {
  const { at, host, chapters } = await comic({ count: 2 });
  const strip = { comic: true };
  assert.deepEqual(picturesToSave(chapters, [], strip), { bytes: 1100, unknown: false });
  let got = 0;
  assert.deepEqual(await saveNovelOffline(at, chapters, await savedFiles(at), { ...strip, onProgress: (d, a, bytes) => (got = bytes) }), { saved: 2, failed: 0, total: 2 });
  assert.ok(got >= 1050, `${got}`);
  const infos = await savedFiles(at);
  assert.equal(savedCount(chapters, infos, strip), 2);
  assert.deepEqual(picturesToSave(chapters, infos, strip), { bytes: 0, unknown: false });
  const copy = await cachedFile(`${host}/p/1a.webp`);
  assert.ok(copy.bytes instanceof Uint8Array && copy.text === undefined && copy.size === 300, 'no base64');
  web = {};
  const p = { address: `${host}/p/2b.webp`, hash: await print(new Uint8Array(200).fill(2)) };
  assert.equal((await keptPictureOf(p)).length, 200, 'without internet');
  assert.equal((await loadPictureList(chapters[1], { novel: at })).list.items.length, 3);
});

test('a chapter whose pictures aren’t all here isn’t saved yet, and saving goes on where it stopped', async () => {
  const { at, host, chapters: [c] } = await comic();
  await loadChapterText(c, { novel: at });
  assert.equal(savedCount([c], await savedFiles(at)), 0, 'only read, not saved');
  const missing = `${host}/p/1b.webp`;
  const file = web[missing];
  delete web[missing];
  assert.equal((await saveNovelOffline(at, [c], await savedFiles(at), { comic: true })).failed, 1);
  assert.equal(savedCount([c], await savedFiles(at)), 0);
  web[missing] = file;
  asked = [];
  assert.equal((await saveNovelOffline(at, [c], await savedFiles(at), { comic: true })).saved, 1);
  assert.deepEqual(asked, [missing, `${host}/p/end.webp`], 'the first one was here already');
  await loadChapterText(c, { novel: at });
  assert.equal(savedCount([c], await savedFiles(at)), 1, 'opening it changes nothing');
  await removeFiles((i) => i.address === missing);
  assert.equal(savedCount([c], await savedFiles(at)), 0, 'one picture gone');
});

test('a new version of the pictures has to be saved again', async () => {
  const { at, chapters: [c] } = await comic();
  await saveNovelOffline(at, [c], [], { comic: true });
  const next = { ...c, pictureList: { ...c.pictureList, hash: 'sha256-another' } };
  assert.equal(savedCount([next], await savedFiles(at)), 0);
});

test('a comic without a picture list can be saved too; its size isn’t known', async () => {
  const { at, chapters } = await comic();
  const bare = [{ ...chapters[0], pictureList: null }];
  assert.deepEqual(picturesToSave(bare, [], { comic: true }), { bytes: 0, unknown: true });
  assert.equal((await saveNovelOffline(at, bare, [], { comic: true })).saved, 1);
  assert.equal(savedCount(bare, await savedFiles(at), { comic: true }), 1);
  assert.deepEqual(picturesToSave(bare, [], {}), { bytes: 0, unknown: false }, 'a text says nothing about pictures');
});

test('a full device: saving stops, says so, and nothing that was here is thrown out', async () => {
  const chapters = [1, 2, 3, 4, 5, 6].map((i) => ({ id: `c${i}`, contentAddress: `https://f.example/${i}.md` }));
  const r = await saveNovelOffline('N', chapters, [], { comic: true, load: async () => ({ text: 'x' }), keep: async (c) => (c.id === 'c1' ? { error: 'full' } : {}) });
  assert.equal(r.full, true);
  assert.ok(r.saved + r.failed < 6);
  const backend = memoryBackend();
  const put = backend.put;
  backend.put = async (rec) => {
    if (rec.bytes) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    return put(rec);
  };
  const store = createFileStore({ backend });
  for (const i of [1, 2, 3]) await store.save(`https://f.example/${i}.md`, 'text');
  assert.equal(await store.save('https://f.example/p.webp', new Uint8Array(9)), false);
  assert.equal((await store.list()).filter((i) => i.address.endsWith('.md')).length, 3);
});

test('a picture cut out of a bigger file doesn’t keep the rest of it, and lists never carry the bytes', async () => {
  const store = createFileStore({ backend: memoryBackend() });
  await store.save('https://f.example/p.webp', new Uint8Array(1000).subarray(10, 20), { novel: 'N' });
  assert.equal((await store.load('https://f.example/p.webp')).bytes.buffer.byteLength, 10);
  for (const [info] of [await store.list(), await store.list('N')]) assert.deepEqual([info.size, 'bytes' in info, 'text' in info], [10, false, false]);
});

test('"Free up space" takes a finished chapter’s pictures along, but not one another chapter still shows', async () => {
  const { at, host, chapters } = await comic({ count: 2 });
  await saveNovelOffline(at, chapters, [], { comic: true });
  const out = spaceToFree(await savedFiles(at), { isFollowed: () => true, isFinished: (_, e) => e === 'c1' }).map((i) => i.address.slice(host.length + 1)).sort();
  assert.deepEqual(out.filter((a) => a !== 'p/end.webp'), ['c/1.json', 'c/1.md', 'p/1a.webp', 'p/1b.webp']);
  assert.ok(!out.includes('p/end.webp'));
});

test('bought: the pictures come from the private address, are saved by themselves, and stay', async () => {
  const { at, chapters, all } = await comic({ folder: 'r/secret/', fromPrivate: true, owned: true });
  assert.equal(chapters[0].pictureList.address, `${new URL('.', at).href}c/1.json`);
  await keepOwned(at, all, { comic: true, saveData: true });
  assert.equal(savedCount(chapters, await savedFiles(at)), 0, 'the browser’s data saver is on: only the text');
  await keepOwned(at, all, { comic: true, saveData: false });
  const infos = await savedFiles(at);
  assert.equal(savedCount(chapters, infos), 1);
  assert.ok(infos.filter((i) => i.part).every((i) => i.owned));
  assert.deepEqual(spaceToFree(infos, { isFollowed: () => false, isFinished: () => true }), []);
  // The site is gone, and the private copy with it.
  const here = buildEntries([{ address: at, data: { entries: [] } }], null, infos.filter((i) => i.owned && i.entry && !i.part));
  assert.equal(here.removed.length, 1, 'the pictures aren’t mistaken for chapters');
  web = {};
  assert.ok((await loadPictureList(here.removed[0], { novel: at })).list);
});

for (const saveData of [false, true]) test(`borrowed first, bought later: the pictures that are here already become the reader’s own${saveData ? ', with the data saver on too' : ''}`, async () => {
  const { at, host, ...made } = await comic({ count: 2, folder: 'r/secret/', fromPrivate: true });
  const chapters = made.chapters.map((c) => ({ ...c, updated: '2026-01-05T00:00:00Z' }));
  const strip = { comic: true };
  await saveNovelOffline(at, chapters, [], strip);
  const short = (i) => i.address.slice(`${host}/r/secret/`.length);
  assert.equal((await savedFiles(at)).filter((i) => i.owned).length, 0);

  const now = [{ ...chapters[0], owned: true }, chapters[1]];
  // Bought, and removed before anything was saved again: its text is the reader's as soon as it's opened, and its pictures stay with it.
  await loadChapterText(now[0], { novel: at });
  assert.deepEqual(copiesToRemove(await savedFiles(at), now).map(short).sort(), ['c/2.json', 'c/2.md', 'p/2a.webp', 'p/2b.webp']);

  asked = [];
  await keepOwned(at, { all: now }, { comic: true, saveData });
  assert.deepEqual(asked, [], 'nothing is loaded again');
  const mine = (await savedFiles(at)).filter((i) => i.owned);
  assert.deepEqual(mine.map(short).sort(), ['c/1.json', 'c/1.md', 'p/1a.webp', 'p/1b.webp', 'p/end.webp']);
  assert.ok(mine.every((i) => !i.borrowed && i.entry === 'c1'));

  // Saving the borrowed one again doesn't take the shared picture back.
  web[`${host}/r/secret/p/end.webp`] = new Uint8Array(60).fill(8);
  await saveNovelOffline(at, [{ ...now[1], updated: '2026-03-01T00:00:00Z' }], [], strip);
  assert.ok((await savedFiles(at)).find((i) => short(i) === 'p/end.webp').owned);

  const going = new Set(copiesToRemove(await savedFiles(at), now).map((i) => i.address));
  await removeFiles((i) => going.has(i.address), at);
  web = {};
  const infos = await savedFiles(at);
  assert.equal(savedCount([now[0]], infos, strip), 1, 'without internet the bought chapter is whole');
  assert.equal(savedCount([now[1]], infos, strip), 0);
  assert.equal((await cachedFile(`${host}/r/secret/p/1a.webp`)).bytes.length, 300);
});

test('a novel file carries the picture lists, and a swapped picture or list in it is left out', async () => {
  const { at, host } = await comic();
  const sites = Object.fromEntries(Object.entries(web).map(([a, f]) => [a, { bytes: bytesOf(f) }]));
  const { files, missing } = await collectPublicFiles(at, { fetchFile: fakeFetch(sites) });
  assert.deepEqual(missing, []);
  assert.ok(files.has('c/1.json') && files.has('p/1a.webp'));
  const check = (f) => verifyCopy(f, { local: { pins: {}, newest: {} }, getProfile: async () => ({ error: 'no' }) });
  assert.ok((await check(files)).accepted.has('c/1.json'));
  const swapped = await check(new Map(files).set('p/1a.webp', new Uint8Array(3)));
  assert.ok(!swapped.accepted.has('p/1a.webp') && swapped.accepted.has('p/1b.webp'));
  assert.ok(!(await check(new Map(files).set('c/1.json', bytesOf('{"kind":"pictures"}')))).accepted.has('c/1.json'));
  assert.ok(host);
});

// ---------- on the page ----------

const CHAPTER = 'https://a.example/c/1.md';
const TEXT = 'Before.\n\n![A bell](a.webp)\n\n![Clouds](b.webp)\n\n![A door](d.webp)\n';
const LIST = { kind: 'pictures', items: [
  { url: 'a.webp', width: 800, height: 1280, hash: 'sha256-x', transcript: [{ who: 'Pim', text: 'Sorry! Sorry!' }, { text: 'Three geese fly by.' }] },
  { url: 'b.webp', width: 800, height: 640, transcript: [] },
] };
const known = new Map(picturesOf(TEXT, CHAPTER, LIST, CHAPTER).map((p) => [p.paragraph, p]));
const build = (opts) => buildText(fakeDocument, TEXT, { chapterAddress: CHAPTER, known, ...opts });

test('sizes are on the page before a picture loads; those with a fingerprint wait to be checked', () => {
  const [, a, b, d] = build({ later: (p) => Boolean(p.hash) });
  assert.deepEqual([a, b].map((e) => [e.getAttribute('width'), e.getAttribute('height')]), [['800', '1280'], ['800', '640']]);
  assert.match(a.getAttribute('src'), /^data:image\/gif/, 'not asked for by the browser itself');
  assert.equal(b.getAttribute('src'), 'https://a.example/c/b.webp');
  assert.equal(d.getAttribute('width'), null, 'not in the list: like any picture today');
  assert.deepEqual([a, b, d].map((e) => e.getAttribute('data-paragraph')), ['2', '3', '4']);
});

test('read-aloud says what is said in a picture, skips one with nothing to say, else the description', () => {
  assert.deepEqual(build({ later: () => true }).slice(1).map(speakableText), ['Pim: Sorry! Sorry!\nThree geese fly by.', '', 'Picture: A door']);
});

test('pictures turned off: the words stand in their place', () => {
  const [, a, b, d] = build({ pictures: false });
  assert.equal(a.textContent, 'Pim: Sorry! Sorry!Three geese fly by.');
  assert.equal(b.textContent, '[Picture: Clouds]');
  assert.equal(d.textContent, '[Picture: A door]');
});

test('highlights find their words again however the pictures are shown', () => {
  const plain = plainText(parse(TEXT)).trim();
  for (const opts of [{}, { later: () => true }, { pictures: false }]) assert.equal(buildTextMap(build(opts)).text.trim(), plain);
});
