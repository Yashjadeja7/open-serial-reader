// A reader account (readers §6–8): app/js/account.js. Finding the provider and checking its files,
// signing in (PKCE, state, nonce, the issuer, the id_token with real ES256, RS256 and EdDSA keys),
// rotating refresh tokens, and Library sync (GET, merge, PUT If-Match, 412, unlock links only with
// permission), plus review requests going only to the provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import * as A from '../app/js/account.js';

const ISS = 'https://id.example';
const CLIENT = { clientId: 'https://reader.example/openserial-client.json', returnTo: 'https://reader.example/' };
const b64 = (bytes) => Buffer.from(bytes).toString('base64url');
const json64 = (o) => b64(Buffer.from(JSON.stringify(o)));

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), get size() { return m.size; } };
}

// A pretend network: address -> answer ({ status, body } or a function of the request).
function network(routes) {
  const calls = [];
  const fetchImpl = async (address, init = {}) => {
    calls.push({ address, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    const r = routes[address.split('?')[0]];
    const a = typeof r === 'function' ? r(init, address) : r;
    if (!a) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: a.status >= 200 && a.status < 300, status: a.status, headers: { get: (k) => (a.headers || {})[k.toLowerCase()] || null }, json: async () => a.body };
  };
  return { calls, fetchImpl };
}

const INFO = { spec: '1.0', kind: 'account-provider', name: 'Open Readers', issuer: ISS, library: `${ISS}/api/library`, reviews: `${ISS}/api/reviews`, stats: `${ISS}/api/stats` };
const OIDC = { issuer: ISS, authorization_endpoint: `${ISS}/authorize`, token_endpoint: `${ISS}/token`, jwks_uri: `${ISS}/jwks.json`, revocation_endpoint: `${ISS}/revoke`, code_challenge_methods_supported: ['S256'], authorization_response_iss_parameter_supported: true };
const discovery = (info = INFO, oidc = OIDC) => ({ 'https://id.example/.well-known/openserial.json': { status: 200, body: info }, 'https://id.example/.well-known/openid-configuration': { status: 200, body: oidc } });

test('the address the reader types', () => {
  assert.equal(A.providerAddress('id.example'), 'https://id.example');
  assert.equal(A.providerAddress(' https://id.example/some/page '), 'https://id.example');
  assert.equal(A.providerAddress('localhost:7200'), 'http://localhost:7200');
  assert.equal(A.providerAddress('http://id.example'), null, 'https only (http on this computer)');
  assert.equal(A.providerAddress(''), null);
});

test('discovery: both files, and every address on the issuer’s own site (6.2)', async () => {
  const { provider } = await A.discover('id.example', network(discovery()));
  assert.deepEqual(provider, { name: 'Open Readers', issuer: ISS, library: `${ISS}/api/library`, reviews: `${ISS}/api/reviews`, authorize: `${ISS}/authorize`, token: `${ISS}/token`, jwks: `${ISS}/jwks.json`, revoke: `${ISS}/revoke`, issParam: true, create: false });
  const makes = await A.discover('id.example', network(discovery(INFO, { ...OIDC, prompt_values_supported: ['login', 'create'] })));
  assert.equal(makes.provider.create, true, 'it can take someone straight to a new account');
  const bad = async (info, oidc) => (await A.discover('id.example', network(discovery(info, oidc)))).error;
  assert.equal(await bad({ ...INFO, library: 'https://evil.example/api/library' }), 'not-a-provider');
  assert.equal(await bad({ ...INFO, reviews: 'https://evil.example/r' }), 'not-a-provider');
  assert.equal(await bad({ ...INFO, kind: 'novel' }), 'not-a-provider');
  assert.equal(await bad({ ...INFO, spec: '2.0' }), 'not-a-provider');
  assert.equal(await bad(INFO, { ...OIDC, issuer: 'https://other.example' }), 'not-a-provider');
  assert.equal(await bad(INFO, { ...OIDC, token_endpoint: 'https://evil.example/token' }), 'not-a-provider', 'codes and tokens only to the provider');
  assert.equal(await bad(INFO, { ...OIDC, code_challenge_methods_supported: ['plain'] }), 'not-a-provider');
  assert.equal((await A.discover('nothing.example', network({}))).error, 'not-a-provider');
  assert.equal((await A.discover('', network({}))).error, 'not-an-address');
});

async function makeKey(alg) {
  const params = { ES256: { name: 'ECDSA', namedCurve: 'P-256' }, RS256: { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, EdDSA: { name: 'Ed25519' } }[alg];
  const pair = await webcrypto.subtle.generateKey(params, true, ['sign', 'verify']);
  const jwk = { ...(await webcrypto.subtle.exportKey('jwk', pair.publicKey)), kid: `key-${alg}`, alg, use: 'sig' };
  delete jwk.key_ops;
  delete jwk.ext;
  const sign = async (claims, header = {}) => {
    const h = json64({ alg, kid: jwk.kid, typ: 'JWT', ...header });
    const p = json64(claims);
    const how = alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : alg === 'RS256' ? { name: 'RSASSA-PKCS1-v1_5' } : { name: 'Ed25519' };
    const s = await webcrypto.subtle.sign(how, pair.privateKey, Buffer.from(`${h}.${p}`));
    return `${h}.${p}.${b64(new Uint8Array(s))}`;
  };
  return { jwk, sign };
}
const NOW = Date.parse('2026-12-20T10:00:00Z');
const claims = (extra = {}) => ({ iss: ISS, aud: CLIENT.clientId, sub: 'u-1', nonce: 'n-1', iat: NOW / 1000, exp: NOW / 1000 + 3600, name: 'Ana', ...extra });

test('id_tokens: signatures with the published key (ES256, RS256, EdDSA) and every claim', async () => {
  for (const alg of ['ES256', 'RS256', 'EdDSA']) {
    const k = await makeKey(alg);
    const jwks = { keys: [k.jwk] };
    const check = (token, opts = {}) => A.checkIdToken(token, { issuer: ISS, clientId: CLIENT.clientId, nonce: 'n-1', jwks, now: NOW, ...opts });
    const ok = await check(await k.sign(claims()));
    assert.equal(ok.signature, 'checked', alg);
    assert.equal(ok.claims.sub, 'u-1');
    // A changed payload fails the signature.
    const [h, , s] = (await k.sign(claims())).split('.');
    assert.equal((await check(`${h}.${json64(claims({ sub: 'u-evil' }))}.${s}`)).error, 'bad-signature', alg);
    assert.equal((await check(await k.sign(claims({ iss: 'https://evil.example' })))).error, 'wrong-provider');
    assert.equal((await check(await k.sign(claims({ aud: 'https://other-app.example/c.json' })))).error, 'wrong-provider');
    assert.equal((await check(await k.sign(claims({ aud: [CLIENT.clientId, 'x'], azp: 'x' })))).error, 'wrong-provider');
    assert.equal((await check(await k.sign(claims({ nonce: 'replayed' })))).error, 'wrong-provider');
    assert.equal((await check(await k.sign(claims({ exp: NOW / 1000 - 600 })))).error, 'expired');
    // The algorithm comes from the key, never from the token: a token claiming another one is refused.
    assert.equal((await check(await k.sign(claims(), { alg: alg === 'RS256' ? 'ES256' : 'RS256' }))).error, 'bad-signature');
    assert.equal((await check(await k.sign(claims(), { kid: 'unknown' }))).error, 'bad-signature');
  }
  // Without a key set, the claims are still checked (6.1.1: the token came straight from the provider).
  const k = await makeKey('ES256');
  const unchecked = await A.checkIdToken(await k.sign(claims()), { issuer: ISS, clientId: CLIENT.clientId, nonce: 'n-1', jwks: null, now: NOW });
  assert.equal(unchecked.signature, 'unchecked');
  assert.equal((await A.checkIdToken('not.a.token', { issuer: ISS, clientId: CLIENT.clientId, nonce: 'n-1', now: NOW })).error, 'bad-answer');
});

test('signing in: PKCE, state and nonce kept in the tab, the issuer checked, the granted scope read', async () => {
  const storage = memoryStorage();
  const { provider } = await A.discover('id.example', network(discovery()));
  const { url, state } = await A.beginSignIn(provider, CLIENT, { wantPrivate: false, back: '#/settings', storage, now: NOW });
  const q = new URL(url).searchParams;
  assert.equal(q.get('response_type'), 'code');
  assert.equal(q.get('client_id'), CLIENT.clientId);
  assert.equal(q.get('redirect_uri'), CLIENT.returnTo);
  assert.equal(q.get('scope'), 'openid profile openserial:library openserial:reviews', 'unlock links only if the reader asks');
  assert.equal(q.get('code_challenge_method'), 'S256');
  assert.equal(q.get('state'), state);
  const pending = A.pendingSignIn(storage, state, NOW);
  assert.equal(q.get('nonce'), pending.nonce);
  assert.match((await A.beginSignIn(provider, CLIENT, { wantPrivate: true, storage })).url, /openserial%3Alibrary-private/);

  const k = await makeKey('ES256');
  const idToken = await k.sign(claims({ nonce: pending.nonce }));
  const net = network({
    ...discovery(),
    'https://id.example/jwks.json': { status: 200, body: { keys: [k.jwk] } },
    'https://id.example/token': { status: 200, body: { access_token: 'at-1', refresh_token: 'rt-1', id_token: idToken, expires_in: 3600, token_type: 'Bearer', scope: 'openid profile openserial:library' } },
  });
  const noted = A.noteSignIn(storage, { state, code: 'code-1', error: '', iss: ISS }, NOW);
  const { session } = await A.finishSignIn(noted, { ...net, now: NOW });
  const sent = Object.fromEntries(new URLSearchParams(net.calls.find((c) => c.address === `${ISS}/token`).body));
  assert.deepEqual(sent, { grant_type: 'authorization_code', code: 'code-1', redirect_uri: CLIENT.returnTo, client_id: CLIENT.clientId, code_verifier: pending.verifier });
  assert.equal(session.accessToken, 'at-1');
  assert.equal(session.refreshToken, 'rt-1');
  assert.equal(session.user.name, 'Ana');
  assert.equal(session.signature, 'checked');
  assert.equal(A.hasScope(session, 'openserial:reviews'), false, 'the reader said no to reviews here');
  assert.equal(A.hasScope(session, 'openserial:library'), true);

  // RFC 9207: an answer from another provider, or none named when this one always names itself.
  assert.equal((await A.finishSignIn({ ...noted, iss: 'https://evil.example' }, net)).error, 'wrong-provider');
  assert.equal((await A.finishSignIn({ ...noted, iss: null }, net)).error, 'wrong-provider');
  assert.equal((await A.finishSignIn({ ...noted, error: 'access_denied' }, net)).error, 'denied');
  assert.equal(A.noteSignIn(storage, { state: 'forged', code: 'x' }), null);
  assert.equal(A.pendingSignIn(storage, state, NOW + A.PENDING_MAX_MS + 1), null);
});

test('refresh tokens rotate; a refused refresh means signed out; signing out revokes', async () => {
  const session = { provider: { token: `${ISS}/token`, revoke: `${ISS}/revoke`, issuer: ISS }, clientId: CLIENT.clientId, accessToken: 'at-1', refreshToken: 'rt-1', accessExpires: NOW, scope: 'openid openserial:library' };
  const net = network({ 'https://id.example/token': { status: 200, body: { access_token: 'at-2', refresh_token: 'rt-2', expires_in: 3600, scope: 'openid openserial:library openserial:library-private' } }, 'https://id.example/revoke': { status: 200, body: {} } });
  const { session: next } = await A.refreshTokens(session, { ...net, now: NOW });
  assert.equal(next.refreshToken, 'rt-2');
  assert.equal(next.accessToken, 'at-2');
  assert.equal(next.fresh, true, 'new permissions: fetch the Library again without the old tag (7.4)');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(net.calls[0].body)), { grant_type: 'refresh_token', refresh_token: 'rt-1', client_id: CLIENT.clientId });
  assert.equal(A.needsRefresh(next, NOW), false);
  assert.equal(A.needsRefresh(next, NOW + 3600 * 1000), true);
  const refused = network({ 'https://id.example/token': { status: 400, body: { error: 'invalid_grant' } } });
  assert.deepEqual(await A.refreshTokens(session, refused), { error: 'signed-out' });
  assert.deepEqual(await A.refreshTokens(session, network({ 'https://id.example/token': { status: 503, body: {} } })), { error: 'network' });
  await A.signOut(next, net);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(net.calls.at(-1).body)), { token: 'rt-2', client_id: CLIENT.clientId });
});

