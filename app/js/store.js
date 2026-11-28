// Saving things on this device (browser storage). Everything works without an account (readers 1.8).
//   library   the reader's Library, in library.json format
//   local     app notes: seen entries, places in unfollowed novels, check schedule, pinned keys
//   settings  look and feel
//   files     copies of downloaded files, for offline reading
// Browser storage can be missing or full (private windows); the app then keeps working in memory.

import { emptyLibrary } from './library.js';

const memory = new Map();
const KEY = { library: 'osr.library', local: 'osr.local', settings: 'osr.settings' };
const FILE_PREFIX = 'osr.file:';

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
  theme: 'system', // system | light | dark
  textSize: 1, // multiplier
  showAdult: false,
  pictures: true,
  readNotesAloud: false,
  voice: '',
  rate: 1,
  currency: '',
};

export const loadLibrary = () => read(KEY.library, emptyLibrary());
export const saveLibrary = (lib) => write(KEY.library, lib);

const emptyLocal = () => ({ seen: {}, places: {}, checks: {}, pins: {}, newest: {}, authorNovels: {}, moves: {}, meta: {} });
export const loadLocal = () => ({ ...emptyLocal(), ...read(KEY.local, {}) });
export const saveLocal = (local) => write(KEY.local, local);

export const loadSettings = () => ({ ...DEFAULT_SETTINGS, ...read(KEY.settings, {}) });
export const saveSettings = (s) => write(KEY.settings, s);

// ---------- offline copies of files ----------

export function cacheFile(address, text, extra = {}) {
  const value = { text, at: Date.now(), ...extra };
  if (write(FILE_PREFIX + address, value)) return;
  // Storage full: drop the oldest copies and try once more.
  try {
    const items = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k.startsWith(FILE_PREFIX)) items.push([k, JSON.parse(localStorage.getItem(k)).at || 0]);
    }
    items.sort((a, b) => a[1] - b[1]);
    for (const [k] of items.slice(0, Math.ceil(items.length / 3))) localStorage.removeItem(k);
    localStorage.setItem(FILE_PREFIX + address, JSON.stringify(value));
  } catch {
    /* keep it in memory only */
  }
}

export const cachedFile = (address) => read(FILE_PREFIX + address, null);

export function forgetFile(address) {
  memory.delete(FILE_PREFIX + address);
  try {
    localStorage.removeItem(FILE_PREFIX + address);
  } catch {
    /* ignore */
  }
}
