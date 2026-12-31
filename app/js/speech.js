// Free read-aloud with the device's own voices (readers 4.2, app-maker step 5).
// Reads the chapter text and picture descriptions; skips author notes unless the reader asks.
// Each paragraph is spoken a sentence at a time, so the sentence being read can be marked on screen,
// a pause picks up at the start of that sentence, and long chunks never reach browsers that stop
// speaking them. A sleep timer can stop it after some minutes or at the end of the chapter.

import { speakableText } from './text-view.js';

const globalSynth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
export const speechAvailable = () => Boolean(globalSynth);

export function voices() {
  return globalSynth ? globalSynth.getVoices() : [];
}

export function onVoicesChanged(fn) {
  if (globalSynth) globalSynth.addEventListener('voiceschanged', fn);
}

// The best voice: the one the reader picked, else one for the novel's language (a local one first).
export function pickVoice(list, { voiceName, lang } = {}) {
  const chosen = voiceName && list.find((v) => v.name === voiceName);
  if (chosen) return chosen;
  if (!lang) return null;
  const base = lang.toLowerCase().split('-')[0];
  const fits = list.filter((v) => (v.lang || '').toLowerCase().replace('_', '-').split('-')[0] === base);
  return fits.find((v) => (v.lang || '').toLowerCase() === lang.toLowerCase() && v.localService) || fits.find((v) => v.localService) || fits[0] || null;
}

// ---------- sentences ----------

const ABBREVIATION = /(?:^|[\s(“"‘'])(?:Mr|Mrs|Ms|Mx|Dr|St|Jr|Sr|Prof|Capt|Col|Gen|Lt|Sgt|Mt|Rev|Hon|vs|etc|e\.g|i\.e|cf|approx|[A-Z])\.$/;
const SENTENCE_END = /[.!?…]+["'”’)\]»]*(?=\s|$)|[。！？]+["'”’)\]」』]*/g;

// Splits text into pieces to speak: whole sentences, with very long ones cut at a comma or space.
// Returns [{ start, end }] offsets into text (no space at either end of a piece).
export function sentencesOf(text, max = 220) {
  const out = [];
  const push = (from, to) => {
    while (from < to && /\s/.test(text[from])) from++;
    while (to > from && /\s/.test(text[to - 1])) to--;
    if (to <= from) return;
    while (to - from > max) {
      const slice = text.slice(from, from + max);
      let cut = -1;
      for (const re of [/[,;:—–]\s/g, /\s/g]) {
        let m;
        while ((m = re.exec(slice))) if (m.index >= 40) cut = m.index + 1;
        if (cut > 0) break;
      }
      if (cut <= 0) cut = max;
      push(from, from + cut);
      from += cut;
      while (from < to && /\s/.test(text[from])) from++;
    }
    if (to > from) out.push({ start: from, end: to });
  };
  let start = 0;
  SENTENCE_END.lastIndex = 0;
  let m;
  while ((m = SENTENCE_END.exec(text))) {
    const stop = m.index + m[0].length;
    if (m[0] === '.' && ABBREVIATION.test(text.slice(Math.max(0, stop - 12), stop))) continue;
    push(start, stop);
    start = stop;
  }
  push(start, text.length);
  return out;
}

// A DOM Range over [start, end) of an element's spoken text (the same text speakableText reads:
// every text node except the app's own [data-ui] bits, with the leading space trimmed).
export function textRange(el, start, end) {
  const nodes = [];
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) nodes.push(c);
      else if (c.nodeType === 1 && !c.hasAttribute('data-ui')) walk(c);
    }
  };
  walk(el);
  const full = nodes.map((n) => n.data).join('');
  const lead = full.length - full.trimStart().length;
  const at = (pos, isEnd) => {
    let p = pos + lead;
    for (const n of nodes) {
      if (isEnd ? p <= n.data.length : p < n.data.length) return [n, p];
      p -= n.data.length;
    }
    return null;
  };
  const a = at(start, false);
  const b = at(end, true);
  if (!a || !b) return null;
  const range = el.ownerDocument.createRange();
  range.setStart(a[0], a[1]);
  range.setEnd(b[0], b[1]);
  return range;
}

// What the voice says for text[start, end): the words, with readings in place of the characters they stand above.
export function aloud(el, text, start, end) {
  if (!el.querySelector || !el.querySelector('ruby')) return text.slice(start, end);
  const swaps = [];
  let at = 0;
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) at += c.data.length;
      else if (c.nodeType === 1 && !c.hasAttribute('data-ui')) {
        const from = at;
        walk(c);
        const reading = c.tagName === 'RUBY' && c.querySelector('rt');
        if (reading) swaps.push({ from, to: at, say: reading.textContent });
      }
    }
  };
  walk(el);
  const lead = el.textContent.length - el.textContent.trimStart().length;
  let out = '';
  let done = start;
  for (const s of swaps) {
    const [from, to] = [s.from - lead, s.to - lead];
    if (from < done || to > end) continue;
    out += text.slice(done, from) + s.say;
    done = to;
  }
  return out + text.slice(done, end);
}

