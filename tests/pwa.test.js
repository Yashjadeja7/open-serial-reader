// Installing and offline start (app/sw.js, app/manifest.webmanifest, app/js/pwa.js).
// The service worker runs here in a small sandbox with stand-ins for the browser's caches and network.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { shellFiles, shellVersion, withCodeLists } from '../tools/stamp-sw.mjs';
import { sharedLink } from '../app/js/pwa.js';

const APP = new URL('../app/', import.meta.url);
const read = (f) => fs.readFileSync(new URL(f, APP), 'utf8');
const swSource = read('sw.js');

test('the service worker lists every app file and a version that matches them (else run: node tools/stamp-sw.mjs)', () => {
  const files = shellFiles();
  const listed = [...swSource.matchAll(/^ {2}'([^']+)',$/gm)].map((m) => m[1]);
  assert.deepEqual(listed, files, 'app files changed: run node tools/stamp-sw.mjs');
  assert.match(swSource, new RegExp(`const VERSION = '${shellVersion(files)}';`), 'app files changed: run node tools/stamp-sw.mjs');
  for (const must of ['index.html', 'styles.css', 'js/main.js', 'manifest.webmanifest', 'icons/icon-192.png']) assert.ok(files.includes(must), must);
  assert.ok(!files.includes('sw.js') && !files.includes('config.json'));
});

test('every module the app imports is in the saved shell, so it starts offline', () => {
  const files = new Set(shellFiles());
  const seen = new Set();
  const visit = (rel) => {
    if (seen.has(rel)) return;
    seen.add(rel);
    assert.ok(files.has(rel), `${rel} is not saved for offline use`);
    // Also the parts fetched when they're asked for: import('./views-ebook.js').
    for (const m of read(rel).matchAll(/^(?:import|export)\s[\w\s{},*$]*['"](\.\.?\/[^'"]+)['"]|\bimport\(['"](\.[^'"]+)['"]\)/gm)) visit(new URL(m[1] || m[2], new URL(rel, 'https://x/')).pathname.slice(1));
  };
  visit('js/main.js');
  assert.ok(seen.size > 70, `${seen.size}`);
  const reached = [...files].filter((f) => f.startsWith('js/') && !seen.has(f) && f !== 'js/boot.js');
  assert.deepEqual(reached, [], 'and nothing is kept that no screen uses');
});

test('the manifest makes the app installable: names, start, scope, standalone, colours, icons, shortcuts', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.name, 'Serial Reader');
  assert.ok(m.short_name && m.short_name.length <= 12);
  assert.equal(m.start_url, './#/home');
  assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone');
  assert.match(m.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(m.background_color, /^#[0-9a-f]{6}$/i);
  for (const [size, purpose] of [['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']]) {
    const icon = m.icons.find((i) => i.sizes === size && i.purpose === purpose && i.type === 'image/png');
    assert.ok(icon, `${purpose} ${size} icon`);
    assert.ok(fs.existsSync(new URL(icon.src, APP)), icon.src);
  }
  assert.deepEqual(m.shortcuts.map((s) => s.url), ['./#/library', './#/discover']);
  assert.equal(m.protocol_handlers[0].protocol, 'web+openserial');
  assert.equal(m.share_target.params.url, 'link');
});

test('the page links the manifest and icons, and still has no inline scripts or styles (safety policy)', () => {
  const html = read('index.html');
  assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="icons\/apple-touch-icon.png">/);
  assert.match(html, /<meta name="theme-color"/);
  assert.match(html, /script-src 'self'; style-src 'self'/);
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/, 'no inline script');
  assert.doesNotMatch(html, /\sstyle="/, 'no inline style');
});