// A pretend provider Library: one stored copy with an ETag, private links kept unless the app may see them.
function libraryServer({ privateOk }) {
  let stored = null;
  let n = 0;
  const etag = () => (stored ? `"v${n}"` : '"empty"');
  const view = (lib) => (privateOk ? lib : A.withoutPrivate(lib));
  const calls = [];
  const call = async (method, headers, body) => {
    calls.push({ method, headers, body });
    if (method === 'GET') {
      if (headers['If-None-Match'] && headers['If-None-Match'] === etag()) return { status: 304, etag: etag() };
      return { status: 200, etag: etag(), data: structuredClone(view(stored || { spec: '1.0', kind: 'library', exported: 'x', follows: [] })) };
    }
    if (headers['If-Match'] !== etag()) return { status: 412 };
    // 7.3.1: an app without permission can't change or remove stored links.
    const keep = new Map((stored ? stored.follows : []).filter((f) => f.private).map((f) => [f.novel, f]));
    const next = privateOk ? structuredClone(body) : { ...structuredClone(body), follows: body.follows.map((f) => (keep.has(f.novel) ? { ...f, private: keep.get(f.novel).private, private_updated: keep.get(f.novel).private_updated } : f)) };
    stored = next;
    n++;
    return { status: 204, etag: etag() };
  };
  return { call, calls, get stored() { return stored; }, otherDevice: (change) => { stored = change(structuredClone(stored)); n++; } };
}

