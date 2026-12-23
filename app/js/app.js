// Shared app state, navigation and plain-words messages.
// Words readers see never include "RSS", "feed", "JSON", "spec", "schema" or "URL" (readers 2.1).

import { loadLibrary, saveLibrary, loadLocal, saveLocal, loadSettings, saveSettings, loadStatsRaw } from './store.js';
import * as L from './library.js';
import { loadNovel, setPreviewNovels } from './service.js';
import { kindWords } from './novel.js';
import { canReuse } from './novel-cache.js';
import { afterCheck } from './checker.js';
import { readingStyle, THEME_COLORS } from './reading-settings.js';
import { withDefaults } from './config.js';
import { comingUp } from './author-says.js';
import { withoutTag } from './net.js';

export const state = {
  lib: loadLibrary(),
  local: loadLocal(),
  settings: loadSettings(),
  novels: new Map(), // address -> loaded novel (this visit only)
  config: withDefaults(null), // replaced by config.json at start (main.js)
};

export const now = () => new Date().toISOString();

// Copies nobody could check (permanence 5.2.1a: bundle-view.js) keep this warning on every screen until
// the author's own site confirms the novel.
export const isUnchecked = (address) => Boolean(state.local.unchecked && state.local.unchecked[address]);
export const UNCHECKED_WARNING = "We couldn't check this copy. It may have been changed.";

// Novels opened as previews from a writing desk (views-preview.js) read from this device first.
export function setPreview(address, on) {
  const previews = { ...(state.local.previews || {}) };
  if (on) previews[address] = now();
  else delete previews[address];
  state.local.previews = previews;
  setPreviewNovels(Object.keys(previews));
  state.novels.delete(address);
  saveLocal(state.local);
}
setPreviewNovels(Object.keys(state.local.previews || {}));

// The account sync (views-account.js) listens for changes: fn(reason), reason 'finished' after a chapter.
const libraryListeners = new Set();
export const onLibraryChange = (fn) => libraryListeners.add(fn);
export function updateLibrary(change, { reason = 'change', quiet = false } = {}) {
  state.lib = change(state.lib);
  saveLibrary(state.lib);
  if (!quiet) for (const fn of libraryListeners) fn(reason);
}
export const saveLocalState = () => saveLocal(state.local);

// Where the reader is in a novel, followed or not. Previews keep their place apart from the Library.
export const placeOf = (address) => (L.findFollow(state.lib, address) || {}).progress || state.local.places[address];

// Places in novels the reader didn't follow used to be kept apart, where neither Home, the Library nor
// the backup could see them. They move into the Library, with the chapters finished there.
{
  const moved = L.adoptPlaces(state.lib, state.local.places, { previews: Object.keys(state.local.previews || {}), stats: loadStatsRaw(), meta: state.local.meta });
  if (moved.adopted.length) {
    state.lib = moved.library;
    for (const a of moved.adopted) delete state.local.places[a];
    if (saveLibrary(state.lib)) saveLocal(state.local);
  }
}
// Screens that care (the reading view, the Aa controls) listen for 'osr-settings' with the changed keys.
export function updateSettings(change) {
  const before = state.settings;
  state.settings = { ...before, ...change };
  saveSettings(state.settings);
  applySettings();
  const changed = Object.keys(change).filter((k) => before[k] !== state.settings[k]);
  if (changed.length) window.dispatchEvent(new CustomEvent('osr-settings', { detail: changed }));
}

// Theme, fonts and spacing go on the page as data attributes and CSS variables (reading-settings.js).
export function applySettings() {
  const root = document.documentElement;
  const { vars, attrs } = readingStyle(state.settings);
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null) root.removeAttribute(k);
    else root.setAttribute(k, v);
  }
  // The browser's own bars take the theme's background colour.
  const theme = state.settings.theme;
  const [light, dark] = document.querySelectorAll('meta[name="theme-color"]');
  if (light) light.setAttribute('content', THEME_COLORS[theme] || THEME_COLORS.light);
  if (dark) dark.setAttribute('content', THEME_COLORS[theme] || THEME_COLORS.dark);
}

// ---------- navigation (#/route?key=value) ----------

export function link(route, params = {}) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  return `#/${route}${q ? '?' + q : ''}`;
}
export const go = (route, params) => {
  location.hash = link(route, params);
};
export function currentRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [route, query] = raw.split('?');
  const params = Object.fromEntries(new URLSearchParams(query || ''));
  if (params.a) params.a = withoutTag(params.a);
  return { route: route || 'home', params };
}

// ---------- messages ----------

