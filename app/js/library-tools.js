// Finding things in a big Library: search, sort and filters for the novels a reader follows.
// Rules only; the Library screen (views-library.js) draws them and remembers the choices.

import { isRead, newEntries } from './library.js';

export const SORTS = [
  ['recent', 'Recently read'],
  ['updated', 'Recently updated'],
  ['title', 'Title'],
  ['unread', 'Most left to read'],
  ['followed', 'Recently followed'],
];
export const FILTERS = [
  ['all', 'All'],
  ['new', 'New chapters'],
  ['reading', 'Reading'],
  ['not-started', 'Not started'],
  ['finished', 'Finished'],
];
export const VIEWS = ['grid', 'list'];

const time = (x) => (x ? Date.parse(x) || 0 : 0);

// One followed novel, with what the Library shows about it.
// meta: what this device remembers about the novel (title, authors, tags, updated, gone).
// entries: its entry summaries; seen: what the reader had seen when they last looked.
export function libraryRow(f, meta = {}, entries = [], seen) {
  const story = entries.filter((e) => e.type !== 'notice' && !e.removed && !e.draft);
  const read = story.filter((e) => isRead(f, e)).length;
  const fresh = newEntries(f, entries, seen).filter((e) => e.type !== 'notice').length;
  const latest = story.reduce((m, e) => Math.max(m, time(e.published)), 0);
  return {
    novel: f.novel,
    title: meta.title || f.title || f.novel,
    authors: Array.isArray(meta.authors) ? meta.authors : [],
    tags: Array.isArray(meta.tags) ? meta.tags : [],
    total: story.length,
    read,
    unread: story.length - read,
    fresh,
    progress: story.length ? Math.round((read / story.length) * 100) : null,
    started: read > 0 || Boolean(f.progress),
    lastRead: f.progress ? f.progress.updated || null : null,
    updated: Math.max(time(meta.updated), latest) || 0,
    followed: f.followed || null,
    gone: Boolean(meta.gone),
  };
}

export function stateOf(row) {
  if (row.total && row.read >= row.total) return 'finished';
  if (row.started) return 'reading';
  return 'not-started';
}

export function passes(row, filter) {
  if (filter === 'new') return row.fresh > 0;
  if (filter === 'reading' || filter === 'not-started' || filter === 'finished') return stateOf(row) === filter;
  return true;
}

const fold = (s) => String(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Every word of the search must be in the title, an author's name or a tag.
export function matches(row, query) {
  const words = fold(query || '').split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold([row.title, ...row.authors, ...row.tags].join(' '));
  return words.every((w) => hay.includes(w));
}

// Titles sort the way shelves do, without a leading "The", "A" or "An".
const sortTitle = (t) => String(t).replace(/^(the|a|an)\s+/i, '');
const byTitle = (a, b) => sortTitle(a.title).localeCompare(sortTitle(b.title), undefined, { sensitivity: 'base', numeric: true });
const SORTERS = {
  recent: (a, b) => time(b.lastRead) - time(a.lastRead) || time(b.followed) - time(a.followed) || byTitle(a, b),
  updated: (a, b) => b.updated - a.updated || byTitle(a, b),
  title: byTitle,
  unread: (a, b) => b.unread - a.unread || byTitle(a, b),
  followed: (a, b) => time(b.followed) - time(a.followed) || byTitle(a, b),
};

export function arrange(rows, { query = '', sort = 'recent', filter = 'all' } = {}) {
  return rows.filter((r) => passes(r, filter) && matches(r, query)).sort(SORTERS[sort] || SORTERS.recent);
}

// How many novels each filter would show (for the filter buttons), with the search applied.
export function filterCounts(rows, query = '') {
  const found = rows.filter((r) => matches(r, query));
  return Object.fromEntries(FILTERS.map(([id]) => [id, found.filter((r) => passes(r, id)).length]));
}
