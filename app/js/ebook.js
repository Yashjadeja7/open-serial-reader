// "Download as e-book": the chapters this reader can open, as one EPUB 3 file that any e-reader opens
// (Kobo, Apple Books, Google Play Books, Kindle through "Send to Kindle", Calibre…), made on the device
// with the standard's reference builder (lib/epub.js).
//
//   - In it: chapters and side stories the reader can open (free ones, and ones they unlocked), in
//     reading order, with volumes, the author's notes, the cover and the pictures chapters use.
//   - Chapters the author removed that the reader bought (monetization 6.9) are theirs to keep: in their
//     usual place, with the same line as in the app under the heading.
//   - Never in it: locked chapters the reader doesn't have (the book's first page says how many were
//     left out), drafts and news.
//   - Pictures only from each chapter's own site, as on screen. Chapter text goes through the reference
//     parser and is written out from its structure, never passed through as markup.
//   - The book's "read online" link is the novel's public page: never a personal link.
// Plain functions with the loading passed in, so tests run them in Node; views-ebook.js has the button.

import { buildEpub, epubFileName } from './lib/epub.js';
import { parse, parseNote } from './lib/serial-markdown.js';
import { entryLabel, notePosition, textDirection, kindWords } from './novel.js';

export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;
export const MAX_BOOK_PICTURE_BYTES = 80 * 1024 * 1024;

const resolve = (link, base) => {
  try {
    return new URL(link, base).href;
  } catch {
    return null;
  }
};
const sameOrigin = (a, b) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

export const REMOVED_LINE = 'Removed by the author. You keep it because you bought it.';

// Which chapters go in, in reading order (chapters: inReadingOrder(entries), so removed ones are in place).
export function bookEntries(chapters) {
  const story = chapters.filter((c) => !c.draft);
  const include = story.filter((c) => c.contentAddress);
  return { include, lockedLeftOut: story.length - include.length };
}

// The author's notes for a chapter, as the reading screen shows them.
export const notesOf = (entry) =>
  (Array.isArray(entry.extras && entry.extras.notes) ? entry.extras.notes : [])
    .filter((n) => n && typeof n.text === 'string' && n.text.trim())
    .map((n) => ({ text: n.text.trim(), position: notePosition(n.position) === 'before' ? 'before' : 'after' }));

// Pictures a chapter uses (in its text or notes) that are on the chapter's own site: Map(link as written -> address).
export function picturesIn(text, notes, chapterAddress) {
  const out = new Map();
  const walk = (blocks) => {
    for (const b of blocks) {
      if (b.type === 'image') {
        const address = resolve(b.src, chapterAddress);
        if (address && sameOrigin(address, chapterAddress) && !out.has(b.src)) out.set(b.src, address);
      }
      if (Array.isArray(b.children) && b.type === 'quote') walk(b.children);
    }
  };
  walk(parse(text));
  for (const n of notes) walk(parseNote(n.text));
  return out;
}

const names = (list) => (Array.isArray(list) ? list : []).map((a) => (typeof a === 'string' ? a : a && a.name)).filter((n) => typeof n === 'string' && n.trim());

// The public page the book points to (never a personal link).
export function publicPage(d, novelAddress) {
  const page = typeof d.page === 'string' ? resolve(d.page, novelAddress) : null;
  return page && /^https:\/\//.test(page) ? page : novelAddress;
}

// Gathers everything and builds the book. load: { text(entry) -> { text } | { error },
// bytes(address) -> Uint8Array | null }. onProgress(done, total). Returns { bytes, fileName, included,
// lockedLeftOut, failed, missingPictures } or { error: 'nothing-to-read' | 'stopped' }.
export async function makeEbook({ d, novelAddress, chapters, load, onProgress = () => {}, signal, appName = 'Serial Reader' }) {
  const { include, lockedLeftOut } = bookEntries(chapters);
  if (!include.length) return { error: 'nothing-to-read' };
  const words = kindWords(d.kind);
  const volumes = new Map((Array.isArray(d.volumes) ? d.volumes : []).filter((v) => v && v.id).map((v) => [v.id, v.title || (v.number ? `Volume ${v.number}` : '')]));
  const pictures = new Map(); // address -> { bytes } (one object per picture, so it's stored once)
  let pictureBytes = 0;
  let missingPictures = 0;
  const failed = [];
  const out = [];
  onProgress(0, include.length);
  for (const [i, e] of include.entries()) {
    if (signal && signal.aborted) return { error: 'stopped' };
    const got = await load.text(e);
    if (got.error || typeof got.text !== 'string') {
      failed.push(e);
      onProgress(i + 1, include.length);
      continue;
    }
    const notes = notesOf(e);
    const images = {};
    for (const [src, address] of picturesIn(got.text, notes, e.contentAddress)) {
      if (!pictures.has(address)) {
        const bytes = pictureBytes < MAX_BOOK_PICTURE_BYTES ? await load.bytes(address) : null;
        const ok = bytes && bytes.length && bytes.length <= MAX_PICTURE_BYTES;
        if (ok) pictureBytes += bytes.length;
        pictures.set(address, ok ? { bytes } : null);
      }
      if (pictures.get(address)) images[src] = pictures.get(address);
      else missingPictures++;
    }
    out.push({
      id: e.id,
      title: e.title || entryLabel(e, words),
      label: entryLabel(e, words),
      // A removed chapter says so first, as in the app (the builder has no place for a line of our own).
      text: e.removed ? `*${REMOVED_LINE}*\n\n${got.text}` : got.text,
      published: e.published || undefined,
      volume: (e.volume && volumes.get(e.volume)) || undefined,
      notes,
      images,
    });
    onProgress(i + 1, include.length);
  }
  if (!out.length) return { error: 'nothing-to-read', failed: failed.length };

  const coverAddress = typeof d.cover === 'string' ? resolve(d.cover, novelAddress) : null;
  const coverBytes = coverAddress ? await load.bytes(coverAddress) : null;
  const left = lockedLeftOut + failed.length;
  const book = {
    id: typeof d.id === 'string' && d.id ? d.id : novelAddress,
    title: d.title || 'Untitled',
    subtitle: typeof d.subtitle === 'string' ? d.subtitle : undefined,
    summary: [typeof d.summary === 'string' ? d.summary : '', left ? `This copy has ${out.length} ${out.length === 1 ? words.one : words.many}. ${left} more ${left === 1 ? 'is' : 'are'} on the author's site.` : ''].filter(Boolean).join('\n\n') || undefined,
    language: typeof d.language === 'string' ? d.language : 'en',
    direction: textDirection(d),
    authors: names(d.authors),
    tags: Array.isArray(d.tags) ? d.tags.filter((t) => typeof t === 'string') : [],
    rights: typeof d.rights === 'string' ? d.rights : undefined,
    license: d.license && typeof d.license === 'object' && (d.license.id || d.license.url) ? { id: d.license.id, url: d.license.url } : undefined,
    source: publicPage(d, novelAddress),
    chapters: out,
    generator: appName,
  };
  if (coverBytes && coverBytes.length <= MAX_PICTURE_BYTES) book.cover = { bytes: coverBytes, alt: typeof d.cover_alt === 'string' ? d.cover_alt : undefined };
  return { bytes: buildEpub(book), fileName: epubFileName(book.title), included: out.length, lockedLeftOut, failed: failed.length, missingPictures };
}
