// Comments (community §2): app/js/comments.js (where comments are, reading pages safely, two-level
// threads, counts beside paragraphs, the text rules, and every request going only to the comments
// site with its own token) and comment text on screen (text-view.js buildComment).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as C from '../app/js/comments.js';
import { buildComment } from '../app/js/text-view.js';
import { fakeDocument, toHtml } from './fake-dom.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = path.resolve(ROOT, process.env.SPEC_REPO || '../Web novel');
const NOVEL = 'https://vell.example/novel.json';
const API = 'https://vell.example/api/comments';
const CONNECT = { page: 'https://vell.example/unlock', token: 'https://vell.example/unlock/token' };
const at = '2026-12-01T10:00:00Z';
const c = (id, extra = {}) => ({ id, author: { name: `reader ${id}` }, text: `comment ${id}`, published: at, ...extra });

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

test('where comments are: a chapter’s own first, then the novel’s; none means no section at all', () => {
  const novel = { comments: { api: '/api/comments', page: 'https://vell.example/discuss' } };
  assert.deepEqual(C.commentsFor(novel, null, NOVEL), { api: API, page: 'https://vell.example/discuss' });
  assert.deepEqual(C.commentsFor(novel, { id: 'x', comments: { api: 'https://vell.example/x/api' } }, NOVEL), { api: 'https://vell.example/x/api', page: null });
  assert.equal(C.commentsFor({}, { id: 'x' }, NOVEL), null, '2.2: never a comment section of our own');
  assert.equal(C.commentsFor({ comments: {} }, null, NOVEL), null);
  assert.equal(C.commentsFor({ comments: { api: 'javascript:alert(1)' } }, null, NOVEL), null);
  assert.deepEqual(C.commentsFor({ comments: { page: 'https://vell.example/discuss' } }, null, NOVEL), { api: null, page: 'https://vell.example/discuss' }, 'a page only: opened in the browser');
});

test('posting only where the sign-in counts: the comments site is the connect site', () => {
  assert.equal(C.canPostAt(API, CONNECT), true);
  assert.equal(C.canPostAt('https://comments.example/api', CONNECT), false);
  assert.equal(C.canPostAt(API, null), false);
  assert.equal(C.canPostAt(null, CONNECT), false);
});

test('addresses: pages with entry, cursor and limit; one comment, its like and its report', () => {
  assert.equal(C.pageAddress(API, { entry: 'ch 1', after: 'c-9', limit: 500 }), `${API}?entry=ch+1&after=c-9&limit=200`);
  assert.equal(C.pageAddress(API), `${API}?limit=${C.PAGE_LIMIT}`);
  assert.equal(C.itemAddress(API, 'c/1'), `${API}/c%2F1`);
  assert.equal(C.itemAddress(`${API}/`, 'c-1', 'like'), `${API}/c-1/like`);
  assert.equal(C.itemAddress(`${API}?x=1`, 'c-1', 'report'), `${API}/c-1/report`);
});

test('the spec’s example page reads as it should', { skip: !fs.existsSync(path.join(SPEC, 'examples/the-salt-lantern/comments-page.json')) && 'needs the spec repo' }, () => {
  const page = C.readPage(JSON.parse(fs.readFileSync(path.join(SPEC, 'examples/the-salt-lantern/comments-page.json'), 'utf8')));
  assert.equal(page.items.length, 4);
  assert.equal(page.next, 'c-1004');
  const [first, reply, spoiler, removed] = page.items;
  assert.deepEqual(first.author, { name: 'marshwalker', isAuthor: false, level: 2, label: 'Lantern Bearer' });
  assert.equal(reply.author.isAuthor, true);
  assert.equal(spoiler.spoiler, true);
  assert.equal(spoiler.paragraph, 15);
  assert.equal(removed.deleted, true);
  assert.equal(removed.text, '');
  const t = C.threads(page.items);
  assert.equal(t.length, 3);
  assert.deepEqual(t[0].replies.map((r) => r.id), ['c-1002']);
});

test('pages are read carefully: unknown shapes, broken comments, repeats and sizes', () => {
  assert.equal(C.readPage(null), null);
  assert.equal(C.readPage({ kind: 'novel', items: [] }), null);
  const page = C.readPage({
    kind: 'comments',
    items: [c('a'), c('a'), { id: 'no-date', author: { name: 'x' }, text: 'x' }, c('empty', { text: '   ' }), c('long', { text: 'x'.repeat(20000) }), c('gone', { deleted: true, text: 'secret', author: { name: 'Bob', is_author: true } }), 'junk', c('odd', { paragraph: 0, likes: -3, author: {} })],
  });
  assert.deepEqual(page.items.map((x) => x.id), ['a', 'long', 'gone', 'odd']);
  assert.equal(page.items[1].text.length, C.MAX_TEXT);
  assert.deepEqual(page.items[2].author, { name: '[removed]', isAuthor: false, level: null, label: null }, 'removed: no name, no text, no author mark');
  assert.equal(page.items[2].text, '');
  assert.equal(page.items[3].paragraph, null);
  assert.equal(page.items[3].likes, 0);
  assert.equal(page.items[3].author.name, 'A reader');
  assert.equal(page.next, null);
});

