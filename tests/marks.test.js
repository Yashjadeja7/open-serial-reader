// Bookmarks, highlights, notes (readers §11), shelves (§12), and the reading helpers of §13 and identity §4.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../app/js/marks.js';
import * as L from '../app/js/library.js';
import * as N from '../app/js/novel.js';
import { findQuote } from '../app/js/lib/library-merge.js';
import { parse, plainText } from '../app/js/lib/serial-markdown.js';
import { buildText } from '../app/js/text-view.js';
import { buildTextMap, pointsFor, blockAt, offsetOf, wordsBetween } from '../app/js/text-map.js';
import { fakeDocument } from './fake-dom.js';

const A = 'https://saltlantern.example/novel.json';
const T1 = '2026-11-01T10:00:00Z';
const T2 = '2026-11-02T10:00:00Z';
const T3 = '2026-11-03T10:00:00Z';
const followed = () => L.follow(L.emptyLibrary(), A, { title: 'The Salt Lantern', now: T1 });

// ---------- findQuote (the spec's reference) and quotes ----------

test('findQuote: exact words, using the text around them to pick between repeats', () => {
  const text = 'The bell rang. Nobody came. The bell rang. Maren ran.';
  assert.equal(findQuote(text, { exact: 'The bell rang.' }), 0);
  assert.equal(findQuote(text, { exact: 'The bell rang.', prefix: 'Nobody came. ', suffix: ' Maren' }), 28);
  assert.equal(findQuote(text, { exact: 'a whale' }), -1);
});

test('makeQuote: trims spaces at the edges, keeps at most 64 characters either side', () => {
  const text = 'x'.repeat(100) + ' Once. Twice. Like a signal. ' + 'y'.repeat(100);
  const q = M.makeQuote(text, 100, 129); // the selection includes the spaces either side
  assert.equal(q.exact, 'Once. Twice. Like a signal.');
  assert.equal(q.prefix.length, 64);
  assert.equal(q.suffix.length, 64);
  assert.equal(M.makeQuote(text, 100, 101), null, 'only a space selected');
  assert.equal(M.makeQuote('a'.repeat(3000), 0, 2500), null, 'longer than the 2,000-character limit');
});

test('a highlight is found again after the author edits the chapter, and reported changed when its words go', () => {
  const v1 = 'It was the rim of a bell. Once. Twice. Like a signal. She ran.';
  const q = M.makeQuote(v1, v1.indexOf('Once'), v1.indexOf(' She'));
  const a = { type: 'highlight', quote: q };
  const v2 = 'A new first line. ' + v1; // the author added a sentence before it
  assert.deepEqual(M.locate(v2, a), { start: v2.indexOf('Once'), end: v2.indexOf('Once') + q.exact.length });
  const v3 = v1.replace('Once. Twice. Like a signal.', 'It flashed.'); // the words were rewritten
  assert.equal(M.locate(v3, a), null);
});

// ---------- the on-screen text matches the reference plain text ----------

test('the chapter as drawn on screen maps to exactly the reference plainText(), for every text vector', () => {
  const vectors = JSON.parse(fs.readFileSync(new URL('./vectors/serial-markdown.json', import.meta.url), 'utf8'));
  for (const c of vectors.text) assert.equal(buildTextMap(buildText(fakeDocument, c.input)).text, plainText(parse(c.input)), c.name);
});

test('text map: offsets <-> text nodes and paragraphs', () => {
  const blocks = buildText(fakeDocument, 'One *two* three.\n\nFour five.');
  const map = buildTextMap(blocks);
  assert.equal(map.text, 'One two three.\nFour five.\n');
  const p = pointsFor(map, map.text.indexOf('two'), map.text.indexOf('two') + 3);
  assert.equal(p.startNode.text, 'two');
  assert.equal(p.startOffset, 0);
  assert.equal(blockAt(map, map.text.indexOf('Four')).paragraph, 2);
  const fourNode = map.segments.find((s) => s.node.text === 'Four five.').node;
  assert.equal(offsetOf(map, fourNode, 5), map.text.indexOf('five'));
});

