// The connect flow (monetization §7): buying, restoring, giving a gift and signing in happen on the
// author's own site. This app sends the reader there and gets the result back safely:
//
//   1. beginConnect() makes a secret (PKCE verifier) and a random `state`, keeps both in this tab
//      (sessionStorage), and gives the address of the author's connect page.
//   2. The author's site sends the reader back to this app's own address with ?state=…&code=…
//      (or &error=cancelled|failed). readReturn() reads that; noteReturn() matches it to step 1.
//   3. swapCode() posts the code with the secret to the author's token address and checks the answer:
//      a personal link (unlock, restore), a gift link (gift) or a sign-in token (signin).
//
// Plain functions with the browser bits passed in (crypto, storage, fetch), so tests run them in Node.

import { homeOf, sameHost } from './same-host.js';

export const ACTIONS = new Set(['unlock', 'gift', 'restore', 'signin']);
export const CLIENT_FILE = 'openserial-client.json';
export const APP_NAME = 'Serial Reader';
const PENDING_KEY = 'osr.connect.';
// A reader may take a while to pay; the author's site keeps its own page for a limited time anyway.
export const PENDING_MAX_MS = 2 * 60 * 60 * 1000;
const TOKEN_KEY = 'osr.hostTokens';

const isLocal = (h) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost');
function webAddress(address) {
  try {
    const u = new URL(address);
    if (u.username || u.password) return null;
    if (u.protocol === 'https:' || (u.protocol === 'http:' && isLocal(u.hostname))) return u;
  } catch {
    /* not an address */
  }
  return null;
}
const sameOrigin = (a, b) => {
  const x = webAddress(a);
  const y = webAddress(b);
  return Boolean(x && y && sameHost(x.href, y.href));
};

// ---------- this app's own address and client info ----------

// Where this copy of the app lives, with no file name, query or #: https://reader.example/ or
// https://someone.github.io/open-serial-reader/. The author's site sends readers back here.
export function appBase(href) {
  const u = new URL(href);
  u.hash = '';
  u.search = '';
  u.pathname = u.pathname.replace(/[^/]*$/, '');
  return u.href;
}

// The small file a copy of the app publishes next to index.html (schema/client.schema.json).
export function clientInfoFor(base, { name = APP_NAME } = {}) {
  const home = appBase(base);
  return { spec: '1.0', kind: 'client', client_id: new URL(CLIENT_FILE, home).href, name, website: home, return_to: [home] };
}

// Is the client info this copy serves usable from where it runs now? It must name its own address
// and list this copy's address as a place to come back to. Returns { clientId, returnTo } or { error }.
export function checkClientInfo(data, base) {
  const home = appBase(base);
  if (!data || typeof data !== 'object' || data.kind !== 'client' || typeof data.client_id !== 'string') return { error: 'missing' };
  if (!webAddress(data.client_id) || !Array.isArray(data.return_to)) return { error: 'missing' };
  if (!data.return_to.includes(home)) return { error: 'other-address' };
  return { clientId: data.client_id, returnTo: home };
}

// ---------- what the novel offers ----------

// The author's connect page and token address, only if both are on the novel's own site: the token
// address gets the reader's personal link (7.4), so it must never be anyone else's.
export function connectAddresses(novel, novelAddress) {
  const c = novel && novel.connect;
  if (!c || typeof c.page !== 'string' || typeof c.token !== 'string') return null;
  let page;
  let token;
  try {
    page = new URL(c.page, novelAddress).href;
    token = new URL(c.token, novelAddress).href;
  } catch {
    return null;
  }
  if (!sameOrigin(page, novelAddress) || !sameOrigin(token, novelAddress)) return null;
  return { page, token };
}

// Where a reader sees, changes and cancels what they pay for: connect.manage, on the novel's own site
// like the connect page (7.12); without one, the connect page itself (13.6). null when there is neither.
export function managePage(novel, novelAddress) {
  const connect = connectAddresses(novel, novelAddress);
  const m = novel && novel.connect && novel.connect.manage;
  try {
    const page = typeof m === 'string' && new URL(m, novelAddress).href;
    if (page && sameOrigin(page, novelAddress)) return page;
  } catch {
    /* not an address */
  }
  return connect ? connect.page : null;
}

// The novel's own address as its site knows it (`self`, if on the same site), for the connect page.
export function novelSelf(novel, novelAddress) {
  if (novel && typeof novel.self === 'string') {
    try {
      const self = new URL(novel.self, novelAddress).href;
      if (sameOrigin(self, novelAddress)) return self;
    } catch {
      /* fall through */
    }
  }
  return novelAddress;
}

