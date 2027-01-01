// Offline copies of downloaded files (novel files, chapters, older-chapter files, catalogs), kept on
// this device so reading works without internet (readers 4.1).
//
// Copies live in IndexedDB, which holds hundreds of megabytes; the Library and settings stay in
// localStorage (store.js), which only holds about 5 MB. Older versions of the app kept copies in
// localStorage too: they are moved here once, the first time the app starts.
// Where IndexedDB is missing or refuses to open (some private windows, tests), copies are kept in
// memory for this visit only, and everything still works.
//
// Each copy: { address, text, at (saved, ms), size (bytes), novel? (the followed address it belongs to),
//              entry? (chapter id), ...extra (e.g. updated and hash for older-chapter files) }
// A picture has `bytes` (its file, exactly as it came) instead of `text`.
//
// The same database keeps the app's chapter lists (lists.js): notes about novels, not copies of files, so
// they don't count as saved copies and "Free up space" leaves them alone.

export const LEGACY_PREFIX = 'osr.file:';
const DB_NAME = 'serial-reader';
const DB_VERSION = 2; // 2: the lists, and finding a novel's copies without reading all of them
const encoder = new TextEncoder();
export const byteSize = (text) => encoder.encode(text).length;

const isQuotaError = (e) => Boolean(e && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22));

// ---------- backends: get / put / remove / infos ----------

// A copy's content, and what is known about it.
const apart = ({ text, bytes, ...info }) => [text === undefined ? { bytes } : { text }, info];
const infoOf = (record) => apart(record)[1];

export function memoryBackend() {
  const map = new Map();
  const lists = new Map();
  return {
    kind: 'memory',
    lists: { all: async () => [...lists], put: async (key, text) => void lists.set(key, text), remove: async (key) => void lists.delete(key) },
    async get(address) {
      return map.get(address);
    },
    async put(record) {
      map.set(record.address, record);
    },
    async remove(addresses) {
      for (const a of addresses) map.delete(a);
    },
    async infos() {
      return [...map.values()].map(infoOf);
    },
    async infosOf(novel) {
      return [...map.values()].filter((r) => r.novel === novel).map(infoOf);
    },
  };
}

// Texts and their small descriptions are kept apart, so listing what's saved never reads every text.
function idbBackend(db) {
  const done = (tx) =>
    new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  return {
    kind: 'device',
    lists: {
      async all() {
        const tx = db.transaction('lists', 'readonly');
        const keys = tx.objectStore('lists').getAllKeys();
        const texts = tx.objectStore('lists').getAll();
        await done(tx);
        return keys.result.map((k, i) => [k, texts.result[i]]);
      },
      async put(key, text) {
        const tx = db.transaction('lists', 'readwrite');
        tx.objectStore('lists').put(text, key);
        await done(tx);
      },
      async remove(key) {
        const tx = db.transaction('lists', 'readwrite');
        tx.objectStore('lists').delete(key);
        await done(tx);
      },
    },
    async get(address) {
      const tx = db.transaction(['texts', 'info'], 'readonly');
      const t = tx.objectStore('texts').get(address);
      const i = tx.objectStore('info').get(address);
      await done(tx);
      return t.result && i.result ? { ...i.result, ...t.result } : undefined;
    },
    async put(record) {
      const [content, info] = apart(record);
      const tx = db.transaction(['texts', 'info'], 'readwrite');
      tx.objectStore('texts').put({ address: record.address, ...content });
      tx.objectStore('info').put(info);
      await done(tx);
    },
    async remove(addresses) {
      const tx = db.transaction(['texts', 'info'], 'readwrite');
      for (const a of addresses) {
        tx.objectStore('texts').delete(a);
        tx.objectStore('info').delete(a);
      }
      await done(tx);
    },
    async infos() {
      const tx = db.transaction('info', 'readonly');
      const all = tx.objectStore('info').getAll();
      await done(tx);
      return all.result || [];
    },
    async infosOf(novel) {
      const tx = db.transaction('info', 'readonly');
      const all = tx.objectStore('info').index('novel').getAll(novel);
      await done(tx);
      return all.result || [];
    },
  };
}

// Opens the device's database, or gives up after a few seconds (some browsers never answer in private windows).
export function openDeviceBackend({ idb = typeof indexedDB !== 'undefined' ? indexedDB : null, timeout = 4000 } = {}) {
  if (!idb) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeout);
    const finish = (v) => {
      clearTimeout(timer);
      resolve(v);
    };
    let req;
    try {
      req = idb.open(DB_NAME, DB_VERSION);
    } catch {
      return finish(null);
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('texts')) db.createObjectStore('texts', { keyPath: 'address' });
      const info = db.objectStoreNames.contains('info') ? req.transaction.objectStore('info') : db.createObjectStore('info', { keyPath: 'address' });
      if (!info.indexNames.contains('novel')) info.createIndex('novel', 'novel');
      if (!db.objectStoreNames.contains('lists')) db.createObjectStore('lists');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close(); // let a newer version of the app in another tab upgrade
      finish(idbBackend(db));
    };
    req.onerror = () => finish(null);
    req.onblocked = () => finish(null);
  });
}

// ---------- the store ----------