test('words to show: a blank line between paragraphs, single line breaks inside them', () => {
  const map = buildTextMap(buildText(fakeDocument, 'One *two*.\n\nRoses are red,\\\nviolets are blue.\n\n***\n\n> A letter.\n\nLast.'));
  assert.equal(wordsBetween(map, 0, map.text.length).trim(), 'One two.\n\nRoses are red,\nviolets are blue.\n\nA letter.\n\nLast.');
  assert.equal(wordsBetween(map, 4, 7), 'two');
});

test('the app\'s own markers are never part of the text', () => {
  const blocks = buildText(fakeDocument, 'A line.\n\n> A letter.');
  const marker = fakeDocument.createElement('button');
  marker.setAttribute('data-ui', 'mark');
  marker.appendChild(fakeDocument.createTextNode('📝'));
  blocks[0].appendChild(marker);
  blocks[1].appendChild(marker);
  assert.equal(buildTextMap(blocks).text, 'A line.\nA letter.\n\n');
});

// ---------- annotations in the Library ----------

test('highlight: saved with its words, paragraph, revision and a colour; schema-shaped', () => {
  const { library, annotation: a } = M.addAnnotation(followed(), { novel: A, entry: 'low-tide', type: 'highlight', revision: 1, paragraph: 3, quote: { exact: 'Once. Twice. Like a signal.', prefix: 'flashed at her. ', suffix: '' }, color: 'green', note: '  Hooked.  ' }, { now: T2, id: 'c41e09d2ab77' });
  assert.deepEqual(a, { id: 'c41e09d2ab77', novel: A, entry: 'low-tide', type: 'highlight', created: T2, updated: T2, revision: 1, paragraph: 3, quote: { exact: 'Once. Twice. Like a signal.', prefix: 'flashed at her. ' }, color: 'green', note: 'Hooked.' });
  assert.equal(M.annotationsFor(library, A, 'low-tide').length, 1);
});

test('unknown colours show as the default; unknown types are kept and shown as notes if they have text (11.5)', () => {
  assert.equal(M.colorOf({ color: 'ultraviolet' }), 'yellow');
  assert.equal(M.shownAs({ type: 'sticker', note: 'hi' }), 'note');
  assert.equal(M.shownAs({ type: 'sticker' }), null);
  assert.equal(M.shownAs({ type: 'bookmark' }), 'bookmark');
});

test('ids are random, 12 characters, and match the schema pattern', () => {
  const ids = new Set(Array.from({ length: 200 }, () => M.newId()));
  assert.equal(ids.size, 200);
  for (const id of ids) assert.match(id, /^[A-Za-z0-9._-]{8,64}$/);
});

test('changing a highlight: colour, note; removing keeps the record with a deleted time (11.4)', () => {
  let { library: lib, annotation: a } = M.addAnnotation(followed(), { novel: A, entry: 'e', type: 'highlight', quote: { exact: 'x y' } }, { now: T1 });
  lib = M.updateAnnotation(lib, a.id, { color: 'blue', note: 'Mine' }, { now: T2 });
  assert.equal(lib.annotations[0].color, 'blue');
  assert.equal(lib.annotations[0].note, 'Mine');
  assert.equal(lib.annotations[0].updated, T2);
  lib = M.deleteAnnotation(lib, a.id, { now: T3 });
  assert.equal(lib.annotations.length, 1, 'still there, for other devices');
  assert.equal(lib.annotations[0].deleted, T3);
  assert.equal(M.annotationsFor(lib, A).length, 0, 'but not shown');
});