// A gift link someone sent the reader: the author's connect page with action=unlock, novel and gift.
// Returns { page, novel, gift } or null.
export function parseGiftLink(link) {
  const u = webAddress(String(link || '').trim());
  if (!u) return null;
  const p = u.searchParams;
  const gift = p.get('gift');
  const novel = p.get('novel');
  if (!gift || !novel || (p.get('action') || 'unlock') !== 'unlock' || gift.length > 512) return null;
  if (!webAddress(novel) || !sameOrigin(novel, u.href)) return null;
  return { page: u.origin + u.pathname, novel, gift };
}

// ---------- PKCE (RFC 7636) and state ----------

export function base64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomText(crypto = globalThis.crypto, size = 32) {
  return base64url(crypto.getRandomValues(new Uint8Array(size)));
}

export async function challengeFor(verifier, crypto = globalThis.crypto) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

// ---------- step 1: leave for the author's site ----------

// what: { action, novel (its address on its own site), follow (the Library address), title, entry?,
// offer?, gift?, back? (the screen to return to) }. connect: from connectAddresses(). client: from
// checkClientInfo(), or null to go without an app (the author's site then shows the personal link to copy).
// Returns { url, state }.
export async function beginConnect(what, connect, client, { crypto = globalThis.crypto, storage, now = Date.now() } = {}) {
  if (!ACTIONS.has(what.action)) throw new Error('unknown action');
  if (!connect) throw new Error('no connect page');
  const url = new URL(connect.page);
  url.searchParams.set('action', what.action);
  url.searchParams.set('novel', what.novel);
  for (const k of ['entry', 'offer', 'gift']) if (what[k]) url.searchParams.set(k, what[k]);
  if (!client) return { url: url.href, state: null };
  const state = randomText(crypto, 24);
  const verifier = randomText(crypto, 32);
  url.searchParams.set('client_id', client.clientId);
  url.searchParams.set('return_to', client.returnTo);
  url.searchParams.set('state', state);
  url.searchParams.set('code_challenge', await challengeFor(verifier, crypto));
  url.searchParams.set('code_challenge_method', 'S256');
  if (storage) {
    forgetOld(storage, now);
    const keep = { action: what.action, novel: what.novel, follow: what.follow || what.novel, title: what.title || '', entry: what.entry || '', offer: what.offer || '', back: what.back || '', token: connect.token, page: connect.page, clientId: client.clientId, returnTo: client.returnTo, verifier, at: now };
    storage.setItem(PENDING_KEY + state, JSON.stringify(keep));
  }
  return { url: url.href, state };
}

function forgetOld(storage, now) {
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (!key || !key.startsWith(PENDING_KEY)) continue;
    const p = readJson(storage.getItem(key));
    if (!p || !(now - p.at < PENDING_MAX_MS)) storage.removeItem(key);
  }
}

function readJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---------- step 2: back in the app ----------

// ?state=…&code=… or ?state=…&error=… on the app's own address. Anything else: null.
export function readReturn(search) {
  const p = new URLSearchParams(search || '');
  const state = p.get('state');
  const code = p.get('code');
  const error = p.get('error');
  if (!state || (!code && !error)) return null;
  // iss: which account service answered (RFC 9207); author sites don't send it.
  return { state, code: code || '', error: code ? '' : error, iss: p.has('iss') ? p.get('iss') : null };
}

// The trip this return belongs to, or null (never started here, from another tab, or too old).
export function pendingFor(storage, state, now = Date.now()) {
  if (!storage || typeof state !== 'string' || !state) return null;
  const p = readJson(storage.getItem(PENDING_KEY + state));
  if (!p || typeof p.verifier !== 'string' || !(now - p.at < PENDING_MAX_MS)) return null;
  return { ...p, state };
}

// Remember the code (or error) with the trip, so a reload or a retry can still finish it.
export function noteReturn(storage, ret, now = Date.now()) {
  const p = ret && pendingFor(storage, ret.state, now);
  if (!p) return null;
  const { state, ...keep } = p;
  const next = { ...keep, code: ret.code || '', error: ret.error || '' };
  storage.setItem(PENDING_KEY + state, JSON.stringify(next));
  return { ...next, state };
}

export function dropPending(storage, state) {
  if (storage && state) storage.removeItem(PENDING_KEY + state);
}

// ---------- step 3: swap the code ----------

