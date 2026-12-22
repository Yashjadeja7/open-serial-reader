// "Find in this novel" (find.js): paragraph numbers that match the reader's, case and accents that
// don't matter, snippets in the original words, and results across chapters in reading order.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../app/js/find.js';
import { buildText } from '../app/js/text-view.js';
import { fakeDocument } from './fake-dom.js';

const chapter = `# The Keeper

Maren walked to the *lighthouse*.

* * *

![A bell](bell.png)

> "Café au lait," said Ilse. Nobody in Saltmere drank café.

Unknown things stay out.

The LIGHTHOUSE burned salt, and the lighthouse never went out.
`;

test('paragraph numbers are the ones the reader gives (scene breaks don’t count, pictures do)', () => {
  const paras = F.paragraphsOf(chapter);
  const shown = buildText(fakeDocument, chapter, { pictures: false });
  const numbered = new Map(shown.filter((el) => el.getAttribute('data-paragraph')).map((el) => [Number(el.getAttribute('data-paragraph')), el.textContent.replace(/\s+/g, ' ').trim()]));
  for (const p of paras) assert.equal(numbered.get(p.paragraph), p.text, `paragraph ${p.paragraph}`);
  assert.deepEqual(paras.map((p) => p.paragraph), [1, 2, 4, 5, 6], 'the picture is number 3 but isn’t searched');
});

test('case and accents don’t matter; the match is shown in the original words', () => {
  const text = 'Nobody in Saltmere drank CAFÉ, not even Zoë.';
  assert.deepEqual(F.findAll(text, 'cafe').map((m) => text.slice(m.start, m.end)), ['CAFÉ']);
  assert.deepEqual(F.findAll(text, 'zoe').map((m) => text.slice(m.start, m.end)), ['Zoë']);
  assert.deepEqual(F.findAll('Straße und STRASSE', 'straße').length, 1);
  assert.deepEqual(F.findAll('aaaa', 'aa').length, 2, 'matches don’t overlap');
  assert.deepEqual(F.findAll('text', '   '), []);
  const decomposed = 'Cafe\u0301 noir'; // é written as e + accent
  assert.deepEqual(F.findAll(decomposed, 'café').map((m) => decomposed.slice(m.start, m.end)), ['Cafe\u0301']);
});

test('snippets: some words either side, cut at word ends', () => {
  const text = 'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen';
  const s = F.snippet(text, text.indexOf('eight'), text.indexOf('eight') + 5, 15);
  assert.equal(s.match, 'eight');
  assert.equal(s.before, '…six seven ', 'starts at a whole word');
  assert.equal(s.after, ' nine ten…', 'ends at a whole word');
  assert.equal(F.snippet('short', 0, 5).before, '');
});

test('across chapters, in reading order, with a limit', () => {
  const chapters = [
    { entry: { id: 'c1' }, text: chapter },
    { entry: { id: 'c2' }, text: 'No lights here.\n\nOnly the lighthouse keeper.' },
    { entry: { id: 'c3' }, text: 'Nothing.' },
  ];
  const found = F.searchChapters(chapters, 'lighthouse');
  assert.equal(found.total, 4);
  assert.equal(found.chapters, 2);
  assert.deepEqual(found.results.map((r) => `${r.entry.id}:${r.paragraph}`), ['c1:2', 'c1:6', 'c1:6', 'c2:2']);
  assert.equal(found.results[1].match, 'LIGHTHOUSE');
  const few = F.searchChapters(chapters, 'lighthouse', { limit: 2 });
  assert.equal(few.results.length, 2);
  assert.equal(few.total, 4);
  assert.equal(F.searchChapters(chapters, 'zzz').total, 0);
});
