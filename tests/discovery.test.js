// Discovery (spec 8-discovery.md): catalogs added by link and checked, searched on the device; directories;
// and reviews with chapter reviews and author replies (community §3.4–3.5).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadCatalog, indexFrom, searchParams, listSearch, topTags, STANDARD_LISTS, loadDirectory, directorySearch, directoryList } from '../app/js/catalogs.js';
import { loadProvider, loadReviews, loadReplies, reviewsFor, novelReviews, chapterReviews, average } from '../app/js/reviews.js';
import { hash } from '../app/js/permanence.js';
import { parseJson } from '../app/js/net.js';
import { fakeFetch, example, specExamplesAvailable } from './helpers.js';

const KEY = 'icNHRSKhmU7MgP3YxnVxJjsWdh3zPnJIc0_YKMdDDO8';
const CAT = 'https://library.example/catalog.json';
const site = (p) => new Uint8Array(fs.readFileSync(new URL(`../test-sites/library.example/${p}`, import.meta.url)));
const sites = (extra = {}) => ({
  [CAT]: { bytes: site('catalog.json') },
  [CAT + '.sig']: { bytes: site('catalog.json.sig') },
  'https://library.example/catalog-maintainer.json': { bytes: site('catalog-maintainer.json') },
  ...extra,
});
const profileFrom = (fetchFile) => async (address) => {
  const r = await fetchFile(address);
  const p = r.ok ? parseJson(r.text) : null;
  return p && p.kind === 'author' ? { address: r.address, profile: p } : { error: 'fetch-failed' };
};
const fresh = () => ({ catalogPins: {}, catalogs: {} });
async function add(link, files, local = fresh()) {
  const fetchFile = fakeFetch(files);
  return { r: await loadCatalog(link, { fetchFile, local, getProfile: profileFrom(fetchFile) }), local, fetchFile };
}

// ---------- adding and checking catalogs (8-discovery 2.1–2.2) ----------

test('a catalog link with a key: signature checked against the maintainer, key pinned', async () => {
  const { r, local } = await add(`${CAT}#key=${KEY}`, sites());
  assert.equal(r.error, undefined);
  assert.equal(r.signed, true);
  assert.equal(r.catalog.total, 8);
  assert.deepEqual(local.catalogPins[CAT], [KEY]);
  assert.equal(r.link, `${CAT}#key=${KEY}`);
});

test('a catalog changed after signing is refused', async () => {
  const text = new TextDecoder().decode(site('catalog.json')).replace('Pride and Prejudice', 'Pride and Pretence');
  const { r } = await add(`${CAT}#key=${KEY}`, sites({ [CAT]: text }));
  assert.equal(r.error, 'catalog-signature-failed');
});

test('a catalog signed by another key than the one in the link is refused', async () => {
  const { r } = await add(`${CAT}#key=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`, sites());
  assert.equal(r.error, 'catalog-key-changed');
});

test('a link that promises a key, to a catalog without a signature, is refused', async () => {
  const files = sites();
  delete files[CAT + '.sig'];
  assert.equal((await add(`${CAT}#key=${KEY}`, files)).r.error, 'catalog-unsigned');
  const plain = await add(CAT, files);
  assert.equal(plain.r.signed, false, 'without a key it may be added, marked as not signed');
});

test('an older catalog than one already seen is refused', async () => {
  const local = fresh();
  local.catalogs[CAT] = { updated: '2030-01-01T00:00:00Z' };
  assert.equal((await add(`${CAT}#key=${KEY}`, sites(), local)).r.error, 'catalog-older');
});

test('a catalog whose maintainer page cannot be reached is not accepted unchecked', async () => {
  const files = sites();
  delete files['https://library.example/catalog-maintainer.json'];
  assert.equal((await add(`${CAT}#key=${KEY}`, files)).r.error, 'catalog-cannot-check');
});

test('not a catalog, broken links and missing files: plain codes', async () => {
  assert.equal((await add('nonsense', {})).r.error, 'not-a-link');
  assert.equal((await add('https://library.example/nothing.json', {})).r.error, 'not-found');
  assert.equal((await add('https://library.example/x.json', { 'https://library.example/x.json': JSON.stringify({ spec: '1.0', kind: 'novel' }) })).r.error, 'not-a-catalog');
});