test('the front page: its words are in index.html, and every story on it comes from the catalogs, never from the page', () => {
  const html = read('index.html');
  const page = html.slice(html.indexOf('<div class="welcome">'), html.indexOf('<header class="app-bar">'));
  assert.match(page, /<h1>[^<]+<\/h1>/);
  assert.match(page, /href="#\/home"/);
  const pictures = [...page.matchAll(/src="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(pictures, ['icon.svg'], 'no story pictures placed by hand');
  const parts = [...page.matchAll(/data-part="([^"]+)"/g)].map((m) => m[1]);
  const code = read('js/views-welcome.js');
  assert.deepEqual(parts, ['covers', 'line', 'page', 'story', 'signup']);
  for (const p of parts) assert.match(code, new RegExp(`part\\('${p}'\\)`), `${p} is filled in`);
  assert.ok(html.indexOf('js/boot.js') < html.indexOf('styles.css'), 'which face to show is decided before anything is drawn');
});

test('boot.js: the front page for someone new at the plain address; the app for everyone else', () => {
  const start = ({ hash = '', search = '', saved = {}, installed = false, links = [] } = {}) => {
    const attrs = {};
    const window = { matchMedia: () => ({ matches: installed }), addEventListener: () => {} };
    vm.runInNewContext(read('js/boot.js'), { window, location: { hash, search }, navigator: {}, localStorage: { getItem: (k) => saved[k] ?? null }, requestAnimationFrame: (f) => f(), setTimeout: (f) => f(), document: { documentElement: { setAttribute: (k, v) => (attrs[k] = v) }, createElement: () => ({}), head: { appendChild: (el) => links.push(el) } } });
    return attrs['data-start'];
  };
  assert.equal(start(), 'welcome');
  assert.equal(start({ hash: '#/novel?a=x' }), 'app');
  assert.equal(start({ search: '?link=https%3A%2F%2Fa.example' }), 'app');
  assert.equal(start({ saved: { 'osr.visited': '1' } }), 'app');
  assert.equal(start({ saved: { 'osr.library': '{}' } }), 'app');
  assert.equal(start({ installed: true }), 'app');
  assert.equal(start({ hash: '#/about', saved: { 'osr.visited': '1' } }), 'welcome');
  // The code of that screen is asked for at once, and the author's site is connected to.
  const links = [];
  start({ hash: '#/read?a=https%3A%2F%2Fa.example%2Fnovel.json&e=c1', links });
  const code = links.filter((l) => l.rel === 'modulepreload').map((l) => l.href);
  for (const f of ['js/app.js', 'js/views-reader.js']) assert.ok(code.includes(f), f);
  assert.equal(new Set(code).size, code.length, 'each once');
  assert.equal(links.find((l) => l.rel === 'preconnect').href, 'https://a.example');
});

test('boot.js knows which code files each screen needs (else run: node tools/stamp-sw.mjs)', () => {
  assert.equal(read('js/boot.js'), withCodeLists(read('js/boot.js')));
});

test('links shared into the app from other apps are found in the title, text or link', () => {
  assert.equal(sharedLink('?link=https%3A%2F%2Fsaltlantern.example%2F'), 'https://saltlantern.example/');
  assert.equal(sharedLink('?text=Read+this!+https%3A%2F%2Fa.example%2Fnovel.json.'), 'https://a.example/novel.json');
  assert.equal(sharedLink('?title=x&text=web%2Bopenserial%3Ahttps%3A%2F%2Fa.example%2Fnovel.json'), 'web+openserial:https://a.example/novel.json');
  assert.equal(sharedLink('?text=no+link+here'), null);
  assert.equal(sharedLink(''), null);
});

// ---------- the service worker itself ----------

function sandbox({ scope = 'https://reader.example/app/', online = true } = {}) {
  const handlers = {};
  const stores = new Map(); // cache name -> Map(url -> body)
  const fetched = [];
  const cacheFor = (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    return {
      addAll: async (reqs) => reqs.forEach((r) => m.set(r.url, `saved:${r.url}`)),
      put: async (url, res) => m.set(typeof url === 'string' ? url : url.url, `saved:${await res.text()}`),
    };
  };
  const self = {
    location: new URL('sw.js', scope),
    registration: { scope },
    clients: { claim: async () => {} },
    skipWaiting: () => (self.skipped = true),
    addEventListener: (type, fn) => (handlers[type] = fn),
  };
  const caches = {
    open: async (name) => cacheFor(name),
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
    match: async (url, { cacheName, ignoreSearch } = {}) => {
      const key = ignoreSearch ? url.split('?')[0] : url;
      const body = stores.get(cacheName)?.get(key);
      return body === undefined ? undefined : new Response(body);
    },
  };
  const fetch = async (req) => {
    const url = typeof req === 'string' ? req : req.url;
    fetched.push(url);
    if (!online) throw new TypeError('offline');
    return new Response(`net:${url}`);
  };
  vm.runInNewContext(swSource, { self, caches, fetch, URL, Request, Response, console });
  const dispatch = async (type, data = {}) => {
    let responded = null;
    let waited = null;
    handlers[type]({ ...data, respondWith: (p) => (responded = p), waitUntil: (p) => (waited = p) });
    if (waited) await waited;
    return responded ? (await responded).text() : null;
  };
  const request = (path, mode = 'cors') => ({ url: new URL(path, scope).href, method: 'GET', mode });
  return { self, stores, fetched, dispatch, request, handlers };
}

test('installing saves the shell; opening the app is answered from it without the network', async () => {
  const sw = sandbox();
  await sw.dispatch('install');
  const [name] = sw.stores.keys();
  assert.match(name, /^shell-/);
  assert.ok(sw.stores.get(name).has('https://reader.example/app/js/main.js'));
  sw.fetched.length = 0;
  assert.equal(await sw.dispatch('fetch', { request: sw.request('js/main.js') }), 'saved:https://reader.example/app/js/main.js');
  assert.equal(await sw.dispatch('fetch', { request: sw.request('./', 'navigate') }), 'saved:https://reader.example/app/index.html');
  assert.equal(await sw.dispatch('fetch', { request: sw.request('./?link=https%3A%2F%2Fa.example%2F', 'navigate') }), 'saved:https://reader.example/app/index.html');
  assert.deepEqual(sw.fetched, []);
});

test("authors' files, pictures and the dev server's test hosts are never answered by the service worker", async () => {
  const sw = sandbox();
  await sw.dispatch('install');
  for (const url of ['https://saltlantern.example/novel.json', 'https://reader.example/open-serial/demo/novel.json', 'https://reader.example/app/sites/austen.example/novel.json']) {
    assert.equal(await sw.dispatch('fetch', { request: { url, method: 'GET', mode: 'cors' } }), null, url);
  }
  assert.equal(await sw.dispatch('fetch', { request: sw.request('sites/edge.example/', 'navigate') }), null, 'test pages open normally');
  assert.equal(await sw.dispatch('fetch', { request: { ...sw.request('js/main.js'), method: 'POST' } }), null);
});

test("the host's settings file comes fresh when online and from the last copy when offline", async () => {
  const sw = sandbox();
  assert.equal(await sw.dispatch('fetch', { request: sw.request('config.json') }), 'net:https://reader.example/app/config.json');
  const offline = sandbox({ online: false });
  offline.stores.set('runtime', new Map([['https://reader.example/app/config.json', '{"featured":"x"}']]));
  assert.equal(await offline.dispatch('fetch', { request: offline.request('config.json') }), '{"featured":"x"}');
});

test('a new version clears older shells when it takes over, and waits for "Reload" before taking over', async () => {
  const sw = sandbox();
  sw.stores.set('shell-old', new Map());
  sw.stores.set('runtime', new Map());
  await sw.dispatch('install');
  await sw.dispatch('activate');
  assert.deepEqual([...sw.stores.keys()].filter((k) => k.startsWith('shell-')).length, 1);
  assert.ok(sw.stores.has('runtime'));
  assert.equal(sw.self.skipped, undefined);
  sw.handlers.message({ data: { type: 'skip-waiting' } });
  assert.equal(sw.self.skipped, true);
});

test('on this computer (localhost) the network comes first, so changes show while developing', async () => {
  const sw = sandbox({ scope: 'http://localhost:8080/' });
  await sw.dispatch('install');
  assert.equal(await sw.dispatch('fetch', { request: sw.request('js/main.js') }), 'net:http://localhost:8080/js/main.js');
  const offline = sandbox({ scope: 'http://localhost:8080/', online: false });
  await offline.dispatch('install');
  assert.equal(await offline.dispatch('fetch', { request: offline.request('js/main.js') }), 'saved:http://localhost:8080/js/main.js', 'offline: the saved copy');
});
