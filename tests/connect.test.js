// Buying, restoring, gifts and signing in through the author's own site (monetization §7):
// app/js/connect.js (PKCE, state, the trip kept in this tab, the token answer, sign-in tokens per site)
// and the client info file tools/write-config.mjs writes for each host.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as C from '../app/js/connect.js';
import { appAddresses, clientFromEnv } from '../tools/write-config.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = path.resolve(ROOT, process.env.SPEC_REPO || '../Web novel');

// sessionStorage / localStorage stand-in.
function memoryStorage() {
  const m = new Map();
  return {
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

const NOVEL = 'https://vell.example/novel.json';
const novel = { title: 'The Glass Orchard', self: NOVEL, connect: { page: 'https://vell.example/unlock', token: '/unlock/token' } };
const CONNECT = { page: 'https://vell.example/unlock', token: 'https://vell.example/unlock/token' };
const CLIENT = { clientId: 'https://reader.example/app/openserial-client.json', returnTo: 'https://reader.example/app/' };

test("the app's own address: no file name, query or #, any folder", () => {
  assert.equal(C.appBase('https://reader.example/'), 'https://reader.example/');
  assert.equal(C.appBase('https://reader.example/index.html#/read?a=1'), 'https://reader.example/');
  assert.equal(C.appBase('https://someone.github.io/open-serial-reader/?state=x&code=y#/library'), 'https://someone.github.io/open-serial-reader/');
  assert.equal(C.appBase('https://someone.github.io/open-serial-reader/index.html'), 'https://someone.github.io/open-serial-reader/');
  assert.equal(C.appBase('http://localhost:8080/#/connected?s=1'), 'http://localhost:8080/');
});

test('client info names its own address and comes back to the app folder', () => {
  const info = C.clientInfoFor('https://someone.github.io/open-serial-reader/index.html');
  assert.deepEqual(info, {
    spec: '1.0',
    kind: 'client',
    client_id: 'https://someone.github.io/open-serial-reader/openserial-client.json',
    name: 'Serial Reader',
    website: 'https://someone.github.io/open-serial-reader/',
    return_to: ['https://someone.github.io/open-serial-reader/'],
  });
  assert.ok(info.return_to.every((r) => !r.includes('#')), 'hosts refuse return addresses with #');
});

test("a copy of the app checks the client info it serves lists where it runs", () => {
  const info = C.clientInfoFor('https://reader.example/app/');
  assert.deepEqual(C.checkClientInfo(info, 'https://reader.example/app/#/read'), CLIENT);
  assert.deepEqual(C.checkClientInfo(info, 'https://preview-123.reader.example/app/'), { error: 'other-address' });
  assert.deepEqual(C.checkClientInfo(null, 'https://reader.example/app/'), { error: 'missing' });
  assert.deepEqual(C.checkClientInfo({ kind: 'novel' }, 'https://reader.example/app/'), { error: 'missing' });
  assert.deepEqual(C.checkClientInfo({ ...info, client_id: 'javascript:alert(1)' }, 'https://reader.example/app/'), { error: 'missing' });
  // A second address listed by the main copy works too: the main copy's client_id is used.
  const two = { ...info, return_to: ['https://reader.example/app/', 'https://mirror.example/'] };
  assert.deepEqual(C.checkClientInfo(two, 'https://mirror.example/'), { clientId: info.client_id, returnTo: 'https://mirror.example/' });
});

test("the connect page and token address must be on the novel's own site", () => {
  assert.deepEqual(C.connectAddresses(novel, NOVEL), CONNECT);
  assert.equal(C.connectAddresses({}, NOVEL), null);
  assert.equal(C.connectAddresses({ connect: { page: 'https://vell.example/unlock' } }, NOVEL), null);
  assert.equal(C.connectAddresses({ connect: { page: 'https://pay.example/unlock', token: 'https://pay.example/t' } }, NOVEL), null, 'the token address would get personal links');
  assert.equal(C.connectAddresses({ connect: { page: 'http://vell.example/unlock', token: '/t' } }, NOVEL), null, 'not https');
  assert.equal(C.connectAddresses({ connect: { page: 42, token: '/t' } }, NOVEL), null);
  assert.equal(C.novelSelf(novel, NOVEL), NOVEL);
  assert.equal(C.novelSelf({ self: 'https://elsewhere.example/novel.json' }, NOVEL), NOVEL, 'never another site');
});

test('gift links: the connect page with a gift code for a novel on the same site', () => {
  const gift = 'https://vell.example/unlock?action=unlock&novel=' + encodeURIComponent(NOVEL) + '&gift=GIFT123';
  assert.deepEqual(C.parseGiftLink(gift), { page: 'https://vell.example/unlock', novel: NOVEL, gift: 'GIFT123' });
  assert.deepEqual(C.parseGiftLink(`  ${gift}  `).gift, 'GIFT123');
  assert.equal(C.parseGiftLink('https://vell.example/unlock?action=unlock&novel=' + encodeURIComponent('https://other.example/novel.json') + '&gift=X'), null);
  assert.equal(C.parseGiftLink('https://vell.example/unlock?action=gift&novel=' + encodeURIComponent(NOVEL) + '&gift=X'), null);
  assert.equal(C.parseGiftLink('https://vell.example/novel.json'), null);
  assert.equal(C.parseGiftLink('not a link'), null);
});

test('PKCE S256 matches the example in RFC 7636', async () => {
  assert.equal(await C.challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  const v = C.randomText();
  assert.match(v, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(v, C.randomText());
});

test('leaving for the author site: every parameter, and the secret stays in this tab', async () => {
  const storage = memoryStorage();
  const what = { action: 'unlock', novel: NOVEL, follow: NOVEL, title: 'The Glass Orchard', entry: 'ch-7', back: '#/read?a=x&e=ch-7' };
  const { url, state } = await C.beginConnect(what, CONNECT, CLIENT, { storage, now: 1000 });
  const u = new URL(url);
  assert.equal(u.origin + u.pathname, CONNECT.page);
  const q = Object.fromEntries(u.searchParams);
  assert.equal(q.action, 'unlock');
  assert.equal(q.novel, NOVEL);
  assert.equal(q.entry, 'ch-7');
  assert.equal(q.client_id, CLIENT.clientId);
  assert.equal(q.return_to, CLIENT.returnTo);
  assert.equal(q.state, state);
  assert.equal(q.code_challenge_method, 'S256');
  assert.ok(!url.includes('verifier'), 'the verifier never leaves the device');
  const kept = C.pendingFor(storage, state, 2000);
  assert.equal(kept.action, 'unlock');
  assert.equal(kept.token, CONNECT.token);
  assert.equal(await C.challengeFor(kept.verifier), q.code_challenge);
  assert.equal(C.pendingFor(storage, state, 1000 + C.PENDING_MAX_MS + 1), null, 'too old');
  assert.equal(C.pendingFor(storage, 'someone-elses-state'), null);
  await assert.rejects(() => C.beginConnect({ ...what, action: 'steal' }, CONNECT, CLIENT, { storage }));
});

test('without client info the trip goes without a way back (the site shows the link to paste)', async () => {
  const storage = memoryStorage();
  const { url, state } = await C.beginConnect({ action: 'gift', novel: NOVEL, offer: 'whole' }, CONNECT, null, { storage });
  assert.equal(state, null);
  const q = new URL(url).searchParams;
  assert.equal(q.get('offer'), 'whole');
  assert.equal(q.get('client_id'), null);
  assert.equal(storage.length, 0);
});

test('old trips are forgotten when a new one starts', async () => {
  const storage = memoryStorage();
  const first = await C.beginConnect({ action: 'restore', novel: NOVEL }, CONNECT, CLIENT, { storage, now: 0 });
  await C.beginConnect({ action: 'restore', novel: NOVEL }, CONNECT, CLIENT, { storage, now: C.PENDING_MAX_MS + 5 });
  assert.equal(storage.length, 1);
  assert.equal(C.pendingFor(storage, first.state, C.PENDING_MAX_MS + 5), null);
});

test('coming back: the code or error is matched to the trip by state', async () => {
  assert.equal(C.readReturn(''), null);
  assert.equal(C.readReturn('?link=https://x.example/'), null, 'a shared link is not a return');
  assert.equal(C.readReturn('?state=abc'), null);
  assert.deepEqual(C.readReturn('?state=abc&code=xyz'), { state: 'abc', code: 'xyz', error: '', iss: null });
  assert.equal(C.readReturn('?state=abc&code=xyz&iss=https%3A%2F%2Fid.example').iss, 'https://id.example');
  assert.deepEqual(C.readReturn('?state=abc&error=cancelled'), { state: 'abc', code: '', error: 'cancelled', iss: null });

  const storage = memoryStorage();
  const { state } = await C.beginConnect({ action: 'unlock', novel: NOVEL, entry: 'ch-7' }, CONNECT, CLIENT, { storage });
  assert.equal(C.noteReturn(storage, { state: 'forged', code: 'x' }), null, 'a code for a trip this tab never started');
  const noted = C.noteReturn(storage, { state, code: 'the-code', error: '' });
  assert.equal(noted.code, 'the-code');
  assert.equal(C.pendingFor(storage, state).code, 'the-code', 'kept, so a reload or retry can finish');
  C.dropPending(storage, state);
  assert.equal(C.pendingFor(storage, state), null);
});

// A fake token address.
function tokenServer(answer) {
  const calls = [];
  const fetchImpl = async (address, init) => {
    calls.push({ address, init, body: Object.fromEntries(new URLSearchParams(init.body)) });
    if (answer instanceof Error) throw answer;
    const { status = 200, body } = typeof answer === 'function' ? answer() : answer;
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  return { calls, fetchImpl };
}

const trip = (action, extra = {}) => ({ action, novel: NOVEL, follow: NOVEL, token: CONNECT.token, page: CONNECT.page, clientId: CLIENT.clientId, returnTo: CLIENT.returnTo, verifier: 'v'.repeat(43), code: 'the-code', ...extra });

test('swapping the code: exactly the fields the host checks, and the personal link it returns', async () => {
  const server = tokenServer({ body: { private: 'https://vell.example/r/SECRET/novel.json' } });
  const got = await C.swapCode(trip('unlock'), { fetchImpl: server.fetchImpl, privateLink: 'https://vell.example/r/OLD/novel.json' });
  assert.deepEqual(got, { private: 'https://vell.example/r/SECRET/novel.json' });
  const [call] = server.calls;
  assert.equal(call.address, CONNECT.token);
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.credentials, 'omit');
  assert.equal(call.init.headers['Content-Type'], 'application/x-www-form-urlencoded', 'a plain form (7.8)');
  assert.deepEqual(call.body, { code: 'the-code', client_id: CLIENT.clientId, return_to: CLIENT.returnTo, code_verifier: 'v'.repeat(43), private: 'https://vell.example/r/OLD/novel.json' });
});

test('a personal link is only sent to its own site, and only for unlock and restore', async () => {
  for (const [action, privateLink] of [['unlock', 'https://other.example/r/X/novel.json'], ['signin', 'https://vell.example/r/X/novel.json'], ['gift', 'https://vell.example/r/X/novel.json']]) {
    const server = tokenServer({ body: {} });
    await C.swapCode(trip(action), { fetchImpl: server.fetchImpl, privateLink });
    assert.equal(server.calls[0].body.private, undefined, action);
  }
});

test('answers are checked: personal and gift links only from the same site, tokens are plain', async () => {
  const swap = async (action, body, status = 200) => C.swapCode(trip(action), { fetchImpl: tokenServer({ status, body }).fetchImpl, now: 0 });
  assert.deepEqual(await swap('restore', { private: 'https://evil.example/r/X/novel.json' }), { error: 'bad-answer' });
  assert.deepEqual(await swap('unlock', { private: 'javascript:alert(1)' }), { error: 'bad-answer' });
  assert.deepEqual(await swap('unlock', {}), { error: 'bad-answer' });
  assert.deepEqual(await swap('unlock', null), { error: 'bad-answer' });
  assert.deepEqual(await swap('gift', { gift_link: 'https://vell.example/unlock?action=unlock&gift=G' }), { giftLink: 'https://vell.example/unlock?action=unlock&gift=G' });
  assert.deepEqual(await swap('gift', { gift_link: 'https://phish.example/unlock?gift=G' }), { error: 'bad-answer' });
  assert.deepEqual(await swap('signin', { access_token: 'tok_123', token_type: 'Bearer', expires_in: 3600 }), { accessToken: 'tok_123', expiresAt: 3600 * 1000 });
  assert.deepEqual(await swap('signin', { access_token: 'has space' }), { error: 'bad-answer' });
  assert.deepEqual(await swap('signin', { access_token: 'tok', expires_in: 'soon' }), { accessToken: 'tok', expiresAt: null });
});

test('when the swap fails: too late or used, refused, or worth trying again', async () => {
  const swap = async (answer) => C.swapCode(trip('unlock'), { fetchImpl: tokenServer(answer).fetchImpl });
  assert.deepEqual(await swap({ status: 400, body: { error: 'invalid_grant' } }), { error: 'expired' });
  assert.deepEqual(await swap({ status: 400, body: { error: 'invalid_request' } }), { error: 'refused' });
  assert.deepEqual(await swap({ status: 429, body: {} }), { error: 'network' });
  assert.deepEqual(await swap({ status: 503, body: null }), { error: 'network' });
  assert.deepEqual(await swap(new TypeError('Failed to fetch')), { error: 'network' });
});

test('sign-in tokens are kept per site and only given back for that site', () => {
  const storage = memoryStorage();
  C.saveToken(storage, 'https://vell.example/unlock/token', { accessToken: 'tok_vell', expiresAt: 5000 });
  C.saveToken(storage, 'https://other.example/unlock/token', { accessToken: 'tok_other', expiresAt: null });
  assert.equal(C.tokenFor(storage, 'https://vell.example/novel/api/comments', 1000), 'tok_vell');
  assert.equal(C.tokenFor(storage, 'https://vell.example/x', 5000), null, 'ran out');
  assert.equal(C.tokenFor(storage, 'https://other.example/api', 9e15), 'tok_other');
  assert.equal(C.tokenFor(storage, 'https://vell.example.evil.example/', 1000), null);
  assert.equal(C.tokenFor(storage, 'http://vell.example/', 1000), null);
  C.forgetToken(storage, 'https://vell.example/');
  assert.equal(C.tokenFor(storage, 'https://vell.example/novel', 1000), null);
  assert.equal(C.tokenFor(storage, 'https://other.example/api', 1000), 'tok_other');
});

test('problems are told in plain words', () => {
  assert.match(C.tripProblem('cancelled', 'unlock'), /Nothing was bought/);
  assert.match(C.tripProblem('cancelled', 'signin'), /didn't sign in/);
  assert.match(C.tripProblem('failed', 'unlock'), /Restore access/);
  for (const code of ['cancelled', 'failed', 'expired', 'network', 'unknown-trip', 'bad-answer']) {
    assert.doesNotMatch(C.tripProblem(code, 'unlock'), /\b(JSON|URL|token|PKCE|state|OAuth|spec)\b/);
  }
});

test('the build writes client info from APP_URL, or from what Vercel and Netlify say', () => {
  assert.deepEqual(appAddresses({}), []);
  assert.equal(clientFromEnv({}), null);
  assert.deepEqual(appAddresses({ APP_URL: 'https://someone.github.io/open-serial-reader' }), ['https://someone.github.io/open-serial-reader/']);
  assert.deepEqual(appAddresses({ APP_URL: 'https://reader.example/index.html, https://mirror.example/' }), ['https://reader.example/', 'https://mirror.example/']);
  assert.deepEqual(appAddresses({ VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'reader.vercel.app', VERCEL_URL: 'reader-abc.vercel.app' }), ['https://reader.vercel.app/']);
  assert.deepEqual(appAddresses({ VERCEL_ENV: 'preview', VERCEL_PROJECT_PRODUCTION_URL: 'reader.vercel.app', VERCEL_URL: 'reader-abc.vercel.app' }), ['https://reader-abc.vercel.app/']);
  assert.deepEqual(appAddresses({ NETLIFY: 'true', CONTEXT: 'production', URL: 'https://reader.netlify.app' }), ['https://reader.netlify.app/']);
  assert.deepEqual(appAddresses({ NETLIFY: 'true', CONTEXT: 'deploy-preview', URL: 'https://reader.netlify.app', DEPLOY_PRIME_URL: 'https://deploy-preview-4--reader.netlify.app' }), ['https://deploy-preview-4--reader.netlify.app/']);
  assert.deepEqual(appAddresses({ APP_URL: 'https://set.example/', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'x.vercel.app' }), ['https://set.example/'], 'APP_URL wins');
  assert.throws(() => appAddresses({ APP_URL: 'http://reader.example/' }), /https/);
  const info = clientFromEnv({ APP_URL: 'https://reader.example/ https://mirror.example/' });
  assert.equal(info.client_id, 'https://reader.example/openserial-client.json');
  assert.deepEqual(info.return_to, ['https://reader.example/', 'https://mirror.example/']);
});

test("the reference host accepts the client info this app publishes", { skip: !fs.existsSync(path.join(SPEC, 'host/lib/clients.mjs')) && 'needs the spec repo' }, async () => {
  const { checkClientInfo, acceptableReturnTo } = await import(pathToFileURL(path.join(SPEC, 'host/lib/clients.mjs')).href);
  const info = clientFromEnv({ APP_URL: 'https://someone.github.io/open-serial-reader/' });
  assert.equal(checkClientInfo(info, info.client_id), null);
  for (const r of info.return_to) assert.ok(acceptableReturnTo(r));
  const local = C.clientInfoFor('http://localhost:8080/');
  assert.equal(checkClientInfo(local, local.client_id), null);
});
