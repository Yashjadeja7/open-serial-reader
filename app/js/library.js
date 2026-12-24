// The reader's Library (readers §3, §5, §8). Plain functions on a library.json object, so they are easy to test.
// Each function returns a NEW library and never changes the one passed in.
//
// What lives where:
//   library  = exactly the library.json format (follows, authors). This is what Export saves.
//              A novel being read without Follow is in it too, as a record that was never followed
//              (`unfollowed` and no `followed`), so its place is saved and synced like any other.
//   local    = this app's own notes that don't belong in the export: which entries the reader has
//              already seen (for "New chapters"), places in previews, etc.

import { mergeLibraries, isRead } from './lib/library-merge.js';
import { nextAfterDeleted } from './novel.js';
import { STATS_EXTENSION } from './stats.js';
import { BACKUP_EXTENSION } from './backup.js';

export const APP_INFO = { name: 'Serial Reader (example app)' };

export const emptyLibrary = () => ({ spec: '1.0', kind: 'library', follows: [], authors: [] });
// A copy to change: the lists are new, and so is every record a function touches (never in place).
const copy = (lib) => ({ ...lib, follows: [...lib.follows] });
const editFollow = (lib, address) => {
  const i = lib.follows.findIndex((f) => matches(f, address));
  return i < 0 ? null : (lib.follows[i] = { ...lib.follows[i] });
};

export const matches = (follow, address) => follow.novel === address || (follow.previous || []).includes(address);
export const findFollow = (lib, address) => lib.follows.find((f) => matches(f, address)) || null;
export const isFollowing = (lib, address) => {
  const f = findFollow(lib, address);
  return Boolean(f && !f.unfollowed);
};

function withFollow(lib, address, now, change) {
  const out = copy(lib);
  let f = editFollow(out, address);
  if (!f) {
    f = { novel: address };
    out.follows.push(f);
  }
  change(f);
  f.updated = now;
  return out;
}

export function follow(lib, address, { title, now }) {
  return withFollow(lib, address, now, (f) => {
    if (title) f.title = title;
    f.followed = now;
    delete f.unfollowed;
  });
}

// Unfollowing keeps the record (with any reading place and personal link) so other devices learn about it.
export function unfollow(lib, address, { now }) {
  if (!findFollow(lib, address)) return lib;
  return withFollow(lib, address, now, (f) => {
    f.unfollowed = now;
  });
}

// The author's public keys this app remembers for the novel (permanence 4.2); [] = the reader goes on without.
export const setKeys = (lib, address, keys, { now }) => (findFollow(lib, address) ? withFollow(lib, address, now, (f) => void (f.keys = [...keys])) : lib);

export function setPrivate(lib, address, privateAddress, { now }) {
  return withFollow(lib, address, now, (f) => {
    if (f.private !== privateAddress) {
      f.private = privateAddress;
      f.private_updated = now;
    }
  });
}

// Reading position: { entry, position, number } where position runs from 0 (start) to 1 (end) (readers 3.4).
// `number` is the entry's number, so the reader can be moved on if the author deletes it (core 3.2.4).
export function makeProgress({ entry, position, number, now }) {
  const p = { entry, position: Math.min(1, Math.max(0, Math.round(position * 1000) / 1000)), updated: now };
  if (typeof number === 'number' && number >= 0) p.number = number;
  return p;
}

export function setProgress(lib, address, { entry, position, number, now, title }) {
  return withFollow(lib, address, now, (f) => {
    onlyReading(f, { title, now });
    f.progress = makeProgress({ entry, position, number, now });
  });
}

// ---------- reading without following ----------

// Other apps may drop unfollowed records after 90 days (readers 8.8), so one still being read is renewed.
const RENEW_AFTER_MS = 30 * 86400000;
function onlyReading(f, { title, now }) {
  if (title && !f.title) f.title = title;
  if (!f.followed && !f.unfollowed && !f.updated) f.unfollowed = now;
  else if (f.unfollowed && Date.parse(now) - Date.parse(f.unfollowed) > RENEW_AFTER_MS) f.unfollowed = now;
}
export const neverFollowed = (f) => Boolean(f && f.unfollowed && !f.followed);

// Places kept apart from the Library by older versions (state.local.places) -> records in it.
// Returns { library, adopted: [addresses] }.
export function adoptPlaces(lib, places, { previews = [], stats = null, meta = {} } = {}) {
  let library = lib;
  const adopted = [];
  const finished = Object.values((stats && stats.days) || {}).flatMap((d) => (d && Array.isArray(d.finished) ? d.finished : []));
  for (const [address, p] of Object.entries(places || {})) {
    if (previews.includes(address)) continue;
    adopted.push(address);
    if (!p || typeof p.entry !== 'string' || !p.updated || (findFollow(library, address) || {}).progress) continue;
    const m = meta[address] || {};
    library = setProgress(library, address, { ...p, position: p.position || 0, now: p.updated, title: m.title });
    const done = new Set(finished.filter((c) => c.startsWith(`${address}#`)).map((c) => c.slice(address.length + 1)));
    for (const e of m.entries || []) if (done.has(e.id)) library = markRead(library, address, e, m.entries, { now: p.updated });
  }
  return { library, adopted };
}

