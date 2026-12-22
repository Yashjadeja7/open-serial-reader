// Finding things in a big Library (library-tools.js): what each novel shows, search, filters and sorting.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../app/js/library-tools.js';

const ch = (id, number, published, extra = {}) => ({ id, number, type: 'chapter', published, ...extra });
const entries = [ch('c1', 1, '2026-10-01T00:00:00Z'), ch('c2', 2, '2026-11-01T00:00:00Z'), ch('c3', 3, '2026-12-01T00:00:00Z'), { id: 'n', type: 'notice', published: '2026-12-02T00:00:00Z' }, ch('old', 2, '2026-09-01T00:00:00Z', { removed: true })];

test('a row: chapters read, new ones (never news), progress and dates', () => {
  const f = { novel: 'https://a.example/novel.json', followed: '2026-10-15T00:00:00Z', read: ['c1'], progress: { entry: 'c2', position: 0.4, updated: '2026-12-10T00:00:00Z' } };
  const row = T.libraryRow(f, { title: 'Ölmez Ağaç', authors: ['Zeynep Kaya'], tags: ['fantasy'], updated: '2026-12-03T00:00:00Z' }, entries, { ids: ['c1', 'c2'] });
  assert.equal(row.total, 3, 'news and removed chapters are not counted');
  assert.equal(row.read, 1);
  assert.equal(row.unread, 2);
  assert.equal(row.fresh, 1, 'c3 is new; the news post is not a chapter');
  assert.equal(row.progress, 33);
  assert.equal(T.stateOf(row), 'reading');
  assert.equal(row.updated, Date.parse('2026-12-03T00:00:00Z'));
  const fresh = T.libraryRow({ novel: 'x', followed: '2026-12-01T00:00:00Z' }, {}, [], undefined);
  assert.equal(fresh.title, 'x');
  assert.equal(fresh.progress, null);
  assert.equal(T.stateOf(fresh), 'not-started');
});

const rows = [
  { novel: 'a', title: 'The Salt Lantern', authors: ['Tamsin Vale'], tags: ['mystery', 'coastal'], total: 4, read: 2, unread: 2, fresh: 1, started: true, lastRead: '2026-12-20T00:00:00Z', updated: 5, followed: '2026-11-01T00:00:00Z' },
  { novel: 'b', title: 'alice in Wonderland', authors: ['Lewis Carroll'], tags: ['classic'], total: 12, read: 12, unread: 0, fresh: 0, started: true, lastRead: '2026-12-01T00:00:00Z', updated: 1, followed: '2026-10-01T00:00:00Z' },
  { novel: 'c', title: 'Pride and Prejudice', authors: ['Jane Austen'], tags: ['classic', 'romance'], total: 61, read: 0, unread: 61, fresh: 0, started: false, lastRead: null, updated: 3, followed: '2026-12-15T00:00:00Z' },
  { novel: 'd', title: 'Ölmez Ağaç', authors: ['Zeynep Kaya'], tags: ['fantasy'], total: 9, read: 0, unread: 9, fresh: 3, started: false, lastRead: null, updated: 9, followed: '2026-12-18T00:00:00Z' },
];
const titles = (list) => list.map((r) => r.novel).join('');

test('search: every word in the title, an author or a tag; accents and case don’t matter', () => {
  assert.equal(titles(T.arrange(rows, { query: 'classic' })), 'bc');
  assert.equal(titles(T.arrange(rows, { query: 'austen romance' })), 'c');
  assert.equal(titles(T.arrange(rows, { query: 'olmez' })), 'd');
  assert.equal(titles(T.arrange(rows, { query: 'ALICE' })), 'b');
  assert.equal(titles(T.arrange(rows, { query: 'austen mystery' })), '');
  assert.equal(T.arrange(rows, { query: '   ' }).length, 4);
});

test('filters, with counts for each', () => {
  assert.equal(titles(T.arrange(rows, { filter: 'new', sort: 'title' })), 'da');
  assert.equal(titles(T.arrange(rows, { filter: 'reading' })), 'a');
  assert.equal(titles(T.arrange(rows, { filter: 'finished' })), 'b');
  assert.equal(titles(T.arrange(rows, { filter: 'not-started', sort: 'title' })), 'dc', 'Ölmez sorts with O');
  assert.deepEqual(T.filterCounts(rows), { all: 4, new: 2, reading: 1, 'not-started': 2, finished: 1 });
  assert.deepEqual(T.filterCounts(rows, 'classic'), { all: 2, new: 0, reading: 0, 'not-started': 1, finished: 1 });
});

test('sorting: recently read, updated, title, most left, recently followed', () => {
  assert.equal(titles(T.arrange(rows, { sort: 'recent' })), 'abdc', 'never-read ones by when they were followed');
  assert.equal(titles(T.arrange(rows, { sort: 'updated' })), 'dacb');
  assert.equal(titles(T.arrange(rows, { sort: 'title' })), 'bdca', 'ignoring case and accents');
  assert.equal(titles(T.arrange([{ ...rows[0], title: 'The Zebra' }, { ...rows[1], title: 'Moon' }], { sort: 'title' })), 'ba', 'without a leading "The"');
  assert.equal(titles(T.arrange(rows, { sort: 'unread' })), 'cdab');
  assert.equal(titles(T.arrange(rows, { sort: 'followed' })), 'dcab');
  assert.equal(titles(T.arrange(rows, { sort: 'nonsense' })), 'abdc', 'an unknown choice falls back');
});
