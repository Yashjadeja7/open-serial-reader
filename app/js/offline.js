// Reading without internet: saving a whole novel on this device, and choosing what to remove when
// the reader wants space back. Plain functions; the screens are in views-storage.js.

import { loadChapterText } from './service.js';
import { cachedFile } from './store.js';

// What "Free up space" removes, from the descriptions of saved copies (file-store.js list()):
//   - copies that belong to novels the reader neither follows nor is reading
//   - chapters the reader has finished
// It keeps: novel files of followed novels, unread chapters, anything the reader unlocked (owned),
// and copies that belong to no novel (catalogs and reading lists, needed for searching offline).
export function spaceToFree(infos, { isFollowed, isFinished }) {
  return infos.filter((i) => {
    if (!i.novel || i.owned) return false;
    if (!isFollowed(i.novel)) return true;
    return Boolean(i.entry && isFinished(i.novel, i.entry));
  });
}

// The chapters of a novel that can be saved now: free ones, and ones the reader unlocked.
export const savableChapters = (chapters) => chapters.filter((c) => c.contentAddress);

// How many of those already have a copy on this device. infos: saved copies' descriptions.
export function savedCount(chapters, infos) {
  const have = new Set(infos.map((i) => i.address));
  return savableChapters(chapters).filter((c) => have.has(c.contentAddress)).length;
}

// Download every savable chapter that isn't saved yet, one at a time (polite to the author's host).
// onProgress(done, total). Stops early when signal.aborted. Returns { saved, failed }.
export async function saveNovelOffline(address, chapters, infos, { onProgress = () => {}, signal, load = loadChapterText } = {}) {
  const have = new Set(infos.map((i) => i.address));
  const todo = savableChapters(chapters).filter((c) => !have.has(c.contentAddress));
  let saved = 0;
  let failed = 0;
  onProgress(0, todo.length);
  for (const c of todo) {
    if (signal && signal.aborted) break;
    const got = await load(c, { novel: address });
    if (got.error || got.fromCache) failed++;
    else saved++;
    onProgress(saved + failed, todo.length);
  }
  return { saved, failed, total: todo.length };
}

// Quietly keeps the next chapter while the reader is in this one, so "Next" works in a tunnel. Not with
// the browser's data saver on, and not again when there's a copy already. Resolves to whether it's kept.
export async function saveNext(address, next, { load = loadChapterText, saved = cachedFile, saveData = Boolean(globalThis.navigator && navigator.connection && navigator.connection.saveData) } = {}) {
  if (!next || !next.contentAddress || saveData) return false;
  if (await saved(next.contentAddress)) return true;
  return !(await load(next, { novel: address })).error;
}
