// Turning parsed Serial Markdown into page elements (text §8: never insert chapter text as HTML).
// The reference parser gives a tree of blocks; we build real elements from it with createElement and
// text nodes, so "<script>" in a chapter can only ever be shown as the letters < s c r i p t >.
//
// `doc` is passed in (the page's document in the browser, a tiny fake in tests) so the exact
// same code is tested against the shared text vectors.

import { parse, parseNote, parseInline, sameOrigin } from './lib/serial-markdown.js';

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

// opts:
//   chapterAddress  the chapter's real address, for resolving and checking pictures
//   imageSrc(addr)  turns a checked picture address into what <img> should load (test hosts)
//   pictures        false = show descriptions instead of pictures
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
        const address = opts.chapterAddress ? (sameOrigin(b.src, opts.chapterAddress) ? new URL(b.src, opts.chapterAddress).href : null) : b.src;
        if (!address) {
          el = plainLine(doc, `![${b.alt}](${b.src})`); // not on the chapter's host: plain text (text 5.3)
        } else if (opts.pictures === false) {
          el = plainLine(doc, `[Picture: ${b.alt}]`);
          el.setAttribute('data-ui', 'picture-off');
        } else if (opts.holdAnimated && /\.gif$/i.test(b.src)) {
          el = doc.createElement('p');
          el.setAttribute('data-ui', 'held-animation');
          const button = doc.createElement('button');
          button.setAttribute('type', 'button');
          button.setAttribute('data-src', opts.imageSrc ? opts.imageSrc(address) : address);
          button.setAttribute('data-alt', b.alt);
          button.appendChild(doc.createTextNode(`Show moving picture: ${b.alt}`));
          el.appendChild(button);
        } else {
          // An <img> can't run code, even for SVG pictures (text 5.5).
          el = doc.createElement('img');
          el.setAttribute('src', opts.imageSrc ? opts.imageSrc(address) : address);
          el.setAttribute('alt', b.alt);
          el.setAttribute('loading', 'lazy');
          el.setAttribute('referrerpolicy', 'no-referrer');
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

// What read-aloud should say for one block: the text, and picture descriptions (readers 4.2).
export function speakableText(el) {
  if (el.tagName === 'IMG') return `Picture: ${el.getAttribute('alt')}`;
  if (el.tagName === 'HR') return '';
  const held = el.querySelector && el.querySelector('[data-alt]');
  if (held) return `Picture: ${held.getAttribute('data-alt')}`;
  const clone = el.cloneNode(true);
  for (const d of clone.querySelectorAll('[data-ui]')) d.remove(); // link domains, note markers: not chapter text
  return clone.textContent.trim();
}
