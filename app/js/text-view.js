// Turning parsed Serial Markdown into page elements (text §8: never insert chapter text as HTML).
// The reference parser gives a tree of blocks; we build real elements from it with createElement and
// text nodes, so "<script>" in a chapter can only ever be shown as the letters < s c r i p t >.
//
// `doc` is passed in (the page's document in the browser, a tiny fake in tests) so the exact
// same code is tested against the shared text vectors.

import { parse, parseNote, parseInline, sameOrigin } from './lib/serial-markdown.js';
import { wordsOf } from './lib/pictures.js';

function inline(doc, nodes, parent, opts) {
  for (const n of nodes) {
    switch (n.type) {
      case 'text':
        parent.appendChild(doc.createTextNode(n.value));
        break;
      case 'break':
        parent.appendChild(doc.createElement('br'));
        break;
      case 'ruby': {
        // A reading above the characters (text 6.5). The words are the first part: marks, search and sharing skip the reading.
        const el = doc.createElement('ruby');
        el.appendChild(doc.createTextNode(n.value));
        const reading = doc.createElement('rt');
        reading.setAttribute('data-ui', 'reading');
        reading.appendChild(doc.createTextNode(n.reading));
        el.appendChild(reading);
        parent.appendChild(el);
        break;
      }
      case 'italic':
      case 'bold':
      case 'underline': {
        const el = doc.createElement(n.type === 'italic' ? 'em' : n.type === 'bold' ? 'strong' : 'u');
        inline(doc, n.children, el, opts);
        parent.appendChild(el);
        break;
      }
      case 'link': {
        // Only author notes have links, and only https (text §7). Show the domain; open outside the reader.
        const a = doc.createElement('a');
        a.setAttribute('href', n.href);
        a.setAttribute('rel', 'nofollow noopener noreferrer');
        a.setAttribute('target', '_blank');
        inline(doc, n.children, a, opts);
        parent.appendChild(a);
        const domain = doc.createElement('span');
        domain.setAttribute('data-ui', 'domain');
        domain.appendChild(doc.createTextNode(` (${new URL(n.href).hostname})`));
        parent.appendChild(domain);
        break;
      }
      default:
        break; // unknown node: show nothing rather than guess
    }
  }
}

function plainLine(doc, text) {
  const p = doc.createElement('p');
  p.appendChild(doc.createTextNode(text));
  return p;
}

// A picture that isn't loaded yet: shows nothing, and takes the place CSS gives it.
const NOTHING_YET = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

// What the picture list says about a picture, noted on its element: its size, and what is said in it.
function describe(el, known) {
  if (known.width) {
    el.setAttribute('width', String(known.width));
    el.setAttribute('height', String(known.height));
  }
  if (!known.transcript) return;
  const words = wordsOf(known);
  el.setAttribute('data-say', words); // read-aloud; "" = nothing to say
  if (words) el.setAttribute('aria-label', `${known.alt}. ${words}`);
}

// A comic's picture: only its place. picture-loader.js brings the picture.
export function pictureElement(doc, known) {
  const el = doc.createElement('img');
  el.setAttribute('src', NOTHING_YET);
  el.setAttribute('alt', known.alt);
  el.setAttribute('data-later', '');
  describe(el, known);
  return el;
}

// Pictures turned off: what is said in it (drafts D10), or else its description.
function pictureOff(doc, alt, known) {
  const lines = (known && known.transcript) || [];
  const el = lines.length ? doc.createElement('p') : plainLine(doc, `[Picture: ${alt}]`);
  lines.forEach((l, i) => {
    if (i) el.appendChild(doc.createElement('br'));
    if (l.who) {
      const who = doc.createElement('strong');
      who.appendChild(doc.createTextNode(l.who));
      el.appendChild(who);
      el.appendChild(doc.createTextNode(': '));
    }
    el.appendChild(doc.createTextNode(l.text));
  });
  el.setAttribute('data-ui', 'picture-off');
  el.setAttribute('data-alt', alt);
  if (known && known.transcript) el.setAttribute('data-say', wordsOf(known));
  if (lines.length) el.setAttribute('class', 'transcript');
  return el;
}