// Only text paragraphs get sentence marks (a picture is read as its description).
export const hasSentences = (el) => el.tagName !== 'IMG' && el.tagName !== 'HR' && !(el.getAttribute && el.getAttribute('data-alt') !== null) && !(el.querySelector && el.querySelector('[data-alt]'));

// Marks the sentence being read with the CSS Custom Highlight API, where the browser has it.
// Nothing is added to the chapter's own elements. Without it, the paragraph alone is marked.
export const canMarkSentences = () => typeof CSS !== 'undefined' && Boolean(CSS.highlights) && typeof Highlight !== 'undefined';
export function markSentence(range) {
  if (!canMarkSentences()) return;
  if (range) CSS.highlights.set('osr-speaking', new Highlight(range));
  else CSS.highlights.delete('osr-speaking');
}

// ---------- sleep timer (kept across chapters while reading aloud goes on) ----------

let sleep = { mode: 'off', until: 0 };
const sleepListeners = new Set();
// mode: 'off', 'chapter' (stop at the end of this chapter) or a number of minutes.
export function setSleep(mode, now = Date.now()) {
  sleep = typeof mode === 'number' && mode > 0 ? { mode, until: now + mode * 60000 } : mode === 'chapter' ? { mode: 'chapter', until: 0 } : { mode: 'off', until: 0 };
  for (const fn of sleepListeners) fn(sleep);
}
export const sleepState = () => ({ ...sleep });
export function onSleepChange(fn) {
  sleepListeners.add(fn);
  return () => sleepListeners.delete(fn);
}
// Whole minutes left (rounded up), or null when no clock is running.
export function sleepMinutesLeft(now = Date.now()) {
  return sleep.until ? Math.max(0, Math.ceil((sleep.until - now) / 60000)) : null;
}
const sleepIsUp = (now) => Boolean(sleep.until) && now >= sleep.until;

// ---------- going on into the next chapter ----------

let carryOn = null;
// Called just before moving to the next chapter while reading aloud.
export function listenOnInto(address, entryId) {
  carryOn = { address, entryId, at: Date.now() };
}
// True once, when this chapter was opened by read-aloud going on (within a minute).
export function takeListenOn(address, entryId) {
  const c = carryOn;
  carryOn = null;
  return Boolean(c && c.address === address && c.entryId === entryId && Date.now() - c.at < 60000);
}

// What to do at the end of a chapter: 'next', or why not.
export function afterChapter({ next, settings, sleep }) {
  if (sleep.mode === 'chapter') return 'sleep';
  if (settings.listenContinue === false) return 'off';
  if (!next) return 'last';
  if (!next.contentAddress) return 'locked';
  if (Array.isArray(next.warnings) && next.warnings.length) return 'warnings';
  return 'next';
}

// ---------- the reader ----------

