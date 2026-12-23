// The app's account code (app/js/account.js) against the spec repo's reference account provider,
// running for real on a local port: this app's own client info accepted, sign-in through the
// provider's pages, the id_token's signature checked with its published key, Library sync between
// two devices (one without permission for unlock links), refresh rotation, reviews, and signing out.
// Skipped when the spec repo isn't next to this one.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import * as A from '../app/js/account.js';
import { clientInfoFor, readReturn } from '../app/js/connect.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = path.resolve(ROOT, process.env.SPEC_REPO || '../Web novel');
const skip = !fs.existsSync(path.join(SPEC, 'provider/lib/app.js')) && 'needs the spec repo';

const PROVIDER = 'https://accounts.readers.test';
const APP = 'https://reader.test/';
const SALT = 'https://saltlantern.example/novel.json';
const LINK = 'https://saltlantern.example/r/k7Qx2mPz9wLsT4vB8nYc/novel.json';
const client = clientInfoFor(APP);

let provider;
let server;
let LOCAL;
const sent = [];
// The network as the app sees it: the provider's https address reaches the local server. A token sent
// anywhere else fails the test (readers 6.4).
async function net(address, init = {}) {
  const u = new URL(address);
  const auth = init.headers && (init.headers.Authorization || init.headers.authorization);
  if (auth) assert.equal(u.origin, PROVIDER, `a provider token was about to go to ${u.origin}`);
  sent.push(`${init.method || 'GET'} ${u.pathname}`);
  if (u.origin !== PROVIDER) throw new Error(`no route to ${u.origin}`);
  const { credentials, cache, redirect, ...rest } = init;
  return fetch(LOCAL + u.pathname + u.search, { ...rest, redirect: 'manual' });
}

