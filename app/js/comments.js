// Comments (community §2): the author's own space, held by the author's site. This file is the
// careful part, with no page code, so tests run it in Node:
//   - where a novel's (or a chapter's) comments are, and whether this app may post there
//   - reading a page of comments safely, threads two levels deep, counts beside paragraphs
//   - the same text rules the author's site uses (inline styles only, no links, 10,000 characters)
//   - posting, deleting, liking and reporting with the site's own sign-in token, sent only there
//
// No comments in the novel file means no comment section at all (2.2): never one of our own.

import { sameHost } from './same-host.js';

export const MAX_TEXT = 10000;
export const PAGE_LIMIT = 100;
const MINE_KEY = 'osr.comments';

const isLocal = (h) => h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h.endsWith('.localhost');
function webAddress(value, base) {
  if (typeof value !== 'string' || !value) return null;
  try {
    const u = new URL(value, base);
    if (u.username || u.password) return null;
    if (u.protocol === 'https:' || (u.protocol === 'http:' && isLocal(u.hostname))) return u;
  } catch {
    /* not an address */
  }
  return null;
}
const sameSite = (a, b) => Boolean(webAddress(a) && webAddress(b)) && sameHost(a, b);

// { api, page } for an entry (its own `comments` first) or the whole novel; null when there are none.
export function commentsFor(novel, entry, novelAddress) {
  const c = (entry && entry.comments && typeof entry.comments === 'object' ? entry.comments : null) || (novel && novel.comments && typeof novel.comments === 'object' ? novel.comments : null);
  if (!c) return null;
  const api = webAddress(c.api, novelAddress);
  const page = webAddress(c.page, novelAddress);
  if (!api && !page) return null;
  return { api: api ? api.href : null, page: page ? page.href : null };
}

// The app signs in through the novel's connect page (monetization §7), so it can only post where
// that sign-in counts: a comments address on the same site.
export const canPostAt = (api, connect) => Boolean(api && connect && sameSite(api, connect.page));

export function pageAddress(api, { entry, after, limit = PAGE_LIMIT } = {}) {
  const u = new URL(api);
  if (entry) u.searchParams.set('entry', entry);
  if (after) u.searchParams.set('after', after);
  if (limit) u.searchParams.set('limit', String(Math.min(200, Math.max(1, limit))));
  return u.href;
}

// One address under the api: {api}/{id}, {api}/{id}/like, {api}/{id}/report.
export function itemAddress(api, id, what = '') {
  const u = new URL(api);
  u.pathname = `${u.pathname.replace(/\/$/, '')}/${encodeURIComponent(id)}${what ? '/' + what : ''}`;
  u.search = '';
  return u.href;
}

const str = (v, max) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : null);
const int = (v, min = 0) => (Number.isInteger(v) && v >= min ? v : null);

// One comment as this app keeps it: only known fields, limited sizes. null when unusable.
export function cleanComment(c) {
  if (!c || typeof c !== 'object') return null;
  const id = str(c.id, 128);
  if (!id || Number.isNaN(Date.parse(c.published))) return null;
  const a = c.author && typeof c.author === 'object' ? c.author : {};
  const deleted = c.deleted === true;
  const out = {
    id,
    entry: str(c.entry, 200),
    paragraph: int(c.paragraph, 1),
    revision: int(c.revision, 1),
    parent: str(c.parent, 128),
    author: { name: deleted ? '[removed]' : str(a.name, 100) || 'A reader', isAuthor: a.is_author === true && !deleted, level: int(a.level), label: str(a.label, 100) },
    text: deleted ? '' : typeof c.text === 'string' ? c.text.slice(0, MAX_TEXT) : '',
    spoiler: c.spoiler === true,
    published: c.published,
    edited: typeof c.edited === 'string' && !Number.isNaN(Date.parse(c.edited)) ? c.edited : null,
    deleted,
    likes: int(c.likes) || 0,
    replies: int(c.replies) || 0,
  };
  if (!deleted && !out.text.trim()) return null;
  return out;
}

// A page from the comments address: { items, next } or null if it isn't one.
export function readPage(data) {
  if (!data || typeof data !== 'object' || data.kind !== 'comments' || !Array.isArray(data.items)) return null;
  const seen = new Set();
  const items = [];
  for (const raw of data.items.slice(0, 500)) {
    const c = cleanComment(raw);
    if (c && !seen.has(c.id)) {
      seen.add(c.id);
      items.push(c);
    }
  }
  return { items, next: str(data.next, 512) };
}

// Two levels (2.3): every reply hangs on the first comment of its chain. A reply whose first comment
// isn't loaded yet is shown on its own. Returns [{ comment, replies: [] }] in the site's order.
export function threads(items) {
  const byId = new Map(items.map((c) => [c.id, c]));
  const rootOf = (c) => {
    let x = c;
    for (let i = 0; i < 50 && x.parent && byId.has(x.parent) && x.parent !== x.id; i++) x = byId.get(x.parent);
    return x;
  };
  const out = [];
  const index = new Map();
  for (const c of items) {
    const root = c.parent ? rootOf(c) : c;
    let t = index.get(root.id);
    if (!t) {
      t = { comment: root, replies: [] };
      index.set(root.id, t);
      out.push(t);
    }
    if (root !== c) t.replies.push(c);
  }
  return out;
}

