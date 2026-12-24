// Ported from the Open Serial spec repo: tools/lib/library-merge.js (reference code).
// Only the module lines changed (require/module.exports -> export), so it runs in browsers and Node.
// Reference merge for Library sync (spec/3-readers.md §8).
// Two copies of a reader's Library (e.g. phone and laptop, both changed offline) -> one Library.
// The result is the same whichever copy comes first, and merging again changes nothing.

const t = (s) => (s ? Date.parse(s) : -Infinity);
const maxDate = (...ds) => ds.filter(Boolean).reduce((m, d) => (t(d) > t(m) ? d : m), undefined);
// The same value always gives the same text, whatever order its fields were written in (8.7).
const sorted = (v) => (Array.isArray(v) ? v.map(sorted)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const stable = (v) => JSON.stringify(v === undefined ? null : sorted(v));

// Pick between two values by their timestamps; on a tie, the larger value as text wins (so order never matters).
function pick(a, ta, b, tb) {
  if (t(ta) !== t(tb)) return t(ta) > t(tb) ? a : b;
  return stable(a) >= stable(b) ? a : b;
}

function mergeItem(a, b, extra) {
  const base = pick(a, a.updated, b, b.updated);
  const other = base === a ? b : a;
  const out = { ...other, ...base };
  const lastFollow = maxDate(a.followed, b.followed);
  const lastUnfollow = maxDate(a.unfollowed, b.unfollowed);
  if (lastFollow) out.followed = lastFollow; else delete out.followed;
  if (lastUnfollow && t(lastUnfollow) > t(lastFollow)) out.unfollowed = lastUnfollow; else delete out.unfollowed;
  out.updated = maxDate(a.updated, b.updated);
  if (extra) extra(out, a, b);
  return out;
}

function mergeFollow(out, a, b) {
  const readThrough = Math.max(a.read_through ?? -Infinity, b.read_through ?? -Infinity);
  if (readThrough > -Infinity) out.read_through = readThrough; else delete out.read_through;
  const read = [...new Set([...(a.read || []), ...(b.read || [])])].sort();
  if (read.length) out.read = read; else delete out.read;
  const p = a.progress && b.progress ? pick(a.progress, a.progress.updated, b.progress, b.progress.updated) : a.progress || b.progress;
  if (p) out.progress = p; else delete out.progress;
  // The private address has its own timestamp: a newer address must never be lost because the
  // other device changed something else (like reading progress) later.
  if (a.private || b.private) {
    const winner = !a.private ? b : !b.private ? a : a.private_updated || b.private_updated ? pick(a, a.private_updated, b, b.private_updated) : pick(a, a.updated, b, b.updated);
    out.private = winner.private;
    if (winner.private_updated) out.private_updated = winner.private_updated; else delete out.private_updated;
  } else {
    delete out.private;
    delete out.private_updated;
  }
}

// Which address is newer? The one whose `previous` lists the other. Otherwise the later `updated`, then text order.
function newerKey(x, y, key) {
  if ((x.previous || []).includes(y[key])) return x[key];
  if ((y.previous || []).includes(x[key])) return y[key];
  return pick(x, x.updated, y, y.updated)[key];
}

function mergeList(listA = [], listB = [], key, extra) {
  // Items match if they share an address: the key, or one in `previous` (the novel moved).
  const items = [...listA.map((x) => ({ ...x })), ...listB.map((x) => ({ ...x }))];
  const groups = [];
  const index = new Map(); // address -> group number
  for (const item of items) {
    const names = [item[key], ...(item.previous || [])];
    const hits = [...new Set(names.filter((n) => index.has(n)).map((n) => index.get(n)))];
    let g;
    if (!hits.length) { g = groups.length; groups.push([]); }
    else {
      g = Math.min(...hits);
      for (const h of hits) if (h !== g) { groups[g].push(...groups[h]); groups[h] = []; }
    }
    groups[g].push(item);
    for (const gi of [g, ...hits]) for (const it of groups[gi]) for (const n of [it[key], ...(it.previous || [])]) index.set(n, g);
  }
  const result = [];
  for (const group of groups) {
    if (!group.length) continue;
    let merged = group[0];
    for (const it of group.slice(1)) {
      const keep = newerKey(merged, it, key);
      const addresses = new Set([merged[key], it[key], ...(merged.previous || []), ...(it.previous || [])]);
      merged = mergeItem(merged, it, extra);
      merged[key] = keep;
      addresses.delete(keep);
      if (addresses.size) merged.previous = [...addresses].sort(); else delete merged.previous;
    }
    result.push(merged);
  }
  return result.sort((x, y) => (x[key] < y[key] ? -1 : x[key] > y[key] ? 1 : 0));
}

// Catalogs and clubs (readers 8.11): matched by address. A removed one is kept for good, because that
// record is what stops an app's own default list from coming back.
function mergeCatalogs(listA = [], listB = []) {
  const byUrl = new Map();
  for (const item of [...listA, ...listB]) {
    const have = byUrl.get(item.url);
    if (!have) { byUrl.set(item.url, { ...item }); continue; }
    const base = pick(have, have.updated, item, item.updated);
    const out = { ...(base === have ? item : have), ...base, updated: maxDate(have.updated, item.updated) };
    const added = maxDate(have.added, item.added);
    const removed = maxDate(have.removed, item.removed);
    if (added) out.added = added;
    if (removed && !(t(added) > t(removed))) out.removed = removed; else delete out.removed;
    byUrl.set(item.url, out);
  }
  return [...byUrl.values()].sort((x, y) => (x.url < y.url ? -1 : x.url > y.url ? 1 : 0));
}

// Old unfollow records can go, but never one that holds a private address: that would lose paid access.
function pruneTombstones(list, now, days) {
  const limit = t(now) - days * 86400000;
  return list.filter((x) => !(x.unfollowed && t(x.unfollowed) < limit && !x.private));
}

// Bookmarks, highlights, notes and shelves (readers §11–12): matched by id; the later `updated` wins.
// A removed one keeps a `deleted` time so other devices learn about it; those records go after 90 days.
function mergeById(listA = [], listB = [], now, days) {
  const byId = new Map();
  for (const item of [...listA, ...listB]) {
    const have = byId.get(item.id);
    byId.set(item.id, have ? pick(have, have.updated, item, item.updated) : item);
  }
  const limit = t(now) - days * 86400000;
  return [...byId.values()].filter((x) => !(x.deleted && t(x.deleted) < limit)).sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
}

// A device whose clock runs ahead must not win for a year (8.12): any time more than a day from now counts as now.
const TIMES = new Set(['exported', 'followed', 'unfollowed', 'updated', 'private_updated', 'added', 'removed', 'created', 'deleted']);
function saneTimes(v, now) {
  if (Array.isArray(v)) return v.map((x) => saneTimes(x, now));
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k,
    k === 'extensions' ? x : TIMES.has(k) && typeof x === 'string' && t(x) > t(now) + 86400000 ? now : saneTimes(x, now)]));
}

