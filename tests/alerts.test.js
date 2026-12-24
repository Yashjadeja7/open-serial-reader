// New-chapter alerts: the watch list the app keeps (alert-list.js), and the service worker's part
// (alerts-sw.js): what counts as new, the notification, a whole background check, and taps.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { watchList } from '../app/js/alert-list.js';

const source = fs.readFileSync(new URL('../app/alerts-sw.js', import.meta.url), 'utf8');
const SCOPE = 'https://reader.example/app/';
const NOVEL = 'https://saltlantern.example/novel.json';

test('the watch list: every id the device has seen, where to fetch, and nothing announced twice', () => {
  const list = watchList({
    follows: [{ novel: NOVEL, title: 'Old title' }, { novel: 'https://b.example/novel.json' }],
    seenOf: (a) => (a === NOVEL ? { ids: ['c1', 'c2'] } : undefined),
    entriesOf: (a) => (a === NOVEL ? [{ id: 'c2' }, { id: 'c3' }] : []),
    meta: { [NOVEL]: { title: 'The Salt Lantern', words: 'Chapters' } },
    fetchAddress: (a) => `http://localhost:8080/sites/${new URL(a).host}${new URL(a).pathname}`,
    previous: { novels: [{ novel: NOVEL, known: ['c4'] }] },
    settings: { alerts: true },
  });
  assert.equal(list.on, true);
  assert.equal(list.showBadge, true);
  assert.deepEqual(list.novels[0], { novel: NOVEL, from: 'http://localhost:8080/sites/saltlantern.example/novel.json', title: 'The Salt Lantern', one: 'chapter', many: 'chapters', known: ['c1', 'c2', 'c3', 'c4'] });
  assert.deepEqual(list.novels[1].known, []);
  assert.equal(watchList({ follows: [], settings: { alertsBadge: false } }).showBadge, false);
  assert.equal(watchList({ follows: [] }).on, false, 'off unless the reader turned it on');
});

function worker({ files = {}, watch = null, permission = 'granted', badge = true } = {}) {
  const handlers = {};
  const shown = [];
  const fetched = [];
  const opened = [];
  const store = new Map();
  if (watch) store.set(new URL('watch.json', SCOPE).href, JSON.stringify(watch));
  const self = {
    registration: { scope: SCOPE, showNotification: async (title, options) => shown.push({ title, ...options }) },
    clients: { matchAll: async () => [], openWindow: async (url) => opened.push(url) },
    navigator: badge ? { setAppBadge: async (n) => (self.badge = n) } : {},
    Notification: { permission },
    addEventListener: (type, fn) => (handlers[type] = fn),
  };
  const caches = {
    match: async (req) => (store.has(req.url) ? new Response(store.get(req.url)) : undefined),
    open: async () => ({ put: async (req, res) => store.set(req.url, await res.text()) }),
  };
  const fetch = async (url) => {
    fetched.push(url);
    return url in files ? new Response(JSON.stringify(files[url])) : new Response('no', { status: 404 });
  };
  vm.runInNewContext(source, { self, caches, fetch, URL, Request, Response, Notification: self.Notification, AbortController, setTimeout, clearTimeout, console });
  const fire = async (type, data) => {
    let waited = null;
    handlers[type]({ ...data, waitUntil: (p) => (waited = p) });
    if (waited) await waited;
  };
  return { self, shown, fetched, opened, fire, saved: () => JSON.parse(store.get(new URL('watch.json', SCOPE).href)) };
}

const novel = (entries) => ({ title: 'The Salt Lantern', entries });

test('new means never seen on this device: chapters and side stories, not news or drafts', () => {
  const { self } = worker();
  const fresh = self.osrAlerts.unseen({ known: ['c1'] }, novel([{ id: 'c1' }, { id: 'c2', type: 'chapter' }, { id: 'x', type: 'extra' }, { id: 'n', type: 'notice' }, { id: 'd', draft: true }, { id: 'v', type: 'volume' }, { title: 'no id' }]));
  assert.deepEqual(fresh.map((e) => e.id), ['c2', 'x']);
});

