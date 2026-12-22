// "Download as e-book" (app/js/ebook.js): which chapters go in, pictures only from the chapter's own
// site, and a whole book made from the spec's example novel with a reader's personal copy: the bought
// chapter in, locked ones out, notes, volumes, cover, and no personal link anywhere in the file.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../app/js/ebook.js';
import { buildEntries, inReadingOrder } from '../app/js/novel.js';
import { readZip } from '../app/js/zip.js';
import { example, specExamplesAvailable } from './helpers.js';

const skip = !specExamplesAvailable() && 'spec repo examples not found';
const NOVEL = 'https://saltlantern.example/novel.json';
const PRIVATE = 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json';
const json = (p) => JSON.parse(new TextDecoder().decode(example(p)));

test('what goes in: chapters the reader can open, removed ones they bought included; never drafts or locked ones they don’t have', () => {
  const chapters = [
    { id: 'a', contentAddress: 'https://x.example/a.md' },
    { id: 'b' }, // locked, not owned
    { id: 'c', contentAddress: 'https://x.example/r/K/c.md', fromPrivate: true },
    { id: 'd', contentAddress: 'https://x.example/r/K/d.md', draft: true },
    { id: 'e', contentAddress: 'https://x.example/r/K/e.md', removed: true },
  ];
  const { include, lockedLeftOut } = E.bookEntries(chapters);
  assert.deepEqual(include.map((c) => c.id), ['a', 'c', 'e']);
  assert.equal(lockedLeftOut, 1);
});

