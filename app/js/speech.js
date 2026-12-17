// Free read-aloud with the device's own voices (readers 4.2, app-maker step 5).
// Reads the chapter text and picture descriptions; skips author notes unless the reader asks.
// Long paragraphs are split into sentences, because some browsers stop speaking long chunks.

import { speakableText } from './text-view.js';

const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
export const speechAvailable = () => Boolean(synth);

export function voices() {
  return synth ? synth.getVoices() : [];
}

export function onVoicesChanged(fn) {
  if (synth) synth.addEventListener('voiceschanged', fn);
}

function chunks(text) {
  const parts = text.match(/[^.!?。！？]+[.!?。！？]*["'”’)]*\s*/g) || [text];
  const out = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + p).length > 220 && cur) {
      out.push(cur);
      cur = '';
    }
    cur += p;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

export class Reader {
  // reveal(el): bring the paragraph being read into view (scroll, or turn to its page).
  constructor({ onState, reveal } = {}) {
    this.onState = onState || (() => {});
    this.reveal = reveal || ((el) => el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
    this.items = [];
    this.index = 0;
    this.playing = false;
    this.token = 0;
  }

  // items: elements to read, in order. Elements inside notes are skipped unless includeNotes.
  start(items, { from = 0, voiceName, lang, rate = 1 } = {}) {
    if (!synth) return;
    this.stop();
    this.items = items;
    this.index = from;
    this.options = { voiceName, lang, rate };
    this.playing = true;
    this.speakCurrent();
  }

  speakCurrent() {
    const token = ++this.token;
    document.querySelectorAll('.speaking').forEach((e) => e.classList.remove('speaking'));
    if (this.index >= this.items.length) {
      this.playing = false;
      this.onState('done');
      return;
    }
    const el = this.items[this.index];
    const text = speakableText(el);
    if (!text) {
      this.index++;
      return this.speakCurrent();
    }
    el.classList.add('speaking');
    this.reveal(el);
    this.onState('playing', this.index);
    const parts = chunks(text);
    const voice = voices().find((v) => v.name === this.options.voiceName) || voices().find((v) => this.options.lang && v.lang.toLowerCase().startsWith(this.options.lang.toLowerCase()));
    // Keep the pieces referenced: some browsers otherwise discard them and never report "finished".
    this.utterances = [];
    parts.forEach((part, i) => {
      const u = new SpeechSynthesisUtterance(part);
      this.utterances.push(u);
      if (voice) u.voice = voice;
      if (this.options.lang) u.lang = voice ? voice.lang : this.options.lang;
      u.rate = this.options.rate;
      if (i === parts.length - 1) {
        u.onend = () => {
          if (token !== this.token || !this.playing) return;
          this.retried = false;
          this.index++;
          this.speakCurrent();
        };
      }
      // Something else (another app's sound, the page going to the background) cut us off:
      // try this paragraph once more, then stop instead of hanging.
      u.onerror = () => {
        if (token !== this.token || !this.playing) return;
        if (!this.retried) {
          this.retried = true;
          synth.cancel();
          this.speakCurrent();
        } else this.stop();
      };
      synth.speak(u);
    });
  }

  pause() {
    if (!synth) return;
    synth.pause();
    this.onState('paused', this.index);
  }

  resume() {
    if (!synth) return;
    synth.resume();
    this.onState('playing', this.index);
  }

  stop() {
    this.playing = false;
    this.token++;
    if (synth) synth.cancel();
    document.querySelectorAll('.speaking').forEach((e) => e.classList.remove('speaking'));
    this.onState('stopped');
  }
}