// opts:
//   chapterAddress  the chapter's real address, for resolving and checking pictures
//   imageSrc(addr)  turns a checked picture address into what <img> should load (test hosts)
//   pictures        false = show descriptions instead of pictures
//   known           Map(paragraph number -> what the picture list says: lib/pictures.js picturesOf)
//   later(known)    true for a picture that picture-loader.js brings
//   holdAnimated    true = don't auto-play GIFs (reduced motion); show a button instead
export function buildBlocks(doc, blocks, opts = {}) {
  const out = [];
  let paragraph = 0;
  for (const b of blocks) {
    let el;
    switch (b.type) {
      case 'paragraph':
        el = doc.createElement('p');
        inline(doc, b.children, el, opts);
        break;
      case 'heading':
        el = doc.createElement(`h${Math.min(3, Math.max(1, b.level))}`);
        inline(doc, b.children, el, opts);
        break;
      case 'quote':
        el = doc.createElement('blockquote');
        for (const p of b.children) {
          const pe = doc.createElement('p');
          inline(doc, p.children, pe, opts);
          el.appendChild(pe);
        }
        break;
      case 'scene-break':
        el = doc.createElement('hr');
        break;
      case 'image': {
        const known = opts.known && opts.known.get(paragraph + 1);
        const address = opts.chapterAddress ? (sameOrigin(b.src, opts.chapterAddress) ? new URL(b.src, opts.chapterAddress).href : null) : b.src;
        if (!address) {
          el = plainLine(doc, `![${b.alt}](${b.src})`); // not on the chapter's host: plain text (text 5.3)
        } else if (opts.pictures === false) {
          el = pictureOff(doc, b.alt, known);
        } else if (opts.holdAnimated && /\.gif$/i.test(b.src)) {
          el = doc.createElement('p');
          el.setAttribute('data-ui', 'held-animation');
          const button = doc.createElement('button');
          button.setAttribute('type', 'button');
          button.setAttribute('data-src', opts.imageSrc ? opts.imageSrc(address) : address);
          button.setAttribute('data-alt', b.alt);
          button.appendChild(doc.createTextNode(`Show moving picture: ${b.alt}`));
          el.appendChild(button);
        } else if (known && opts.later && opts.later(known)) {
          el = pictureElement(doc, known);
        } else {
          // An <img> can't run code, even for SVG pictures (text 5.5).
          el = doc.createElement('img');
          el.setAttribute('src', opts.imageSrc ? opts.imageSrc(address) : address);
          el.setAttribute('alt', b.alt);
          el.setAttribute('loading', 'lazy');
          el.setAttribute('referrerpolicy', 'no-referrer');
          if (known) describe(el, known);
        }
        break;
      }
      default:
        continue;
    }
    // Paragraph numbers count every block except scene breaks (text §4); used for share links.
    if (b.type !== 'scene-break') el.setAttribute('data-paragraph', String(++paragraph));
    out.push(el);
  }
  return out;
}

export const buildText = (doc, text, opts) => buildBlocks(doc, parse(text), opts);
export const buildNote = (doc, text, opts) => buildBlocks(doc, parseNote(text), opts);

// A reader's comment (community 2.5.1): paragraphs, line breaks and inline styles only. Links,
// headings and pictures stay plain text, even if a site sends them.
export function buildComment(doc, text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n/)
    .filter((p) => p.trim())
    .slice(0, 200)
    .map((para) => {
      const p = doc.createElement('p');
      para.split('\n').forEach((line, i) => {
        if (i) p.appendChild(doc.createElement('br'));
        inline(doc, parseInline(line, null, { allowLinks: false }), p, {});
      });
      return p;
    });
}

// What read-aloud should say for one block: the text, and what is said in a picture, or its description
// (readers 4.2, drafts D10).
export function speakableText(el) {
  const say = el.getAttribute && el.getAttribute('data-say');
  if (typeof say === 'string') return say;
  if (el.getAttribute && el.getAttribute('data-ui') === 'picture-note') return `Picture: ${el.getAttribute('data-alt')}`;
  if (el.tagName === 'IMG') return `Picture: ${el.getAttribute('alt')}`;
  if (el.tagName === 'HR') return '';
  const held = el.querySelector && el.querySelector('[data-alt]');
  if (held) return `Picture: ${held.getAttribute('data-alt')}`;
  const clone = el.cloneNode(true);
  for (const d of clone.querySelectorAll('[data-ui]')) d.remove(); // link domains, note markers: not chapter text
  return clone.textContent.trim();
}