test('a bought chapter the author removed: in its usual place, with the same line as in the app (6.9)', async () => {
  const P = 'https://vell.example/r/Zq8vN2kLp4xW7mRt9bYc3d/novel.json';
  const pub = { entries: [
    { id: 'c1', type: 'chapter', number: 1, title: 'The Keeper', access: 'free', content: 'c1.md', published: '2026-11-01T09:00:00Z' },
    { id: 'c2b', type: 'chapter', number: 2, title: 'Low Water, retold', access: 'free', content: 'c2b.md', published: '2026-12-02T09:00:00Z' },
    { id: 'c3', type: 'chapter', number: 3, title: 'The Bell', access: 'locked', published: '2026-12-03T09:00:00Z' },
  ] };
  const priv = { entries: [{ id: 'c2', type: 'chapter', number: 2, title: 'Low Water', access: 'locked', content: 'texts/c2.md', published: '2026-11-08T09:00:00Z', removed: true }] };
  const entries = buildEntries([{ address: 'https://vell.example/novel.json', data: pub }], { address: P, data: priv });
  const texts = { c1: 'The lamp burned.', c2b: 'A new chapter two.', c2: 'SECRET-LOW-WATER first paragraph.' };
  const r = await E.makeEbook({ d: { id: 'urn:uuid:vell', title: 'The Lamp at Vell' }, novelAddress: 'https://vell.example/novel.json', chapters: inReadingOrder(entries), load: { text: async (e) => ({ text: texts[e.id] }), bytes: async () => null } });
  assert.equal(r.included, 3);
  assert.equal(r.lockedLeftOut, 1);
  const files = await readZip(r.bytes);
  const page = (n) => new TextDecoder().decode(files.get(`OEBPS/text/c00${n}.xhtml`));
  assert.match(page(2), /<h1 id="h">Low Water<\/h1>[\s\S]*<p><em>Removed by the author\. You keep it because you bought it\.<\/em><\/p>\s*<p>SECRET-LOW-WATER/, 'by number then date: the removed one before its replacement, labelled under its heading');
  assert.match(page(3), /Low Water, retold/);
  assert.doesNotMatch(page(1) + page(3), /Removed by the author/);
  const all = [...files.values()].map((b) => new TextDecoder().decode(b)).join('\n');
  assert.match(all, /This copy has 3 chapters\. 1 more is on the author's site\./, 'the count matches');
  assert.ok(!all.includes('Zq8vN2kLp4xW7mRt9bYc3d'), 'no personal link');
});

test('pictures: only from the chapter’s own site, each once', () => {
  const text = '![A bell](images/bell.png)\n\nWords.\n\n![Again](images/bell.png)\n\n![A map](../maps/map.png)\n\n![Elsewhere](//evil.example/x.png)\n';
  const found = E.picturesIn(text, [{ text: 'A note.', position: 'after' }], 'https://x.example/chapters/1.md');
  assert.deepEqual([...found], [['images/bell.png', 'https://x.example/chapters/images/bell.png'], ['../maps/map.png', 'https://x.example/maps/map.png']]);
});

test('the public page, never a personal link', () => {
  assert.equal(E.publicPage({ page: 'https://saltlantern.example/' }, NOVEL), 'https://saltlantern.example/');
  assert.equal(E.publicPage({ page: 'javascript:alert(1)' }, NOVEL), NOVEL);
  assert.equal(E.publicPage({}, NOVEL), NOVEL);
});

async function saltLanternBook({ privateCopy = true, offline = [] } = {}) {
  const main = json('the-salt-lantern/novel.json');
  const archive = json('the-salt-lantern/archive-001.json');
  const priv = json('the-salt-lantern/private/novel.reader-copy.json');
  const entries = buildEntries([{ address: NOVEL, data: main }, { address: 'https://saltlantern.example/archive-001.json', data: archive }], privateCopy ? { address: PRIVATE, data: priv } : null);
  const pathOf = (address) => {
    const u = new URL(address);
    return u.pathname.startsWith('/r/') ? `the-salt-lantern/private/${u.pathname.split('/').pop()}` : `the-salt-lantern${u.pathname}`;
  };
  const asked = [];
  const progress = [];
  const result = await E.makeEbook({
    d: main,
    novelAddress: NOVEL,
    chapters: entries.chapters,
    onProgress: (done, all) => progress.push(`${done}/${all}`),
    load: {
      text: async (e) => (offline.includes(e.id) ? { error: 'fetch-failed' } : { text: new TextDecoder().decode(example(pathOf(e.contentAddress))) }),
      bytes: async (address) => {
        asked.push(address);
        try {
          return new Uint8Array(example(pathOf(address)));
        } catch {
          return null;
        }
      },
    },
  });
  return { result, asked, progress, entries };
}

test('a whole book from the example novel and a reader’s personal copy', { skip }, async () => {
  const { result, asked, progress } = await saltLanternBook();
  assert.equal(result.fileName, 'The-Salt-Lantern.epub');
  assert.equal(result.included, 5, 'chapters 1–3, the side story and the bought chapter 4');
  assert.equal(result.lockedLeftOut, 0);
  assert.equal(progress.at(-1), '5/5');
  const files = await readZip(result.bytes);
  const text = (name) => new TextDecoder().decode(files.get(name));
  const names = [...files.keys()];
  assert.equal(names[0], 'mimetype');
  assert.equal(text('mimetype'), 'application/epub+zip');
  const chaptersXhtml = names.filter((n) => /OEBPS\/text\/c\d+\.xhtml$/.test(n)).map(text);
  assert.equal(chaptersXhtml.length, 5);
  assert.match(chaptersXhtml[4], /By the next low tide, the bell was gone from the mud/, 'the bought chapter is in it');
  assert.match(chaptersXhtml[2], /A note from the author[\s\S]*<strong>first<\/strong>/, "the author's note, with its styles");
  assert.ok(names.some((n) => /images\/cover\.svg$/.test(n)), 'the cover');
  assert.ok(names.some((n) => /images\/p001\.svg$/.test(n)), "chapter 1's picture");
  const all = [...files.values()].map((b) => new TextDecoder().decode(b)).join('\n');
  assert.ok(!all.includes('k7Qx2mPz9wLsT4vB8nYc'), 'no personal link anywhere in the book');
  assert.match(all, /Read online: https:\/\/saltlantern\.example\//);
  assert.match(text('OEBPS/nav.xhtml'), /Part One/, 'volumes in the contents');
  assert.ok(!/schedule/i.test(text('OEBPS/nav.xhtml')), 'news is not part of the book');
  assert.ok(asked.every((a) => a.startsWith('https://saltlantern.example/')), 'pictures only from the novel’s own site');
});

test('without the personal copy the locked chapter stays out, and the book says so', { skip }, async () => {
  const { result } = await saltLanternBook({ privateCopy: false, offline: ['second-path'] });
  assert.equal(result.included, 3);
  assert.equal(result.lockedLeftOut, 1);
  assert.equal(result.failed, 1, 'one chapter could not be loaded (offline)');
  const files = await readZip(result.bytes);
  const all = [...files.values()].map((b) => new TextDecoder().decode(b)).join('\n');
  assert.ok(!all.includes('By the next low tide'), 'never a locked chapter the reader does not have');
  assert.match(all, /This copy has 3 chapters\. 2 more are on the author's site\./);
});

test('nothing to read gives a plain problem, not an empty book', async () => {
  const r = await E.makeEbook({ d: { title: 'X', id: 'urn:x' }, novelAddress: 'https://x.example/novel.json', chapters: [{ id: 'a' }], load: { text: async () => ({}), bytes: async () => null } });
  assert.deepEqual(r, { error: 'nothing-to-read' });
});