test('threads are two levels: replies to replies join the first comment', () => {
  const items = [c('1'), c('2', { parent: '1' }), c('3', { parent: '2' }), c('4'), c('5', { parent: 'not-loaded' }), c('6', { parent: '4' })];
  const t = C.threads(items);
  assert.deepEqual(t.map((x) => [x.comment.id, x.replies.map((r) => r.id)]), [['1', ['2', '3']], ['4', ['6']], ['5', []]]);
  // A reply listed before its first comment still lands under it, once.
  const odd = C.threads([c('r', { parent: 'p' }), c('p')]);
  assert.deepEqual(odd.map((x) => [x.comment.id, x.replies.map((r) => r.id)]), [['p', ['r']]]);
  // Loops can't hang the app, and every comment is still shown once.
  const loop = C.threads([c('x', { parent: 'y' }), c('y', { parent: 'x' })]);
  assert.deepEqual(loop.flatMap((t) => [t.comment.id, ...t.replies.map((r) => r.id)]).sort(), ['x', 'y']);
});

test('counts beside paragraphs only for this version of the chapter and paragraphs that still exist', () => {
  const items = [c('1', { paragraph: 2, revision: 3 }), c('2', { paragraph: 2, revision: 3 }), c('3', { paragraph: 2, revision: 2 }), c('4', { paragraph: 40, revision: 3 }), c('5', { paragraph: 5, revision: 3, parent: '1' }), c('6', { paragraph: 7 }), c('7', { paragraph: 8, revision: 3, deleted: true })].map(C.cleanComment).filter(Boolean);
  assert.deepEqual([...C.paragraphCounts(items, { revision: 3, paragraphs: 30 })], [[2, 2]]);
  assert.deepEqual([...C.paragraphCounts(items, { revision: 1, paragraphs: 30 })], [[7, 1]], 'no revision means the first');
});

test('the text rules match the author’s site: inline styles only, no links, 10,000 characters', () => {
  assert.deepEqual(C.checkText('  **Loved** it, *truly* ++so++ good.  '), { text: '**Loved** it, *truly* ++so++ good.' });
  for (const bad of ['', '   ', 'see https://spam.example', 'go to www.spam.example', '[x](y)', 'mail mailto:a@b', '<a href=x>', '![pic](a.png)', '# Big', 'x'.repeat(C.MAX_TEXT + 1), 'bell\u0007']) {
    assert.ok(C.checkText(bad).error, JSON.stringify(bad.slice(0, 30)));
  }
  assert.ok(C.checkText('x'.repeat(C.MAX_TEXT)).text);
  assert.equal(C.checkText('a\u202Eb').text, 'ab', 'direction tricks removed');
});

test('the reference host agrees on the text rules', { skip: !fs.existsSync(path.join(SPEC, 'host/lib/comments.mjs')) && 'needs the spec repo' }, async () => {
  const host = await import(pathToFileURL(path.join(SPEC, 'host/lib/comments.mjs')).href);
  for (const sample of ['**ok**', 'see https://x.example', '# Heading', '![p](a.png)', 'x'.repeat(10001), 'fine\nlines', '  ', 'www.x.example']) {
    assert.equal(Boolean(C.checkText(sample).error), Boolean(host.checkCommentText(sample).error), JSON.stringify(sample.slice(0, 20)));
  }
});