test('big catalogs: parts are checked against their hashes; a changed part is left out', async () => {
  const partA = JSON.stringify({ spec: '1.0', kind: 'catalog-part', items: [{ novel: 'https://a.example/n.json', title: 'Part A novel', tags: ['fantasy'], rating: 'all' }] });
  const partB = JSON.stringify({ spec: '1.0', kind: 'catalog-part', items: [{ novel: 'https://b.example/n.json', title: 'Part B novel', rating: 'all' }] });
  const enc = new TextEncoder();
  const big = { spec: '1.0', kind: 'catalog', self: 'https://big.example/catalog.json', name: 'Big', updated: '2026-11-29T00:00:00Z', items: [], parts: [{ url: 'part-1.json', count: 1, updated: '2026-11-29T00:00:00Z', hash: await hash(enc.encode(partA)) }, { url: 'part-2.json', count: 1, updated: '2026-11-29T00:00:00Z', hash: 'sha256-AAAA' }] };
  const { r } = await add('https://big.example/catalog.json', { 'https://big.example/catalog.json': JSON.stringify(big), 'https://big.example/part-1.json': partA, 'https://big.example/part-2.json': partB });
  assert.equal(r.parts.length, 1);
  assert.deepEqual(r.problems, ['part-altered']);
  assert.deepEqual(indexFrom([r]).search({}).items.map((i) => i.title), ['Part A novel']);
});

test('the live demo catalog in the spec repo checks out with its published key (skipped without the spec repo)', { skip: !specExamplesAvailable() && 'spec repo not found' }, async () => {
  const base = new URL('../../Web novel/site/demo/', import.meta.url);
  if (!fs.existsSync(base)) return;
  const D = 'https://yashjadeja7.github.io/open-serial/demo/';
  const files = {
    [D + 'catalog.json']: { bytes: new Uint8Array(fs.readFileSync(new URL('catalog.json', base))) },
    [D + 'catalog.json.sig']: { bytes: new Uint8Array(fs.readFileSync(new URL('catalog.json.sig', base))) },
    [D + 'catalog-maintainer.json']: { bytes: new Uint8Array(fs.readFileSync(new URL('catalog-maintainer.json', base))) },
  };
  const { r } = await add(`${D}catalog.json#key=${KEY}`, files);
  assert.equal(r.error, undefined);
  assert.equal(r.signed, true);
});

// ---------- searching on the device (8-discovery 2.3, 3.1) ----------

async function localIndex() {
  const { r, fetchFile } = await add(`${CAT}#key=${KEY}`, sites());
  return { index: indexFrom([r]), fetchFile };
}

test('search runs on the device: no network requests at all', async () => {
  const { index, fetchFile } = await localIndex();
  const before = fetchFile.calls.length;
  index.search({ q: 'lantern' });
  index.search({ q: 'austen', sort: 'popular' });
  assert.equal(fetchFile.calls.length, before);
});

test('search: words, start of words, any case and accents', async () => {
  const { index } = await localIndex();
  assert.equal(index.search({ q: 'lantern' }).items[0].title, 'The Salt Lantern');
  assert.equal(index.search({ q: 'ALIC' }).items[0].title, 'Alice’s Adventures in Wonderland');
  assert.equal(index.search({ q: 'Ãusten' }).items[0].authors[0], 'Jane Austen');
  assert.equal(index.search({ q: 'zebra spaceship' }).total, 0);
});

test('filters and sorts from the form', async () => {
  const { index } = await localIndex();
  const completed = index.search(searchParams({ status: 'completed' }));
  assert.ok(completed.items.length && completed.items.every((i) => i.status === 'completed'));
  const longReads = index.search(searchParams({ min_chapters: '25' }));
  assert.ok(longReads.items.every((i) => i.chapters >= 25));
  const noDeath = index.search(searchParams({ without_warnings: ['death'] }));
  assert.ok(noDeath.items.every((i) => !(i.warnings || []).includes('death')));
  const popular = index.search(searchParams({ sort: 'popular' })).items.map((i) => i.title);
  assert.equal(popular[0], 'The Salt Lantern');
  const rated = index.search(searchParams({ sort: 'rating' })).items;
  assert.notEqual(rated[0].title, 'The Time Machine', 'fewer than 5 ratings never tops the chart');
  assert.deepEqual(searchParams({ q: '  x ', tags: ['a'], free_to_start: true }, { showAdult: true }), { max_rating: 'adult', q: 'x', tags: ['a'], free_to_start: true });
});

test('standard lists and genre chips', async () => {
  const { index } = await localIndex();
  assert.deepEqual(STANDARD_LISTS.map(([n]) => n), ['new', 'updated', 'popular', 'rising', 'completed', 'free']);
  assert.ok(listSearch(index, 'completed', { now: '2026-11-29T00:00:00Z' }).items.every((i) => i.status === 'completed'));
  assert.ok(listSearch(index, 'free', { now: '2026-11-29T00:00:00Z' }).items.every((i) => i.free_chapters > 0));
  assert.equal(listSearch(index, 'made-up-list', {}), null);
  assert.ok(topTags(index).includes('classic'));
});

test('unrated novels are hidden from search unless adult novels are allowed (8-discovery 3.1)', () => {
  const idx = indexFrom([{ catalog: { items: [{ novel: 'https://u.example/n.json', title: 'Unrated' }] }, parts: [] }]);
  assert.equal(idx.search(searchParams({})).total, 0);
  assert.equal(idx.search(searchParams({}, { showAdult: true })).total, 1);
});