test.before(async () => {
  if (skip) return;
  const require = createRequire(import.meta.url);
  const { createProvider } = require(path.join(SPEC, 'provider/lib/app.js'));
  const { loadConfig, newSecrets } = require(path.join(SPEC, 'provider/lib/config.js'));
  const cfg = loadConfig({
    env: {},
    overrides: {
      name: 'Test Accounts', issuer: PROVIDER, data_dir: fs.mkdtempSync(path.join(os.tmpdir(), 'osr-provider-')), secrets: newSecrets('ES256'),
      passwords: { scrypt_n: 1024 }, reviews: { min_account_age_hours: 0, verified_after_hours: 0 }, stats: { cache_seconds: 0 },
    },
  });
  // The provider reads this app's client info, exactly as the app publishes it.
  const fetchFile = async (address) => (address === client.client_id ? { status: 200, body: JSON.stringify(client) } : { status: 404, body: '' });
  provider = createProvider(cfg, { fetchFile });
  server = http.createServer(provider.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  LOCAL = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  await provider.close();
});

// The reader's browser at the provider: keeps its cookies, fills its forms.
class Browser {
  constructor() { this.cookies = new Map(); }
  async go(address, form) {
    const headers = { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
    if (form) Object.assign(headers, { 'content-type': 'application/x-www-form-urlencoded', origin: PROVIDER, 'sec-fetch-site': 'same-origin' });
    const res = await net(new URL(address, PROVIDER).href, { method: form ? 'POST' : 'GET', headers, body: form ? new URLSearchParams(form).toString() : undefined });
    for (const c of res.headers.getSetCookie()) {
      const kv = c.split(';')[0];
      this.cookies.set(kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1));
    }
    return { status: res.status, location: res.headers.get('location'), html: await res.text() };
  }
}
const field = (html, name) => (new RegExp(`name="${name}" value="([^"]*)"`).exec(html) || [])[1];

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

// One device: sign in (creating the account the first time), as the app's screens do.
async function signIn(browser, { create = false, wantPrivate, allowPrivate = true, decision = 'allow' }) {
  const storage = memoryStorage();
  const { provider: p, error } = await A.discover('accounts.readers.test', { fetchImpl: net });
  assert.equal(error, undefined);
  const { url } = await A.beginSignIn(p, { clientId: client.client_id, returnTo: APP }, { wantPrivate, back: '#/settings', storage });
  let page = await browser.go(url);
  if (/<h1>Sign in/.test(page.html)) {
    const request = field(page.html, 'request');
    if (create) {
      const form = await browser.go(`/signup?request=${encodeURIComponent(request)}`);
      page = await browser.go('/signup', { csrf: field(form.html, 'csrf'), request, name: 'Ana', email: 'ana@example.com', password: 'lanterns over the bay' });
    } else {
      page = await browser.go('/signin', { csrf: field(page.html, 'csrf'), request, email: 'ana@example.com', password: 'lanterns over the bay' });
    }
    assert.equal(page.status, 303);
    page = await browser.go(page.location);
  }
  // A new account first shows its recovery code; "I've kept it" goes on to the app that asked.
  if (/Keep this recovery code/.test(page.html)) {
    page = await browser.go('/account/recovery/kept', { csrf: field(page.html, 'csrf') });
    assert.equal(page.status, 303);
    page = await browser.go(page.location);
  }
  assert.match(page.html, /Serial Reader wants to use your Test Accounts account/, 'the provider names this app, from its client info');
  const back = await browser.go('/authorize/decision', { csrf: field(page.html, 'csrf'), request: field(page.html, 'request'), decision, ...(allowPrivate ? { private: '1' } : {}) });
  const answer = new URL(back.location);
  assert.equal(answer.origin + answer.pathname, APP, 'back to this app, at its own address');
  const noted = A.noteSignIn(storage, readReturn(answer.search));
  assert.ok(noted, 'the return matches the trip this tab started');
  return A.finishSignIn(noted, { fetchImpl: net });
}

// The app's library requests, as views-account.js makes them.
const libraryCall = (session) => async (method, headers, body) => {
  const res = await net(session.provider.library, { method, headers: { Accept: 'application/json', ...headers, Authorization: `Bearer ${session.accessToken}` }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (res.status === 401) return { error: 'signin' };
  return { status: res.status, etag: res.headers.get('etag'), data: res.status === 200 ? await res.json() : null };
};

const phoneBrowser = new Browser();
const laptopBrowser = new Browser();
let phone;
let laptop;
const T = (m) => `2026-12-20T10:${String(m).padStart(2, '0')}:00Z`;

test('1. the phone signs up and signs in: this app accepted by its client info, the sign-in checked with the published key', { skip }, async () => {
  const cancelled = await signIn(phoneBrowser, { create: true, wantPrivate: true, decision: 'deny' });
  assert.equal(cancelled.error, 'denied', 'Cancel at the provider: nothing changes');
  const got = await signIn(phoneBrowser, { wantPrivate: true });
  assert.equal(got.error, undefined);
  phone = got.session;
  assert.equal(phone.signature, 'checked', 'ES256, checked with WebCrypto');
  assert.equal(phone.user.name, 'Ana');
  assert.ok(A.hasScope(phone, A.PRIVATE_SCOPE) && A.hasScope(phone, 'openserial:reviews'));
});

test('2. the phone syncs its Library, unlock link included; the laptop, without that permission, gets the rest', { skip }, async () => {
  const local = { spec: '1.0', kind: 'library', follows: [{ novel: SALT, followed: T(1), updated: T(2), private: LINK, private_updated: T(1), progress: { entry: 'ilse-at-22', position: 0.4, updated: T(2) } }], authors: [] };
  const first = await A.syncLibrary(local, phone, libraryCall(phone), { privateOk: true, now: T(3) });
  assert.equal(first.uploaded, true);
  phone = { ...phone, etag: first.etag, print: first.print, fresh: false };

  const got = await signIn(laptopBrowser, { wantPrivate: false });
  laptop = got.session;
  assert.equal(A.hasScope(laptop, A.PRIVATE_SCOPE), false);
  const mine = { spec: '1.0', kind: 'library', follows: [{ novel: 'https://austen.example/pride-and-prejudice/novel.json', followed: T(4), updated: T(4) }], authors: [] };
  const l = await A.syncLibrary(mine, laptop, libraryCall(laptop), { privateOk: false, now: T(5) });
  assert.equal(l.changedHere, true);
  const salt = l.library.follows.find((f) => f.novel === SALT);
  assert.equal(salt.progress.entry, 'ilse-at-22', 'the place arrived');
  assert.equal(salt.private, undefined, 'the unlock link did not');
  assert.equal(l.uploaded, true, 'its own novel went up');
  laptop = { ...laptop, etag: l.etag, print: l.print, fresh: false };

  // Back on the phone: the laptop's novel arrives, and the unlock link is still there.
  const p2 = await A.syncLibrary(first.library, phone, libraryCall(phone), { privateOk: true, now: T(6) });
  assert.deepEqual(p2.library.follows.map((f) => f.novel).sort(), ['https://austen.example/pride-and-prejudice/novel.json', SALT]);
  assert.equal(p2.library.follows.find((f) => f.novel === SALT).private, LINK);
  assert.equal(p2.uploaded, false, 'nothing new to send');
  phone = { ...phone, etag: p2.etag, print: p2.print };
  // Nothing changed since: one request, answered "not changed".
  sent.length = 0;
  const p3 = await A.syncLibrary(p2.library, phone, libraryCall(phone), { privateOk: true, now: T(7) });
  assert.equal(p3.uploaded, false);
  assert.deepEqual(sent, ['GET /api/library']);
});

test('3. both change things; the second to save gets "changed meanwhile", merges and saves', { skip }, async () => {
  const pLib = (await A.syncLibrary({ spec: '1.0', kind: 'library', follows: [], authors: [] }, { fresh: true }, libraryCall(phone), { privateOk: true, now: T(8) })).library;
  const lLib = (await A.syncLibrary({ spec: '1.0', kind: 'library', follows: [], authors: [] }, { fresh: true }, libraryCall(laptop), { privateOk: false, now: T(8) })).library;
  const pMark = await A.syncLibrary(pLib, { fresh: true }, libraryCall(phone), { privateOk: true, now: T(8) });
  const lMark = await A.syncLibrary(lLib, { fresh: true }, libraryCall(laptop), { privateOk: false, now: T(8) });
  const phoneNow = { ...pLib, follows: [...pLib.follows, { novel: 'https://wells.example/the-time-machine/novel.json', followed: T(9), updated: T(9) }] };
  const laptopNow = { ...lLib, follows: lLib.follows.map((f) => (f.novel === SALT ? { ...f, progress: { entry: 'drowned-bell', position: 0.1, updated: T(10) }, updated: T(10) } : f)) };
  // The phone saves while the laptop is between its look and its save.
  let a;
  let raced = false;
  const laptopCalls = [];
  const racing = async (method, headers, body) => {
    if (method === 'PUT' && !raced) {
      raced = true;
      a = await A.syncLibrary(phoneNow, pMark, libraryCall(phone), { privateOk: true, now: T(11) });
      assert.equal(a.uploaded, true);
    }
    const got = await libraryCall(laptop)(method, headers, body);
    laptopCalls.push(`${method} ${got.status}`);
    return got;
  };
  const b = await A.syncLibrary(laptopNow, lMark, racing, { privateOk: false, now: T(12) });
  assert.equal(b.uploaded, true);
  assert.deepEqual(laptopCalls, ['GET 200', 'PUT 412', 'GET 200', 'PUT 204'], 'the whole copy before every save; refused as out of date, so it fetched, merged and saved again');
  const final = await A.syncLibrary(a.library, { etag: a.etag, print: a.print }, libraryCall(phone), { privateOk: true, now: T(13) });
  const salt = final.library.follows.find((f) => f.novel === SALT);
  assert.equal(salt.progress.entry, 'drowned-bell', "the laptop's place reached the phone");
  assert.equal(salt.private, LINK, 'and the link the laptop never saw is still there');
  assert.ok(final.library.follows.some((f) => f.novel.startsWith('https://wells.example/')));
});

test('4. tokens refresh with a new refresh token each time; reviews are written, changed and deleted', { skip }, async () => {
  const r = await A.refreshTokens(phone, { fetchImpl: net });
  assert.equal(r.error, undefined);
  assert.notEqual(r.session.refreshToken, phone.refreshToken);
  phone = r.session;

  const body = A.reviewBody({ novel: SALT, novelId: 'urn:uuid:5a1e7a4e-2c1b-4d6e-9f3a-8b0c1d2e3f40', rating: 4, title: 'Quiet and lovely', text: 'The **lighthouse** chapters.', readUpTo: 'ilse-at-22' });
  const made = await A.reviewRequest(phone, phone.provider.reviews, { method: 'POST', body, fetchImpl: net });
  assert.equal(made.status, 201);
  assert.equal(made.data.reviewer.id, phone.user.sub, 'the app can tell it is the reader’s own');
  const again = await A.reviewRequest(phone, phone.provider.reviews, { method: 'POST', body, fetchImpl: net });
  assert.deepEqual(again, { error: 'already', existing: made.data.id }, 'one review per reader: the app changes the existing one instead');
  const changed = await A.reviewRequest(phone, made.data.id, { method: 'PUT', body: { ...body, rating: 5 }, fetchImpl: net });
  assert.equal(changed.data.rating, 5);
  assert.ok(changed.data.edited);
  const listed = await (await net(`${phone.provider.reviews}?novel=${encodeURIComponent(SALT)}`)).json();
  assert.equal(listed.items.find((x) => x.id === made.data.id).rating, 5);
  assert.equal((await A.reviewRequest(phone, made.data.id, { method: 'DELETE', fetchImpl: net })).status, 204);
  const bad = await A.reviewRequest(phone, phone.provider.reviews, { method: 'POST', body: { ...body, rating: 9 }, fetchImpl: net });
  assert.equal(bad.error, 'refused');
});

test('5. signing out ends the sign-in at the provider; tokens never left it', { skip }, async () => {
  assert.equal((await A.signOut(laptop, { fetchImpl: net })).ok, true);
  assert.deepEqual(await A.refreshTokens(laptop, { fetchImpl: net }), { error: 'signed-out' });
  assert.ok(sent.length > 0 && sent.every((s) => !s.includes('saltlantern')), 'nothing went anywhere but the provider');
});
