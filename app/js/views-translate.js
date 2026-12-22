// "Translate" while reading: the chapter in the reader's language, made on this device by the browser's
// own translator (translate.js), clearly labelled as a machine translation, with "Show original".
// The page's own elements keep their places (bookmarks, position, comments); only their words change
// while the translation is shown. Highlights can't be made on translated words.

import { h, clear } from './dom.js';
import { state, saveLocalState } from './app.js';
import { openSheet, closeSheet, sheetOptions } from './sheet.js';
import { speakableText } from './text-view.js';
import { canTranslate, targetChoices, languageName, sourceLanguage, availability, makeTranslator, translateBlocks, base } from './translate.js';

const TRANSLATABLE = new Set(['P', 'H1', 'H2', 'H3', 'BLOCKQUOTE']);

// textEl: the chapter's text; topBlock(): the paragraph on screen; relayout(): page-turn mode redraws.
export function translateTool({ address, d, textEl, topBlock, relayout, words, restored = () => {} }) {
  if (!canTranslate()) return null;
  const blocks = () => [...textEl.querySelectorAll(':scope > [data-paragraph]')].filter((el) => TRANSLATABLE.has(el.tagName) && !el.querySelector('[data-alt], img') && !el.hasAttribute('data-ui'));
  const originals = new Map();
  const banner = h('div', { class: 'translate-banner', role: 'note', hidden: true });
  let controller = null;
  let source = null;
  const saved = () => (state.local.translate || {})[address];
  const remember = (target) => {
    state.local.translate = { ...(state.local.translate || {}) };
    if (target) state.local.translate[address] = target;
    else delete state.local.translate[address];
    saveLocalState();
  };

  function showOriginal({ forget = true } = {}) {
    if (controller) controller.abort();
    controller = null;
    for (const [el, kids] of originals) {
      el.replaceChildren(...kids);
      el.removeAttribute('lang');
    }
    originals.clear();
    textEl.removeAttribute('data-translated');
    banner.hidden = true;
    if (forget) remember(null);
    relayout();
    restored(); // highlights and names are painted on the author's words again
  }

  async function run(translator, target) {
    controller = new AbortController();
    const name = languageName(target);
    const status = h('span', { class: 'muted small', 'aria-live': 'polite' }, 'Translating…');
    banner.hidden = false;
    clear(
      banner,
      h('span', { class: 'translate-label' }, h('span', { 'aria-hidden': 'true' }, '🌐 '), `Machine translation into ${name}, made on this device`),
      status,
      h('button', { type: 'button', class: 'link-button small', onclick: () => showOriginal() }, 'Show original'),
    );
    textEl.setAttribute('data-translated', '');
    const list = blocks();
    const top = topBlock();
    let since = 0;
    const result = await translateBlocks(list, translator, {
      startAt: Math.max(0, list.indexOf(top)),
      signal: controller.signal,
      textOf: (el) => speakableText(el),
      apply: (el, words) => {
        if (!originals.has(el)) originals.set(el, [...el.childNodes]);
        el.replaceChildren(document.createTextNode(words));
        el.setAttribute('lang', target);
        if (++since >= 12) {
          since = 0;
          relayout();
        }
      },
      onProgress: (done, all) => (status.textContent = done < all ? `Translating ${done} of ${all}…` : ''),
    });
    if (result.stopped) return;
    controller = null;
    relayout();
    status.textContent = result.failed ? `${result.failed} paragraph${result.failed === 1 ? '' : 's'} couldn't be translated and ${result.failed === 1 ? 'is' : 'are'} shown as written.` : '';
  }

  async function openChooser() {
    source = source || (await sourceLanguage(d.language, blocks().slice(0, 3).map((el) => el.textContent).join(' ')));
    if (!source) {
      openSheet('Translate', h('p', {}, "We couldn't tell which language this novel is in, so it can't be translated here."));
      return;
    }
    const choices = targetChoices(navigator.languages || [navigator.language], source);
    const select = h('select', { name: 'translate-to' }, choices.map((c) => h('option', { value: c, selected: c === (saved() || base(navigator.language)) }, languageName(c))));
    const note = h('p', { class: 'muted small', 'aria-live': 'polite' });
    const every = h('input', { type: 'checkbox', checked: Boolean(saved()) });
    const go = h('button', { type: 'button', class: 'primary' }, 'Translate');
    const check = async () => {
      const a = await availability(source, select.value);
      go.disabled = a === 'no';
      note.textContent = a === 'no' ? `Your browser can't translate ${languageName(source)} into ${languageName(select.value)}.` : a === 'download' ? 'Your browser will download this language first (once).' : '';
    };
    select.addEventListener('change', check);
    go.addEventListener('click', async () => {
      const target = select.value;
      go.disabled = true;
      note.textContent = 'Getting the translator ready…';
      const translator = await makeTranslator(source, target, (loaded) => (note.textContent = `Downloading the language: ${Math.round(loaded * 100)}%`));
      if (!translator) {
        note.textContent = "The translator couldn't start. Try again later.";
        go.disabled = false;
        return;
      }
      remember(every.checked ? target : null);
      closeSheet();
      if (originals.size) showOriginal({ forget: false });
      run(translator, target);
    });
    check();
    openSheet(
      'Translate',
      sheetOptions({ class: 'translate-sheet' }),
      h('p', {}, `From ${languageName(source)}, made by your browser on this device. Nothing is sent anywhere.`),
      h('p', { class: 'muted small' }, "It's a machine translation: names and meanings can come out wrong. The author's own words are one tap away."),
      h('label', { class: 'listen-row' }, h('span', { class: 'display-label' }, 'Into'), select),
      h('label', { class: 'check' }, every, `Translate every ${words.one} of this novel`),
      note,
      go,
    );
  }

  // Remembered for this novel: translate straight away when the browser has the language ready
  // (no download, so no tap needed).
  (async () => {
    const target = saved();
    if (!target) return;
    source = await sourceLanguage(d.language, blocks().slice(0, 3).map((el) => el.textContent).join(' '));
    if (!source || (await availability(source, target)) !== 'ready') return;
    const translator = await makeTranslator(source, target);
    if (translator && textEl.isConnected) run(translator, target);
  })();

  // The button shows only once the browser says it can translate this novel into one of the reader's
  // languages (or a common one), so nobody taps into a dead end.
  const button = h('button', { type: 'button', class: 'translate-button', hidden: true, onclick: openChooser }, h('span', { 'aria-hidden': 'true' }, '🌐 '), 'Translate');
  (async () => {
    source = source || (await sourceLanguage(d.language, blocks().slice(0, 3).map((el) => el.textContent).join(' ')));
    if (!source) return;
    for (const target of targetChoices(navigator.languages || [navigator.language], source).slice(0, 4)) {
      if ((await availability(source, target)) !== 'no') return (button.hidden = false);
    }
  })();

  return {
    button,
    banner,
    stop: () => controller && controller.abort(),
  };
}