// Takes a novel the reader doesn't follow out of "Continue reading" (the place itself is kept).
export const putAway = (lib, address, { now }) => (findFollow(lib, address) ? withFollow(lib, address, now, (f) => void (f.unfollowed = now)) : lib);

// Two copies of the Library: a novel followed on one and only read on the other stays followed,
// whichever came first.
function bothWays(a, b) {
  const fix = (mine, theirs) => ({
    ...mine,
    follows: (mine.follows || []).map((f) => {
      if (!neverFollowed(f)) return f;
      const other = (theirs.follows || []).find((x) => matches(x, f.novel) || matches(f, x.novel));
      if (!other || other.unfollowed) return f;
      const { unfollowed, ...rest } = f;
      return rest;
    }),
  });
  return [fix(a, b), fix(b, a)];
}
// The reference merge lets go of every unfollowed record after 90 days (8.8). One with a reading place is
// the only memory of how far the reader got, so those stay; removed marks still go.
const OLD_MS = 90 * 86400000;
export function mergeCopies(a, b, { now = new Date().toISOString() } = {}) {
  const out = mergeLibraries(...bothWays(a, b), { now, tombstoneDays: Infinity });
  const old = (at) => Boolean(at) && Date.parse(now) - Date.parse(at) > OLD_MS;
  out.follows = out.follows.filter((f) => !old(f.unfollowed) || f.private || f.progress);
  out.authors = out.authors.filter((x) => !old(x.unfollowed));
  for (const k of ['annotations', 'shelves']) if (out[k] && !(out[k] = out[k].filter((x) => !old(x.deleted))).length) delete out[k];
  return out;
}

// Where to send a reader whose saved entry no longer exists: the next one after its number.
export function placeAfterDeleted(progress, chapters) {
  if (!progress || chapters.some((c) => c.id === progress.entry)) return null;
  return nextAfterDeleted(chapters, progress.number);
}

// Mark an entry finished. Chapters use read_through ("everything up to N is read") when they can,
// so a follow stays small even 1,350 chapters in; everything else goes in the `read` list.
// complete: whether `chapters` is the whole novel (its older chapters may not be loaded). Without them nobody
// can say that everything up to here is read.
export function markRead(lib, address, entry, chapters, { now, title, complete = true }) {
  return withFollow(lib, address, now, (f) => {
    onlyReading(f, { title, now });
    const read = new Set(f.read || []);
    read.add(entry.id);
    f.read = [...read];
    compactRead(f, chapters, complete);
  });
}

function compactRead(f, chapters, complete) {
  const story = chapters.filter((c) => c.type !== 'extra' && typeof c.number === 'number');
  let through = f.read_through;
  if (!complete && !(through !== undefined && story.some((c) => c.number <= through))) return;
  const read = new Set(f.read || []);
  for (const c of story) {
    if (through !== undefined && c.number <= through) {
      read.delete(c.id);
      continue;
    }
    if (!read.has(c.id)) break;
    through = c.number;
    read.delete(c.id);
  }
  if (through !== undefined) f.read_through = through;
  if (read.size) f.read = [...read].sort();
  else delete f.read;
}

export function followAuthor(lib, profile, { name, now }) {
  const out = { ...lib, authors: (lib.authors || []).map((x) => (x.profile === profile ? { ...x } : x)) };
  let a = out.authors.find((x) => x.profile === profile);
  if (!a) out.authors.push((a = { profile }));
  if (name) a.name = name;
  a.followed = now;
  delete a.unfollowed;
  a.updated = now;
  return out;
}

export function unfollowAuthor(lib, profile, { now }) {
  const out = { ...lib, authors: (lib.authors || []).map((x) => (x.profile === profile ? { ...x } : x)) };
  const a = out.authors.find((x) => x.profile === profile);
  if (!a) return lib;
  a.unfollowed = now;
  a.updated = now;
  return out;
}

export const isFollowingAuthor = (lib, profile) => (lib.authors || []).some((a) => a.profile === profile && !a.unfollowed);

// A confirmed move (core 13.2.1): the follow switches to the new address and keeps the old one in `previous`.
// Progress carries over because entry ids don't change (13.2.4).
export function applyMove(lib, oldAddress, newAddress, { now }) {
  const old = findFollow(lib, oldAddress);
  if (!old || old.novel === newAddress) return lib;
  // Someone who already followed it at the new address has two records now: the merge makes them one, and
  // takes marks and shelves along (readers 8.1, 8.13).
  const previous = [...new Set([...(old.previous || []), old.novel])].filter((a) => a !== newAddress).sort();
  const moved = { ...old, novel: newAddress, previous, updated: now };
  const rest = lib.follows.filter((f) => f !== old);
  const merged = mergeCopies({ ...lib, follows: rest }, { follows: [moved], authors: [] }, { now });
  const { exported, app, ...out } = merged;
  return out;
}

// ---------- export and import (readers §5) ----------