export class Reader {
  // onState(state, index): 'playing', 'paused', 'stopped', 'done' (reached the end), 'slept' (the timer).
  // reveal(el): bring the paragraph being read into view (scroll, or turn to its page).
  // onPiece(el, piece): a sentence starts ({ start, end, text }), or null when nothing is being read.
  constructor({ onState, reveal, onPiece, synth = globalSynth, Utterance = globalThis.SpeechSynthesisUtterance, now = () => Date.now(), textOf = speakableText } = {}) {
    this.Utterance = Utterance;
    this.onState = onState || (() => {});
    this.reveal = reveal || ((el) => el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    this.onPiece = onPiece || (() => {});
    this.synth = synth;
    this.now = now;
    this.textOf = textOf;
    this.items = [];
    this.index = 0;
    this.piece = 0;
    this.playing = false;
    this.paused = false;
    this.token = 0;
    this.current = null;
    this.options = {};
  }

  get state() {
    return this.paused ? 'paused' : this.playing ? 'playing' : 'stopped';
  }

  // items: elements to read, in order.
  start(items, { from = 0, voiceName, lang, rate = 1 } = {}) {
    if (!this.synth) return;
    this.stop({ quiet: true });
    this.items = items;
    this.index = Math.max(0, Math.min(from, items.length));
    this.piece = 0;
    this.options = { voiceName, lang, rate };
    this.playing = true;
    this.paused = false;
    this.retried = false;
    this.speakCurrent();
  }

  // New speed or voice: the sentence being read starts again with it.
  setOptions(change) {
    this.options = { ...this.options, ...change };
    if (this.playing && !this.paused) this.restart();
  }

  restart() {
    this.token++;
    this.synth.cancel();
    this.speakCurrent();
  }

  unmark() {
    if (this.current && this.current.classList) this.current.classList.remove('speaking');
    this.current = null;
    this.onPiece(null, null);
  }

  speakCurrent() {
    const token = ++this.token;
    if (sleepIsUp(this.now())) return this.finish('slept');
    if (this.index >= this.items.length) return this.finish('done');
    const el = this.items[this.index];
    const text = this.textOf(el);
    const pieces = text ? sentencesOf(text) : [];
    if (!pieces.length) {
      this.index++;
      this.piece = 0;
      return this.speakCurrent();
    }
    if (this.piece >= pieces.length) this.piece = 0;
    if (this.current !== el) {
      this.unmark();
      this.current = el;
      if (el.classList) el.classList.add('speaking');
      this.reveal(el);
    }
    this.onState('playing', this.index);
    const voice = pickVoice(this.synth.getVoices ? this.synth.getVoices() : [], this.options);
    // Keep the pieces referenced: some browsers otherwise discard them and never report "finished".
    this.utterances = [];
    pieces.forEach((p, i) => {
      if (i < this.piece) return;
      const u = new this.Utterance(aloud(el, text, p.start, p.end));
      this.utterances.push(u);
      if (voice) u.voice = voice;
      if (voice || this.options.lang) u.lang = voice ? voice.lang : this.options.lang;
      u.rate = this.options.rate || 1;
      u.onstart = () => {
        if (token !== this.token || !this.playing) return;
        if (sleepIsUp(this.now())) return this.finish('slept');
        this.piece = i;
        this.onPiece(el, { ...p, text: text.slice(p.start, p.end) });
      };
      u.onend = () => {
        if (token !== this.token || !this.playing) return;
        this.retried = false;
        if (i < pieces.length - 1) return;
        this.index++;
        this.piece = 0;
        this.speakCurrent();
      };
      // Something else (another app's sound, the page going to the background) cut us off:
      // try this sentence once more, then stop instead of hanging.
      u.onerror = (ev) => {
        if (token !== this.token || !this.playing) return;
        if (ev && (ev.error === 'interrupted' || ev.error === 'canceled') && this.paused) return;
        if (!this.retried) {
          this.retried = true;
          this.restart();
        } else this.stop();
      };
      this.synth.speak(u);
    });
  }

  finish(state) {
    this.playing = false;
    this.paused = false;
    this.token++;
    this.synth.cancel();
    this.unmark();
    this.onState(state, this.index);
  }

  // Pausing stops the voice; going on starts that sentence again (pausing for long breaks some browsers).
  pause() {
    if (!this.synth || !this.playing || this.paused) return;
    this.paused = true;
    this.token++;
    this.synth.cancel();
    this.onState('paused', this.index);
  }

  resume() {
    if (!this.synth || !this.playing) return;
    this.paused = false;
    this.speakCurrent();
  }

  // Forward or back a paragraph.
  skip(by) {
    if (!this.playing) return;
    this.index = Math.max(0, Math.min(this.items.length - 1, this.index + by));
    this.piece = 0;
    if (this.paused) {
      this.unmark();
      const el = this.items[this.index];
      if (el) {
        this.current = el;
        if (el.classList) el.classList.add('speaking');
        this.reveal(el);
      }
      return;
    }
    this.restart();
  }

  stop({ quiet = false } = {}) {
    const was = this.playing;
    this.playing = false;
    this.paused = false;
    this.token++;
    if (this.synth) this.synth.cancel();
    this.unmark();
    if (!quiet || was) this.onState('stopped');
  }
}