const lib = (follows) => ({ spec: '1.0', kind: 'library', follows, authors: [] });
const T = (m) => `2026-12-20T10:${String(m).padStart(2, '0')}:00Z`;

test('sync: the first upload, nothing to send when nothing changed, and 304 costs nothing', async () => {
  const server = libraryServer({ privateOk: true });
  const local = lib([{ novel: 'https://a.example/novel.json', followed: T(1), updated: T(1) }]);
  const first = await A.syncLibrary(local, { fresh: true }, server.call, { privateOk: true, now: T(2) });
  assert.equal(first.uploaded, true);
  assert.equal(server.calls[1].headers['If-Match'], '"empty"');
  assert.equal(server.stored.follows.length, 1);
  server.calls.length = 0;
  const again = await A.syncLibrary(first.library, { etag: first.etag, print: first.print }, server.call, { privateOk: true, now: T(3) });
  assert.equal(again.uploaded, false);
  assert.deepEqual(server.calls.map((c) => c.method), ['GET']);
  assert.equal(server.calls[0].headers['If-None-Match'], first.etag);
});

test('sync: another device saved in between, so 412, merge, and both end up the same', async () => {
  const server = libraryServer({ privateOk: true });
  const start = await A.syncLibrary(lib([{ novel: 'https://a.example/novel.json', followed: T(1), updated: T(1) }]), { fresh: true }, server.call, { privateOk: true, now: T(1) });
  // This device reads on; meanwhile another device follows a second novel.
  const mine = { ...start.library, follows: [{ ...start.library.follows[0], progress: { entry: 'c3', position: 0.5, updated: T(5) }, updated: T(5) }] };
  let raced = false;
  const racing = async (method, headers, body) => {
    if (method === 'PUT' && !raced) {
      raced = true;
      server.otherDevice((s) => ({ ...s, follows: [...s.follows, { novel: 'https://b.example/novel.json', followed: T(4), updated: T(4) }] }));
    }
    return server.call(method, headers, body);
  };
  const done = await A.syncLibrary(mine, { etag: start.etag, print: start.print }, racing, { privateOk: true, now: T(6) });
  assert.equal(done.uploaded, true);
  assert.equal(done.changedHere, true, 'the other device’s novel arrived here');
  assert.deepEqual(server.stored.follows.map((f) => f.novel).sort(), ['https://a.example/novel.json', 'https://b.example/novel.json']);
  assert.equal(server.stored.follows.find((f) => f.novel.startsWith('https://a.')).progress.entry, 'c3');
  assert.ok(server.calls.some((c) => c.method === 'PUT') && server.calls.filter((c) => c.method === 'GET').length >= 2);
});