// Bookmarks, highlights, notes and shelves go with it (readers §11–12), including removed ones
// (they carry a `deleted` time so other copies learn about the removal).
export function exportLibrary(lib, { now }) {
  const extensions = othersExtensions(lib.extensions);
  return {
    spec: '1.0',
    kind: 'library',
    exported: now,
    app: APP_INFO,
    follows: lib.follows,
    authors: lib.authors || [],
    ...(lib.annotations && lib.annotations.length ? { annotations: lib.annotations } : {}),
    ...(lib.shelves && lib.shelves.length ? { shelves: lib.shelves } : {}),
    ...(lib.catalogs && lib.catalogs.length ? { catalogs: lib.catalogs } : {}), // another app's lists: kept and passed on
    ...(extensions ? { extensions } : {}),
  };
}

// Other apps' extensions are kept and passed on (readers 8.10). This app's own are kept apart (reading
// stats: stats.js; clubs, settings and the rest: backup.js): they go into saved files only, never into
// the Library itself or an account.
const OWN = new Set([STATS_EXTENSION, BACKUP_EXTENSION]);
export function othersExtensions(ext) {
  if (!ext || typeof ext !== 'object' || Array.isArray(ext)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(ext)) if (!OWN.has(k) && /^https:\/\//.test(k)) out[k] = v;
  return Object.keys(out).length ? out : undefined;
}

// Import always MERGES with the current Library (5.3), using the reference merge (§8).
export function importLibrary(lib, incoming, { now }) {
  if (!incoming || incoming.kind !== 'library' || typeof incoming.spec !== 'string') return { error: 'not-a-library' };
  if (!incoming.spec.startsWith('1.')) return { error: 'needs-update' };
  if (!Array.isArray(incoming.follows || [])) return { error: 'not-a-library' };
  const before = new Set(lib.follows.map((f) => f.novel));
  // Marks and shelves merge by id; anything that isn't a proper list with ids is left out.
  const listOf = (x) => (Array.isArray(x) ? x.filter((i) => i && typeof i.id === 'string') : []);
  const catalogs = (Array.isArray(incoming.catalogs) ? incoming.catalogs : []).filter((c) => c && typeof c.url === 'string');
  const merged = mergeCopies(lib, { follows: [], authors: [], ...incoming, annotations: listOf(incoming.annotations), shelves: listOf(incoming.shelves), catalogs }, { now });
  const fresh = merged.follows.filter((f) => !before.has(f.novel) && !(f.previous || []).some((p) => before.has(p)));
  const added = fresh.filter((f) => !f.unfollowed).length;
  const reading = fresh.filter((f) => f.unfollowed && inProgress(f)).length;
  const { exported, app, extensions, ...rest } = merged;
  const kept = othersExtensions(extensions);
  return { library: { ...rest, ...(kept ? { extensions: kept } : {}), follows: merged.follows, authors: merged.authors }, added, reading, total: followedNovels(merged).length };
}

// ---------- the Library home (readers 3.2) ----------

// seen: { ids: [...], locked: [...], turnedFree: [...] } recorded the last time the reader looked at this novel.
// Without a record (e.g. just imported), "new" means published after the reader followed.
export function newEntries(follow, entries, seen) {
  const known = seen && new Set(seen.ids);
  return entries.filter((e) => {
    if (e.removed || isRead(follow, e)) return false;
    if (known) return !known.has(e.id);
    return follow.followed && Date.parse(e.published) > Date.parse(follow.followed);
  });
}

// Unlocked: entries the reader has through their private copy, or that turned free since they last looked.
export function unlockedEntries(follow, entries, seen) {
  const free = new Set((seen && seen.turnedFree) || []);
  return entries.filter((e) => ((e.fromPrivate && e.contentAddress) || (free.has(e.id) && e.access === 'free')) && !e.draft && !e.removed && !isRead(follow, e));
}

// What the reader has seen now. Remembers entries that were locked, to notice when they turn free.
export function updateSeen(seen, entries) {
  const prevLocked = new Set(seen ? seen.locked : []);
  const turnedFree = new Set(seen ? seen.turnedFree || [] : []);
  for (const e of entries) if (prevLocked.has(e.id) && e.access === 'free') turnedFree.add(e.id);
  // Remember every id ever seen: older entries move into archives that aren't always loaded.
  const current = new Set(entries.map((e) => e.id));
  const ids = [...new Set([...(seen ? seen.ids : []), ...current])];
  const locked = new Set([...prevLocked].filter((id) => !current.has(id)));
  for (const e of entries) if (e.access !== 'free') locked.add(e.id);
  return { ids, locked: [...locked], turnedFree: [...turnedFree] };
}

// Being read: followed or not, unless the reader took it out after they last read it.
export const inProgress = (f) => Boolean(f.progress && (!f.unfollowed || Date.parse(f.progress.updated || 0) >= Date.parse(f.unfollowed)));

export function continueReading(lib) {
  return lib.follows
    .filter(inProgress)
    .sort((a, b) => Date.parse(b.progress.updated || 0) - Date.parse(a.progress.updated || 0));
}

export const followedNovels = (lib) => lib.follows.filter((f) => !f.unfollowed);

export { isRead };
