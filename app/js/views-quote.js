// "Share as a picture": a sheet with a preview of the quote card, a choice of looks, and Share (the
// picture, the words and the link, through the device's share menu) or Save picture where a browser
// can't share files. Drawn on this device; nothing is uploaded. The rules are in quote-card.js.

import { h, toast } from './dom.js';
import { state, updateSettings } from './app.js';
import { openSheet } from './sheet.js';
import { STYLES, CARD, quoteForCard, layoutCard, drawCard, cardFileName } from './quote-card.js';

const fontsNow = () => {
  const css = getComputedStyle(document.documentElement);
  return { serif: css.getPropertyValue('--serif').trim() || 'serif', ui: css.getPropertyValue('--ui').trim() || 'sans-serif' };
};

function save(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

// words: the quote as selected; entry: its chapter (locked ones are kept to 300 characters);
// source: "Chapter 1: Low Tide"; novel, by: title and author; link: the share link; rtl: right-to-left text.
export function openQuoteCard({ words, entry, source, novel, by, link, rtl = false }) {
  const quote = quoteForCard(words, entry);
  if (!quote) return;
  const canvas = h('canvas', { class: 'quote-canvas', width: String(CARD.width), height: String(CARD.height), role: 'img', 'aria-label': `Picture of the quote “${quote}”, from ${novel}` });
  const ctx = canvas.getContext('2d');
  const measure = (text, font) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
  let blob = null; // made ahead, so sharing happens straight from the tap
  let look = STYLES[state.settings.quoteStyle] ? state.settings.quoteStyle : 'paper';
  const draw = () => {
    const layout = layoutCard({ quote, source, novel, by, link, rtl }, { fonts: fontsNow(), measure });
    drawCard(ctx, layout, STYLES[look]);
    blob = null;
    canvas.toBlob((b) => (blob = b), 'image/png');
    note.textContent = layout.cut || (quote.endsWith('…') && !/…\s*$/.test(words)) ? 'The quote is shortened to fit.' : '';
  };
  const note = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const chips = h(
    'div',
    { class: 'quote-styles', role: 'group', 'aria-label': 'Look' },
    Object.entries(STYLES).map(([key, s]) => h('button', { type: 'button', class: `quote-style quote-style-${key}`, 'aria-pressed': String(key === look), onclick: () => pick(key) }, s.name)),
  );
  function pick(key) {
    look = key;
    for (const b of chips.children) b.setAttribute('aria-pressed', String(b.classList.contains(`quote-style-${key}`)));
    updateSettings({ quoteStyle: key });
    draw();
  }
  const name = cardFileName(novel);
  const text = `“${quote}”\n— ${[source, novel].filter(Boolean).join(', ')}`;
  const file = () => blob && new File([blob], name, { type: 'image/png' });
  const canShareFiles = () => {
    const f = file();
    return Boolean(f && navigator.canShare && navigator.canShare({ files: [f] }));
  };
  async function share() {
    if (!blob) return toast('One moment…');
    if (canShareFiles()) {
      try {
        await navigator.share({ files: [file()], title: novel, text: `${text}\n${link}` });
      } catch (e) {
        if (e && e.name !== 'AbortError') save(blob, name);
      }
      return;
    }
    save(blob, name);
    toast('Picture saved');
  }
  function copyWords() {
    const all = `${text}\n${link}`;
    if (navigator.clipboard) navigator.clipboard.writeText(all).then(() => toast('Copied the words and the link'), () => toast("Couldn't copy"));
  }
  const filesOk = typeof navigator.canShare === 'function';
  openSheet(
    'Share as a picture',
    { sheetOptions: { class: 'quote-sheet' } },
    h('div', { class: 'quote-preview' }, canvas),
    chips,
    note,
    h(
      'div',
      { class: 'actions' },
      h('button', { type: 'button', class: 'primary', onclick: share }, filesOk ? 'Share picture' : 'Save picture'),
      filesOk ? h('button', { type: 'button', onclick: () => blob && save(blob, name) }, 'Save picture') : null,
      navigator.clipboard ? h('button', { type: 'button', onclick: copyWords }, 'Copy words and link') : null,
    ),
    h('p', { class: 'muted small' }, 'Made on this device. The picture includes a link to the chapter, so others can read on.'),
  );
  draw();
}
