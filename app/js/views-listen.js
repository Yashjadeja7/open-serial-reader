// Listening: the sheet with voice, speed, sleep timer and "keep going"; the phone's media controls
// (lock screen, headphones, keyboard media keys) where the browser offers them; and carrying
// read-aloud on into the next chapter.

import { h, clear } from './dom.js';
import { state, updateSettings } from './app.js';
import { openSheet, sheetOptions } from './sheet.js';
import { voices, onVoicesChanged, pickVoice, setSleep, sleepState, sleepMinutesLeft, onSleepChange } from './speech.js';
import { toNetwork } from './net.js';

const SLEEP_CHOICES = [
  { value: 'off', label: 'Off' },
  { value: 'chapter', label: 'End of chapter' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
  { value: 60, label: '60 min' },
];

export function sleepWords(now = Date.now()) {
  const s = sleepState();
  if (s.mode === 'chapter') return 'Stops at the end of this chapter.';
  const left = sleepMinutesLeft(now);
  if (left === null) return 'Keeps reading until you stop it.';
  return left <= 1 ? 'Stops in less than a minute.' : `Stops in ${left} minutes.`;
}

const speedWords = (r) => `${Number(r).toFixed(1).replace(/\.0$/, '')}×`;

// Voices for the novel's language first, then the rest.
function voiceSelect(lang, onPick) {
  const select = h('select', { name: 'voice', onchange: (ev) => onPick(ev.target.value) });
  const fill = () => {
    const all = voices();
    const base = (lang || '').toLowerCase().split('-')[0];
    const fits = (v) => base && (v.lang || '').toLowerCase().replace('_', '-').split('-')[0] === base;
    const auto = pickVoice(all, { lang });
    const option = (v) => h('option', { value: v.name, selected: v.name === state.settings.voice }, `${v.name} (${v.lang})`);
    clear(
      select,
      h('option', { value: '' }, auto ? `Best for this novel (${auto.name})` : "Best for this novel's language"),
      base && all.some(fits) ? h('optgroup', { label: 'This novel’s language' }, all.filter(fits).map(option)) : null,
      all.some((v) => !fits(v)) ? h('optgroup', { label: base && all.some(fits) ? 'Other languages' : 'Voices' }, all.filter((v) => !fits(v)).map(option)) : null,
    );
  };
  fill();
  onVoicesChanged(() => select.isConnected && fill());
  return select;
}

// The "Listening" sheet. speaker: the Reader on this chapter (speech.js).
export function openListenSheet({ speaker, lang, words }) {
  const box = h('div', { class: 'listen-controls' });
  const rate = h('output', { class: 'listen-rate' }, speedWords(state.settings.rate));
  const sleepNote = h('p', { class: 'muted small', 'aria-live': 'polite' });
  const sleepGroup = h('div', { class: 'choice-group', role: 'group', 'aria-label': 'Sleep timer' });
  const drawSleep = () => {
    const now = sleepState().mode;
    clear(sleepGroup, SLEEP_CHOICES.map((c) => h('button', { type: 'button', class: 'choice', 'aria-pressed': String(c.value === now), onclick: () => setSleep(c.value) }, c.label)));
    sleepNote.textContent = sleepWords();
  };
  drawSleep();
  const stopWatching = onSleepChange(() => (box.isConnected ? drawSleep() : stopWatching()));
  const tick = setInterval(() => (box.isConnected ? (sleepNote.textContent = sleepWords()) : clearInterval(tick)), 15000);

  const active = () => speaker.state !== 'stopped';
  const check = (label, key, hint) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.settings[key] !== false, onchange: (ev) => updateSettings({ [key]: ev.target.checked }) }), h('span', {}, label, hint ? h('span', { class: 'muted small block' }, hint) : null));
  clear(
    box,
    active()
      ? h(
          'div',
          { class: 'listen-skip', role: 'group', 'aria-label': 'Move through the text' },
          h('button', { type: 'button', 'aria-label': 'Back a paragraph', onclick: () => speaker.skip(-1) }, h('span', { 'aria-hidden': 'true' }, '⏮'), ' Back'),
          h('button', { type: 'button', 'aria-label': 'Forward a paragraph', onclick: () => speaker.skip(1) }, 'Forward ', h('span', { 'aria-hidden': 'true' }, '⏭')),
        )
      : null,
    h('label', { class: 'listen-row' }, h('span', { class: 'display-label' }, 'Voice'), voiceSelect(lang, (name) => {
      updateSettings({ voice: name });
      speaker.setOptions({ voiceName: name });
    })),
    h(
      'label',
      { class: 'listen-row' },
      h('span', { class: 'display-label' }, 'Speed'),
      h('input', {
        type: 'range',
        min: '0.6',
        max: '2',
        step: '0.1',
        value: state.settings.rate,
        'aria-valuetext': speedWords(state.settings.rate),
        oninput: (ev) => {
          rate.textContent = speedWords(ev.target.value);
          ev.target.setAttribute('aria-valuetext', speedWords(ev.target.value));
        },
        onchange: (ev) => {
          updateSettings({ rate: Number(ev.target.value) });
          speaker.setOptions({ rate: Number(ev.target.value) });
        },
      }),
      rate,
    ),
    h('div', { class: 'listen-row' }, h('span', { class: 'display-label' }, 'Sleep timer'), sleepGroup),
    sleepNote,
    check(`Keep going into the next ${words.one}`, 'listenContinue', `Stops at a locked ${words.one} or one with content warnings.`),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: state.settings.readNotesAloud, onchange: (ev) => updateSettings({ readNotesAloud: ev.target.checked }) }), "Also read the author's notes"),
    h('p', { class: 'muted small' }, 'Voices come with your device; the words never leave it.'),
  );
  openSheet('Listening', sheetOptions({ class: 'listen-sheet' }), box);
}

// ---------- media controls ----------

const media = () => (typeof navigator !== 'undefined' && 'mediaSession' in navigator ? navigator.mediaSession : null);

// Shows the chapter on the lock screen and in the browser's media controls, and answers its buttons.
// Returns a function that clears it all.
export function mediaControls({ d, entry, label, cover, actions }) {
  const ms = media();
  if (!ms) return () => {};
  try {
    const artwork = cover ? [{ src: toNetwork(cover), sizes: '512x512' }] : [];
    ms.metadata = new MediaMetadata({ title: `${label}: ${entry.title}`, artist: (d.authors || []).map((a) => a && a.name).filter(Boolean).join(', '), album: d.title, artwork });
  } catch {
    // An old browser without MediaMetadata: buttons still work.
  }
  const names = ['play', 'pause', 'stop', 'nexttrack', 'previoustrack', 'seekforward', 'seekbackward'];
  for (const name of names) {
    try {
      ms.setActionHandler(name, actions[name] || null);
    } catch {
      // This browser doesn't know that button.
    }
  }
  return () => {
    for (const name of names) {
      try {
        ms.setActionHandler(name, null);
      } catch {
        // as above
      }
    }
    ms.metadata = null;
    ms.playbackState = 'none';
  };
}

export function mediaState(s) {
  const ms = media();
  if (ms) ms.playbackState = s === 'playing' ? 'playing' : s === 'paused' ? 'paused' : 'none';
}
