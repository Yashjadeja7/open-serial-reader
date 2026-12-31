// Ported from the Open Serial spec repo: tools/lib/pictures.js (reference code).
// Only the module lines changed (require/module.exports -> import/export), so it runs in browsers and Node.
// A comic's chapter (a draft: spec/drafts.md D10). The text says which pictures there are and in which
// order; the picture list adds how big each one is, its fingerprint and what is said in it.
// Works in browsers too: it needs only the text parser.
import { parse } from './serial-markdown.js';

const SIDES = ['left', 'right', 'center'];
const isSize = (n) => Number.isInteger(n) && n > 0;
const href = (link, base) => { try { return new URL(link, base).href.split('#')[0]; } catch { return null; } };

// The lines of a transcript that can be used, or undefined if there is none.
function linesOf(transcript) {
  if (!Array.isArray(transcript)) return undefined;
  return transcript.filter((l) => l && typeof l.text === 'string' && l.text.trim())
    .map((l) => (typeof l.who === 'string' && l.who.trim() ? { who: l.who, text: l.text } : { text: l.text }));
}

// Every picture line of a chapter, with what the list knows about it.
//   list: the parsed picture list, or null while it isn't there: then all pictures come without a size.
// Returns [{ paragraph, alt, address, width, height, hash, page, transcript }]; what isn't known is left out.
// A picture on another host isn't among them: to the parser, that line is plain text (text 5.3).
function picturesOf(text, chapterAddress, list, listAddress) {
  const known = new Map();
  for (const item of (list && Array.isArray(list.items) && list.items) || []) {
    const address = item && typeof item.url === 'string' ? href(item.url, listAddress) : null;
    if (address && !known.has(address)) known.set(address, item);
  }
  const out = [];
  let paragraph = 0;
  for (const block of parse(text)) {
    if (block.type === 'scene-break') continue;
    paragraph++;
    if (block.type !== 'image') continue;
    const address = href(block.src, chapterAddress);
    const picture = { paragraph, alt: block.alt, address };
    const item = known.get(address);
    if (item) {
      if (isSize(item.width) && isSize(item.height)) { picture.width = item.width; picture.height = item.height; }
      if (typeof item.hash === 'string') picture.hash = item.hash;
      if (SIDES.includes(item.page)) picture.page = item.page;
      const transcript = linesOf(item.transcript);
      if (transcript) picture.transcript = transcript;
    }
    out.push(picture);
  }
  return out;
}

// What a screen reader or read-aloud says for one picture: its lines, or its description if nobody has
// written any. "" for a picture whose transcript is empty: there is nothing to say, so skip it.
function wordsOf(picture) {
  if (!picture.transcript) return picture.alt;
  return picture.transcript.map((l) => (l.who ? `${l.who}: ${l.text}` : l.text)).join('\n');
}

// Comics with pages. Which way they turn: the novel's `page_direction`, or else the way its text runs.
const pageDirection = (novel, textDirection = novel && novel.direction) =>
  [novel && novel.page_direction, textDirection].find((d) => d === 'ltr' || d === 'rtl') || 'ltr';

// Which pages are seen together where there is room for two side by side.
//   items: a chapter in reading order: { width, height, page } for a picture, null for a paragraph of text.
// Returns lists of item numbers: [[0], [1, 2], [3]]. Two pictures in one list face each other, the first one
// on the side where reading starts (on the right for "rtl"). Paragraphs that follow each other share one.
function sheetsOf(items, direction = 'ltr') {
  const [starts, ends] = direction === 'rtl' ? ['right', 'left'] : ['left', 'right'];
  const wide = (p) => p.width > p.height;
  const first = items.findIndex(Boolean); // the first picture is a cover, unless its `page` says otherwise
  // Never beside another one: a drawing over two pages, one that says so, and one of an unknown shape.
  const alone = (i) => { const p = items[i]; return !p.width || !p.height || wide(p) || p.page === 'center' || (i === first && !p.page); };
  const out = [];
  for (let i = 0; i < items.length; i++) {
    if (!items[i]) {
      const text = [i];
      while (i + 1 < items.length && !items[i + 1]) text.push(++i);
      out.push(text);
      continue;
    }
    const next = items[i + 1];
    const pair = next && !alone(i) && !alone(i + 1) && items[i].page !== ends && next.page !== starts;
    out.push(pair ? [i, ++i] : [i]);
  }
  return out;
}

export { picturesOf, wordsOf, pageDirection, sheetsOf };