test('a note emptied of words is removed; bookmarks keep their place', () => {
  let { library: lib, annotation: n } = M.addAnnotation(followed(), { novel: A, entry: 'e', type: 'note', note: 'Think about this', paragraph: 2 }, { now: T1 });
  lib = M.updateAnnotation(lib, n.id, { note: '   ' }, { now: T2 });
  assert.equal(lib.annotations[0].deleted, T2);
  const b = M.addAnnotation(lib, { novel: A, entry: 'e', type: 'bookmark', position: 0.41234, paragraph: 7 }, { now: T3 }).annotation;
  assert.equal(b.position, 0.412);
  assert.equal(b.paragraph, 7);
});

test('marks made before a novel moved still show at its new address', () => {
  let lib = M.addAnnotation(followed(), { novel: A, entry: 'e', type: 'note', note: 'x' }, { now: T1 }).library;
  lib = L.applyMove(lib, A, 'https://new.example/novel.json', { now: T2 });
  assert.equal(M.annotationsFor(lib, 'https://new.example/novel.json').length, 1);
});

// ---------- shelves ----------

test('shelves: create, add, rename, remove, delete (kept with a deleted time)', () => {
  let { library: lib, shelf } = M.createShelf(followed(), 'Reading now', { now: T1 });
  assert.equal(shelf.id, 'reading-now');
  lib = M.addToShelf(lib, shelf.id, A, { now: T1 });
  lib = M.addToShelf(lib, shelf.id, A, { now: T1 });
  assert.deepEqual(M.shelvesWith(lib, A).map((s) => s.id), ['reading-now']);
  assert.deepEqual(lib.shelves[0].novels, [A], 'no duplicates');
  lib = M.renameShelf(lib, shelf.id, 'Now reading', { now: T2 });
  assert.equal(lib.shelves[0].name, 'Now reading');
  lib = M.removeFromShelf(lib, shelf.id, A, { now: T2 });
  assert.deepEqual(lib.shelves[0].novels, []);
  lib = M.deleteShelf(lib, shelf.id, { now: T3 });
  assert.equal(M.liveShelves(lib).length, 0);
  assert.equal(lib.shelves[0].deleted, T3);
});

test('shelves: same name twice gets a different id; empty names are refused', () => {
  let lib = M.createShelf(followed(), 'Favourites', { now: T1 }).library;
  const second = M.createShelf(lib, 'Favourites', { now: T1 });
  assert.notEqual(second.shelf.id, 'favourites');
  assert.equal(M.createShelf(lib, '   ', { now: T1 }).shelf, null);
});

test('"Share this shelf" makes a reading list with nothing private in it', () => {
  let lib = L.setPrivate(followed(), A, 'https://saltlantern.example/r/secret/novel.json', { now: T1 });
  lib = L.setProgress(lib, A, { entry: 'x', position: 0.5, now: T1 });
  let { library, shelf } = M.createShelf(lib, 'Favourites', { now: T1 });
  library = M.addToShelf(library, shelf.id, A, { now: T1 });
  const list = M.shelfAsReadingList(library.shelves[0], { [A]: 'The Salt Lantern' }, { now: T2 });
  assert.deepEqual(list, { spec: '1.0', kind: 'list', title: 'Favourites', updated: T2, items: [{ novel: A, title: 'The Salt Lantern' }] });
  assert.ok(!JSON.stringify(list).includes('secret'));
});

// ---------- export, import, merge ----------

function richLibrary() {
  let lib = followed();
  lib = M.addAnnotation(lib, { novel: A, entry: 'low-tide', type: 'highlight', revision: 1, paragraph: 3, quote: { exact: 'Once.', prefix: 'her. ', suffix: ' Twice' }, color: 'pink', note: 'n' }, { now: T1, id: 'aaaaaaaaaaaa' }).library;
  lib = M.addAnnotation(lib, { novel: A, entry: 'second-path', type: 'bookmark', position: 0.4, paragraph: 2 }, { now: T1, id: 'bbbbbbbbbbbb' }).library;
  lib = M.addAnnotation(lib, { novel: A, entry: 'second-path', type: 'note', note: 'Why two lights?', paragraph: 5 }, { now: T1, id: 'cccccccccccc' }).library;
  lib = M.deleteAnnotation(lib, 'cccccccccccc', { now: T2 });
  const s = M.createShelf(lib, 'Favourites', { now: T1 });
  return M.addToShelf(s.library, s.shelf.id, A, { now: T1 });
}