test('sync without permission for unlock links: they never leave the device, and are never wiped', async () => {
  const server = libraryServer({ privateOk: false });
  server.otherDevice(() => lib([{ novel: 'https://a.example/novel.json', followed: T(1), updated: T(1), private: 'https://a.example/r/SECRET-FROM-PHONE/novel.json', private_updated: T(1) }]));
  const local = lib([{ novel: 'https://a.example/novel.json', followed: T(1), updated: T(2), private: 'https://a.example/r/LAPTOP-LINK/novel.json', private_updated: T(2), progress: { entry: 'c1', position: 1, updated: T(2) } }]);
  const done = await A.syncLibrary(local, { fresh: true }, server.call, { privateOk: false, now: T(3) });
  const put = server.calls.find((c) => c.method === 'PUT');
  assert.ok(put, 'reading progress still syncs');
  assert.ok(!JSON.stringify(put.body).includes('LAPTOP-LINK'), 'the link on this device was not sent');
  assert.equal(server.stored.follows[0].private, 'https://a.example/r/SECRET-FROM-PHONE/novel.json', 'the stored link is untouched');
  assert.equal(done.library.follows[0].private, 'https://a.example/r/LAPTOP-LINK/novel.json', 'and this device keeps its own');
});

test('sync never sends a copy that would drop an unlock link the account holds (readers 7.3.2)', async () => {
  const link = 'https://a.example/r/PAID/novel.json';
  const held = lib([{ novel: 'https://a.example/novel.json', followed: T(1), updated: T(1), private: link, private_updated: T(1) }]);
  // Something new here, and the account says nothing changed: the whole copy is still fetched and merged first.
  const server = libraryServer({ privateOk: true });
  server.otherDevice(() => held);
  const first = await A.syncLibrary(lib([]), { fresh: true }, server.call, { privateOk: true, now: T(2) });
  const mine = { ...first.library, follows: [...first.library.follows, { novel: 'https://b.example/novel.json', followed: T(3), updated: T(3) }] };
  server.calls.length = 0;
  const done = await A.syncLibrary(mine, { etag: first.etag, print: first.print }, server.call, { privateOk: true, now: T(4) });
  assert.equal(done.uploaded, true);
  assert.deepEqual(server.calls.map((c) => [c.method, c.headers['If-None-Match']]), [['GET', undefined], ['PUT', undefined]]);
  assert.equal(server.stored.follows.find((f) => f.novel === 'https://a.example/novel.json').private, link);

  assert.ok(A.keepsEveryLink(held, held));
  assert.ok(!A.keepsEveryLink(held, lib([])));
  assert.ok(!A.keepsEveryLink(held, A.withoutPrivate(held)));
  assert.ok(A.keepsEveryLink(held, lib([{ novel: 'https://new.example/novel.json', previous: ['https://a.example/novel.json'], updated: T(3), private: 'https://new.example/r/PAID/novel.json' }])));
  // A follow this app can't read travels on as it is.
  const strange = { private: 'https://x.example/r/K/novel.json', updated: T(1) };
  assert.ok(!A.keepsEveryLink(lib([strange]), lib([])));
  const other = libraryServer({ privateOk: true });
  other.otherDevice(() => lib([strange]));
  await A.syncLibrary(lib([{ novel: 'https://b.example/novel.json', followed: T(3), updated: T(3) }]), { fresh: true }, other.call, { privateOk: true, now: T(4) });
  assert.ok(other.stored.follows.some((f) => f.private === strange.private));
});

