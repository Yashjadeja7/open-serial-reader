// The reader's Library (readers §3, §5, §8). Plain functions on a library.json object, so they are easy to test.
// Each function returns a NEW library and never changes the one passed in.
//
// What lives where:
//   library  = exactly the library.json format (follows, authors). This is what Export saves.
//   local    = this app's own notes that don't belong in the export: which entries the reader has
//              already seen (for "New chapters"), places in novels they haven't followed, etc.

import { mergeLibraries, isRead } from './lib/library-merge.js';
import { nextAfterDeleted } from './novel.js';
import { STATS_EXTENSION } from './stats.js';

export const APP_INFO = { name: 'Serial Reader (example app)' };

export const emptyLibrary = () => ({ spec: '1.0', kind: 'library', follows: [], authors: [] });
const clone = (x) => JSON.parse(JSON.stringify(x));

export const matches = (follow, address) => follow.novel === address || (follow.previous || []).includes(address);
export const findFollow = (lib, address) => lib.follows.find((f) => matches(f, address)) || null;
export const isFollowing = (lib, address) => {
  const f = findFollow(lib, address);
  return Boolean(f && !f.unfollowed);
};

function withFollow(lib, address, now, change) {
  const out = clone(lib);
  let f = findFollow(out, address);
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

export function setProgress(lib, address, { entry, position, number, now }) {
  return withFollow(lib, address, now, (f) => {
    f.progress = makeProgress({ entry, position, number, now });
  });
}

// Where to send a reader whose saved entry no longer exists: the next one after its number.
export function placeAfterDeleted(progress, chapters) {
  if (!progress || chapters.some((c) => c.id === progress.entry)) return null;
  return nextAfterDeleted(chapters, progress.number);
}

// Mark an entry finished. Chapters use read_through ("everything up to N is read") when they can,
// so a follow stays small even 1,350 chapters in; everything else goes in the `read` list.
export function markRead(lib, address, entry, chapters, { now }) {
  return withFollow(lib, address, now, (f) => {
    const read = new Set(f.read || []);
    read.add(entry.id);
    f.read = [...read];
    compactRead(f, chapters);
  });
}

function compactRead(f, chapters) {
  const story = chapters.filter((c) => c.type !== 'extra' && typeof c.number === 'number');
  let through = f.read_through;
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
  const out = clone(lib);
  out.authors = out.authors || [];
  let a = out.authors.find((x) => x.profile === profile);
  if (!a) out.authors.push((a = { profile }));
  if (name) a.name = name;
  a.followed = now;
  delete a.unfollowed;
  a.updated = now;
  return out;
}

export function unfollowAuthor(lib, profile, { now }) {
  const out = clone(lib);
  const a = (out.authors || []).find((x) => x.profile === profile);
  if (!a) return lib;
  a.unfollowed = now;
  a.updated = now;
  return out;
}

export const isFollowingAuthor = (lib, profile) => (lib.authors || []).some((a) => a.profile === profile && !a.unfollowed);

// A confirmed move (core 13.2.1): the follow switches to the new address and keeps the old one in `previous`.
// Progress carries over because entry ids don't change (13.2.4).
export function applyMove(lib, oldAddress, newAddress, { now }) {
  const out = clone(lib);
  const f = findFollow(out, oldAddress);
  if (!f || f.novel === newAddress) return lib;
  const previous = new Set([...(f.previous || []), f.novel]);
  previous.delete(newAddress);
  f.novel = newAddress;
  f.previous = [...previous].sort();
  f.updated = now;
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
    ...(extensions ? { extensions } : {}),
  };
}

// Other apps' extensions are kept and passed on (readers 8.10). This app's own reading stats are
// kept apart (stats.js): they go into saved files only, never into the Library itself or an account.
export function othersExtensions(ext) {
  if (!ext || typeof ext !== 'object' || Array.isArray(ext)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(ext)) if (k !== STATS_EXTENSION && /^https:\/\//.test(k)) out[k] = v;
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
  const merged = mergeLibraries(lib, { follows: [], authors: [], ...incoming, annotations: listOf(incoming.annotations), shelves: listOf(incoming.shelves) }, { now });
  const added = merged.follows.filter((f) => !before.has(f.novel) && !(f.previous || []).some((p) => before.has(p))).length;
  const { exported, app, extensions, ...rest } = merged;
  const kept = othersExtensions(extensions);
  return { library: { ...rest, ...(kept ? { extensions: kept } : {}), follows: merged.follows, authors: merged.authors }, added, total: merged.follows.length };
}

// ---------- the Library home (readers 3.2) ----------

// seen: { ids: [...], locked: [...], turnedFree: [...] } recorded the last time the reader looked at this novel.
// Without a record (e.g. just imported), "new" means published after the reader followed.
export function newEntries(follow, entries, seen) {
  return entries.filter((e) => {
    if (e.removed || isRead(follow, e)) return false;
    if (seen) return !seen.ids.includes(e.id);
    return follow.followed && Date.parse(e.published) > Date.parse(follow.followed);
  });
}

// Unlocked: entries the reader has through their private copy, or that turned free since they last looked.
export function unlockedEntries(follow, entries, seen) {
  return entries.filter((e) => !isRead(follow, e) && !e.draft && !e.removed && ((e.fromPrivate && e.contentAddress) || (seen && (seen.turnedFree || []).includes(e.id) && e.access === 'free')));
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

export function continueReading(lib) {
  return lib.follows
    .filter((f) => !f.unfollowed && f.progress)
    .sort((a, b) => Date.parse(b.progress.updated || 0) - Date.parse(a.progress.updated || 0));
}

export const followedNovels = (lib) => lib.follows.filter((f) => !f.unfollowed);

export { isRead };
