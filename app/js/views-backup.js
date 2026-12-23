// The backup file (readers §5): the Library in the format every Open Serial app reads, with this app's
// own things beside it (reading stats: stats.js; clubs, seals, settings: backup.js).

import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { state, now, message, updateLibrary, updateSettings, getNovel, saveLocalState } from './app.js';
import * as L from './library.js';
import { parseJson } from './net.js';
import { DEFAULT_SETTINGS } from './store.js';
import { STATS_EXTENSION } from './stats.js';
import { exportStats, importStats } from './views-stats.js';
import { BACKUP_EXTENSION, exportApp, importApp, importWords } from './backup.js';
import { checkFollowed } from './views-library.js';

export function backupSection(redraw, said = '') {
  const status = h('p', { role: 'status' }, said);
  const runs = Object.values(state.local.clubs || {}).some((c) => c && c.key);
  return h(
    'section',
    { class: 'backup' },
    h('p', {}, `One file with everything you have here: your stories and places, finished chapters, highlights, notes, shelves, clubs${runs ? ' (with the keys to the ones you run)' : ''}, reading days and settings.`),
    h('p', {}, 'On another phone or computer, open Serial Reader there and add the file on this same page. It adds to what is there and never removes anything.'),
    h('p', { class: 'warning' }, 'Keep it to yourself, like a password: whoever has it can read the chapters you bought', runs ? ' and run your clubs' : '', '.'),
    h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'primary', onclick: saveFile }, icon('download'), 'Save a backup'), h('label', { class: 'button' }, 'Add a backup', h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', onchange: (ev) => addFile(ev.target.files[0], status, redraw) }))),
    status,
  );
}

// Everything, as the text of library.json.
export function backupText() {
  const base = L.exportLibrary(state.lib, { now: now() });
  return JSON.stringify({ ...base, extensions: { ...(base.extensions || {}), [STATS_EXTENSION]: exportStats(), [BACKUP_EXTENSION]: exportApp(state.local, state.settings) } }, null, 2) + '\n';
}

function saveFile() {
  const a = h('a', { href: URL.createObjectURL(new Blob([backupText()], { type: 'application/json' })), download: 'library.json' });
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
}

async function addFile(file, status, redraw) {
  if (!file) return;
  const incoming = parseJson(await file.text());
  const marksBefore = new Set((state.lib.annotations || []).map((a) => a.id));
  const result = L.importLibrary(state.lib, incoming, { now: now() });
  if (result.error) return clear(status, h('span', { class: 'problem' }, message(result.error)));
  const extensions = incoming.extensions || {};
  importStats(extensions[STATS_EXTENSION]);
  const app = importApp(state.local, state.settings, extensions[BACKUP_EXTENSION], DEFAULT_SETTINGS);
  state.local = app.local;
  saveLocalState();
  updateSettings(app.settings);
  // Import merges, never replaces (5.3).
  const before = new Map(state.lib.follows.map((f) => [f.novel, f.private]));
  updateLibrary(() => result.library);
  state.novels.clear();
  const marks = (state.lib.annotations || []).filter((a) => !a.deleted && !marksBefore.has(a.id)).length;
  const said = importWords({ ...result, marks, clubs: app.clubs, lists: app.lists });
  clear(status, 'Adding…');
  // Load novels that are new, or whose personal link just arrived, so titles and covers are right straight away.
  const list = state.lib.follows.filter((f) => !f.unfollowed || L.inProgress(f));
  for (const f of list) if (!before.has(f.novel) || before.get(f.novel) !== f.private) await getNovel(f.novel, { fresh: true, withArchives: Boolean(f.progress) });
  await checkFollowed(false);
  redraw(said);
}
