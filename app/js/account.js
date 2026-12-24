// A reader account at a provider the reader chooses (readers §6–8): sign in with OpenID Connect,
// keep the Library the same on every device, and write reviews (community §3). Plain functions with
// the network, storage and crypto passed in, so tests run them in Node. views-account.js has the screens.
//
//   discover()       the provider's two small files, checked (6.2)
//   beginSignIn()    PKCE, state and nonce kept in this tab; the provider's sign-in page address
//   finishSignIn()   back with ?code&state&iss: the issuer checked (RFC 9207), the code swapped, the
//                    id_token checked (signature with the published key where the browser can, and
//                    iss, aud, exp and nonce always: 6.1.1)
//   refreshTokens()  a new refresh token every time (6.7): the caller saves it before using the rest
//   syncLibrary()    GET, merge (§8), PUT with If-Match, again on 412 (§7)
//
// The provider's tokens go to the provider only (6.4): every request here is checked against its site.

import { exportLibrary, othersExtensions, mergeCopies, matches } from './library.js';
import { randomText, challengeFor } from './connect.js';

export const SCOPE = 'openid profile openserial:library openserial:reviews';
export const PRIVATE_SCOPE = 'openserial:library-private';
const PENDING_KEY = 'osr.signin.';
export const PENDING_MAX_MS = 30 * 60 * 1000;

const isLocal = (h) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost');
function webAddress(value, base) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const u = new URL(value, base);
    if (u.username || u.password || u.hash) return null;
    if (u.protocol === 'https:' || (u.protocol === 'http:' && isLocal(u.hostname))) return u;
  } catch {
    /* not an address */
  }
  return null;
}
const originOf = (a) => {
  const u = webAddress(a);
  return u ? u.origin : null;
};
const str = (v, max = 200) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

// What the reader typed ("accounts.example.org", "https://accounts.example.org/") -> its origin.
export function providerAddress(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = (/^(localhost|127\.0\.0\.1)([:/]|$)/i.test(s) ? 'http://' : 'https://') + s;
  const u = webAddress(s);
  return u ? u.origin : null;
}

// ---------- 1. discover ----------

