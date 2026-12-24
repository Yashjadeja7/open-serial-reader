// First lines: the opening sentence of a chapter (app/js/first-line.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sentences, firstLine } from '../app/js/first-line.js';

test('sentences end where they should: not at titles, initials, or speech that carries on', () => {
  assert.deepEqual(sentences('Mr. Bennet was odd. His wife was not.'), ['Mr. Bennet was odd.', 'His wife was not.']);
  assert.deepEqual(sentences('H. G. Wells wrote it. We read it.'), ['H. G. Wells wrote it.', 'We read it.']);
  assert.deepEqual(sentences('“Oh dear!” said the rabbit. “Late!”'), ['“Oh dear!” said the rabbit.', '“Late!”']);
});

test('the first real sentence is used: headings, dates and names above it are passed over', () => {
  assert.equal(firstLine(['LETTER 1', 'To Mrs. Saville, England', 'You will rejoice to hear that no disaster has accompanied my undertaking. I arrived here yesterday.']), 'You will rejoice to hear that no disaster has accompanied my undertaking.');
  // The real Frankenstein: both lines above the letter end in a full stop.
  assert.equal(firstLine(['To Mrs. Saville, England.', 'St. Petersburgh, Dec. 11th, 17—.', 'You will rejoice to hear that no disaster has accompanied my undertaking.']), 'You will rejoice to hear that no disaster has accompanied my undertaking.');
  assert.equal(firstLine(['Maren Holt of Saltmere ran.']), 'Maren Holt of Saltmere ran.', 'a sentence full of names is still one');
});

test('stories in every script have a first line: no small letters, no spaces, other full stops', () => {
  assert.equal(firstLine(['अध्याय १', 'उस रात समुद्र बहुत दूर तक पीछे चला गया था और किनारे पर कोई नहीं था। मारेन अकेली थी।']), 'उस रात समुद्र बहुत दूर तक पीछे चला गया था और किनारे पर कोई नहीं था।');
  assert.equal(firstLine(['第一章', '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。']), '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。');
  assert.equal(firstLine(['كانت ليلة طويلة لم ينم فيها أحد؟ ثم جاء الصباح.']), 'كانت ليلة طويلة لم ينم فيها أحد؟ ثم جاء الصباح.');
});

test('a very short opening brings the next sentence along', () => {
  assert.equal(firstLine(['Call me Ishmael. Some years ago, never mind how long, I went to sea.']), 'Call me Ishmael. Some years ago, never mind how long, I went to sea.');
});

test('a very long one stops at a pause; nothing to show gives null', () => {
  const line = firstLine([`It began, ${'and it went on and on, '.repeat(30)}until it ended.`]);
  assert.ok([...line].length <= 302, String(line.length));
  assert.match(line, /[a-z] …$/);
  assert.equal(firstLine([]), null);
  assert.equal(firstLine(['CHAPTER ONE', '***']), null);
});
