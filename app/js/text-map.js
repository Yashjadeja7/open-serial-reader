// A map between the chapter as shown on screen and its plain text.
//
// Highlights are saved as words (quote.exact) plus a little text either side, and found again with the
// spec's findQuote. For that to work the same way in every app, the "plain text" here is exactly the
// reference plainText() of the parsed chapter: each paragraph or heading followed by a line break,
// set-apart blocks the same plus one more, pictures as their description, scene breaks as a line break.
// The map also remembers which text node holds which characters, so a selection on screen can become
// a quote, and a found quote can become something to paint on screen.
//
// Works on real page elements and on the test suite's fake document (children / text instead of
// childNodes / data).

const kids = (n) => (n.childNodes ? [...n.childNodes] : n.children || []);
const isText = (n) => n.nodeType === 3 || (n.tagName === null && typeof n.text === 'string');
const dataOf = (n) => (n.data !== undefined ? n.data : n.text);
const attr = (n, k) => (n.getAttribute ? n.getAttribute(k) : null);
const tag = (n) => (n.tagName || '').toUpperCase();

// blocks: the chapter's top-level elements, in order (what text-view.js builds).
export function buildTextMap(blocks) {
  let text = '';
  const segments = []; // { node, start, end, block }
  const lineBreaks = new Set(); // where a line ends inside a paragraph (a verse); every other \n ends a paragraph

  function inline(node, block) {
    for (const c of kids(node)) {
      if (isText(c)) {
        const d = dataOf(c);
        segments.push({ node: c, start: text.length, end: text.length + d.length, block });
        for (let i = d.indexOf('\n'); i >= 0; i = d.indexOf('\n', i + 1)) lineBreaks.add(text.length + i);
        text += d;
      } else if (attr(c, 'data-ui')) {
        continue; // the app's own decorations (link domains, note markers) aren't chapter text
      } else if (tag(c) === 'BR') {
        lineBreaks.add(text.length);
        text += '\n';
      } else if (tag(c) === 'IMG') {
        continue;
      } else {
        inline(c, block);
      }
    }
  }

  for (const b of blocks) {
    const t = tag(b);
    const ui = attr(b, 'data-ui');
    if (t === 'HR') text += '\n';
    else if (t === 'IMG') text += attr(b, 'alt') || '';
    else if (ui === 'picture-off' || ui === 'held-animation') {
      // A picture shown as its description, or waiting for a tap: plainText counts its description.
      const held = ui === 'held-animation' ? kids(b).find((c) => attr(c, 'data-alt')) : null;
      text += held ? attr(held, 'data-alt') : dataOf(kids(b)[0] || { text: '' }).replace(/^\[Picture: |\]$/g, '');
    } else if (t === 'BLOCKQUOTE') {
      for (const p of kids(b)) {
        if (isText(p) || attr(p, 'data-ui')) continue;
        inline(p, b);
        text += '\n';
      }
      text += '\n';
    } else {
      inline(b, b);
      text += '\n';
    }
  }
  return { text, segments, lineBreaks };
}

// The words from start to end for people to see: a blank line between paragraphs, single lines inside them.
export function wordsBetween(map, start, end) {
  let out = '';
  for (let i = start; i < end; i++) out += map.text[i] === '\n' && !map.lineBreaks.has(i) ? '\n\n' : map.text[i];
  return out.replace(/\n{3,}/g, '\n\n');
}

// Plain-text offset of a point on screen (a node and an offset inside it, like a selection end).
export function offsetOf(map, node, offset) {
  const seg = map.segments.find((s) => s.node === node);
  if (seg) return seg.start + Math.min(offset, seg.end - seg.start);
  // An element: the first text at or after the child the point is in front of.
  const children = kids(node);
  const target = children[offset] || null;
  if (target && typeof target.compareDocumentPosition === 'function') {
    for (const s of map.segments) {
      if (s.node === target || target.contains?.(s.node) || target.compareDocumentPosition(s.node) & 4) return s.start;
    }
    return map.text.length;
  }
  for (let i = map.segments.length - 1; i >= 0; i--) {
    const s = map.segments[i];
    if (node.contains?.(s.node) || (typeof node.compareDocumentPosition === 'function' && node.compareDocumentPosition(s.node) & 2)) return s.end;
  }
  return 0;
}

// The text nodes and offsets for plain-text characters start..end (for painting a highlight).
export function pointsFor(map, start, end) {
  const first = map.segments.find((s) => s.end > start) || null;
  const last = [...map.segments].reverse().find((s) => s.start < end) || null;
  if (!first || !last || first.start >= end) return null;
  return {
    startNode: first.node,
    startOffset: Math.max(0, start - first.start),
    endNode: last.node,
    endOffset: Math.min(last.end - last.start, end - last.start),
  };
}

// The block (paragraph) that holds a plain-text offset, and its paragraph number.
export function blockAt(map, offset) {
  const seg = map.segments.find((s) => offset >= s.start && offset <= s.end) || map.segments.find((s) => s.start >= offset);
  if (!seg) return null;
  const n = Number(attr(seg.block, 'data-paragraph'));
  return { block: seg.block, paragraph: Number.isInteger(n) && n > 0 ? n : undefined };
}
