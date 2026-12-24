// Listening (speech.js): sentences, the voice chosen, the sleep timer, pausing and skipping, and
// going on into the next chapter. A pretend speech engine stands in for the browser's.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../app/js/speech.js';

const pieces = (text, max) => S.sentencesOf(text, max).map((p) => text.slice(p.start, p.end));

test('sentences: split at sentence ends, not after Mr. or initials, with long ones cut at a comma', () => {
  assert.deepEqual(pieces('It was late. Mr. Darcy said nothing! Was he angry? "No," said J. K. Rowling.'), ['It was late.', 'Mr. Darcy said nothing!', 'Was he angry?', '"No," said J. K. Rowling.']);
  assert.deepEqual(pieces('  “Stop!” he cried.  She ran…  '), ['“Stop!”', 'he cried.', 'She ran…']);
  assert.deepEqual(pieces('价格是3.5元。我们走吧！好'), ['价格是3.5元。', '我们走吧！', '好']);
  assert.deepEqual(pieces('One sentence with no end'), ['One sentence with no end']);
  assert.deepEqual(pieces(''), []);
  const long = 'The lantern burned all night across the marsh, and the keeper sat beside it counting the boats, and the boats did not come, and the tide went out and came back in again before morning.';
  const got = pieces(long, 80);
  assert.ok(got.every((p) => p.length <= 80), got.join(' | '));
  assert.equal(got.join(' '), long, 'nothing lost');
  assert.match(got[0], /,$/, 'cut after a comma');
  // offsets point into the original text
  const text = '  Hello there. Bye.';
  assert.deepEqual(S.sentencesOf(text), [{ start: 2, end: 14 }, { start: 15, end: 19 }]);
});

test('the voice: the one picked, else a voice on this device for the novel’s language', () => {
  const list = [
    { name: 'Cloud English', lang: 'en-US', localService: false },
    { name: 'Local British', lang: 'en-GB', localService: true },
    { name: 'Hindi', lang: 'hi-IN', localService: true },
  ];
  assert.equal(S.pickVoice(list, { voiceName: 'Hindi', lang: 'en' }).name, 'Hindi');
  assert.equal(S.pickVoice(list, { voiceName: 'Gone', lang: 'en' }).name, 'Local British');
  assert.equal(S.pickVoice(list, { lang: 'en-US' }).name, 'Local British', 'a voice on the device first');
  assert.equal(S.pickVoice(list, { lang: 'hi' }).name, 'Hindi');
  assert.equal(S.pickVoice(list, { lang: 'ja' }), null);
  assert.equal(S.pickVoice(list, {}), null);
});

test('after a chapter: go on only when wanted, and never into locked or warned chapters', () => {
  const settings = { listenContinue: true };
  const off = { mode: 'off' };
  const next = { id: 'c2', contentAddress: 'https://x.example/c2.md' };
  assert.equal(S.afterChapter({ next, settings, sleep: off }), 'next');
  assert.equal(S.afterChapter({ next, settings: { listenContinue: false }, sleep: off }), 'off');
  assert.equal(S.afterChapter({ next, settings, sleep: { mode: 'chapter' } }), 'sleep');
  assert.equal(S.afterChapter({ next: null, settings, sleep: off }), 'last');
  assert.equal(S.afterChapter({ next: { id: 'c3' }, settings, sleep: off }), 'locked');
  assert.equal(S.afterChapter({ next: { ...next, warnings: ['death'] }, settings, sleep: off }), 'warnings');
  S.listenOnInto('https://x.example/novel.json', 'c2');
  assert.equal(S.takeListenOn('https://x.example/novel.json', 'c3'), false, 'only the chapter it was meant for');
  S.listenOnInto('https://x.example/novel.json', 'c2');
  assert.equal(S.takeListenOn('https://x.example/novel.json', 'c2'), true);
  assert.equal(S.takeListenOn('https://x.example/novel.json', 'c2'), false, 'once');
});

// A pretend speech engine: speak() queues; say() finishes the piece being spoken.
function fakeEngine() {
  const engine = {
    queue: [],
    spoken: [],
    getVoices: () => [{ name: 'Local', lang: 'en-GB', localService: true }],
    speak(u) {
      this.queue.push(u);
      if (this.queue.length === 1) this.begin();
    },
    begin() {
      const u = this.queue[0];
      if (u && !u.started) {
        u.started = true;
        if (u.onstart) u.onstart();
      }
    },
    say() {
      const u = this.queue.shift();
      this.spoken.push(u.text);
      u.onend && u.onend();
      this.begin();
    },
    cancel() {
      const q = this.queue;
      this.queue = [];
      for (const u of q) u.onerror && u.onerror({ error: 'canceled' });
    },
  };
  return engine;
}
class Utterance {
  constructor(text) {
    this.text = text;
  }
}
class Classes extends Set {
  remove(c) {
    this.delete(c);
  }
}
const para = (text) => ({ text, classList: new Classes() });
const setup = (paras, now = () => 0) => {
  const engine = fakeEngine();
  const states = [];
  const marks = [];
  const r = new S.Reader({ synth: engine, Utterance, now, textOf: (el) => el.text, reveal: () => {}, onState: (s) => states.push(s), onPiece: (el, p) => marks.push(p && p.text) });
  r.start(paras, { lang: 'en', rate: 1.2 });
  return { r, engine, states, marks };
};

