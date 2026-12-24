// The bottom sheet: one small panel at a time, over the screen without hiding it (so changes to the
// text can be seen live). Escape or ✕ closes it, and focus goes back to what opened it.

import { icon } from './icons.js';
import { h } from './dom.js';

let sheetEl = null;
let returnTo = null;

export function closeSheet() {
  if (!sheetEl) return;
  sheetEl.remove();
  sheetEl = null;
  if (returnTo && returnTo.isConnected) returnTo.focus({ preventScroll: true });
  returnTo = null;
}

// Escape closes it wherever the focus is.
if (typeof document !== 'undefined') {
  document.addEventListener(
    'keydown',
    (ev) => {
      if (ev.key !== 'Escape' || !sheetEl) return;
      ev.stopPropagation();
      closeSheet();
    },
    true,
  );
}

export const sheetOpen = () => Boolean(sheetEl);

// options: { class: extra class names }
export function openSheet(title, ...content) {
  const options = content[0] && content[0].sheetOptions ? content.shift().sheetOptions : {};
  const opener = document.activeElement;
  closeSheet();
  returnTo = opener && opener !== document.body ? opener : null;
  sheetEl = h(
    'div',
    { class: `sheet${options.class ? ' ' + options.class : ''}`, role: 'dialog', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('strong', {}, title), h('button', { type: 'button', class: 'icon-button', 'aria-label': 'Close', onclick: closeSheet }, icon('x'))),
    ...content,
  );
  document.body.appendChild(sheetEl);
  // The first thing to use. One inside a closed fold can't take the focus, so ask until one does.
  for (const el of [...sheetEl.querySelectorAll('textarea, button:not(.icon-button), input, select, summary, a[href]'), sheetEl.querySelector('button')]) {
    el.focus({ preventScroll: true });
    if (document.activeElement === el) break;
  }
  return sheetEl;
}

export const sheetOptions = (o) => ({ sheetOptions: o });
