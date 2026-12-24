// "Share as a picture": a quote card drawn on a canvas. This file holds the rules (what may be quoted,
// line breaking, fitting the words, the layout) and the drawing; views-quote.js adds the sheet, the
// preview and the sharing. Works with any measure(text, font) so the rules can be tested without a canvas.

import { LOCKED_QUOTE_LIMIT, quoteAllowed } from './lib/share.js';

export const CARD = { width: 1080, height: 1350, pad: 96 };
export const CARD_MAX = 600; // longer quotes are cut (with …) so the words stay readable on a picture

export const STYLES = {
  paper: { name: 'Paper', bg: '#f6f0e2', ink: '#2a2119', accent: '#9a3c12', muted: '#6a5c4e' },
  night: { name: 'Night', bg: '#16181d', ink: '#eee8dc', accent: '#e3b562', muted: '#a8a296' },
  sea: { name: 'Sea', bg: '#0f3b3c', ink: '#f3efe6', accent: '#93d6ca', muted: '#bcd8d1' },
  plain: { name: 'Plain', bg: '#ffffff', ink: '#1c1c1f', accent: '#2f55c9', muted: '#626269' },
};

const cut = (text, max) => {
  const chars = [...text];
  if (chars.length <= max) return text;
  const head = chars.slice(0, max - 1).join('');
  const space = head.search(/\s\S*$/);
  return (space > max * 0.6 ? head.slice(0, space) : head).replace(/[\s,;:—–-]+$/, '') + '…';
};

// The words that may go on the card: at most 300 characters from a locked chapter (readers 10.2),
// and never more than CARD_MAX. Spaces tidied; a blank line between paragraphs and line breaks inside them kept.
export function quoteForCard(words, entry) {
  const text = String(words || '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!text) return '';
  const limit = quoteAllowed(text, entry) ? CARD_MAX : LOCKED_QUOTE_LIMIT;
  return cut(text, Math.min(limit, CARD_MAX));
}

// Break text into lines no wider than width. Words that are too wide on their own (long words, or
// writing without spaces) are broken between characters. An empty line stands between paragraphs.
export function wrapLines(text, width, measure) {
  const lines = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(?<=\s)/)) {
      // Each word keeps the space after it.
      if (measure((line + word).trimEnd()) <= width) {
        line += word;
        continue;
      }
      if (line) lines.push(line.trimEnd());
      line = '';
      if (measure(word.trimEnd()) <= width) {
        line = word;
        continue;
      }
      for (const ch of word) {
        if (line && measure((line + ch).trimEnd()) > width) {
          lines.push(line.trimEnd());
          line = '';
        }
        line += ch;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

// How tall lines are, in lines: the gap between paragraphs is half of one.
const rows = (lines) => lines.reduce((n, l) => n + (l ? 1 : 0.5), 0);

// The biggest type size (from sizes, largest first) at which the quote fits in width x height.
// If none fits, the smallest size with the lines that fit and … on the last one.
export function fitQuote(text, { width, height, sizes = [72, 64, 56, 50, 44, 40, 36, 32], lineHeight = 1.38, measureAt }) {
  for (const size of sizes) {
    const lines = wrapLines(text, width, (s) => measureAt(s, size));
    if (rows(lines) * size * lineHeight <= height) return { size, lines, cut: false };
  }
  const size = sizes[sizes.length - 1];
  const all = wrapLines(text, width, (s) => measureAt(s, size));
  const room = Math.max(1, Math.floor(height / (size * lineHeight)));
  let lines = all.slice(0, 1);
  for (const l of all.slice(1)) {
    if (rows([...lines, l]) > room) break;
    lines = [...lines, l];
  }
  if (!lines[lines.length - 1]) lines = lines.slice(0, -1); // not a gap at the end
  let last = lines[lines.length - 1] || '';
  while (last && measureAt(last + '…', size) > width) last = last.slice(0, -1);
  lines[Math.max(0, lines.length - 1)] = last.replace(/[\s,;:—–-]+$/, '') + '…';
  return { size, lines, cut: true };
}

// A share link as printed on the card: without "https://", and broken into lines that fit.
export const printedLink = (url) => String(url).replace(/^https?:\/\//, '');

const slug = (s) => String(s || 'quote').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'quote';
export const cardFileName = (novelTitle) => `quote-${slug(novelTitle)}.png`;

// Everything the card shows, placed. info: { quote, source, novel, by, link, rtl }.
// fonts: { serif, ui }. measure(text, font) gives a width in pixels.
export function layoutCard(info, { fonts, measure, card = CARD }) {
  const inner = card.width - card.pad * 2;
  const ui = (size, weight = 400) => `${weight} ${size}px ${fonts.ui}`;
  const serif = (size, style = '') => `${style ? style + ' ' : ''}400 ${size}px ${fonts.serif}`;
  const items = [];
  // From the bottom up: link, novel and author, the chapter.
  let y = card.height - card.pad;
  const linkLines = wrapLines(printedLink(info.link), inner, (s) => measure(s, ui(26))).slice(0, 2).reverse();
  for (const line of linkLines) {
    items.push({ text: line, font: ui(26), color: 'muted', y });
    y -= 36;
  }
  y -= 28;
  const novelLines = wrapLines(info.by ? `${info.novel} · ${info.by}` : info.novel, inner, (s) => measure(s, ui(32, 600))).slice(0, 2).reverse();
  for (const line of novelLines) {
    items.push({ text: line, font: ui(32, 600), color: 'ink', y });
    y -= 44;
  }
  if (info.source) {
    const sourceLines = wrapLines(`— ${info.source}`, inner, (s) => measure(s, ui(30))).slice(0, 2).reverse();
    for (const line of sourceLines) {
      items.push({ text: line, font: ui(30), color: 'muted', y });
      y -= 42;
    }
  }
  const footTop = y - 30;
  // A rule above the footer, and the big opening quote mark.
  const top = card.pad + 150;
  const fit = fitQuote(info.quote, { width: inner, height: footTop - top - 40, measureAt: (s, size) => measure(s, serif(size)) });
  const lh = fit.size * 1.38;
  // The quote sits in the middle of its space.
  let qy = top + Math.max(0, (footTop - 40 - top - rows(fit.lines) * lh) / 2) + fit.size;
  for (const line of fit.lines) {
    if (line) items.push({ text: line, font: serif(fit.size), color: 'ink', y: qy });
    qy += line ? lh : lh / 2;
  }
  return { items, mark: { font: serif(220), y: card.pad + 170 }, rule: { y: footTop, x: card.pad, w: 120 }, cut: fit.cut, rtl: Boolean(info.rtl), card };
}

// Draws a layout on a 2D canvas context.
export function drawCard(ctx, layout, style) {
  const { card } = layout;
  ctx.save();
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, card.width, card.height);
  ctx.direction = layout.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';
  const x = layout.rtl ? card.width - card.pad : card.pad;
  ctx.fillStyle = style.accent;
  ctx.font = layout.mark.font;
  ctx.fillText(layout.rtl ? '”' : '“', x - (layout.rtl ? -8 : 8), layout.mark.y);
  ctx.fillRect(layout.rtl ? card.width - card.pad - layout.rule.w : card.pad, layout.rule.y, layout.rule.w, 4);
  for (const it of layout.items) {
    ctx.fillStyle = style[it.color];
    ctx.font = it.font;
    ctx.fillText(it.text, x, it.y);
  }
  ctx.restore();
}
