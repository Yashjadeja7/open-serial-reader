// Loading a novel: what is on this device shows at once, nothing is asked for twice, and what a reader
// bought stays theirs (service.js; readers 1.3, core 5.5, monetization §6 and §8).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadNovel, savedNovel, loadChapterText, keepOwned } from '../app/js/service.js';
import { savedFiles } from '../app/js/store.js';
import { hash } from '../app/js/permanence.js';

let web = {};
let calls = [];
let offline = false;
globalThis.fetch = async (address, how = {}) => {
  calls.push(how.cache === 'reload' ? `${address} (past caches)` : address);
  if (offline) throw new TypeError('offline');
  const f = web[address];
  if (typeof f === 'number') return new Response('', { status: f });
  return new Response(f === undefined ? 'no' : f, { status: f === undefined ? 404 : 200, headers: { 'content-type': 'application/json' } });
};
const asked = () => calls.splice(0).map((a) => a.split('/').slice(3).join('/'));
const print = (text) => hash(new TextEncoder().encode(text));

let n = 0;
// A novel with 6 chapters: 1–4 in two files of older chapters, 5 and 6 in the main file.
async function site({ more = {}, change = (e) => e } = {}) {
  const host = `https://s${++n}.example`;
  const s = { at: `${host}/novel.json`, host };
  const chapter = async (i, extra = {}) => {
    const text = `Chapter ${i}. ${extra.note || ''}`;
    web[`${host}/c/${i}.md`] = text;
    return change({ id: `c${i}`, type: 'chapter', number: i, title: `Title ${i}`, access: 'free', published: `2026-01-0${i}T00:00:00Z`, content: `c/${i}.md`, content_hash: await print(text), ...extra }, i);
  };
  s.chapter = chapter;
  const old = [];
  for (const part of [1, 2]) {
    const text = JSON.stringify({ spec: '1.0', kind: 'archive', entries: [await chapter(part * 2 - 1), await chapter(part * 2)] });
    web[`${host}/old-${part}.json`] = text;
    old.push({ url: `old-${part}.json`, updated: '2026-02-01T00:00:00Z', hash: await print(text) });
  }
  s.write = async (o = {}) => (web[s.at] = JSON.stringify({ spec: '1.0', kind: 'novel', id: `urn:test:${host}`, self: s.at, title: 'Tide', updated: '2026-03-01T00:00:00Z', authors: [{ name: 'Rhea' }], entries: o.entries || [await chapter(5), await chapter(6)], archives: old, ...more, ...o }));
  await s.write();
  s.local = { pins: {}, newest: {}, known: {} };
  calls = [];
  return s;
}
const load = (s, o = {}) => loadNovel(s.at, { local: s.local, ...o });
const settle = () => new Promise((r) => setTimeout(r, 5));