test('one notification per novel, opening the chapter (or the novel when there are several)', () => {
  const { self } = worker();
  const w = { novel: NOVEL, title: 'Saved title', one: 'chapter', many: 'chapters' };
  const one = self.osrAlerts.notificationFor(w, novel([]), [{ id: 'c5', title: 'The Bell Rings' }], SCOPE);
  assert.equal(one.title, 'The Salt Lantern');
  assert.equal(one.options.body, 'New chapter: The Bell Rings');
  assert.equal(one.options.data.url, `${SCOPE}#/read?a=${encodeURIComponent(NOVEL)}&e=c5`);
  assert.equal(one.options.tag, `osr:${NOVEL}`, 'a newer alert for the same novel replaces the older one');
  const two = self.osrAlerts.notificationFor(w, {}, [{ id: 'c5', title: 'A' }, { id: 'c6', title: 'B' }], SCOPE);
  assert.equal(two.title, 'Saved title');
  assert.equal(two.options.body, '2 new chapters, starting with “A”');
  assert.equal(two.options.data.url, `${SCOPE}#/novel?a=${encodeURIComponent(NOVEL)}`);
});

test('a background check: asks only the listed sites, announces once, counts on the icon', async () => {
  const from = 'https://saltlantern.example/novel.json';
  const watch = { v: 1, on: true, notify: true, showBadge: true, badge: 0, novels: [{ novel: NOVEL, from, title: 'The Salt Lantern', one: 'chapter', many: 'chapters', known: ['c1'] }, { novel: 'https://gone.example/novel.json', from: 'https://gone.example/novel.json', known: [] }, { novel: 'x', from: 'javascript:alert(1)', known: [] }] };
  const w = worker({ watch, files: { [from]: novel([{ id: 'c1' }, { id: 'c2', title: 'Low Water' }]) } });
  await w.fire('periodicsync', { tag: 'osr-new-chapters' });
  assert.deepEqual(w.fetched, [from, 'https://gone.example/novel.json'], 'never anything but http(s) novel files from the list');
  assert.equal(w.shown.length, 1);
  assert.equal(w.shown[0].body, 'New chapter: Low Water');
  assert.equal(w.self.badge, 1);
  assert.deepEqual(w.saved().novels[0].known, ['c1', 'c2']);
  await w.fire('periodicsync', { tag: 'osr-new-chapters' });
  assert.equal(w.shown.length, 1, 'not announced again');
  await w.fire('periodicsync', { tag: 'something-else' });
  assert.equal(w.fetched.length, 4);
});

test('nothing is checked or shown when alerts are off, and nothing is shown without permission', async () => {
  const off = worker({ watch: { on: false, novels: [{ novel: NOVEL, from: NOVEL, known: [] }] } });
  await off.fire('periodicsync', { tag: 'osr-new-chapters' });
  assert.deepEqual(off.fetched, []);
  const blocked = worker({ permission: 'denied', watch: { on: true, notify: true, novels: [{ novel: NOVEL, from: NOVEL, known: [] }] }, files: { [NOVEL]: novel([{ id: 'c1', title: 'One' }]) } });
  await blocked.fire('periodicsync', { tag: 'osr-new-chapters' });
  assert.equal(blocked.shown.length, 0);
  assert.equal(blocked.self.badge, 1, 'the number on the icon still goes up');
});

test('a tap opens the app at the chapter, and never a page outside the app', async () => {
  const w = worker();
  let closed = 0;
  await w.fire('notificationclick', { notification: { close: () => closed++, data: { url: `${SCOPE}#/read?a=x&e=c2` } } });
  assert.deepEqual(w.opened, [`${SCOPE}#/read?a=x&e=c2`]);
  await w.fire('notificationclick', { notification: { close: () => closed++, data: { url: 'https://evil.example/' } } });
  assert.equal(w.opened.length, 1);
  assert.equal(closed, 2);
});