// Marks and shelves point at novels by address. After a move they follow it to the new one (8.13).
function atNewAddresses(out) {
  const moved = new Map();
  for (const f of out.follows) for (const p of f.previous || []) moved.set(p, f.novel);
  if (!moved.size) return out;
  const to = (address) => moved.get(address) || address;
  if (out.annotations) out.annotations = out.annotations.map((x) => (moved.has(x.novel) ? { ...x, novel: to(x.novel) } : x));
  if (out.shelves) out.shelves = out.shelves.map((x) => ((x.novels || []).some((n) => moved.has(n)) ? { ...x, novels: [...new Set(x.novels.map(to))] } : x));
  return out;
}

const KNOWN = new Set(['spec', 'kind', 'exported', 'app', 'follows', 'authors', 'catalogs', 'annotations', 'shelves', 'extensions']);

function mergeLibraries(first, second, { now = new Date().toISOString(), tombstoneDays = 90 } = {}) {
  const [a, b] = [saneTimes(first, now), saneTimes(second, now)];
  const app = a.app || b.app ? pick(a.app, a.exported, b.app, b.exported) : undefined;
  // Fields from a later version of the standard stay in the Library, also when this app doesn't know them (8.14).
  const later = {};
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!KNOWN.has(k)) later[k] = !(k in b) ? a[k] : !(k in a) ? b[k] : pick(a[k], a.exported, b[k], b.exported);
  }
  const out = {
    spec: '1.0',
    kind: 'library',
    exported: now,
    ...(app ? { app } : {}),
    ...later,
    follows: pruneTombstones(mergeList(a.follows, b.follows, 'novel', mergeFollow), now, tombstoneDays),
    authors: pruneTombstones(mergeList(a.authors, b.authors, 'profile'), now, tombstoneDays),
  };
  const catalogs = mergeCatalogs(a.catalogs, b.catalogs);
  if (catalogs.length) out.catalogs = catalogs;
  const annotations = mergeById(a.annotations, b.annotations, now, tombstoneDays);
  const shelves = mergeById(a.shelves, b.shelves, now, tombstoneDays);
  if (annotations.length) out.annotations = annotations;
  if (shelves.length) out.shelves = shelves;
  const extensions = mergeExtensions(a, b);
  if (extensions) out.extensions = extensions;
  return atNewAddresses(out);
}

// §8.10: keep every extension, even unknown ones; per key, the copy exported later wins (ties as 8.7).
function mergeExtensions(a, b) {
  const ea = a.extensions && typeof a.extensions === 'object' ? a.extensions : {};
  const eb = b.extensions && typeof b.extensions === 'object' ? b.extensions : {};
  const keys = [...new Set([...Object.keys(ea), ...Object.keys(eb)])].sort();
  if (!keys.length) return undefined;
  const out = {};
  for (const k of keys) {
    if (!(k in eb)) out[k] = ea[k];
    else if (!(k in ea)) out[k] = eb[k];
    else out[k] = pick(ea[k], a.exported, eb[k], b.exported);
  }
  return out;
}

// Find a highlight's spot again in (possibly edited) chapter text: exact words, preferring the place whose
// surrounding text matches. Returns the character index, or -1 if the words are no longer there.
function findQuote(text, quote) {
  if (!quote || !quote.exact) return -1;
  const hits = [];
  for (let i = text.indexOf(quote.exact); i !== -1; i = text.indexOf(quote.exact, i + 1)) hits.push(i);
  if (!hits.length) return -1;
  const score = (i) => (quote.prefix && text.slice(Math.max(0, i - quote.prefix.length), i) === quote.prefix ? 1 : 0)
    + (quote.suffix && text.slice(i + quote.exact.length, i + quote.exact.length + quote.suffix.length) === quote.suffix ? 1 : 0);
  return hits.reduce((best, i) => (score(i) > score(best) ? i : best), hits[0]);
}

const isFollowing = (item) => !item.unfollowed;

// Has the reader finished this entry? Uses read_through for chapters and the read list for the rest.
const isRead = (follow, entry) =>
  (follow.read || []).includes(entry.id) ||
  (follow.read_through !== undefined && typeof entry.number === 'number' && entry.type !== 'extra' && entry.number <= follow.read_through);

export { mergeLibraries, isFollowing, isRead, findQuote };