test('a new novel: its file and its seal at the same time, then the older chapters side by side; nothing twice', async () => {
  const s = await site();
  const steps = [];
  const r = await load(s, { withArchives: true, onMain: (part) => steps.push([part.entries.chapters.length, part.archivesComing]) });
  assert.deepEqual(r.entries.chapters.map((c) => c.id), ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']);
  assert.deepEqual(steps, [[2, true]], 'the newest chapters can show before the older ones are here');
  assert.deepEqual(asked().sort(), ['novel.json', 'novel.json.sig', 'old-1.json', 'old-2.json']);
  await settle();

  const again = await load(s, { withArchives: true, have: r });
  assert.equal(again.same, true);
  assert.deepEqual(asked(), ['novel.json'], 'the same file as before: no seal, no older chapters');
});

test('from this device alone: at once, with every chapter', async () => {
  const s = await site();
  await load(s, { withArchives: true });
  await settle();
  asked();
  const here = await savedNovel(s.at, { local: s.local, withArchives: true });
  assert.deepEqual([here.saved, here.archivesLoaded, here.entries.chapters.length], [true, true, 6]);
  assert.deepEqual(asked(), []);
  assert.equal(await savedNovel('https://never-seen.example/novel.json'), null);
});

test('a chapter in the main file needs no older chapters; one in the middle brings them', async () => {
  const s = await site();
  const newest = await load(s, { need: 'c6' });
  assert.deepEqual([newest.archivesLoaded, asked().includes('old-1.json')], [false, false]);
  await settle();
  const first = await load(s, { need: 'c2' });
  assert.equal(first.archivesLoaded, true);
  assert.equal((await load(s, { need: 'c5' })).archivesLoaded, true, 'the chapter before it is in an older file');
});

test('only the older-chapters file that changed is loaded again; one that is damaged is asked for once more, then refused', async () => {
  const s = await site();
  await load(s, { withArchives: true });
  await settle();
  asked();
  const text = JSON.stringify({ spec: '1.0', kind: 'archive', entries: [await s.chapter(3, { note: 'Better.' }), await s.chapter(4)] });
  const archives = JSON.parse(web[s.at]).archives;
  archives[1] = { ...archives[1], updated: '2026-04-01T00:00:00Z', hash: await print(text) };
  await s.write({ archives });
  let r = await load(s, { withArchives: true });
  assert.deepEqual(asked(), ['novel.json', 'novel.json.sig', 'old-2.json', 'old-2.json (past caches)'], 'the file there is still the old one');
  assert.deepEqual(r.problems, ['archive-altered']);
  assert.equal(r.entries.chapters.length, 6, 'the copy from before is better than nothing');
  web[`${s.host}/old-2.json`] = text;
  r = await load(s, { withArchives: true });
  assert.deepEqual([r.problems, r.archivesLoaded], [[], true]);
});

test('a chapter that is here and unchanged is shown without asking; a changed one is loaded again', async () => {
  const s = await site();
  const entry = async () => (await load(s)).entries.chapters.find((c) => c.id === 'c5');
  const e = await entry();
  assert.equal((await loadChapterText(e, { novel: s.at })).text, 'Chapter 5. ');
  await settle();
  asked();
  const again = await loadChapterText(e, { novel: s.at });
  assert.deepEqual([again.text, again.saved, again.fromCache], ['Chapter 5. ', true, false]);
  assert.deepEqual(asked(), []);
  await s.write({ entries: [await s.chapter(5, { note: 'Revised.' }), await s.chapter(6)] });
  assert.equal((await loadChapterText(await entry(), { novel: s.at })).text, 'Chapter 5. Revised.');
});

test('no internet: the text from before, even if the author has changed it since; never a damaged one', async () => {
  const s = await site();
  const e = (await load(s)).entries.chapters.find((c) => c.id === 'c5');
  await loadChapterText(e, { novel: s.at });
  await settle();
  const revised = { ...e, content_hash: await print('something newer') };
  assert.equal((await loadChapterText(revised, { novel: s.at })).error, 'altered', 'online: the file isn’t what the novel says');
  offline = true;
  const r = await loadChapterText(revised, { novel: s.at });
  assert.equal((await loadChapterText(revised, { novel: s.at })).fromCache, true);
  offline = false;
  assert.equal(r.text, 'Chapter 5. ');
});

test('an expired domain that answers with something else: the saved copy stays', async () => {
  const s = await site();
  await load(s);
  await settle();
  for (const answer of ['<!doctype html><p>This domain is for sale</p>', '{"hello":1}', 404, 500]) {
    web[s.at] = answer;
    const r = await load(s);
    assert.deepEqual([r.data && r.data.title, r.fromCache], ['Tide', true], String(answer));
  }
});

// ---------- what the reader bought ----------

async function bought() {
  const s = await site({ change: (e, i) => (i === 6 ? { ...e, access: 'locked', content: undefined, content_hash: undefined } : e) });
  s.private = `${s.host}/r/abc/novel.json`;
  s.follow = { novel: s.at, private: s.private };
  s.buy = (entries, reader = {}) => (web[s.private] = JSON.stringify({ spec: '1.0', kind: 'novel', private: true, title: 'x', entries, reader }));
  web[`${s.host}/r/abc/6.md`] = 'Chapter 6, for you.';
  s.load = () => load(s, { follow: s.follow });
  s.of = (r, id) => r.entries.all.find((e) => e.id === id);
  return s;
}

test('the private copy only adds the text: title, number and price stay the author’s public ones', async () => {
  const s = await bought();
  s.buy([{ id: 'c6', title: 'An old title', number: 99, access: 'free', content: '6.md', owned: true }, { id: 'c5', title: 'Mine', content: '5.md' }, { id: 'made-up', type: 'chapter', content: 'x.md' }]);
  const r = await s.load();
  const c6 = s.of(r, 'c6');
  assert.deepEqual([c6.title, c6.number, c6.access, c6.contentAddress, c6.owned], ['Title 6', 6, 'locked', `${s.host}/r/abc/6.md`, true]);
  assert.equal(s.of(r, 'c5').contentAddress, `${s.host}/c/5.md`, 'free for everyone: the public text');
  assert.equal(s.of(r, 'made-up'), undefined);
});

test('bought chapters are saved at once, and stay readable when the host has forgotten them. Refunded ones go', async () => {
  const s = await bought();
  s.buy([{ id: 'c6', content: '6.md', owned: true }]);
  await keepOwned(s.at, (await s.load()).entries);
  await settle();
  s.buy([]); // the host lost its records, or the follow's address belongs to somebody else now
  let r = await s.load();
  assert.equal((await loadChapterText(s.of(r, 'c6'), { novel: s.at })).text, 'Chapter 6, for you.');
  web[s.private] = 404;
  web[`${s.host}/r/abc/6.md`] = 404;
  r = await s.load();
  assert.equal((await loadChapterText(s.of(r, 'c6'), { novel: s.at })).text, 'Chapter 6, for you.');
  s.buy([], { refunded: ['c6'] });
  r = await s.load();
  assert.equal(s.of(r, 'c6').contentAddress, null, 'locked again');
  assert.equal((await savedFiles(s.at)).some((i) => i.entry === 'c6'), false);
});

test('chapters read with a subscription go when it ends; a chapter the author deleted stays for who bought it', async () => {
  const s = await bought();
  s.buy([{ id: 'c6', content: '6.md' }, { id: 'gone', type: 'chapter', number: 2.5, title: 'Taken out', content: 'gone.md', owned: true, removed: true }]);
  web[`${s.host}/r/abc/gone.md`] = 'Still yours.';
  let r = await s.load();
  await loadChapterText(s.of(r, 'c6'), { novel: s.at });
  await keepOwned(s.at, r.entries);
  await settle();
  s.buy([]);
  r = await s.load();
  assert.equal(s.of(r, 'c6').contentAddress, null);
  assert.deepEqual([s.of(r, 'gone').title, s.of(r, 'gone').removed], ['Taken out', true]);
  assert.equal((await loadChapterText(s.of(r, 'gone'), { novel: s.at })).text, 'Still yours.');
});

test('taken down by its author: the chapters on this device stay readable, the others aren’t offered', async () => {
  const s = await bought();
  s.buy([{ id: 'c6', content: '6.md', owned: true }]);
  const r = await s.load();
  await keepOwned(s.at, r.entries);
  await loadChapterText(s.of(r, 'c5'), { novel: s.at });
  await settle();
  web[s.at] = 410;
  const gone = await s.load();
  assert.deepEqual([gone.gone, gone.data.title, gone.entries.chapters.map((c) => c.id)], [true, 'Tide', ['c5', 'c6']]);
  assert.equal((await loadChapterText(s.of(gone, 'c6'), { novel: s.at })).text, 'Chapter 6, for you.');
});
