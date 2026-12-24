// Steps 2–3: understanding a novel file, unknown values, the chapter list, moves, verification.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../app/js/novel.js';
import * as L from '../app/js/library.js';
import { unlockOptions } from '../app/js/lib/offers.js';
import { describeOption, formatPrice, formatDuration } from '../app/js/money.js';
import { fakeFetch, example, exampleSites, specExamplesAvailable } from './helpers.js';

const skip = !specExamplesAvailable() && 'spec repo examples not found';
const NOVEL = 'https://saltlantern.example/novel.json';
const read = (p) => JSON.parse(new TextDecoder().decode(example(p)));

test('words follow the kind: chapters, articles, documents', () => {
  assert.equal(N.kindWords('novel').many, 'chapters');
  assert.equal(N.kindWords('articles').One, 'Article');
  assert.equal(N.kindWords('documents').many, 'documents');
  assert.equal(N.kindWords('something-new').many, 'chapters');
});

test('unknown values are handled as the spec table says', () => {
  assert.deepEqual(N.ratingInfo('very-spicy'), { label: '18+', adult: true, unknown: true });
  assert.equal(N.ratingInfo(undefined).adult, false, 'unrated is shown');
  assert.equal(N.ratingInfo('teen').label, '13+');
  assert.equal(N.statusLabel('paused-for-a-bit'), null);
  assert.equal(N.roleLabel('ghostwriter'), null);
  assert.equal(N.roleLabel('translator'), 'translator');
  assert.equal(N.linkType('podcast'), 'other');
  assert.equal(N.relLabel('remix'), null);
  assert.equal(N.notePosition('middle'), 'after');
  assert.ok(N.isLocked({ access: 'preview' }) && N.unknownAccess({ access: 'preview' }));
  assert.equal(N.isLocked({ access: 'free' }), false);
});

test('right-to-left from direction, or worked out from the language', () => {
  assert.equal(N.textDirection({ language: 'ar' }), 'rtl');
  assert.equal(N.textDirection({ language: 'he-IL' }), 'rtl');
  assert.equal(N.textDirection({ language: 'ur', direction: 'ltr' }), 'ltr');
  assert.equal(N.textDirection({ language: 'en', direction: 'rtl' }), 'rtl');
  assert.equal(N.textDirection({ language: 'hi' }), 'ltr');
});

test('chapter list: main file + archive, in order; notices are news; unknown types skipped', { skip }, () => {
  const main = read('the-salt-lantern/novel.json');
  const archive = read('the-salt-lantern/archive-001.json');
  const { chapters, notices } = N.buildEntries([{ address: NOVEL, data: main }, { address: 'https://saltlantern.example/archive-001.json', data: archive }]);
  assert.deepEqual(chapters.map((c) => c.id), ['low-tide', 'second-path', 'what-ilse-kept', 'ilse-at-22', 'drowned-bell']);
  assert.deepEqual(notices.map((n) => n.id), ['schedule']);
  assert.equal(chapters[0].contentAddress, 'https://saltlantern.example/chapters/001-low-tide.md');
  assert.equal(chapters[4].contentAddress, null, 'locked: no text in the public file');
  const odd = N.buildEntries([{ address: NOVEL, data: { entries: [{ id: 'p', type: 'poll', number: 1 }, { id: 'c', number: 2 }] } }]);
  assert.deepEqual(odd.chapters.map((c) => c.id), ['c']);
});

test('same number twice: ordered by date; decimals slot in between', () => {
  const entries = [
    { id: 'b', number: 2, published: '2026-01-03T00:00:00Z' },
    { id: 'a2', number: 1, published: '2026-01-02T00:00:00Z' },
    { id: 'a1', number: 1, published: '2026-01-01T00:00:00Z' },
    { id: 'x', number: 1.5, published: '2026-01-05T00:00:00Z', type: 'extra' },
  ];
  assert.deepEqual(N.buildEntries([{ address: NOVEL, data: { entries } }]).chapters.map((c) => c.id), ['a1', 'a2', 'x', 'b']);
});