async function getJson(address, { fetchImpl, toNetwork }) {
  try {
    const res = await fetchImpl(toNetwork(address), { credentials: 'omit', cache: 'no-cache', redirect: 'error' });
    if (!res.ok) return null;
    const data = await res.json();
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

// Returns { provider } or { error: 'not-an-address' | 'not-a-provider' }.
export async function discover(input, { fetchImpl = fetch, toNetwork = (a) => a } = {}) {
  const origin = providerAddress(input);
  if (!origin) return { error: 'not-an-address' };
  const info = await getJson(`${origin}/.well-known/openserial.json`, { fetchImpl, toNetwork });
  if (!info || info.kind !== 'account-provider' || typeof info.spec !== 'string' || !info.spec.startsWith('1.')) return { error: 'not-a-provider' };
  const issuer = webAddress(info.issuer);
  if (!issuer) return { error: 'not-a-provider' };
  // Every address must be on the issuer's own site (6.2).
  const own = (a) => {
    const u = webAddress(a, info.issuer);
    return u && u.origin === issuer.origin ? u.href : null;
  };
  const library = own(info.library);
  const reviews = info.reviews ? own(info.reviews) : null;
  if (!library || (info.reviews && !reviews)) return { error: 'not-a-provider' };
  const oidc = await getJson(`${info.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`, { fetchImpl, toNetwork });
  if (!oidc || oidc.issuer !== info.issuer) return { error: 'not-a-provider' };
  const authorize = own(oidc.authorization_endpoint);
  const token = own(oidc.token_endpoint);
  const jwks = oidc.jwks_uri ? own(oidc.jwks_uri) : null;
  const revoke = oidc.revocation_endpoint ? own(oidc.revocation_endpoint) : null;
  if (!authorize || !token) return { error: 'not-a-provider' };
  if (Array.isArray(oidc.code_challenge_methods_supported) && !oidc.code_challenge_methods_supported.includes('S256')) return { error: 'not-a-provider' };
  return {
    provider: {
      name: str(info.name, 100) || issuer.hostname,
      issuer: info.issuer,
      library,
      reviews,
      authorize,
      token,
      jwks,
      revoke,
      issParam: oidc.authorization_response_iss_parameter_supported === true,
      // Can we ask for the "make an account" page straight away? (prompt=create; a service that lists
      // what it knows and leaves it out gets the plain sign-in page, which has its own way there.)
      create: Array.isArray(oidc.prompt_values_supported) ? oidc.prompt_values_supported.includes('create') : false,
    },
  };
}

// ---------- 2. leave for the provider's sign-in page ----------

// client: { clientId, returnTo } (connect.js checkClientInfo). Returns { url, state }.
// create: the reader has no account yet, so the service should show "make an account" first.
export async function beginSignIn(provider, client, { create = false, wantPrivate = false, back = '', storage, crypto = globalThis.crypto, now = Date.now() } = {}) {
  const state = randomText(crypto, 24);
  const verifier = randomText(crypto, 32);
  const nonce = randomText(crypto, 24);
  const scope = wantPrivate ? `${SCOPE} ${PRIVATE_SCOPE}` : SCOPE;
  const url = new URL(provider.authorize);
  for (const [k, v] of Object.entries({ response_type: 'code', client_id: client.clientId, redirect_uri: client.returnTo, scope, state, nonce, code_challenge: await challengeFor(verifier, crypto), code_challenge_method: 'S256', ...(create && provider.create ? { prompt: 'create' } : {}) })) url.searchParams.set(k, v);
  if (storage) storage.setItem(PENDING_KEY + state, JSON.stringify({ provider, clientId: client.clientId, returnTo: client.returnTo, verifier, nonce, scope, back, create, at: now }));
  return { url: url.href, state };
}

export function pendingSignIn(storage, state, now = Date.now()) {
  if (!storage || typeof state !== 'string' || !state) return null;
  let p = null;
  try {
    p = JSON.parse(storage.getItem(PENDING_KEY + state));
  } catch {
    /* none */
  }
  if (!p || typeof p.verifier !== 'string' || !p.provider || !(now - p.at < PENDING_MAX_MS)) return null;
  return { ...p, state };
}

// Remember how the trip ended (ret from connect.js readReturn), for the "signed-in" screen.
export function noteSignIn(storage, ret, now = Date.now()) {
  const p = ret && pendingSignIn(storage, ret.state, now);
  if (!p) return null;
  const { state, ...keep } = p;
  const noted = { ...keep, code: ret.code || '', error: ret.error || '', iss: ret.iss ?? null };
  storage.setItem(PENDING_KEY + state, JSON.stringify(noted));
  return { ...noted, state };
}

export const dropSignIn = (storage, state) => storage && state && storage.removeItem(PENDING_KEY + state);

// ---------- 3. back: swap the code and check who signed in ----------

async function postForm(address, fields, { fetchImpl, toNetwork }) {
  try {
    const res = await fetchImpl(toNetwork(address), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(fields).toString(),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    });
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* no body */
    }
    return { status: res.status, ok: res.ok, data };
  } catch {
    return { status: 0, ok: false, data: null };
  }
}

const tokenProblem = (got) => (got.status === 0 || got.status === 429 || got.status >= 500 ? 'network' : got.data && got.data.error === 'invalid_grant' ? 'expired' : 'refused');

// pending: from noteSignIn(). Returns { session } or { error }.
export async function finishSignIn(pending, { fetchImpl = fetch, toNetwork = (a) => a, crypto = globalThis.crypto, now = Date.now() } = {}) {
  const p = pending.provider;
  if (pending.error) return { error: pending.error === 'access_denied' ? 'denied' : 'refused' };
  // RFC 9207: the answer must come from the provider this trip went to.
  if (pending.iss !== null && pending.iss !== undefined ? pending.iss !== p.issuer : p.issParam) return { error: 'wrong-provider' };
  const got = await postForm(p.token, { grant_type: 'authorization_code', code: pending.code, redirect_uri: pending.returnTo, client_id: pending.clientId, code_verifier: pending.verifier }, { fetchImpl, toNetwork });
  if (!got.ok) return { error: tokenProblem(got) };
  const t = got.data || {};
  if (typeof t.access_token !== 'string' || typeof t.id_token !== 'string') return { error: 'bad-answer' };
  let jwks = null;
  if (p.jwks) jwks = await getJson(p.jwks, { fetchImpl, toNetwork });
  const checked = await checkIdToken(t.id_token, { issuer: p.issuer, clientId: pending.clientId, nonce: pending.nonce, jwks, crypto, now });
  if (checked.error) return { error: checked.error };
  const c = checked.claims;
  return {
    session: {
      provider: p,
      clientId: pending.clientId,
      accessToken: t.access_token,
      accessExpires: now + (Number(t.expires_in) > 0 ? Number(t.expires_in) : 3600) * 1000,
      refreshToken: typeof t.refresh_token === 'string' ? t.refresh_token : null,
      // The reader may have said no to some things: read what was granted (6.3.1).
      scope: typeof t.scope === 'string' ? t.scope : pending.scope,
      user: { sub: String(c.sub || ''), name: str(c.name, 100), picture: webAddress(c.picture) ? c.picture : null },
      signature: checked.signature,
      etag: null,
      print: null,
      fresh: true, // fetch once without If-None-Match: the view may have changed (7.4)
      synced: null,
    },
  };
}

