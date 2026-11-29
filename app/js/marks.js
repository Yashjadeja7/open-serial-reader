// Bookmarks, highlights, notes (readers §11) and shelves (readers §12).
// Plain functions on the Library, like library.js: each returns a NEW Library.
// Both live in the Library file, so they travel with export, import and sync, and merge by id
// (the later `updated` wins; removing keeps the record with a `deleted` time).

import { findQuote } from './lib/library-merge.js';
import { findFollow } from './library.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

// Random ids (readers §11: "random and unique, made by the app that created it").
export function newId(bytes = 6) {
  const a = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const COLORS = ['yellow', 'green', 'blue', 'pink', 'purple'];
export const colorOf = (a) => (COLORS.includes(a.color) ? a.color : 'yellow'); // unknown colour: the default (11.5)
export const QUOTE_CONTEXT = 64;
export const MAX_QUOTE = 2000;

// The words of a highlight, with up to 64 characters either side to find it again after edits (11.1).
export function makeQuote(text, start, end) {
  // Leave out spaces and line breaks at the edges of the selection.
  while (start < end && /\s/.test(text[start])) start++;
  while (end > start && /\s/.test(text[end - 1])) end--;
  if (end <= start) return null;
  const exact = text.slice(start, end);
  if (exact.length > MAX_QUOTE) return null;
  return { exact, prefix: text.slice(Math.max(0, start - QUOTE_CONTEXT), start), suffix: text.slice(end, end + QUOTE_CONTEXT), start, end };
}

// Where a highlight is in this version of the text: { start, end } or null if the passage changed.
export function locate(text, annotation) {
  if (!annotation.quote) return null;
  const i = findQuote(text, annotation.quote);
  return i < 0 ? null : { start: i, end: i + annotation.quote.exact.length };
}

// ---------- annotations ----------

const list = (lib) => lib.annotations || [];

// The addresses a follow has had, so marks made before a novel moved still show up.
function addressesOf(lib, novel) {
  const f = findFollow(lib, novel);
  return new Set([novel, ...(f ? [f.novel, ...(f.previous || [])] : [])]);
}

export function annotationsFor(lib, novel, entry) {
  const addresses = addressesOf(lib, novel);
  return list(lib).filter((a) => !a.deleted && addresses.has(a.novel) && (entry === undefined || a.entry === entry));
}

export const liveAnnotations = (lib) => list(lib).filter((a) => !a.deleted);

// fields: { novel, entry, type, quote?, paragraph?, position?, note?, color?, revision? }
export function addAnnotation(lib, fields, { now, id = newId() }) {
  const out = clone(lib);
  const a = { id, novel: fields.novel, entry: fields.entry, type: fields.type, created: now, updated: now };
  if (Number.isInteger(fields.revision) && fields.revision >= 1) a.revision = fields.revision;
  if (Number.isInteger(fields.paragraph) && fields.paragraph >= 1) a.paragraph = fields.paragraph;
  if (typeof fields.position === 'number') a.position = Math.min(1, Math.max(0, Math.round(fields.position * 1000) / 1000));
  if (fields.quote) a.quote = { exact: fields.quote.exact, ...(fields.quote.prefix ? { prefix: fields.quote.prefix } : {}), ...(fields.quote.suffix ? { suffix: fields.quote.suffix } : {}) };
  if (fields.type === 'highlight') a.color = COLORS.includes(fields.color) ? fields.color : 'yellow';
  if (fields.note && fields.note.trim()) a.note = fields.note.trim().slice(0, 10000);
  out.annotations = [...list(out), a];
  return { library: out, annotation: a };
}

// changes: { note?, color? }. An empty note removes it (a note-only mark then goes away).
export function updateAnnotation(lib, id, changes, { now }) {
  const out = clone(lib);
  const a = list(out).find((x) => x.id === id);
  if (!a) return lib;
  if ('color' in changes && COLORS.includes(changes.color)) a.color = changes.color;
  if ('note' in changes) {
    const note = (changes.note || '').trim().slice(0, 10000);
    if (note) a.note = note;
    else delete a.note;
    if (a.type === 'note' && !note) a.deleted = now; // a note with no words left is removed
  }
  a.updated = now;
  return out;
}

// Removing keeps the record with a `deleted` time, so other devices learn about it (11.4).
export function deleteAnnotation(lib, id, { now }) {
  const out = clone(lib);
  const a = list(out).find((x) => x.id === id);
  if (!a) return lib;
  a.deleted = now;
  a.updated = now;
  return out;
}

// How to show a mark of a type this app doesn't know: as a note if it has text, else not at all (11.5).
export const shownAs = (a) => (['bookmark', 'highlight', 'note'].includes(a.type) ? a.type : a.note ? 'note' : null);

// ---------- shelves ----------

const shelvesOf = (lib) => lib.shelves || [];
export const liveShelves = (lib) => shelvesOf(lib).filter((s) => !s.deleted);

function slug(name) {
  return (name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'shelf');
}

export function createShelf(lib, name, { now, id }) {
  const clean = String(name || '').trim().slice(0, 100);
  if (!clean) return { library: lib, shelf: null };
  const out = clone(lib);
  const taken = new Set(shelvesOf(out).map((s) => s.id));
  let shelfId = id || slug(clean);
  if (taken.has(shelfId)) shelfId = `${shelfId}-${newId(3)}`;
  const shelf = { id: shelfId, name: clean, novels: [], updated: now };
  out.shelves = [...shelvesOf(out), shelf];
  return { library: out, shelf };
}

function withShelf(lib, id, now, change) {
  const out = clone(lib);
  const s = shelvesOf(out).find((x) => x.id === id && !x.deleted);
  if (!s) return lib;
  change(s);
  s.updated = now;
  return out;
}

export const renameShelf = (lib, id, name, { now }) => (String(name || '').trim() ? withShelf(lib, id, now, (s) => (s.name = String(name).trim().slice(0, 100))) : lib);
export const deleteShelf = (lib, id, { now }) => withShelf(lib, id, now, (s) => (s.deleted = now));
export const addToShelf = (lib, id, novel, { now }) => withShelf(lib, id, now, (s) => (s.novels = [...new Set([...(s.novels || []), novel])]));
export const removeFromShelf = (lib, id, novel, { now }) => withShelf(lib, id, now, (s) => (s.novels = (s.novels || []).filter((n) => n !== novel)));
export const shelvesWith = (lib, novel) => liveShelves(lib).filter((s) => (s.novels || []).includes(novel));

// "Share this shelf": a public reading list (readers §10.4, §12). Only public novel addresses and
// titles: never personal links, reading places or anything else from the Library.
export function shelfAsReadingList(shelf, titles, { now, by }) {
  return {
    spec: '1.0',
    kind: 'list',
    title: shelf.name,
    ...(by ? { by } : {}),
    updated: now,
    items: (shelf.novels || []).filter((n) => /^https:\/\//.test(n)).map((n) => ({ novel: n, ...(titles[n] ? { title: titles[n] } : {}) })),
  };
}