test('private copy is an overlay: replaces matching entries, adds drafts, may not invent chapters', { skip }, () => {
  const main = read('the-salt-lantern/novel.json');
  const priv = read('the-salt-lantern/private/novel.reader-copy.json');
  priv.entries.push({ id: 'invented', number: 99, title: 'Fake', access: 'locked', content: 'x.md' });
  priv.entries.push({ id: 'beta', number: 5, title: 'Beta', access: 'locked', content: 'b.md', draft: true });
  const P = 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json';
  const { chapters } = N.buildEntries([{ address: NOVEL, data: main }], { address: P, data: priv });
  const bell = chapters.find((c) => c.id === 'drowned-bell');
  assert.equal(bell.contentAddress, 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/004-the-drowned-bell.md');
  assert.ok(bell.fromPrivate);
  assert.ok(!chapters.some((c) => c.id === 'invented'));
  assert.ok(chapters.find((c) => c.id === 'beta').draft);
});

test('a bought chapter the author removed stays with its owner, out of the story (monetization 6.9)', () => {
  const P = 'https://vell.example/r/Zq8vN2kLp4xW7mRt9bYc3d/novel.json';
  const pub = { entries: [
    { id: 'c1', type: 'chapter', number: 1, title: 'The Keeper', access: 'free', content: 'c1.md', published: '2026-11-01T09:00:00Z' },
    // The author rewrote chapter 2: a new chapter with the old one's number.
    { id: 'c2b', type: 'chapter', number: 2, title: 'Low Water, again', access: 'free', content: 'c2b.md', published: '2026-12-02T09:00:00Z' },
    { id: 'c3', type: 'chapter', number: 3, title: 'The Bell', access: 'locked', published: '2026-12-03T09:00:00Z' },
  ] };
  const priv = { entries: [
    { id: 'c2', type: 'chapter', number: 2, title: 'Low Water', access: 'locked', content: 'texts/c2.md', published: '2026-11-08T09:00:00Z', removed: true },
    { id: 'c3', type: 'chapter', number: 3, title: 'The Bell', access: 'locked', content: 'texts/c3.md', published: '2026-12-03T09:00:00Z', removed: true },
    { id: 'gone-note', type: 'notice', title: 'Old news', content: 'n.md', removed: true },
    { id: 'no-text', type: 'chapter', number: 4, title: 'Nothing', removed: true },
  ] };
  const entries = N.buildEntries([{ address: 'https://vell.example/novel.json', data: pub }], { address: P, data: priv });
  assert.deepEqual(entries.chapters.map((c) => c.id), ['c1', 'c2b', 'c3'], 'the story: removed ones are not counted');
  assert.equal(entries.chapters.find((c) => c.id === 'c3').removed, undefined, 'still in the public copy, so not removed');
  assert.equal(entries.chapters.find((c) => c.id === 'c3').contentAddress, 'https://vell.example/r/Zq8vN2kLp4xW7mRt9bYc3d/texts/c3.md');
  assert.deepEqual(entries.removed.map((c) => [c.id, c.contentAddress]), [['c2', 'https://vell.example/r/Zq8vN2kLp4xW7mRt9bYc3d/texts/c2.md']], 'kept, readable; never a notice or a chapter without text');
  assert.ok(entries.all.some((e) => e.id === 'c2'), 'it opens by its id');
  // Shown in its old place: the same number as the new chapter 2, so by date.
  assert.deepEqual(N.inReadingOrder(entries).map((c) => c.id), ['c1', 'c2', 'c2b', 'c3']);
  // Next and previous skip it, and lead out of it into the story.
  assert.deepEqual(Object.values(N.neighbours(entries.chapters, 'c1')).map((c) => c && c.id), [null, 'c2b']);
  const c2 = entries.removed[0];
  assert.deepEqual(Object.values(N.neighbours(entries.chapters, 'c2', c2)).map((c) => c && c.id), ['c1', 'c2b']);
  assert.deepEqual(Object.values(N.neighbours(entries.chapters, 'c2', { ...c2, number: 9 })).map((c) => c && c.id), ['c3', null]);
  assert.deepEqual(Object.values(N.neighbours(entries.chapters, 'c2', { ...c2, number: 0 })).map((c) => c && c.id), [null, 'c1']);
  // Never "new" or "unlocked" in the Library.
  const follow = { novel: 'https://vell.example/novel.json', followed: '2026-10-01T00:00:00Z', read_through: 1 };
  assert.ok(!L.newEntries(follow, entries.all, null).some((e) => e.id === 'c2'));
  assert.ok(!L.unlockedEntries(follow, entries.all, null).some((e) => e.id === 'c2'));
});

test('volumes group chapters in order', () => {
  const g = N.groupByVolume([{ id: 'a', volume: 'v1' }, { id: 'b', volume: 'v1' }, { id: 'c', volume: 'v2' }, { id: 'd' }], [{ id: 'v1', title: 'One' }, { id: 'v2', title: 'Two' }]);
  assert.deepEqual(g.map((x) => [x.title, x.chapters.length]), [['One', 2], ['Two', 1], [null, 1]]);
});

test('chapter count: all files loaded > total_chapters > main file plus archive counts (core 5.3)', () => {
  const chapters = [{ id: 'a', source: NOVEL }, { id: 'b', source: NOVEL }];
  const data = { archives: [{ count: 200 }], total_chapters: 150 };
  assert.equal(N.chapterCount(data, chapters, { archivesLoaded: false, mainAddress: NOVEL }), 150, 'total_chapters, no archive download needed');
  assert.equal(N.chapterCount({ archives: [{ count: 200 }] }, chapters, { archivesLoaded: false, mainAddress: NOVEL }), 202, 'older files: estimate');
  assert.equal(N.chapterCount(data, chapters, { archivesLoaded: true, mainAddress: NOVEL }), 2, 'everything loaded: count them');
  assert.equal(N.chapterCount({ total_chapters: 'lots' }, chapters, { archivesLoaded: false, mainAddress: NOVEL }), 2, 'a broken value is ignored');
});

test('signature address: the hint when present, else next to the novel file (core 2.1)', () => {
  assert.equal(N.signatureAddress({ signature: 'sigs/n.sig' }, NOVEL), 'https://saltlantern.example/sigs/n.sig');
  assert.equal(N.signatureAddress({}, NOVEL), NOVEL + '.sig');
  assert.equal(N.signatureAddress({ signature: 'javascript:alert(1)' }, NOVEL), NOVEL + '.sig');
  assert.equal(N.signatureAddress({ signature: 'a\\b.sig' }, NOVEL), NOVEL + '.sig');
});

test('label replaces "Chapter N"', () => {
  const w = N.kindWords('novel');
  assert.equal(N.entryLabel({ number: 3.5, label: 'Side Story' }, w), 'Side Story');
  assert.equal(N.entryLabel({ number: 4 }, w), 'Chapter 4');
});

test('chapter deleted while being read: move to the next one by number (core 3.2.4)', () => {
  const chapters = [{ id: 'a', number: 1 }, { id: 'c', number: 3 }, { id: 'd', number: 4 }];
  assert.equal(N.nextAfterDeleted(chapters, 2).id, 'c');
  assert.equal(N.nextAfterDeleted(chapters, 9).id, 'd');
});

const novelFile = (self, extra) => JSON.stringify({ spec: '1.0', kind: 'novel', self, title: 'T', entries: [], ...extra });

test('moves: followed for reading, at most 5, loops stop', async () => {
  const fetchFile = fakeFetch({
    'https://b.example/n.json': novelFile('https://b.example/n.json', { moved_to: 'https://c.example/n.json' }),
    'https://c.example/n.json': novelFile('https://c.example/n.json'),
    'https://loop1.example/n.json': novelFile('x', { moved_to: 'https://loop2.example/n.json' }),
    'https://loop2.example/n.json': novelFile('x', { moved_to: 'https://loop1.example/n.json' }),
  });
  const ok = await N.followMoves('https://a.example/n.json', { moved_to: 'https://b.example/n.json' }, { fetchFile });
  assert.equal(ok.address, 'https://c.example/n.json');
  assert.equal(ok.problem, undefined);
  const loop = await N.followMoves('https://loop1.example/n.json', { moved_to: 'https://loop2.example/n.json' }, { fetchFile });
  assert.equal(loop.problem, 'move-loop');
  const chain = {};
  for (let i = 0; i < 8; i++) chain[`https://m${i}.example/n.json`] = novelFile('x', { moved_to: `https://m${i + 1}.example/n.json` });
  const many = await N.followMoves('https://m0.example/n.json', JSON.parse(chain['https://m0.example/n.json']), { fetchFile: fakeFetch(chain) });
  assert.equal(many.problem, 'too-many-moves');
});

test('a move is confirmed only by an author profile on another host listing the new address', async () => {
  const known = ['https://author.example/author.json'];
  const yes = fakeFetch({ 'https://author.example/author.json': JSON.stringify({ spec: '1.0', kind: 'author', novels: ['https://new.example/n.json'] }) });
  assert.equal(await N.moveConfirmedByProfile('https://old.example/n.json', 'https://new.example/n.json', known, { fetchFile: yes }), true);
  assert.equal(await N.moveConfirmedByProfile('https://old.example/n.json', 'https://new.example/n.json', [], { fetchFile: yes }), false, 'no page known from before: ask the reader');
  const no = fakeFetch({ 'https://author.example/author.json': JSON.stringify({ spec: '1.0', kind: 'author', novels: [] }) });
  assert.equal(await N.moveConfirmedByProfile('https://old.example/n.json', 'https://new.example/n.json', known, { fetchFile: no }), false);
  // A profile on the OLD host proves nothing: whoever hacked it controls both.
  const hacked = fakeFetch({ 'https://old.example/author.json': JSON.stringify({ spec: '1.0', kind: 'author', novels: ['https://new.example/n.json'] }) });
  assert.equal(await N.moveConfirmedByProfile('https://old.example/n.json', 'https://new.example/n.json', ['https://old.example/author.json'], { fetchFile: hacked }), false);
  // Not even when it sends us on to another site.
  const sent = fakeFetch({ 'https://old.example/author.json': { redirectTo: 'https://author.example/author.json' }, 'https://author.example/author.json': JSON.stringify({ spec: '1.0', kind: 'author', novels: ['https://new.example/n.json'] }) });
  assert.equal(await N.moveConfirmedByProfile('https://old.example/n.json', 'https://new.example/n.json', ['https://old.example/author.json'], { fetchFile: sent }), false);
});

test('what is remembered to judge a move by: nothing from a file that already points elsewhere (13.2.1)', () => {
  const d = { id: 'urn:uuid:1', authors: [{ profile: '../author.json' }, { name: 'B' }] };
  assert.deepEqual(N.knownFrom(d, 'https://a.example/fox/novel.json'), { id: 'urn:uuid:1', profiles: ['https://a.example/author.json'] });
  assert.equal(N.knownFrom({ ...d, moved_to: 'https://b.example/n.json' }, 'https://a.example/fox/novel.json'), null);
  assert.equal(N.knownFrom(null, 'https://a.example/fox/novel.json'), null);
});

test('verified author needs both files to point at each other (core 8.2)', { skip }, () => {
  const novel = read('the-salt-lantern/novel.json');
  const profile = read('tamsin-vale/author.json');
  const P = 'https://tamsinvale.example/author.json';
  assert.equal(N.isVerifiedBy(NOVEL, novel.authors[0], P, profile), true);
  assert.equal(N.isVerifiedBy('https://copy.example/novel.json', novel.authors[0], P, profile), false, 'profile does not list the copy');
  assert.equal(N.isVerifiedBy(NOVEL, { name: 'X', profile: 'https://other.example/author.json' }, P, profile), false);
});

test('translations: official only when both link to each other; one-way = fan translation', () => {
  const O = 'https://o.example/n.json';
  const T = 'https://t.example/n.json';
  assert.equal(N.translationIsOfficial(T, { original: { url: O } }, O, { translations: [{ url: T }] }), true);
  assert.equal(N.translationIsOfficial(T, { original: { url: O } }, O, { translations: [] }), false);
});

test('locked chapter 4 lists every way to get it, in plain words, never the tip', { skip }, () => {
  const novel = read('the-salt-lantern/novel.json');
  const bell = novel.entries.find((e) => e.id === 'drowned-bell');
  const options = unlockOptions(novel, bell).map((o) => describeOption(o, { locale: 'en-IN', currency: 'INR' }, '2026-11-29T00:00:00Z'));
  assert.equal(options.length, 8);
  assert.equal(options[0].title, 'Buy this chapter');
  assert.match(options[0].price, /10/);
  assert.ok(options.some((o) => /Privilege/.test(o.title) && /month/.test(o.price)));
  assert.ok(options.some((o) => /was/.test(o.price)), 'the bundle sale shows the old price');
  assert.ok(options.some((o) => /Free for everyone on/.test(o.title)));
  assert.ok(!options.some((o) => /tea/.test(o.title)));
});

test('unknown offer types are never described', () => {
  assert.equal(describeOption({ route: 'raffle', offer: { type: 'raffle' } }), null);
});

test('prices: smallest units, coins, durations', () => {
  assert.equal(formatPrice({ amount: 25, currency: 'USD' }, 'en-US'), '$0.25');
  assert.equal(formatPrice({ amount: 500, currency: 'JPY' }, 'en-US'), '¥500');
  assert.equal(formatPrice({ amount: 10, currency: 'coins', issuer: 'https://w.example' }), '10 coins');
  assert.equal(formatDuration('P1D'), '1 day');
  assert.equal(formatDuration('PT23H'), '23 hours');
  assert.equal(formatDuration('nonsense'), '');
});

test('test sites cover every example file (sanity check of the helper)', { skip }, () => {
  assert.ok(Object.keys(exampleSites()).length > 10);
});

test('an untitled chapter isn’t named twice', () => {
  const words = N.kindWords('novel');
  assert.equal(N.labelAbove({ type: 'chapter', number: 3, title: 'Chapter 3' }, words), null);
  assert.equal(N.labelAbove({ type: 'chapter', number: 3, title: 'Low Tide' }, words), 'Chapter 3');
  assert.equal(N.labelAbove({ type: 'chapter', number: 3 }, words), 'Chapter 3');
});
