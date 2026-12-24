// "Find in this novel" on a novel page: searches the chapters saved on this device (read before, or
// saved for offline), with no internet needed. The rules are in find.js.

import { h, clear } from './dom.js';
import { link } from './app.js';
import { labelAbove, inReadingOrder } from './novel.js';
import { savedFiles, cachedFile } from './store.js';
import { savableChapters } from './offline.js';
import { searchChapters } from './find.js';

export function findPanel(address, loaded, words) {
  const all = savableChapters(inReadingOrder(loaded.entries).filter((e) => e.type !== 'notice'));
  if (!all.length) return null;
  const results = h('div', { class: 'find-results', 'aria-live': 'polite' });
  const field = h('input', { type: 'search', name: 'find', placeholder: 'A name, a place, a line you remember…', 'aria-label': 'Find in this novel', autocomplete: 'off' });
  let texts = null; // [{ entry, text }] once loaded
  let run = 0;

  async function savedTexts() {
    if (texts) return texts;
    const have = new Set((await savedFiles(address)).map((i) => i.address));
    const out = [];
    for (const entry of all) {
      if (!have.has(entry.contentAddress)) continue;
      const file = await cachedFile(entry.contentAddress);
      if (file && typeof file.text === 'string') out.push({ entry, text: file.text });
    }
    texts = out;
    return out;
  }

  async function find(ev) {
    if (ev) ev.preventDefault();
    const query = field.value.trim();
    const mine = ++run;
    if (query.length < 2) return clear(results, query ? h('p', { class: 'muted small' }, 'Type at least two letters.') : null);
    clear(results, h('p', { class: 'muted small' }, 'Looking…'));
    const chapters = await savedTexts();
    if (mine !== run) return;
    const found = searchChapters(chapters, query);
    const coverage = chapters.length < all.length ? `Searched the ${chapters.length} of ${all.length} ${words.many} saved on this device. Save for offline to search them all.` : `Searched all ${all.length} ${all.length === 1 ? words.one : words.many}.`;
    if (!chapters.length) return clear(results, h('p', {}, `No ${words.many} are saved on this device yet. Read some, or use Save for offline, then search.`));
    clear(
      results,
      h('p', { class: 'find-summary' }, found.total ? `${found.total} ${found.total === 1 ? 'match' : 'matches'} in ${found.chapters} ${found.chapters === 1 ? words.one : words.many}` : `Nothing found for “${query}”.`),
      h('p', { class: 'muted small find-coverage' }, coverage),
      found.results.length
        ? h(
            'ol',
            { class: 'find-list' },
            found.results.map((r) =>
              h(
                'li',
                {},
                h(
                  'a',
                  { href: link('read', { a: address, e: r.entry.id, p: String(r.paragraph), q: query }) },
                  h('span', { class: 'find-where' }, [labelAbove(r.entry, words), r.entry.title].filter(Boolean).join(': ')),
                  h('span', { class: 'find-snippet' }, r.before, h('mark', {}, r.match), r.after),
                ),
              ),
            ),
          )
        : null,
      found.total > found.results.length ? h('p', { class: 'muted small' }, `Showing the first ${found.results.length}. Add more words to narrow it down.`) : null,
    );
  }

  let timer = null;
  field.addEventListener('focus', () => (texts = null)); // chapters saved meanwhile count too
  field.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(find, 300);
  });
  return h(
    'section',
    { class: 'find-panel' },
    h('h2', {}, 'Find in this novel'),
    h('form', { class: 'find-form', role: 'search', onsubmit: find }, field, h('button', { type: 'submit' }, 'Find')),
    results,
  );
}