test('export carries highlights, bookmarks, notes (even removed ones) and shelves; import into an empty Library gets them all', () => {
  const out = L.exportLibrary(richLibrary(), { now: T3 });
  assert.equal(out.annotations.length, 3);
  assert.equal(out.shelves.length, 1);
  const back = L.importLibrary(L.emptyLibrary(), JSON.parse(JSON.stringify(out)), { now: T3 }).library;
  assert.deepEqual(back.annotations, out.annotations);
  assert.deepEqual(back.shelves, out.shelves);
});

test('merging: matched by id, the later `updated` wins; a later removal wins too', () => {
  const mine = richLibrary();
  const theirs = JSON.parse(JSON.stringify(mine));
  theirs.annotations.find((a) => a.id === 'aaaaaaaaaaaa').note = 'edited on the phone';
  theirs.annotations.find((a) => a.id === 'aaaaaaaaaaaa').updated = T3;
  theirs.annotations.find((a) => a.id === 'bbbbbbbbbbbb').deleted = T3;
  theirs.annotations.find((a) => a.id === 'bbbbbbbbbbbb').updated = T3;
  theirs.shelves[0].name = 'All-time favourites';
  theirs.shelves[0].updated = T3;
  const merged = L.importLibrary(mine, { spec: '1.0', kind: 'library', ...theirs }, { now: T3 }).library;
  assert.equal(merged.annotations.find((a) => a.id === 'aaaaaaaaaaaa').note, 'edited on the phone');
  assert.equal(merged.annotations.find((a) => a.id === 'bbbbbbbbbbbb').deleted, T3);
  assert.equal(merged.shelves[0].name, 'All-time favourites');
  const again = L.importLibrary(merged, { spec: '1.0', kind: 'library', ...theirs }, { now: T3 }).library;
  assert.deepEqual(again, merged, 'merging again changes nothing');
});

test('importing the spec\'s example Library brings its bookmark, highlight and shelves', () => {
  const example = JSON.parse(fs.readFileSync(new URL('./fixtures/library-export.json', import.meta.url), 'utf8'));
  const lib = L.importLibrary(L.emptyLibrary(), example, { now: T3 }).library;
  assert.deepEqual(M.annotationsFor(lib, A).map((a) => a.type).sort(), ['bookmark', 'highlight']);
  assert.deepEqual(M.liveShelves(lib).map((s) => s.name).sort(), ['Favourites', 'Reading now']);
});

test('broken marks or shelves in an imported file are left out instead of breaking the import', () => {
  const r = L.importLibrary(followed(), { spec: '1.0', kind: 'library', follows: [], annotations: 'nope', shelves: [null, { name: 'no id' }] }, { now: T3 });
  assert.ok(r.library);
  assert.equal((r.library.annotations || []).length, 0);
});

// If the spec repo is next to this one, check the export and a shared shelf against its schemas.
test('export with marks and shelves, and a shared shelf, pass the spec repo schemas (skipped without the spec repo)', async (t) => {
  const specRoot = new URL('../../Web novel/', import.meta.url);
  if (!fs.existsSync(new URL('node_modules/ajv', specRoot))) return t.skip('spec repo or its packages not found');
  const { createRequire } = await import('node:module');
  const { validate } = createRequire(new URL('package.json', specRoot))('./tools/lib/schemas.js');
  const lib = richLibrary();
  assert.deepEqual(validate(L.exportLibrary(lib, { now: T3 })), []);
  const list = M.shelfAsReadingList(M.liveShelves(lib)[0], { [A]: 'The Salt Lantern' }, { now: T3 });
  assert.deepEqual(validate(list), []);
});

// ---------- readers §13 and identity and rights §4 ----------