// Counts beside paragraphs (2.4): only for comments written about this revision of the chapter, on a
// paragraph that still exists. Others are shown at the end with the rest. Returns Map(paragraph -> n).
export function paragraphCounts(items, { revision = 1, paragraphs = Infinity } = {}) {
  const counts = new Map();
  for (const c of items) {
    if (!onParagraph(c, { revision, paragraphs })) continue;
    counts.set(c.paragraph, (counts.get(c.paragraph) || 0) + 1);
  }
  return counts;
}

export const onParagraph = (c, { revision = 1, paragraphs = Infinity } = {}) => Boolean(c.paragraph && !c.parent && !c.deleted && (c.revision || 1) === revision && c.paragraph <= paragraphs);

// The author's site's text rules (2.5.1), checked before sending so the reader learns at once.
export function checkText(raw) {
  if (typeof raw !== 'string') return { error: 'Write something first.' };
  const text = raw.replace(/\r\n?/g, '\n').replace(/[\u202A-\u202E\u2066-\u2069]/g, '').trim();
  if (!text) return { error: 'Write something first.' };
  if ([...text].length > MAX_TEXT) return { error: `Comments can be at most ${MAX_TEXT.toLocaleString('en')} characters.` };
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) return { error: 'Some characters in your comment can’t be sent.' };
  if (/\b[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\bmailto:|\]\(|<a[\s>]/i.test(text)) return { error: 'Links aren’t allowed in comments.' };
  if (/^\s{0,3}!\[/m.test(text)) return { error: 'Pictures aren’t allowed in comments.' };
  if (/^\s{0,3}#{1,3}\s/m.test(text)) return { error: 'Headings aren’t allowed: use **bold** or *italic* instead.' };
  return { text };
}

// ---------- talking to the comments address ----------

// Every request goes to the comments address's own site, with that site's token only (readers 6.5).
async function call(address, api, { method = 'GET', body, token, fetchImpl = fetch, toNetwork = (a) => a }) {
  if (!sameSite(address, api)) return { error: 'refused' };
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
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
    /* no body */
  }
  if (res.ok) return { ok: true, status: res.status, data };
  if (res.status === 401) return { error: 'signin' };
  if (res.status === 429) return { error: 'slow' };
  if (res.status >= 500) return { error: 'network' };
  const said = data && typeof data.error_description === 'string' ? data.error_description.slice(0, 300) : null;
  return { error: 'refused', said };
}

export async function loadPage(api, { entry, after, fetchImpl, toNetwork } = {}) {
  const got = await call(pageAddress(api, { entry, after }), api, { fetchImpl, toNetwork });
  if (got.error) return { error: got.error };
  const page = readPage(got.data);
  if (!page) return { error: 'unreadable' };
  // Only comments about what was asked for: this chapter, or (without one) the whole novel.
  page.items = page.items.filter((c) => (entry ? !c.entry || c.entry === entry : !c.entry));
  return page;
}

// what: { entry, paragraph, revision, parent, text, spoiler }. Returns { comment } or { error, said }.
export async function postComment(api, what, { token, fetchImpl, toNetwork } = {}) {
  const checked = checkText(what.text);
  if (checked.error) return { error: 'refused', said: checked.error };
  const body = { text: checked.text };
  if (what.entry) body.entry = what.entry;
  if (what.paragraph) body.paragraph = what.paragraph;
  if (what.paragraph && what.revision) body.revision = what.revision;
  if (what.parent) body.parent = what.parent;
  if (what.spoiler) body.spoiler = true;
  const got = await call(api, api, { method: 'POST', body, token, fetchImpl, toNetwork });
  if (got.error) return got;
  const comment = cleanComment(got.data);
  return comment ? { comment } : { error: 'unreadable' };
}

export async function deleteComment(api, id, opts = {}) {
  const got = await call(itemAddress(api, id), api, { ...opts, method: 'DELETE' });
  return got.error ? got : { ok: true };
}

export async function setLike(api, id, like, opts = {}) {
  const got = await call(itemAddress(api, id, 'like'), api, { ...opts, method: like ? 'POST' : 'DELETE' });
  if (got.error) return got;
  const d = got.data || {};
  return { likes: int(d.likes) ?? null, liked: typeof d.liked === 'boolean' ? d.liked : like };
}

export async function reportComment(api, id, reason, opts = {}) {
  const got = await call(itemAddress(api, id, 'report'), api, { ...opts, method: 'POST', body: { reason: String(reason || '').slice(0, 500) } });
  return got.error ? got : { ok: true };
}

// ---------- what this reader wrote and liked, per comments address, on this device ----------

export function loadMine(storage, api) {
  let all = null;
  try {
    all = JSON.parse(storage.getItem(MINE_KEY));
  } catch {
    /* nothing yet */
  }
  const m = all && all[api];
  return { mine: new Set(Array.isArray(m && m.mine) ? m.mine : []), liked: new Set(Array.isArray(m && m.liked) ? m.liked : []) };
}

export function saveMine(storage, api, { mine, liked }) {
  let all = {};
  try {
    all = JSON.parse(storage.getItem(MINE_KEY)) || {};
  } catch {
    /* start again */
  }
  all[api] = { mine: [...mine].slice(-500), liked: [...liked].slice(-2000) };
  storage.setItem(MINE_KEY, JSON.stringify(all));
}

// Plain words for each problem.
export function problemWords(error, said) {
  if (said) return said;
  return (
    {
      signin: 'Your sign-in on the author’s site has ended. Sign in again to go on.',
      slow: 'You’re going a little fast. Wait a moment and try again.',
      network: 'Couldn’t reach the author’s site. Check your connection and try again.',
      unreadable: 'The author’s site answered with something this app can’t read.',
    }[error] || 'The author’s site didn’t accept that.'
  );
}
