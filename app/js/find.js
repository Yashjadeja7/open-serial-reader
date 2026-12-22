// "Find in this novel": searching the chapters saved on this device. Rules only; the novel page
// (views-find.js) loads the saved texts and shows the results.
// Paragraph numbers are the reader's own (text-view.js): every block except scene breaks counts, so
// a result can open the chapter at that paragraph.

import { parse, plainText } from './lib/serial-markdown.js';

const NUMBERED = new Set(['paragraph', 'heading', 'quote', 'image']);

// The searchable paragraphs of a chapter: [{ paragraph, text }] (pictures count but aren't searched).
export function paragraphsOf(markdown) {
  const out = [];
  let n = 0;
  for (const b of parse(markdown)) {
    if (!NUMBERED.has(b.type)) continue;
    n++;
    if (b.type !== 'image') out.push({ paragraph: n, text: plainText([b]).replace(/\s+/g, ' ').trim() });
  }
  return out;
}

// Case and accents don't matter. Returns the folded text and, for each folded character, where it
// came from in the original, so a match can be shown in the original words.
export function fold(text) {
  let folded = '';
  const from = [];
  let i = 0;
  for (const ch of text) {
    const f = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    for (let k = 0; k < f.length; k++) from.push(i);
    folded += f;
    i += ch.length;
  }
  from.push(i);
  return { folded, from };
}

// Every place the query is found in text: [{ start, end }] in the original text.
export function findAll(text, query) {
  const q = fold(query.replace(/\s+/g, ' ').trim()).folded;
  if (!q) return [];
  const { folded, from } = fold(text);
  const out = [];
  let at = folded.indexOf(q);
  while (at !== -1) {
    out.push({ start: from[at], end: from[at + q.length] });
    at = folded.indexOf(q, at + q.length);
  }
  return out;
}

// A little text either side of a match, cut at word ends.
export function snippet(text, start, end, room = 70) {
  let a = Math.max(0, start - room);
  let b = Math.min(text.length, end + room);
  if (a > 0) a = text.indexOf(' ', a) + 1 || a;
  if (b < text.length) b = text.lastIndexOf(' ', b) > end ? text.lastIndexOf(' ', b) : b;
  return { before: (a > 0 ? '…' : '') + text.slice(a, start), match: text.slice(start, end), after: text.slice(end, b) + (b < text.length ? '…' : '') };
}

// chapters: [{ entry, text }] in reading order. Results come in reading order, at most `limit`.
export function searchChapters(chapters, query, { limit = 200 } = {}) {
  const results = [];
  let total = 0;
  const found = new Set();
  for (const { entry, text } of chapters) {
    for (const p of paragraphsOf(text)) {
      for (const m of findAll(p.text, query)) {
        total++;
        found.add(entry.id);
        if (results.length < limit) results.push({ entry, paragraph: p.paragraph, ...snippet(p.text, m.start, m.end) });
      }
    }
  }
  return { results, total, chapters: found.size };
}