const MESSAGES = {
  empty: 'Paste a link first.',
  'not-a-link': "That doesn't look like a web link. Links start with https://",
  'not-allowed': "That doesn't look like a web link. Links start with https://",
  'unsupported-link': "This link isn't supported.",
  'no-novel-on-page': "We couldn't find a novel or an author on that page.",
  'not-found': 'Nothing was found at that link. If it worked before, the site may be having trouble. Try again later.',
  'fetch-failed': "Couldn't reach that site. Check your connection and try again.",
  network: "Couldn't reach that site. Check your connection and try again.",
  gone: 'This novel is no longer available.',
  unreadable: "This file couldn't be read. It may be damaged.",
  'needs-update': 'This novel needs a newer version of the app.',
  'private-host-mismatch': "This unlock link isn't from the novel's own site, so it can't be trusted.",
  'private-stopped': 'Your unlock link stopped working. This can happen if it was shared or replaced.',
  'private-unavailable': "Your unlocked chapters couldn't be loaded right now. Try again later.",
  'private-unreadable': "Your unlocked chapters couldn't be read.",
  'archive-altered': 'Some older chapters were changed after they were sealed, so they aren’t shown.',
  'archive-missing': "Some older chapters couldn't be loaded right now.",
  'older-copy': 'This copy is older than one you have already seen, so it may be out of date.',
  'move-loop': 'This novel says it moved, but the moves go round in a circle. Showing the last working address.',
  'too-many-moves': 'This novel has moved too many times in a row. Showing the last working address.',
  'move-target-missing': "This novel says it moved, but the new place couldn't be opened.",
  'bad-move': "This novel says it moved, but the new address is broken.",
  altered: 'This chapter was changed after it was sealed, so it isn’t shown.',
  'seal-broken': 'This was changed after it was sealed, so it isn’t shown. If the author is updating it right now, try again in a few minutes.',
  'seal-not-theirs': 'The seal on this novel isn’t its author’s, so it isn’t shown.',
  locked: 'This chapter is locked.',
  'not-a-library': "This file isn't a Library backup.",
};
export const message = (code) => MESSAGES[code] || 'Something went wrong.';

// ---------- loading novels, remembering what the Library needs ----------

// Reuses this tab's copy only briefly (see novel-cache.js), so new chapters and edits show up
// when the reader opens the novel again. fresh: true always asks the host.
export async function getNovel(address, { withArchives = false, fresh = false } = {}) {
  const have = state.novels.get(address);
  if (canReuse(have, { withArchives, fresh })) return have;
  const follow = L.findFollow(state.lib, address);
  const loaded = await loadNovel(address, { local: state.local, follow, withArchives });
  if (!loaded.error) {
    loaded.loadedAt = Date.now();
    state.novels.set(address, loaded);
    // A fresh download counts as a check, so the Library doesn't ask the host again straight away (core 12.3.1).
    if (!loaded.fromCache) {
      state.local.checks[address] = afterCheck(state.local.checks[address], { ok: true, status: 200 }, loaded.loadedAt, loaded.data);
      // The author's own site answered, so a copy that couldn't be checked is now replaced by the real thing.
      if (state.local.unchecked && !loaded.kept) delete state.local.unchecked[address];
    }
    rememberMeta(address, loaded);
  }
  saveLocalState();
  return loaded;
}

// A small summary of each novel, so the Library home works offline and without re-downloading.
export function rememberMeta(address, loaded) {
  const d = loaded.data;
  const prev = state.local.meta[address] || {};
  state.local.meta[address] = {
    title: d.title,
    kind: d.kind,
    cover: d.cover ? new URL(d.cover, loaded.fetchedAddress || address).href : null,
    cover_alt: d.cover_alt,
    rating: d.rating,
    gone: Boolean(loaded.gone),
    // For searching and sorting the Library (library-tools.js).
    authors: (Array.isArray(d.authors) ? d.authors : []).map((a) => a && typeof a.name === 'string' && a.name).filter(Boolean).slice(0, 5),
    tags: (Array.isArray(d.tags) ? d.tags : []).filter((t) => typeof t === 'string').slice(0, 20),
    updated: typeof d.updated === 'string' ? d.updated : undefined,
    // The next chapters the author promised, for the Library.
    upcoming: comingUp(d).slice(0, 5).map(({ published, type, number, id, access }) => ({ published, type, number, id, access })),
    status: d.status,
    entries: loaded.entries
      ? mergeEntrySummaries(prev.entries, loaded).map((e) => ({
          id: e.id,
          title: e.title,
          label: e.label,
          number: e.number,
          type: e.type,
          access: e.access,
          published: e.published,
          fromPrivate: e.fromPrivate || undefined,
          contentAddress: e.contentAddress ? true : undefined,
          draft: e.draft || undefined,
          removed: e.removed || undefined,
        }))
      : prev.entries || [],
    words: kindWords(d.kind).Many,
  };
}

// Checks usually load only the main file; keep what we learned earlier from archives.
function mergeEntrySummaries(prevEntries = [], loaded) {
  const now = loaded.entries.all;
  if (loaded.archivesLoaded) return now;
  const ids = new Set(now.map((e) => e.id));
  return [...prevEntries.filter((e) => !ids.has(e.id) && e.type !== 'notice'), ...now];
}

// Entry shape the Library logic expects, from the summary.
export const metaEntries = (address) => ((state.local.meta[address] || {}).entries || []).map((e) => ({ ...e, contentAddress: e.contentAddress ? 'yes' : null }));
