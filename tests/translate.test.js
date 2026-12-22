// On-device translation (translate.js): which languages are offered, the novel's language, whether the
// browser can do it, and translating paragraphs (the one on screen first; failures keep the words).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../app/js/translate.js';

function fakeBrowser({ pairs = { 'en>es': 'available', 'en>ja': 'downloadable' }, detect = [{ detectedLanguage: 'fr', confidence: 0.9 }] } = {}) {
  const made = [];
  globalThis.self = {
    Translator: {
      availability: async ({ sourceLanguage, targetLanguage }) => pairs[`${sourceLanguage}>${targetLanguage}`] || 'unavailable',
      create: async (o) => {
        made.push(o);
        o.monitor && o.monitor({ addEventListener: (type, fn) => type === 'downloadprogress' && fn({ loaded: 0.5 }) });
        return { translate: async (t) => (t === 'boom' ? Promise.reject(new Error('no')) : `[${o.targetLanguage}] ${t}`) };
      },
    },
    LanguageDetector: { create: async () => ({ detect: async () => detect }) },
  };
  return made;
}
test.afterEach(() => delete globalThis.self);

test('offered languages: the reader’s own first, then common ones, never the novel’s own', () => {
  const list = T.targetChoices(['pt-BR', 'en-GB', 'pt-PT'], 'en');
  assert.deepEqual(list.slice(0, 3), ['pt', 'es', 'fr']);
  assert.ok(!list.includes('en'));
  assert.equal(new Set(list).size, list.length);
  assert.equal(T.languageName('es', 'en'), 'Spanish');
  assert.equal(T.base('zh-Hant-TW'), 'zh');
});

test('hidden when the browser has no translator; the novel’s language as declared, else detected on the device', async () => {
  assert.equal(T.canTranslate(), false);
  assert.equal(await T.availability('en', 'es'), 'no');
  fakeBrowser();
  assert.equal(T.canTranslate(), true);
  assert.equal(await T.sourceLanguage('en-US', 'ignored'), 'en');
  assert.equal(await T.sourceLanguage('', 'Il était une fois'), 'fr');
  fakeBrowser({ detect: [{ detectedLanguage: 'fr', confidence: 0.3 }] });
  assert.equal(await T.sourceLanguage('', 'hmm'), null, 'not sure: no guess');
});

test('availability: ready, needs a download first, or not possible', async () => {
  const made = fakeBrowser();
  assert.equal(await T.availability('en', 'es'), 'ready');
  assert.equal(await T.availability('en', 'ja'), 'download');
  assert.equal(await T.availability('en', 'xx'), 'no');
  assert.equal(await T.availability('en', 'en'), 'no');
  const progress = [];
  const tr = await T.makeTranslator('en', 'ja', (p) => progress.push(p));
  assert.equal(await tr.translate('Hello'), '[ja] Hello');
  assert.deepEqual(progress, [0.5]);
  assert.equal(made[0].sourceLanguage, 'en');
});

test('translating paragraphs: the one on screen first, failures keep their words, Stop stops', async () => {
  fakeBrowser();
  const tr = await T.makeTranslator('en', 'es');
  const blocks = ['one', 'two', 'boom', 'four', '   '];
  const shown = [];
  const progress = [];
  const r = await T.translateBlocks(blocks, tr, { startAt: 1, textOf: (b) => b, apply: (b, t) => shown.push(t), onProgress: (d, n) => progress.push(`${d}/${n}`) });
  assert.deepEqual(shown, ['[es] two', '[es] four', '[es] one']);
  assert.deepEqual(r, { done: 5, failed: 1, stopped: false });
  assert.equal(progress.at(-1), '5/5');
  const ctrl = new AbortController();
  const some = [];
  const r2 = await T.translateBlocks(blocks, tr, { textOf: (b) => b, apply: (b, t) => (some.push(t), ctrl.abort()), signal: ctrl.signal });
  assert.deepEqual(some, ['[es] one']);
  assert.equal(r2.stopped, true);
});
