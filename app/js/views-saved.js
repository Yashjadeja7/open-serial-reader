// "Where is my reading saved?" The same calm answer everywhere it matters: You, the Library, after the
// first Follow and after the first finished chapter. And the one question worth asking after a Follow:
// whether to say when the next chapter comes out.

import { h, clear } from './dom.js';
import { icon } from './icons.js';
import { state, link, saveLocalState } from './app.js';
import { loadSession, signedIn, accountService, accountButtons, ago } from './views-account.js';
import { notificationsAvailable, permission, turnOn } from './alerts.js';
import { thisDevice } from './device.js';

const accountPage = link('settings', { s: 'account' });
const backupPage = link('settings', { s: 'backup' });

// In one short sentence.
export function savedWords() {
  const s = loadSession();
  if (!signedIn()) return `Saved on ${thisDevice()} only.`;
  if (s.problem) return `Saved on ${thisDevice()}. Your account couldn’t be reached.`;
  return 'Saved to your account.';
}

// The Library's line, with the way to do something about it.
export function savedLine() {
  const more = signedIn() ? null : accountService() ? h('a', { href: accountPage }, 'Keep it safe') : h('a', { href: backupPage }, 'Save a backup');
  return h('p', { class: 'muted small saved-line' }, savedWords(), more ? [' ', more] : null);
}

// The first thing on You.
export function savedCard() {
  const s = signedIn();
  if (s)
    return h(
      'a',
      { class: 'saved-card', href: accountPage },
      icon('user'),
      h('span', {}, h('strong', {}, (s.user && s.user.name) || 'Your account'), h('span', { class: s.problem ? 'problem' : 'muted' }, s.problem ? savedWords() : s.synced ? `Saved to your account ${ago(s.synced)}` : 'Not saved to your account yet')),
      icon('right', 'end'),
    );
  const ended = loadSession();
  return h(
    'section',
    { class: 'saved-card stacked' },
    h('h2', {}, savedWords()),
    ended
      ? [h('p', {}, 'Your sign-in has ended.'), h('p', {}, h('a', { class: 'button primary', href: accountPage }, 'Sign in again'))]
      : accountService()
        ? [h('p', {}, 'With an account, your stories and places are safe if you lose it, and open on your other devices.'), accountButtons({ back: '#/you' }), h('p', { class: 'small' }, 'Or ', h('a', { href: backupPage }, 'save a file'), '.')]
        : [h('p', {}, 'If it’s lost or its browser is cleared, your reading goes too. A backup file keeps it, and moves it to another phone or computer.'), h('p', {}, h('a', { class: 'button primary', href: backupPage }, icon('save'), 'Save a backup'))],
  );
}

// ---------- said once ----------

const told = () => (state.local.told = state.local.told || {});
export function once(what) {
  if (told()[what]) return false;
  told()[what] = true;
  saveLocalState();
  return true;
}

// After the first finished chapter and the first Follow: where it is saved. In full the first time, as
// one line the second. Null when both were said already.
export function savedNote(when) {
  const other = told()[when === 'follow' ? 'finished' : 'follow'];
  if (!once(when)) return null;
  if (signedIn() || other) return savedLine();
  return h('div', { class: 'saved-note' }, h('p', {}, `Your place is saved on ${thisDevice()} only.`), accountService() ? accountButtons() : h('p', {}, h('a', { href: backupPage }, 'Save a backup')));
}

// "Want a message when chapter 6 comes out?" what: "chapter 6", or "a new chapter". Null when alerts
// are on, can't be shown here, or the reader already answered.
export function alertQuestion(what) {
  if (!what || state.settings.alerts || told().alerts || !notificationsAvailable() || permission() === 'denied') return null;
  const box = h('div', { class: 'alert-question' });
  const answered = (...words) => (once('alerts'), clear(box, ...words));
  clear(
    box,
    h('p', {}, `Want a message when ${what} comes out?`),
    h(
      'div',
      { class: 'button-row' },
      h('button', { type: 'button', class: 'primary', onclick: async () => {
        clear(box, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'One moment…'));
        const r = await turnOn();
        answered(h('p', { role: 'status' }, r.ok ? (r.background ? 'You’ll get a message.' : 'You’ll get a message while the app is open.') : r.error === 'blocked' ? 'Your browser blocked messages. You can allow them in its settings.' : 'No messages, then. You can turn them on under You.'));
      } }, 'Yes'),
      h('button', { type: 'button', onclick: () => answered() }, 'Not now'),
    ),
  );
  return box;
}

// What shows after pressing Follow: where it went, and the one question. Null when there is nothing new
// to say (then a short message is enough).
export function followedNote(what) {
  const where = savedNote('follow');
  const ask = alertQuestion(what);
  return where || ask ? h('section', { class: 'followed-note', 'aria-label': 'Following' }, ask, where) : null;
}