test('summaries pointing anywhere but an https address are ignored', () => {
  const idx = indexFrom([{ catalog: { items: [{ novel: 'javascript:alert(1)', title: 'Bad', rating: 'all' }, { novel: 'https://ok.example/n.json', title: 'Good', rating: 'all' }] }, parts: [] }]);
  assert.deepEqual(idx.search({}).items.map((i) => i.title), ['Good']);
});

// ---------- directories (8-discovery §3) ----------

test('directories: info file, search with parameters, standard lists', async () => {
  const results = (title) => JSON.stringify({ spec: '1.0', kind: 'search-results', total: 1, items: [{ novel: 'https://n.example/novel.json', title }] });
  const fetchFile = fakeFetch({
    'https://finder.example/.well-known/openserial-directory.json': JSON.stringify({ spec: '1.0', kind: 'directory', name: 'Finder', search: '/api/search', lists: '/lists/' }),
    'https://finder.example/api/search?q=salt&tags=fantasy%2Cghosts&max_rating=teen': results('Search hit'),
    'https://finder.example/lists/popular': results('Popular hit'),
  });
  const dir = await loadDirectory('https://finder.example/.well-known/openserial-directory.json', { fetchFile });
  assert.equal(dir.name, 'Finder');
  assert.equal((await directorySearch(dir, { q: 'salt', tags: ['fantasy', 'ghosts'], max_rating: 'teen' }, { fetchFile })).items[0].title, 'Search hit');
  assert.equal((await directoryList(dir, 'popular', { fetchFile })).items[0].title, 'Popular hit');
  assert.equal(await directoryList(dir, '../../etc', { fetchFile }), null);
});

// ---------- reviews (community §3) ----------

const NOVEL = 'https://saltlantern.example/novel.json';
const reviewSites = () => ({
  'https://accounts.readers.example/.well-known/openserial.json': { bytes: new Uint8Array(example('account-provider/openserial.json')) },
  [`https://accounts.readers.example/api/reviews?novel=${encodeURIComponent(NOVEL)}&novel_id=${encodeURIComponent('urn:uuid:5a1e7a4e-2c1b-4d6e-9f3a-8b0c1d2e3f40')}`]: { bytes: new Uint8Array(example('account-provider/reviews.json')) },
  'https://saltlantern.example/review-replies.json': { bytes: new Uint8Array(example('the-salt-lantern/review-replies.json')) },
});
const reviewSkip = !specExamplesAvailable() && 'spec repo examples not found';

test('reviews: chapter reviews show on their chapter and stay out of the novel average', { skip: reviewSkip }, async () => {
  const fetchFile = fakeFetch(reviewSites());
  const provider = await loadProvider('https://accounts.readers.example', { fetchFile });
  assert.equal(provider.reviews, 'https://accounts.readers.example/api/reviews');
  const novel = JSON.parse(new TextDecoder().decode(example('the-salt-lantern/novel.json')));
  const { reviews, replies } = await reviewsFor([provider], novel, NOVEL, { fetchFile });
  assert.equal(reviews.length, 3);
  assert.deepEqual(chapterReviews(reviews, 'second-path').map((r) => r.id), ['https://accounts.readers.example/api/reviews/r-77']);
  assert.equal(novelReviews(reviews).length, 2);
  assert.deepEqual(average(reviews), { stars: 4, count: 2 }, '5 and 3, not counting the chapter review');
  assert.match(replies.get('https://accounts.readers.example/api/reviews/r-61').text, /longer/);
});

test('author replies are only accepted from the novel\'s own host (community 3.5.3)', { skip: reviewSkip }, async () => {
  const fetchFile = fakeFetch({ 'https://elsewhere.example/replies.json': { bytes: new Uint8Array(example('the-salt-lantern/review-replies.json')) } });
  const replies = await loadReplies({ review_replies: 'https://elsewhere.example/replies.json' }, NOVEL, { fetchFile });
  assert.equal(replies.size, 0);
  assert.equal(fetchFile.calls.length, 0, 'not even downloaded');
});

test('reviews with impossible ratings or for another novel are left out', async () => {
  const fetchFile = fakeFetch({
    'https://p.example/reviews?novel=https%3A%2F%2Fn.example%2Fnovel.json': JSON.stringify({ spec: '1.0', kind: 'reviews', items: [{ id: 'https://p.example/r/1', novel: 'https://n.example/novel.json', rating: 9 }, { id: 'https://p.example/r/2', novel: 'https://other.example/novel.json', rating: 4 }, { id: 'https://p.example/r/3', novel: 'https://n.example/novel.json', rating: 4 }] }),
  });
  const list = await loadReviews({ reviews: 'https://p.example/reviews' }, 'https://n.example/novel.json', undefined, { fetchFile });
  assert.deepEqual(list.map((r) => r.id), ['https://p.example/r/3']);
});