export const hasScope = (session, scope) => Boolean(session && typeof session.scope === 'string' && session.scope.split(/\s+/).includes(scope));

const fromB64 = (s) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(b, (ch) => ch.charCodeAt(0));
};
const KEY_ALGS = {
  ES256: { importAs: { name: 'ECDSA', namedCurve: 'P-256' }, verifyAs: { name: 'ECDSA', hash: 'SHA-256' } },
  RS256: { importAs: { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, verifyAs: { name: 'RSASSA-PKCS1-v1_5' } },
  EdDSA: { importAs: { name: 'Ed25519' }, verifyAs: { name: 'Ed25519' } },
};
const algOfKey = (k) => k.alg || (k.kty === 'EC' && k.crv === 'P-256' ? 'ES256' : k.kty === 'OKP' && k.crv === 'Ed25519' ? 'EdDSA' : k.kty === 'RSA' ? 'RS256' : null);

// Checks an id_token (6.1.1). The algorithm comes from the published key, never from the token alone.
// Where the browser can't check a signature (an algorithm it lacks, or no key set), the token is still
// trusted as it came straight from the provider over a secure connection, and the claims are checked.
// Returns { claims, signature: 'checked' | 'unchecked' } or { error }.
export async function checkIdToken(idToken, { issuer, clientId, nonce, jwks, crypto = globalThis.crypto, now = Date.now() }) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) return { error: 'bad-answer' };
  let header;
  let claims;
  try {
    header = JSON.parse(new TextDecoder().decode(fromB64(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(fromB64(parts[1])));
  } catch {
    return { error: 'bad-answer' };
  }
  let signature = 'unchecked';
  if (jwks && Array.isArray(jwks.keys)) {
    const key = jwks.keys.find((k) => k && k.kid === header.kid);
    if (!key) return { error: 'bad-signature' };
    const alg = algOfKey(key);
    if (!alg || header.alg !== alg) return { error: 'bad-signature' };
    const how = KEY_ALGS[alg];
    if (how) {
      let publicKey = null;
      try {
        const { kty, crv, x, y, n, e } = key;
        publicKey = await crypto.subtle.importKey('jwk', Object.fromEntries(Object.entries({ kty, crv, x, y, n, e }).filter(([, v]) => v !== undefined)), how.importAs, false, ['verify']);
      } catch {
        publicKey = null; // this browser can't use that kind of key
      }
      if (publicKey) {
        const ok = await crypto.subtle.verify(how.verifyAs, publicKey, fromB64(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`)).catch(() => false);
        if (!ok) return { error: 'bad-signature' };
        signature = 'checked';
      }
    }
  }
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== issuer || !aud.includes(clientId) || (aud.length > 1 && claims.azp !== clientId)) return { error: 'wrong-provider' };
  if (typeof claims.exp !== 'number' || claims.exp * 1000 < now - 60000) return { error: 'expired' };
  if (claims.nonce !== nonce) return { error: 'wrong-provider' };
  if (typeof claims.sub !== 'string' || !claims.sub) return { error: 'bad-answer' };
  return { claims, signature };
}

// ---------- tokens ----------

// Returns the session with new tokens (save it before using them: 6.7), or { error: 'signed-out' | 'network' }.
export async function refreshTokens(session, { scope, fetchImpl = fetch, toNetwork = (a) => a, now = Date.now() } = {}) {
  if (!session.refreshToken) return { error: 'signed-out' };
  const fields = { grant_type: 'refresh_token', refresh_token: session.refreshToken, client_id: session.clientId };
  if (scope) fields.scope = scope;
  const got = await postForm(session.provider.token, fields, { fetchImpl, toNetwork });
  if (!got.ok) return { error: tokenProblem(got) === 'network' ? 'network' : 'signed-out' };
  const t = got.data || {};
  if (typeof t.access_token !== 'string') return { error: 'signed-out' };
  const scopeNow = typeof t.scope === 'string' ? t.scope : scope || session.scope;
  return {
    session: {
      ...session,
      accessToken: t.access_token,
      accessExpires: now + (Number(t.expires_in) > 0 ? Number(t.expires_in) : 3600) * 1000,
      refreshToken: typeof t.refresh_token === 'string' ? t.refresh_token : session.refreshToken,
      scope: scopeNow,
      fresh: session.fresh || scopeNow !== session.scope,
    },
  };
}

export const needsRefresh = (session, now = Date.now()) => !session.accessToken || session.accessExpires - now < 60000;

// Signing out ends this app's sign-in at the provider (and forgets everything here either way).
export async function signOut(session, { fetchImpl = fetch, toNetwork = (a) => a } = {}) {
  if (!session || !session.provider.revoke || !session.refreshToken) return { ok: true };
  const got = await postForm(session.provider.revoke, { token: session.refreshToken, client_id: session.clientId }, { fetchImpl, toNetwork });
  return { ok: got.ok };
}

// ---------- 4. the Library ----------

const listOf = (x) => (Array.isArray(x) ? x : []);
function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}
// A short stand-in for a whole Library, to tell whether there is anything to upload without keeping a
// second copy. It ignores which app wrote the copy, and when (two FNV-1a hashes and the length).
export function fingerprint(lib) {
  const catalogs = listOf(lib && lib.catalogs);
  const text = canonical({ f: listOf(lib && lib.follows), au: listOf(lib && lib.authors), an: listOf(lib && lib.annotations), s: listOf(lib && lib.shelves), c: catalogs.length ? catalogs : undefined });
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `${a.toString(36)}.${b.toString(36)}.${text.length.toString(36)}`;
}

export function withoutPrivate(lib) {
  return {
    ...lib,
    follows: listOf(lib.follows).map((f) => {
      const { private: _p, private_updated: _u, ...rest } = f;
      return rest;
    }),
  };
}

// What this app uploads: the export format, without unlock links unless the reader agreed (7.3).
export function uploadCopy(lib, { privateOk, now }) {
  const copy = exportLibrary(lib, { now });
  return privateOk ? copy : withoutPrivate(copy);
}

const looksLikeLibrary = (d) => Boolean(d && typeof d === 'object' && d.kind === 'library' && typeof d.spec === 'string' && d.spec.startsWith('1.') && Array.isArray(d.follows));

// A follow this app can't read (no address it knows): not for this device, but not ours to delete either.
const readable = (f) => Boolean(f && typeof f === 'object' && typeof f.novel === 'string');

// Is every unlock link the account holds still in what we're about to send? An app that may see them is
// believed: one it leaves out is deleted, and with it something the reader paid for (7.3.2).
export function keepsEveryLink(stored, upload) {
  const mine = listOf(upload.follows).filter(readable);
  return listOf(stored && stored.follows).every((f) => !f || !f.private || (readable(f) ? mine.some((m) => m.private && [f.novel, ...listOf(f.previous)].some((a) => matches(m, a))) : listOf(upload.follows).includes(f)));
}

// local: this device's Library. mark: { etag, print, fresh } from the last sync. call(method, headers,
// body) sends one request to the provider's library address and answers { status, etag, data } or
// { error }. Returns { library, etag, print, uploaded, changedHere } or { error }.
export async function syncLibrary(local, mark, call, { privateOk = false, now = new Date().toISOString() } = {}) {
  let base = mark.fresh ? null : mark.etag || null;
  let print = mark.fresh ? null : mark.print || null;
  let lib = local;
  // Something to upload? Then get the account's whole copy straight away: it's merged first, always (7.3.2).
  if (print && fingerprint(uploadCopy(local, { privateOk, now })) !== print) print = null;
  let changedHere = false;
  let stored = null; // the account's copy, once fetched
  for (let attempt = 0; attempt < 5; attempt++) {
    const got = await call('GET', base && print ? { 'If-None-Match': base } : {});
    if (got.error) return { error: got.error };
    if (got.status === 200) {
      if (!looksLikeLibrary(got.data)) return { error: 'bad-answer' };
      stored = got.data;
      const { exported, app, extensions, ...merged } = mergeCopies(lib, { ...got.data, follows: got.data.follows.filter(readable), catalogs: listOf(got.data.catalogs).filter((c) => c && typeof c.url === 'string') }, { now });
      const kept = othersExtensions(extensions); // other apps' extensions travel on; never this app's stats
      const next = { ...merged, ...(kept ? { extensions: kept } : {}), follows: merged.follows, authors: merged.authors || [] };
      if (fingerprint(next) !== fingerprint(lib)) changedHere = true;
      lib = next;
      base = got.etag || null;
      print = fingerprint(privateOk ? got.data : withoutPrivate(got.data));
    } else if (got.status !== 304) {
      return { error: got.status === 403 ? 'not-allowed' : 'refused' };
    }
    const upload = uploadCopy(lib, { privateOk, now });
    if (stored) upload.follows = [...upload.follows, ...stored.follows.filter((f) => !readable(f))];
    const printNow = fingerprint(upload);
    if (printNow === print) return { library: lib, etag: base, print, uploaded: false, changedHere };
    if (!stored) {
      // "Nothing new there" isn't enough to replace it: get the whole copy and merge first (7.3.2).
      base = null;
      print = null;
      continue;
    }
    if (privateOk && !keepsEveryLink(stored, upload)) return { error: 'would-lose' };
    const put = await call('PUT', { 'If-Match': base || '"empty"', 'Content-Type': 'application/json' }, upload);
    if (put.error) return { error: put.error };
    if (put.status === 204 || put.status === 200) return { library: lib, etag: put.etag || null, print: printNow, uploaded: true, changedHere };
    if (put.status !== 412) return { error: put.status === 413 ? 'too-large' : put.status === 403 ? 'not-allowed' : 'refused' };
    base = null; // another device saved in between: fetch theirs and merge again
    print = null;
  }
  return { error: 'busy' };
}

// ---------- reviews (community §3) at the provider ----------

// One request to the provider's reviews address (or a review's own address there), with the token.
export async function reviewRequest(session, address, { method = 'GET', body, fetchImpl = fetch, toNetwork = (a) => a } = {}) {
  if (!session || originOf(address) !== originOf(session.provider.issuer)) return { error: 'refused' };
  const headers = { Accept: 'application/json', Authorization: `Bearer ${session.accessToken}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetchImpl(toNetwork(address), { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'omit', cache: 'no-store', redirect: 'error' });
  } catch {
    return { error: 'network' };
  }
  let data = null;
  try {
    data = res.status === 204 ? null : await res.json();
  } catch {
    /* none */
  }
  if (res.ok) return { ok: true, status: res.status, data };
  if (res.status === 401) return { error: 'signin' };
  if (res.status === 409 && data && typeof data.existing === 'string') return { error: 'already', existing: data.existing };
  if (res.status === 403 && data && data.error === 'account_too_new') return { error: 'too-new' };
  if (res.status === 429 || res.status >= 500) return { error: 'network' };
  return { error: 'refused', said: data && Array.isArray(data.problems) ? data.problems.join('; ').slice(0, 300) : null };
}

// What a review sends: { novel, novel_id?, entry?, rating, title?, text?, spoiler?, read_up_to? }.
export function reviewBody({ novel, novelId, entry, rating, title, text, spoiler, readUpTo }) {
  const body = { novel, rating };
  if (novelId) body.novel_id = novelId;
  if (entry) body.entry = entry;
  if (str(title, 200)) body.title = str(title, 200);
  if (typeof text === 'string' && text.trim()) body.text = text.trim().slice(0, 20000);
  if (spoiler) body.spoiler = true;
  if (str(readUpTo, 200)) body.read_up_to = str(readUpTo, 200);
  return body;
}

// Plain words for what went wrong.
export function accountProblem(code) {
  return (
    {
      'not-an-address': "That doesn't look like a web address.",
      'not-a-provider': "We couldn't find an account service there. Check the address, or ask whoever runs it.",
      'service-away': "The account service isn't answering right now. Everything you read is still saved on this device. Please try again in a little while.",
      denied: 'You chose not to sign in. Nothing changed.',
      'wrong-provider': "The answer didn't come from the account service you chose, so you weren't signed in. Please try again.",
      'bad-signature': "The account service's answer couldn't be confirmed, so you weren't signed in.",
      expired: 'That took too long. Please sign in again.',
      network: "Couldn't reach your account service. Check your connection; we'll try again later.",
      'signed-out': 'Your sign-in has ended. Sign in again to keep syncing.',
      'too-large': 'Your Library is too big for this account service.',
      'would-lose': 'Saving was stopped, because an unlock link in your account would have been lost. Nothing was changed there.',
      'not-allowed': "Your account service didn't allow that. Try signing in again.",
      'no-client': "Signing in doesn't work from this copy of the app. Whoever hosts it needs to set its address (APP_URL).",
      busy: 'Your Library kept changing on another device. We\'ll try again in a minute.',
    }[code] || 'Something went wrong with your account service. Please try again.'
  );
}
