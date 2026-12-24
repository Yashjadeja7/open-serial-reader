// What this device remembers about each novel's chapters: a line per chapter, and which ones the reader has
// seen. The Library, Home and "New chapters" work from this, without asking anybody and without internet.
//
// A long novel's list is bigger than everything else the app notes down, so the lists live in IndexedDB,
// one record per novel, as text. All texts are read once at the start. A list is only taken apart when a
// screen asks for it, and only written again when it changed.

import { listStore } from './store.js';

const texts = new Map(); // address -> the saved text
const open = new Map(); // address -> { entries, seen }
const NONE = Object.freeze({ entries: Object.freeze([]), seen: undefined });
let saveTo = null;

// old: { address: { entries?, seen? } } from versions that kept these in localStorage.
export async function loadLists(old = {}, store = listStore()) {
  const s = await store;
  try {
    for (const [address, text] of await s.all()) if (!texts.has(address) && !open.has(address)) texts.set(address, text);
  } catch {
    /* start with none: they come back with the next check */
  }
  saveTo = s;
  for (const address of waiting) write(address);
  waiting.clear();
  for (const [address, list] of Object.entries(old)) if (!hasList(address)) setList(address, list);
}

export const hasList = (address) => open.has(address) || texts.has(address);

function read(address) {
  if (open.has(address)) return open.get(address);
  if (!texts.has(address)) return NONE;
  let list = NONE;
  try {
    const v = JSON.parse(texts.get(address));
    list = { entries: Array.isArray(v.entries) ? v.entries : [], seen: v.seen };
  } catch {
    /* damaged: as if there were none */
  }
  open.set(address, list);
  texts.delete(address);
  return list;
}

// The chapters, as the Library knows them (see rememberMeta in app.js). Never change the array you get.
export const entriesOf = (address) => read(address).entries;
// What the reader had seen when they last looked: { ids, locked, turnedFree } (library.js), or undefined.
export const seenOf = (address) => read(address).seen;

const waiting = new Set();
function write(address) {
  if (!saveTo) return void waiting.add(address);
  const list = open.get(address);
  (list ? saveTo.put(address, JSON.stringify(list)) : saveTo.remove(address)).catch(() => {});
}
export function setList(address, change) {
  open.set(address, { ...read(address), ...change });
  write(address);
}
export function dropList(address) {
  open.delete(address);
  texts.delete(address);
  write(address);
}
// A novel moved: its list goes along.
export function moveList(from, to) {
  if (hasList(from) && !hasList(to)) setList(to, read(from));
  dropList(from);
}