// backend: a promise of a backend (or null for memory). legacy: localStorage-like, for the one-time move.
export function createFileStore({ backend, legacy = null, now = () => Date.now() } = {}) {
  const pending = new Map(); // saved but not yet written: reads see them straight away
  const overflow = new Map(); // couldn't be written at all (device full): kept for this visit
  const ready = Promise.resolve(backend)
    .catch(() => null)
    .then(async (b) => {
      const use = b || memoryBackend();
      if (legacy) await moveFromLegacy(use, legacy);
      return use;
    });

  async function putWithRoom(b, record) {
    try {
      await b.put(record);
      return true;
    } catch (e) {
      // A picture never pushes out the chapters that are here: whoever saves it says that there's no room.
      if (!isQuotaError(e) || record.bytes) return false;
    }
    // Device full: drop the oldest third of the copies (never this one) and try once more.
    const infos = (await b.infos()).filter((i) => i.address !== record.address).sort((x, y) => (x.at || 0) - (y.at || 0));
    await b.remove(infos.slice(0, Math.ceil(infos.length / 3)).map((i) => i.address));
    try {
      await b.put(record);
      return true;
    } catch {
      return false;
    }
  }

  const store = {
    ready,
    lists: ready.then((b) => b.lists),
    async kind() {
      return (await ready).kind;
    },

    // Never throws. Resolves once the copy is written (callers may ignore it: reads see it at once).
    // content: a text, or a picture's bytes. (Bytes that are a part of something bigger are copied out:
    // the database would keep all of it.)
    async save(address, content, extra = {}) {
      const isText = typeof content === 'string';
      const record = { ...extra, address, ...(isText ? { text: content } : { bytes: content.slice() }), at: now(), size: isText ? byteSize(content) : content.length };
      pending.set(address, record);
      const b = await ready;
      const ok = await putWithRoom(b, record);
      if (pending.get(address) === record) pending.delete(address);
      if (ok) overflow.delete(address);
      else overflow.set(address, record);
      return ok;
    },

    async load(address) {
      if (pending.has(address)) return pending.get(address);
      if (overflow.has(address)) return overflow.get(address);
      const b = await ready;
      try {
        return (await b.get(address)) || null;
      } catch {
        return null;
      }
    },

    async forget(addresses) {
      const list = [].concat(addresses);
      for (const a of list) {
        pending.delete(a);
        overflow.delete(a);
      }
      const b = await ready;
      try {
        await b.remove(list);
      } catch {
        /* nothing to do */
      }
    },

    // Descriptions of every copy, or of one novel's (no texts).
    async list(novel) {
      const b = await ready;
      let infos = [];
      try {
        infos = await (novel ? b.infosOf(novel) : b.infos());
      } catch {
        /* treat as empty */
      }
      const seen = new Set(infos.map((i) => i.address));
      for (const m of [pending, overflow]) for (const [a, r] of m) if (!seen.has(a) && (!novel || r.novel === novel)) infos.push(infoOf(r));
      return infos;
    },

    // Remove every copy (or only one novel's) whose description matches; returns { count, bytes } freed.
    async removeWhere(match, novel) {
      const gone = (await store.list(novel)).filter(match);
      if (gone.length) await store.forget(gone.map((i) => i.address));
      return { count: gone.length, bytes: gone.reduce((n, i) => n + (i.size || 0), 0) };
    },
  };
  return store;
}

// The one-time move of copies an older version kept in localStorage. Each copy is removed from
// localStorage only after it is safely written here.
async function moveFromLegacy(backend, legacy) {
  let keys;
  try {
    keys = [];
    for (let i = 0; i < legacy.length; i++) {
      const k = legacy.key(i);
      if (k && k.startsWith(LEGACY_PREFIX)) keys.push(k);
    }
  } catch {
    return;
  }
  for (const k of keys) {
    try {
      const value = JSON.parse(legacy.getItem(k));
      if (value && typeof value.text === 'string') {
        const { text, at, ...extra } = value;
        await backend.put({ ...extra, address: k.slice(LEGACY_PREFIX.length), text, at: at || 0, size: byteSize(text) });
      }
      legacy.removeItem(k);
    } catch {
      /* leave it where it is; try again next time */
    }
  }
}

// ---------- summaries for Settings ----------

// infos: from store.list(). Groups copies by the novel they belong to (others: catalogs, lists, profiles).
export function usageSummary(infos) {
  const byNovel = new Map();
  let bytes = 0;
  for (const i of infos) {
    bytes += i.size || 0;
    const key = i.novel || '';
    const g = byNovel.get(key) || { novel: key || null, count: 0, bytes: 0 };
    g.count++;
    g.bytes += i.size || 0;
    byNovel.set(key, g);
  }
  return { count: infos.length, bytes, novels: [...byNovel.values()].sort((a, b) => b.bytes - a.bytes) };
}

// Sizes in plain words: "850 KB", "12.4 MB".
export function formatBytes(n) {
  if (!n || n < 1000) return n ? `${n} bytes` : 'nothing';
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1000;
  let u = 0;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u++;
  }
  return `${v >= 100 || u === 0 ? Math.round(v) : Math.round(v * 10) / 10} ${units[u]}`;
}
