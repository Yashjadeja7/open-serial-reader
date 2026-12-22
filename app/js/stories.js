// The stories this app knows about, for Home, First lines and Discover: every catalog the reader added,
// kept on this device (spec 8-discovery.md), so browsing works offline and nobody sees what is looked for.

import { toast } from './dom.js';
import { state, now, saveLocalState } from './app.js';
import { loadCatalog, indexFrom } from './catalogs.js';
import { getProfile } from './service.js';
import { cacheFile, cachedFile } from './store.js';
import { parseJson } from './net.js';
import { WORDS_PER_MINUTE } from './novel.js';

const CATALOG_MESSAGES = {
  'not-a-link': "That doesn't look like a web link.",
  'not-found': 'Nothing was found at that link.',
  'fetch-failed': "Couldn't reach that site. Check your connection and try again.",
  'not-a-catalog': "That link isn't a catalog.",
  'needs-update': 'This catalog needs a newer version of the app.',
  'catalog-signature-failed': "This catalog has been changed since its maintainer published it, so it wasn't added.",
  'catalog-key-changed': "This catalog is signed by someone other than expected, so it wasn't added.",
  'catalog-unsigned': "This catalog should be signed but isn't, so it wasn't added.",
  'catalog-cannot-check': "The catalog's maintainer page couldn't be reached to check it. Try again later.",
  'catalog-older': 'This is an older version of a catalog you already have, so it was kept as it is.',
};
export const catalogMessage = (code) => CATALOG_MESSAGES[code] || 'Something went wrong.';

export const savedCatalogs = () => (state.local.catalogs = state.local.catalogs || {});

export async function addCatalog(linkText) {
  const r = await loadCatalog(linkText, { local: state.local, getProfile });
  if (r.error) return r;
  cacheFile(r.address, r.text);
  cacheFile(r.address + '#parts', JSON.stringify({ parts: r.parts }));
  savedCatalogs()[r.address] = { link: r.link, name: r.catalog.name || new URL(r.address).hostname, maintainer: r.catalog.maintainer && r.catalog.maintainer.name, signed: r.signed, updated: r.catalog.updated, total: r.catalog.total ?? (r.catalog.items || []).length, checked: now() };
  saveLocalState();
  return r;
}

async function catalogsOnDevice() {
  const out = [];
  for (const address of Object.keys(savedCatalogs())) {
    const copy = await cachedFile(address);
    const catalog = copy && parseJson(copy.text);
    if (!catalog) continue;
    const stored = parseJson(((await cachedFile(address + '#parts')) || { text: '{}' }).text);
    out.push({ address, catalog, parts: (stored && Array.isArray(stored.parts) && stored.parts) || [] });
  }
  return out;
}

// Catalogs the app comes with (config.json), added once. If none could be fetched (no connection), it
// tries again on the next screen that needs them.
let seeding = null;
async function seedCatalogs() {
  if (state.local.catalogsSeeded) return;
  const links = (state.config && Array.isArray(state.config.catalogs) && state.config.catalogs) || [];
  let reached = !links.length;
  for (const l of links) {
    const r = await addCatalog(l);
    if (r.error !== 'fetch-failed') reached = true;
  }
  if (!reached) return (seeding = null);
  state.local.catalogsSeeded = true;
  saveLocalState();
}

// Re-check added catalogs at most once an hour (they change rarely).
async function refreshAll() {
  for (const [address, meta] of Object.entries(savedCatalogs())) {
    if (meta.checked && Date.now() - Date.parse(meta.checked) < 3600e3) continue;
    const r = await addCatalog(meta.link || address);
    if (r.error && r.error !== 'fetch-failed') toast(`${meta.name}: ${catalogMessage(r.error)}`);
  }
}

// Every story, as one index searched on the device. onChange runs if fresh copies brought something new.
export async function loadStories(onChange) {
  if (!seeding) seeding = seedCatalogs();
  await seeding;
  const catalogs = await catalogsOnDevice();
  if (onChange) {
    const before = JSON.stringify(savedCatalogs(), (k, v) => (k === 'checked' ? undefined : v));
    refreshAll().then(() => JSON.stringify(savedCatalogs(), (k, v) => (k === 'checked' ? undefined : v)) !== before && onChange());
  }
  return indexFrom(catalogs);
}

// One copy of each story, however many sites carry it (the same title by the same author).
export function oneOfEach(items) {
  const seen = new Set();
  return items.filter((i) => {
    const key = `${i.title}|${(i.authors || [])[0]}`.toLowerCase();
    return !seen.has(key) && seen.add(key);
  });
}

// ---------- how long a story takes ----------

export const minutesOf = (item) => (typeof item.words === 'number' && item.words > 0 ? Math.max(1, Math.round(item.words / WORDS_PER_MINUTE)) : null);
export const longTime = (minutes) => (minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`);

// "How long have you got?"
export const TIMES = [
  ['break', 'Under an hour', 0, 60],
  ['evening', 'An evening', 60, 240],
  ['weekend', 'A weekend', 240, 600],
  ['long', 'A long one', 600, Infinity],
];
export function fitsTime(item, name) {
  const t = TIMES.find(([id]) => id === name);
  const m = minutesOf(item);
  return !t || (m !== null && m >= t[2] && m < t[3]);
}

// ---------- genres ----------

const GENRES = {
  'science fiction': ['g-scifi', '#4b2fd6', '#fff'],
  fantasy: ['g-fantasy', '#0b6e5f', '#fff'],
  mystery: ['g-mystery', '#ffc42e', '#111'],
  horror: ['g-horror', '#111111', '#fff'],
  romance: ['g-romance', '#ff5d7d', '#111'],
  adventure: ['g-adventure', '#ff7a1f', '#111'],
  comedy: ['g-comedy', '#ffe02e', '#111'],
  gothic: ['g-gothic', '#4a1240', '#fff'],
  classic: ['g-classic', '#d9f25c', '#111'],
  children: ['g-children', '#7fd6ff', '#111'],
  coastal: ['g-coastal', '#1257b8', '#fff'],
  detective: ['g-detective', '#c9301c', '#fff'],
  ghosts: ['g-ghosts', '#d6c8ff', '#111'],
};
const SPARE = [['#1257b8', '#fff'], ['#ff7a1f', '#111'], ['#0b6e5f', '#fff'], ['#d6c8ff', '#111'], ['#c9301c', '#fff'], ['#7fd6ff', '#111']];
export function genreLook(tag, n = 0) {
  const known = GENRES[String(tag).toLowerCase()];
  if (known) return known;
  const [back, ink] = SPARE[n % SPARE.length];
  return ['g-other', back, ink];
}

// The same shuffled order all day, a new one tomorrow.
export function shuffled(items, seed = Math.floor(Date.now() / 864e5)) {
  let n = seed >>> 0 || 1;
  const rand = () => ((n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
