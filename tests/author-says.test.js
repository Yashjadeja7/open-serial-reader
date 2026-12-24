// What the author tells readers about the novel: the next chapter, how it was made, what they ask of AI.
import test from 'node:test';
import assert from 'node:assert/strict';
import { comingUp, whenWords, nextWords, scheduleWords, madeWords, aiWords, mayTranslate } from '../app/js/author-says.js';

const now = new Date(2026, 11, 20, 12, 0).getTime(); // a Sunday, noon, in the reader's own time
const at = (day, hour, min = 0, month = 11, year = 2026) => new Date(year, month, day, hour, min).toISOString();
const say = { now, locale: 'en-GB' };

test('"when" in the reader’s own words and time', () => {
  assert.match(whenWords(at(20, 18), say), /^today, /);
  assert.match(whenWords(at(21, 9), say), /^tomorrow, /);
  assert.match(whenWords(at(24, 18), say), /^Thursday, /);
  assert.match(whenWords(at(10, 18, 0, 0, 2027), say), /^10 January 2027, /);
  assert.equal(whenWords(at(20, 18), { now, locale: 'en-US' }), 'today, 6 pm');
  assert.equal(whenWords(at(20, 18, 30), { now, locale: 'en-US' }), 'today, 6:30 pm');
  assert.equal(whenWords('soon', say), '');
});

test('the next chapter: only promises still ahead, soonest first, never "late" (core 3.7.5)', () => {
  const novel = { upcoming: [{ id: 'c', published: at(27, 18) }, { id: 'a', published: at(19, 18) }, { id: 'b', published: at(24, 18) }, { type: 'poll', published: at(21, 9) }, null, { published: 'soon' }] };
  assert.deepEqual(comingUp(novel, { now }).map((u) => u.id), ['b', 'c']);
  assert.deepEqual(comingUp(novel, { now, have: ['b'] }).map((u) => u.id), ['c'], 'it came out early');
  assert.match(nextWords(novel, { ...say, one: 'part' }), /^Next part Thursday, /);
  assert.match(nextWords({ upcoming: [{ type: 'extra', access: 'locked', published: at(24, 18) }] }, say), /^Next extra Thursday, .*, for supporters first$/);
  for (const n of [{}, null, { upcoming: 'x' }, { upcoming: [{ published: at(19, 18) }] }]) assert.equal(nextWords(n, say), null);
});

test('how often, or a break', () => {
  assert.equal(scheduleWords({ schedule: { text: ' Every Sunday ' } }, say), 'Every Sunday');
  assert.equal(scheduleWords({ schedule: { text: 'Every Sunday', pause_until: at(10, 0, 0, 0, 2027) } }, say), 'On a break until 10 January 2027');
  assert.equal(scheduleWords({ schedule: { text: 'Every Sunday', pause_until: at(1, 0) } }, say), 'Every Sunday', 'the break is over');
  assert.equal(scheduleWords({}, say), null);
});

test('how it was made is always the author’s word, and nothing is said about what they left out', () => {
  assert.equal(madeWords({ made: { text: 'human', cover: 'ai-assisted' } }), 'The author says: written by a person; the cover was made with AI help.');
  assert.equal(madeWords({ made: { text: 'ai', note: 'Edited by me' } }), 'The author says: written by AI. “Edited by me”');
  for (const n of [{}, { made: {} }, { made: { text: 'robots' } }, { made: { text: 'constructor' } }, { made: 'human' }]) assert.equal(madeWords(n), null);
});

test('what they ask of AI; only a plain "no" switches translating off', () => {
  assert.equal(aiWords({ ai: { training: false } }), 'Please don’t use this text to train AI.');
  assert.match(aiWords({ ai: { training: false, answers: false, search: false } }), /train AI, or to answer .*search engines\.$/);
  assert.equal(aiWords({ ai: { training: true } }), 'The author allows training AI with this text.');
  assert.equal(aiWords({ ai: { translate: false } }), null);
  assert.equal(aiWords({}), null, 'a missing answer isn’t a yes, and isn’t shown');
  assert.equal(mayTranslate({ ai: { translate: false } }), false);
  for (const n of [{}, null, { ai: {} }, { ai: { translate: 'no' } }, { ai: { training: false } }]) assert.equal(mayTranslate(n), true);
});