test('reads sentence by sentence, marks each, and says when the chapter is done', () => {
  const { engine, states, marks } = setup([para('One. Two.'), para('   '), para('Three.')]);
  assert.equal(engine.queue[0].rate, 1.2);
  assert.equal(engine.queue[0].voice.name, 'Local');
  engine.say();
  engine.say();
  engine.say();
  assert.deepEqual(engine.spoken, ['One.', 'Two.', 'Three.']);
  assert.deepEqual(marks.filter(Boolean), ['One.', 'Two.', 'Three.']);
  assert.equal(states.at(-1), 'done');
});

test('pause and go on: the sentence starts again; skipping moves a paragraph', () => {
  const ps = [para('One. Two.'), para('Three.'), para('Four.')];
  const { r, engine, states } = setup(ps);
  engine.say(); // "One."
  r.pause();
  assert.equal(r.state, 'paused');
  assert.equal(engine.queue.length, 0, 'the voice stopped');
  r.resume();
  assert.equal(engine.queue[0].text, 'Two.', 'goes on from the sentence it stopped in');
  r.skip(1);
  assert.equal(engine.queue[0].text, 'Three.');
  assert.ok(ps[1].classList.has('speaking') && !ps[0].classList.has('speaking'));
  r.skip(-5);
  assert.equal(engine.queue[0].text, 'One.', 'not before the start');
  r.setOptions({ rate: 1.5 });
  assert.equal(engine.queue[0].rate, 1.5, 'a new speed starts the sentence again');
  r.stop();
  assert.equal(states.at(-1), 'stopped');
  assert.ok(!ps[0].classList.has('speaking'));
});

test('sleep timer: stops after the minutes, or lets the chapter end', () => {
  let t = 1_000_000;
  S.setSleep(15, t);
  assert.equal(S.sleepMinutesLeft(t + 60_000), 14);
  const { engine, states } = setup([para('One. Two. Three.')], () => t);
  engine.say();
  t += 15 * 60_000;
  engine.say(); // the next sentence would start now
  assert.equal(states.at(-1), 'slept');
  assert.deepEqual(engine.spoken, ['One.', 'Two.']);
  S.setSleep('chapter');
  assert.deepEqual(S.sleepState(), { mode: 'chapter', until: 0 });
  assert.equal(S.sleepMinutesLeft(), null);
  S.setSleep('off');
  assert.equal(S.sleepState().mode, 'off');
});

test('a sentence cut off by something else is tried once more, then reading stops', () => {
  const { engine, states } = setup([para('One. Two.')]);
  engine.queue[0].onerror({ error: 'interrupted' });
  assert.equal(engine.queue[0].text, 'One.', 'tried again');
  engine.queue[0].onerror({ error: 'interrupted' });
  assert.equal(states.at(-1), 'stopped');
});

test('readings above characters: the voice says the reading, the words keep their places', () => {
  // A small stand-in for <p>「<ruby>火球<rt data-ui>ファイアボール</rt></ruby>！」と<ruby>人<rt data-ui>ひと</rt></ruby>は言った。</p>
  const node = (tagName, kids, ui) => ({ nodeType: 1, tagName, childNodes: kids, hasAttribute: () => Boolean(ui), get textContent() { return kids.map((k) => k.data ?? k.textContent).join(''); }, querySelector: (sel) => { const all = (n) => (n.childNodes || []).flatMap((k) => [k, ...all(k)]); return all(node(tagName, kids)).find((k) => k.tagName === sel.toUpperCase()) || null; } });
  const text = (data) => ({ nodeType: 3, data });
  const ruby = (a, b) => node('RUBY', [text(a), node('RT', [text(b)], true)]);
  const p = node('P', [text('「'), ruby('火球', 'ファイアボール'), text('！」と'), ruby('人', 'ひと'), text('は言った。')]);
  const words = '「火球！」と人は言った。';
  assert.equal(S.aloud(p, words, 0, words.length), '「ファイアボール！」とひとは言った。');
  assert.equal(S.aloud(p, words, 5, words.length), 'とひとは言った。');
  assert.equal(S.aloud(node('P', [text('Plain.')]), 'Plain.', 0, 6), 'Plain.');
});