// pending: from pendingFor(). privateLink: the personal link the reader already has for this novel
// (7.4: the purchase joins it). Returns one of
//   { private }                    unlock, restore (and an accepted gift)
//   { giftLink }                   gift
//   { accessToken, expiresAt }     signin
//   { error: 'expired' | 'refused' | 'network' | 'bad-answer' }
export async function swapCode(pending, { fetchImpl = fetch, privateLink = null, toNetwork = (a) => a, now = Date.now() } = {}) {
  const body = { code: pending.code, client_id: pending.clientId, return_to: pending.returnTo, code_verifier: pending.verifier };
  // Only ever send a personal link to its own site (the token address is on the novel's site).
  if (privateLink && (pending.action === 'unlock' || pending.action === 'restore') && sameOrigin(privateLink, pending.token)) body.private = privateLink;
  let res;
  try {
    // An ordinary form, as in OAuth (monetization 7.8): no pre-flight request needed.
    res = await fetchImpl(toNetwork(pending.token), {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams(body).toString(),
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
    });
  } catch {
    return { error: 'network' };
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    if (res.status === 400 && data && data.error === 'invalid_grant') return { error: 'expired' };
    if (res.status === 429 || res.status >= 500) return { error: 'network' };
    return { error: 'refused' };
  }
  return readAnswer(pending, data, now);
}

// Check the token address's answer for this kind of trip. Exported for tests.
export function readAnswer(pending, data, now = Date.now()) {
  if (!data || typeof data !== 'object') return { error: 'bad-answer' };
  if (pending.action === 'signin') {
    const token = data.access_token;
    if (typeof token !== 'string' || !token || token.length > 4096 || /\s/.test(token)) return { error: 'bad-answer' };
    const seconds = Number(data.expires_in);
    return { accessToken: token, expiresAt: Number.isFinite(seconds) && seconds > 0 ? now + seconds * 1000 : null };
  }
  if (pending.action === 'gift') {
    if (typeof data.gift_link !== 'string' || !sameOrigin(data.gift_link, pending.page)) return { error: 'bad-answer' };
    return { giftLink: data.gift_link };
  }
  // unlock, restore: a personal link on the novel's own site (6.3), never anywhere else.
  if (typeof data.private !== 'string' || !sameOrigin(data.private, pending.token)) return { error: 'bad-answer' };
  return { private: new URL(data.private).href };
}

// ---------- sign-in tokens: one per author site, only ever sent back to that site (readers 6.5) ----------
// "Site" as in same-host.js: on a host that authors share, each @ folder has its own.

export function loadTokens(storage) {
  const all = storage ? readJson(storage.getItem(TOKEN_KEY)) : null;
  return all && typeof all === 'object' && !Array.isArray(all) ? all : {};
}

export function saveToken(storage, site, { accessToken, expiresAt }) {
  const home = webAddress(site) && homeOf(site);
  if (!home || !storage) return;
  const all = loadTokens(storage);
  all[home] = { token: accessToken, expires: expiresAt || null };
  storage.setItem(TOKEN_KEY, JSON.stringify(all));
}

// The token for the site of `address`, if the reader signed in there and it hasn't run out.
export function tokenFor(storage, address, now = Date.now()) {
  const u = webAddress(address);
  if (!u) return null;
  const t = loadTokens(storage)[homeOf(u.href)];
  if (!t || typeof t.token !== 'string') return null;
  if (t.expires && t.expires <= now) return null;
  return t.token;
}

export function forgetToken(storage, address) {
  const u = webAddress(address);
  if (!u || !storage) return;
  const all = loadTokens(storage);
  delete all[homeOf(u.href)];
  storage.setItem(TOKEN_KEY, JSON.stringify(all));
}

// ---------- words ----------

// Plain words for how a trip ended without a result.
export function tripProblem(code, action) {
  const did = { unlock: 'Nothing was bought', gift: 'No gift was bought', restore: 'Nothing changed', signin: "You didn't sign in" }[action] || 'Nothing changed';
  switch (code) {
    case 'cancelled':
      return `${did}. You can try again any time.`;
    case 'failed':
      return "The author's site couldn't finish that. If you paid, your purchase is safe there: choose Restore access to get it.";
    case 'expired':
      return 'That took too long, or it was already finished in another tab. If you paid, choose Restore access to get your purchase.';
    case 'network':
      return "Couldn't reach the author's site to finish. Check your connection and try again.";
    case 'unknown-trip':
      return "This didn't start in this tab, or it's too old, so nothing was changed. Please try again from the novel's page.";
    default:
      return "Something didn't look right in the author's answer, so nothing was changed. Please try again.";
  }
}
