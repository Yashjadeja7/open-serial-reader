// Ported from the Open Serial spec repo: tools/lib/pictures.js (reference code).
// Only the module lines changed (require/module.exports -> import/export), so it runs in browsers and Node.
// A comic's chapter (a draft: spec/drafts.md D10). The text says which pictures there are and in which
// order; the picture list adds how big each one is, its fingerprint and what is said in it.
// Works in browsers too: it needs only the text parser.
import { parse } from './serial-markdown.js';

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
// Returns [{ paragraph, alt, address, width, height, hash, transcript }]; what isn't known is left out.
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

export { picturesOf, wordsOf };