const chapters = ['one', 'two', 'three', 'four'].map((id, i) => ({ id, number: i + 1 }));
const terms = [
  { id: 'maren', name: 'Maren Holt', aliases: ['Maren'], type: 'character', description: 'Sixteen.', first_appears: 'one' },
  { id: 'ilse', name: 'Ilse Holt', aliases: ['Gran'], type: 'character', description: 'Keeper.', first_appears: 'one' },
  { id: 'agatha', name: "St. Agatha's", type: 'place', description: 'A church that was lost.', first_appears: 'three' },
  { id: 'free', name: 'Saltmere', type: 'place', description: 'A town.' },
];

test('glossary: never shows terms the reader has not reached (readers 13.1)', () => {
  assert.deepEqual(N.visibleTerms(terms, chapters, ['one']).map((t) => t.id), ['maren', 'ilse', 'free']);
  assert.deepEqual(N.visibleTerms(terms, chapters, ['two', 'three']).map((t) => t.id), ['maren', 'ilse', 'agatha', 'free']);
  assert.deepEqual(N.visibleTerms([{ name: 'X', first_appears: 'deleted-chapter' }], chapters, ['four']), [], 'unknown first chapter: hidden');
});

test('glossary: names and aliases are found as whole words, longest first, any case', () => {
  const text = 'Maren Holt ran to Gran. "Maren!" said gran. Marena is someone else. Saltmere slept.';
  const found = N.findTermsInText(text, N.visibleTerms(terms, chapters, ['one']));
  assert.deepEqual(found.map((f) => text.slice(f.start, f.end)), ['Maren Holt', 'Gran', 'Maren', 'gran', 'Saltmere']);
  assert.equal(found[0].term.id, 'maren');
});

test('"Previously…": summaries of the last few chapters, only after a break (readers 13.3)', () => {
  const withSummaries = chapters.map((c, i) => (i < 3 ? { ...c, summary: `Summary ${c.id}` } : c));
  assert.deepEqual(N.recapFor(withSummaries, 'four', '2026-10-01T00:00:00Z', '2026-11-29T00:00:00Z').map((c) => c.id), ['one', 'two', 'three']);
  assert.deepEqual(N.recapFor(withSummaries, 'four', '2026-11-28T00:00:00Z', '2026-11-29T00:00:00Z'), [], 'read yesterday: no recap');
  assert.deepEqual(N.recapFor(withSummaries, 'one', '2026-01-01T00:00:00Z', '2026-11-29T00:00:00Z'), [], 'nothing before chapter 1');
  assert.deepEqual(N.recapFor(withSummaries, 'four', undefined, '2026-11-29T00:00:00Z'), [], 'first visit: no recap');
});

test('rights: licenses in plain words; unknown ids fall back to the author\'s own words (identity 4.2)', () => {
  assert.equal(N.licenseInWords({ id: 'CC-BY-NC-ND-4.0' }).text, 'You may share this with credit, but not change it or sell it.');
  assert.equal(N.licenseInWords({ id: 'all-rights-reserved' }).text, 'Please ask the author before copying, translating or selling this story.');
  assert.deepEqual(N.licenseInWords({ id: 'custom', url: 'https://a.example/terms' }), { text: 'The author has their own terms.', url: 'https://a.example/terms' });
  assert.equal(N.licenseInWords({ id: 'custom', url: 'http://a.example/terms' }), null);
  assert.equal(N.licenseInWords({ id: 'WTFPL' }), null);
  assert.equal(N.licenseInWords(undefined), null);
});

test('rights contact: only an https page or a mailto address (identity 4.5)', () => {
  assert.equal(N.rightsContact('https://tamsinvale.example/rights'), 'https://tamsinvale.example/rights');
  assert.equal(N.rightsContact('mailto:rights@tamsinvale.example'), 'mailto:rights@tamsinvale.example');
  assert.equal(N.rightsContact('javascript:alert(1)'), null);
  assert.equal(N.rightsContact('http://x.example'), null);
});