test('the fingerprint ignores who wrote the copy and when, and nothing else', () => {
  const a = { ...lib([{ novel: 'https://a.example/n.json', updated: T(1) }]), exported: T(1), app: { name: 'One' } };
  const b = { ...lib([{ updated: T(1), novel: 'https://a.example/n.json' }]), exported: T(9), app: { name: 'Two' } };
  assert.equal(A.fingerprint(a), A.fingerprint(b));
  assert.notEqual(A.fingerprint(a), A.fingerprint(lib([{ novel: 'https://a.example/n.json', updated: T(2) }])));
  assert.notEqual(A.fingerprint(a), A.fingerprint({ ...a, shelves: [{ id: 's1', name: 'Later', updated: T(1) }] }));
});

test('sync problems are reported, not retried forever', async () => {
  assert.deepEqual(await A.syncLibrary(lib([]), { fresh: true }, async () => ({ error: 'network' })), { error: 'network' });
  assert.deepEqual(await A.syncLibrary(lib([]), { fresh: true }, async () => ({ status: 200, data: { kind: 'novel' } })), { error: 'bad-answer' });
  assert.deepEqual(await A.syncLibrary(lib([{ novel: 'https://a.example/n.json', updated: T(1) }]), { fresh: true }, async (m) => (m === 'GET' ? { status: 200, etag: '"1"', data: lib([]) } : { status: 412 })), { error: 'busy' });
  assert.deepEqual(await A.syncLibrary(lib([{ novel: 'https://a.example/n.json', updated: T(1) }]), { fresh: true }, async (m) => (m === 'GET' ? { status: 200, etag: '"1"', data: lib([]) } : { status: 413 })), { error: 'too-large' });
});