// A fake comments site.
function site(answers) {
  const calls = [];
  const fetchImpl = async (address, init) => {
    calls.push({ address, method: init.method || 'GET', headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
    const a = typeof answers === 'function' ? answers(address, init) : answers;
    if (a instanceof Error) throw a;
    return { ok: a.status >= 200 && a.status < 300, status: a.status, json: async () => a.body };
  };
  return { calls, fetchImpl };
}

test('reading a page sends no token and keeps only the comments asked for', async () => {
  const s = site({ status: 200, body: { kind: 'comments', items: [c('1', { entry: 'ch-2' }), c('2', { entry: 'ch-9' }), c('3'), c('4', { entry: 'ch-2' })], next: 'c-4' } });
  const page = await C.loadPage(API, { entry: 'ch-2', fetchImpl: s.fetchImpl });
  assert.deepEqual(page.items.map((x) => x.id), ['1', '3', '4']);
  assert.equal(page.next, 'c-4');
  assert.equal(s.calls[0].headers.Authorization, undefined);
  const novelLevel = await C.loadPage(API, { fetchImpl: s.fetchImpl });
  assert.deepEqual(novelLevel.items.map((x) => x.id), ['3']);
  assert.deepEqual(await C.loadPage(API, { fetchImpl: site({ status: 200, body: { kind: 'novel' } }).fetchImpl }), { error: 'unreadable' });
  assert.deepEqual(await C.loadPage(API, { fetchImpl: site(new TypeError('offline')).fetchImpl }), { error: 'network' });
});

test('posting: exactly the fields, the token only to the comments site, and plain answers', async () => {
  const s = site({ status: 201, body: c('new', { entry: 'ch-2', paragraph: 3, revision: 2 }) });
  const got = await C.postComment(API, { entry: 'ch-2', paragraph: 3, revision: 2, parent: null, text: ' *Yes!* ', spoiler: true }, { token: 'tok', fetchImpl: s.fetchImpl });
  assert.equal(got.comment.id, 'new');
  assert.equal(s.calls[0].method, 'POST');
  assert.equal(s.calls[0].address, API);
  assert.equal(s.calls[0].headers.Authorization, 'Bearer tok');
  assert.deepEqual(s.calls[0].body, { text: '*Yes!*', entry: 'ch-2', paragraph: 3, revision: 2, spoiler: true });

  const novelLevel = site({ status: 201, body: c('n') });
  await C.postComment(API, { text: 'Hi', parent: 'c-1' }, { token: 'tok', fetchImpl: novelLevel.fetchImpl });
  assert.deepEqual(novelLevel.calls[0].body, { text: 'Hi', parent: 'c-1' });

  const never = site({ status: 201, body: {} });
  assert.equal((await C.postComment(API, { text: 'a link https://x.example' }, { token: 'tok', fetchImpl: never.fetchImpl })).error, 'refused');
  assert.equal(never.calls.length, 0, 'checked before sending');

  const answers = async (status, body) => C.postComment(API, { text: 'hi' }, { token: 'tok', fetchImpl: site({ status, body }).fetchImpl });
  assert.deepEqual(await answers(401, {}), { error: 'signin' });
  assert.deepEqual(await answers(429, {}), { error: 'slow' });
  assert.deepEqual(await answers(503, {}), { error: 'network' });
  assert.deepEqual(await answers(403, { error: 'blocked', error_description: 'The author has closed comments.' }), { error: 'refused', said: 'The author has closed comments.' });
});

test('like, delete and report go to the comment’s own address', async () => {
  const s = site((address, init) => (address.endsWith('/like') ? { status: 200, body: { id: 'c-1', likes: 8, liked: init.method === 'POST' } } : address.endsWith('/report') ? { status: 202, body: null } : { status: 204, body: null }));
  assert.deepEqual(await C.setLike(API, 'c-1', true, { token: 't', fetchImpl: s.fetchImpl }), { likes: 8, liked: true });
  assert.deepEqual(await C.setLike(API, 'c-1', false, { token: 't', fetchImpl: s.fetchImpl }), { likes: 8, liked: false });
  assert.deepEqual(await C.deleteComment(API, 'c-1', { token: 't', fetchImpl: s.fetchImpl }), { ok: true });
  assert.deepEqual(await C.reportComment(API, 'c-1', 'spam', { token: 't', fetchImpl: s.fetchImpl }), { ok: true });
  assert.deepEqual(s.calls.map((x) => [x.method, x.address.replace(API, '')]), [['POST', '/c-1/like'], ['DELETE', '/c-1/like'], ['DELETE', '/c-1'], ['POST', '/c-1/report']]);
  assert.deepEqual(s.calls[3].body, { reason: 'spam' });
  assert.ok(s.calls.every((x) => x.headers.Authorization === 'Bearer t'));
});

test('what the reader wrote and liked is remembered per comments site', () => {
  const storage = memoryStorage();
  const empty = C.loadMine(storage, API);
  assert.equal(empty.mine.size, 0);
  C.saveMine(storage, API, { mine: new Set(['a']), liked: new Set(['b', 'c']) });
  C.saveMine(storage, 'https://other.example/api', { mine: new Set(['z']), liked: new Set() });
  const back = C.loadMine(storage, API);
  assert.deepEqual([...back.mine], ['a']);
  assert.deepEqual([...back.liked], ['b', 'c']);
});

test('comment text on screen: inline styles and line breaks; links, headings and markup stay text', () => {
  const html = (t) => toHtml(buildComment(fakeDocument, t));
  assert.equal(html('**Loved** *this* ++bit++'), '<p><strong>Loved</strong> <em>this</em> <u>bit</u></p>');
  assert.equal(html('one\ntwo\n\nthree'), '<p>one<br>two</p><p>three</p>');
  assert.equal(html('[click](https://evil.example)'), '<p>[click](https://evil.example)</p>');
  assert.equal(html('# Big'), '<p># Big</p>');
  assert.equal(html('<img src=x onerror=alert(1)>'), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(html(''), '');
});

test('problems in plain words', () => {
  for (const e of ['signin', 'slow', 'network', 'unreadable', 'refused']) assert.doesNotMatch(C.problemWords(e), /\b(JSON|URL|token|API|401|429)\b/);
  assert.equal(C.problemWords('refused', 'Closed.'), 'Closed.');
});
