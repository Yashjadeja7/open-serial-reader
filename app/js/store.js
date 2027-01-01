// Saving things on this device (browser storage). Everything works without an account (readers 1.3).
//   library   the reader's Library, in library.json format
//   local     app notes: check schedule, covers and titles, places in previews, seals of novels only opened
//   lists     each novel's chapters, and which ones the reader has seen (lists.js): in IndexedDB
//   settings  look and feel
//   stats     reading time, words and chapters per day, and the daily goal (stats.js)
//   files     copies of downloaded files, for offline reading: in IndexedDB (file-store.js), which
//             holds far more than localStorage's 5 MB
// Browser storage can be missing or full (private windows); the app then keeps working in memory.

import { emptyLibrary } from './library.js';
import { createFileStore, openDeviceBackend } from './file-store.js';
import { READING_DEFAULTS, normalizeReading } from './reading-settings.js';
import { SPEED, normalizeSpeed } from './autoscroll.js';

const memory = new Map();
const KEY = { library: 'osr.library', local: 'osr.local', settings: 'osr.settings', stats: 'osr.stats' };

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw);
  } catch {
    /* fall through */
  }
  return memory.has(key) ? memory.get(key) : fallback;
}

function write(key, value) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const DEFAULT_SETTINGS = {
  ...READING_DEFAULTS, // theme, font, textSize, lineHeight, width, paragraphs, justify, layout
  showAdult: false,
  pictures: true,
  readNotesAloud: false,
  listenContinue: true, // read-aloud goes on into the next chapter (views-listen.js)
  librarySort: 'recent', // the Library's Following list (library-tools.js)
  libraryFilter: 'all',
  libraryView: 'grid',
  alerts: false, // new-chapter notifications, only after the reader turns them on (alerts.js)
  alertsBadge: true,
  quoteStyle: 'paper', // the look of quote pictures (views-quote.js) // the number of new chapters on the app icon
  voice: '',
  rate: 1,
  currency: '',
  keepScreenOn: true, // while reading, where the browser can (screen.js)
  autoScrollSpeed: SPEED.start, // lines a minute (autoscroll.js)
};

export const loadLibrary = () => read(KEY.library, emptyLibrary());
export const saveLibrary = (lib) => write(KEY.library, lib);

const emptyLocal = () => ({ places: {}, checks: {}, pins: {}, newest: {}, authorNovels: {}, moves: {}, meta: {} });
export const loadLocal = () => ({ ...emptyLocal(), ...read(KEY.local, {}) });
export const saveLocal = (local) => write(KEY.local, local);

export function loadSettings() {
  const s = { ...DEFAULT_SETTINGS, ...read(KEY.settings, {}) };
  return { ...s, ...normalizeReading(s), autoScrollSpeed: normalizeSpeed(s.autoScrollSpeed), keepScreenOn: s.keepScreenOn !== false };
}
export const saveSettings = (s) => write(KEY.settings, s);
export const loadStatsRaw = () => read(KEY.stats, null);
export const saveStatsRaw = (s) => write(KEY.stats, s);

// ---------- offline copies of files (file-store.js: IndexedDB, or memory) ----------

let files = null;
const fileStore = () =>
  (files =
    files ||
    createFileStore({
      backend: openDeviceBackend(),
      legacy: typeof localStorage !== 'undefined' ? localStorage : null,
    }));

// Starts opening the device's storage (and moves copies an older version kept in localStorage).
export const prepareFiles = () => fileStore().ready;

// Keep a copy. Resolves when written; callers don't need to wait, because reads see it at once.
// extra: { novel, entry, owned, updated, hash } (what it belongs to, for "Free up space").
// content: a text, or a picture's bytes.
export const cacheFile = (address, content, extra = {}) => fileStore().save(address, content, extra);
// The copy, or null: { text (or bytes), at, ...extra }.
export const cachedFile = (address) => fileStore().load(address);
export const forgetFile = (address) => fileStore().forget(address);
// novel: only what belongs to that one.
export const savedFiles = (novel) => fileStore().list(novel);
export const removeFiles = (match, novel) => fileStore().removeWhere(match, novel);
export const filesKeptIn = () => fileStore().kind();
export const listStore = () => fileStore().lists;
