// Fetching files from author hosts.
//
// The app always works with the real public addresses (https://saltlantern.example/novel.json).
// During local testing, the dev server pretends to be those hosts: toNetwork() turns
// https://saltlantern.example/x into /sites/saltlantern.example/x. Everything else in the app
// (resolving relative links, same-host checks, share links, the Library) uses the real address.

let hostMap = new Set();
let networkBase = typeof location !== 'undefined' ? location.origin : 'http://localhost';

export function setTestHosts(hosts, base) {
  hostMap = new Set(hosts || []);
  if (base) networkBase = base;
}

// Only a copy of the app running on this computer asks for pretend hosts: a copy on the web never
// does, so they can't be switched on there. Returns the pretend hosts ([] for none).
export async function loadTestHosts() {
  if (typeof location === 'undefined' || !isLocalHost(location.hostname)) return [];
  try {
    const res = await fetch('/dev-sites', { cache: 'no-store' });
    const hosts = res.ok ? (await res.json()).hosts : null;
    if (Array.isArray(hosts)) {
      setTestHosts(hosts);
      return hosts;
    }
  } catch {
    /* no dev server: real hosts only */
  }
  return [];
}

export function toNetwork(address) {
  const u = new URL(address);
  if (hostMap.has(u.hostname)) return `${networkBase}/sites/${u.hostname}${u.pathname}${u.search}`;
  return u.href;
}

export function fromNetwork(networkAddress) {
  const u = new URL(networkAddress);
  const m = /^\/sites\/([a-z0-9.-]+)(\/.*)?$/.exec(u.pathname);
  if (u.origin === networkBase && m && hostMap.has(m[1])) return `https://${m[1]}${m[2] || '/'}${u.search}`;
  return u.href;
}

const isLocalHost = (h) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost');

// Only https addresses (or http on this computer) are accepted anywhere (core 1.3, readers 10.3).
export function isAllowedAddress(address) {
  try {
    const u = new URL(address);
    if (address.includes('\\')) return false;
    return u.protocol === 'https:' || (u.protocol === 'http:' && isLocalHost(u.hostname));
  } catch {
    return false;
  }
}

// A link from an advert or a newsletter may carry the author's tag: ?from=<tag>, or #from=<tag> (community
// 6.5). It comes off before an address is opened, saved or shared on (readers 10.1.5). Everything else in
// the address stays exactly as it was. (Nothing is counted or sent.)
const TAG = /^from=/; // whatever it says: one about a single person goes too
export function withoutTag(address) {
  const at = address.indexOf('#');
  const drop = (part, mark) => {
    const left = part.split('&').filter((p) => !TAG.test(p)).join('&');
    return left ? mark + left : '';
  };
  const [page, hash] = at < 0 ? [address, ''] : [address.slice(0, at), drop(address.slice(at + 1), '#')];
  const q = page.indexOf('?');
  return (q < 0 ? page : page.slice(0, q) + drop(page.slice(q + 1), '?')) + hash;
}

function retryAfterSeconds(value, now) {
  if (!value) return undefined;
  if (/^\d+$/.test(value.trim())) return Number(value);
  const t = Date.parse(value);
  return Number.isNaN(t) ? undefined : Math.max(0, Math.round((t - now) / 1000));
}

// Fetch one file. Never throws: network problems come back as { ok: false, status: 0 }.
// `address` in the result is where the file really came from (after redirects), as a real address.
// cache: 'no-cache' makes the browser ask the host "has this changed?" (If-None-Match /
// If-Modified-Since) using its own cache, so unchanged files cost almost nothing (core 12.3.1).
// reload: past every cache on the way, for a file that doesn't fit its seal or fingerprint (permanence 4.9).
// picture: only its bytes are wanted, and the browser's own copy is good enough (its fingerprint is checked).
export async function fetchFile(address, { fetchImpl = fetch, now = Date.now(), reload = false, picture = false } = {}) {
  if (!isAllowedAddress(address)) return { ok: false, status: 0, address, error: 'not-allowed' };
  let res;
  try {
    res = await fetchImpl(toNetwork(address), { cache: reload ? 'reload' : picture ? 'default' : 'no-cache', redirect: 'follow', credentials: 'omit' });
  } catch {
    return { ok: false, status: 0, address, error: 'network' };
  }
  const finalAddress = res.redirected && res.url ? fromNetwork(res.url) : address;
  const base = {
    status: res.status,
    address: finalAddress,
    redirected: finalAddress !== address,
    type: (res.headers.get('content-type') || '').toLowerCase(),
    retryAfter: retryAfterSeconds(res.headers.get('retry-after'), now),
  };
  if (!res.ok) return { ok: false, ...base };
  let bytes;
  try {
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch {
    return { ok: false, ...base, status: 0, error: 'network' }; // cut off on the way
  }
  if (picture) return { ok: true, ...base, bytes };
  return { ok: true, ...base, bytes, text: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes) };
}

export function parseJson(text) {
  try {
    const v = JSON.parse(text.replace(/^﻿/, ''));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}

// Runs fn for every item, a few at a time: quick for the reader, and still polite to a site that has several.
export async function eachOf(items, fn, atOnce = 6) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(atOnce, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}
