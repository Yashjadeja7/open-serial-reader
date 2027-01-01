// Reading without internet: saving a whole novel on this device, and choosing what to remove when
// the reader wants space back. Plain functions; the screens are in views-storage.js.

import { loadChapterText, loadPictureList, keepPictures, picturesKept } from './service.js';
import { eachOf } from './net.js';

// What "Free up space" removes, from the descriptions of saved copies (file-store.js list()):
//   - copies that belong to novels the reader neither follows nor is reading
//   - chapters the reader has finished
// It keeps: novel files of followed novels, unread chapters, anything the reader unlocked (owned),
// and copies that belong to no novel (catalogs and reading lists, needed for searching offline).
export function spaceToFree(infos, { isFollowed, isFinished }) {
  const going = infos.filter((i) => {
    if (!i.novel || i.owned) return false;
    if (!isFollowed(i.novel)) return true;
    return Boolean(i.entry && isFinished(i.novel, i.entry));
  });
  // A picture that a chapter which stays shows too (an end card, for example) stays with it.
  const gone = new Set(going);
  const needed = new Set(infos.filter((i) => i.pictures && !gone.has(i)).flatMap((i) => i.pictures.files));
  return going.filter((i) => i.part !== 'picture' || !needed.has(i.address));
}

// What "Remove" under a novel takes away: the saved copies of these chapters, with their pictures. What the reader
// bought stays, and so does every picture a bought chapter shows, whoever it was saved for.
export function copiesToRemove(infos, chapters) {
  const here = savableChapters(chapters);
  const addresses = new Set(here.map((c) => c.contentAddress));
  const ids = new Set(here.map((c) => c.id));
  const needed = new Set(infos.filter((i) => i.owned).flatMap((i) => [...((i.pictures || {}).files || []), (i.pictureList || {}).address]));
  return infos.filter((i) => (addresses.has(i.address) || (i.part && ids.has(i.entry))) && !i.owned && !needed.has(i.address));
}

// The chapters of a novel that can be saved now: free ones, and ones the reader unlocked.
export const savableChapters = (chapters) => chapters.filter((c) => c.contentAddress);

// A chapter with a picture list, and any chapter of a comic, is saved once its pictures are here too.
const hasPictures = (c, comic) => Boolean(comic || c.pictureList);
function unsaved(chapters, infos, comic) {
  const here = new Map(infos.map((i) => [i.address, i]));
  return savableChapters(chapters).filter((c) => !here.has(c.contentAddress) || (hasPictures(c, comic) && !picturesKept(c, here)));
}

// How many of those already have a copy on this device. infos: saved copies' descriptions.
// comic: the novel is a comic.
export const savedCount = (chapters, infos, { comic = false } = {}) => savableChapters(chapters).length - unsaved(chapters, infos, comic).length;

// What the pictures of the chapters that aren't saved yet take: { bytes, unknown }. unknown: some of them
// don't say, so it's more than that.
export function picturesToSave(chapters, infos, { comic = false } = {}) {
  const todo = unsaved(chapters, infos, comic).filter((c) => hasPictures(c, comic));
  const sizes = todo.map((c) => c.pictureList && c.pictureList.size);
  return { bytes: sizes.reduce((n, s) => n + (s || 0), 0), unknown: sizes.some((s) => !s) };
}

// Download every savable chapter that isn't saved yet, a few at a time (polite to the author's host).
// onProgress(done, total, bytes of pictures so far). Stops early when signal.aborted, or when the device
// is full. Returns { saved, failed, total, full? }.
export async function saveNovelOffline(address, chapters, infos, { onProgress = () => {}, signal, comic = false, load = loadChapterText, keep = keepPictures } = {}) {
  const todo = unsaved(chapters, infos, comic);
  let saved = 0;
  let failed = 0;
  let bytes = 0;
  let full = false;
  const say = () => onProgress(saved + failed, todo.length, bytes);
  say();
  await eachOf(todo, async (c) => {
    if (full || (signal && signal.aborted)) return;
    const got = await load(c, { novel: address });
    let problem = Boolean(got.error || got.fromCache);
    if (!problem && hasPictures(c, comic)) {
      const { error } = await keep(c, { novel: address, text: got.text, signal, onBytes: (n) => ((bytes += n), say()) });
      if (error === 'stopped') return;
      if (error === 'full') full = true;
      problem = Boolean(error);
    }
    if (problem) failed++;
    else saved++;
    say();
  }, 4);
  return { saved, failed, total: todo.length, ...(full ? { full } : {}) };
}

// Quietly keeps the next chapter while the reader is in this one, so "Next" works in a tunnel. Not with
// the browser's data saver on. (A copy that is still the right one isn't loaded again.) Resolves to
// whether it's kept.
export async function saveNext(address, next, { load = loadChapterText, saveData = Boolean(globalThis.navigator && navigator.connection && navigator.connection.saveData) } = {}) {
  if (!next || !next.contentAddress || saveData) return false;
  if ((await load(next, { novel: address })).error) return false;
  if (next.pictureList) await loadPictureList(next, { novel: address }); // so the pictures' space is known at once
  return true;
}