test('reviews: requests only to the provider, with the fields it expects', async () => {
  const session = { provider: { issuer: ISS }, accessToken: 'at-1' };
  const net = network({ 'https://id.example/api/reviews': (init) => (init.method === 'POST' ? { status: 409, body: { error: 'already_reviewed', existing: `${ISS}/api/reviews/r-1` } } : { status: 200, body: {} }) });
  assert.deepEqual(await A.reviewRequest(session, 'https://evil.example/api/reviews', { method: 'POST', body: {}, ...net }), { error: 'refused' });
  assert.equal(net.calls.length, 0, 'the token never left for another site');
  const got = await A.reviewRequest(session, `${ISS}/api/reviews`, { method: 'POST', body: { rating: 5 }, ...net });
  assert.deepEqual(got, { error: 'already', existing: `${ISS}/api/reviews/r-1` });
  assert.equal(net.calls[0].headers.Authorization, 'Bearer at-1');
  assert.deepEqual(A.reviewBody({ novel: 'https://a.example/novel.json', novelId: 'urn:uuid:1', entry: '', rating: 4, title: '  Great  ', text: ' Loved it ', spoiler: false, readUpTo: 'c7' }), { novel: 'https://a.example/novel.json', novel_id: 'urn:uuid:1', rating: 4, title: 'Great', text: 'Loved it', read_up_to: 'c7' });
});

test('problems in plain words', () => {
  for (const code of ['not-an-address', 'not-a-provider', 'denied', 'wrong-provider', 'bad-signature', 'expired', 'network', 'signed-out', 'too-large', 'would-lose', 'not-allowed', 'no-client', 'busy', 'other']) {
    assert.doesNotMatch(A.accountProblem(code), /\b(JSON|token|OIDC|OpenID|scope|ETag|412|URL|issuer|nonce)\b/i, code);
  }
});

test('sync: other apps\u2019 extensions travel on (readers 8.10); this app\u2019s reading stats never reach the account', async () => {
  const STATS = 'https://github.com/Yashjadeja7/open-serial-reader/blob/main/docs/reading-stats.md';
  const OTHER = 'https://other-app.example/ext/v1';
  const server = libraryServer({ privateOk: true });
  server.otherDevice(() => ({ ...lib([{ novel: 'https://a.example/novel.json', followed: T(1), updated: T(1) }]), exported: T(1), extensions: { [OTHER]: { theme: 'sepia' }, [STATS]: { leaked: true } } }));
  const local = { ...lib([{ novel: 'https://b.example/novel.json', followed: T(2), updated: T(2) }]), extensions: { [STATS]: { days: 3 } } };
  const done = await A.syncLibrary(local, { fresh: true }, server.call, { privateOk: true, now: T(3) });
  assert.equal(done.uploaded, true);
  assert.deepEqual(server.stored.extensions, { [OTHER]: { theme: 'sepia' } }, 'the other app\u2019s extension is kept; stats are not uploaded');
  assert.deepEqual(done.library.extensions, { [OTHER]: { theme: 'sepia' } }, 'and stats are not kept in the Library itself');
});
