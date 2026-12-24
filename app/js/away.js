// Going to another site to sign in or to buy, and coming back, without that site's pages staying behind
// the Back button.
//
// After such a trip the browser remembers: the screen the reader left, the other site's pages, and this
// app's "Signing you in…". Back from there would lead to a question they have already answered. So the app
// steps back over all of it, to the screen the reader left, and says there how it went. Where the steps
// can't be counted, comeHome() says no and the caller goes on as with any other link.

const LEFT = 'osr.left'; // { state, step }: the last trip, and which step of the tab's history it began at
const LANDING = 'osr.landing'; // { to, words, at }: what the screen we step back to should show
const FULL = 50; // browsers keep about 50 steps and then forget the oldest, so counting stops there
const LANDING_MAX_MS = 30000;
const RETURN_SCREEN = /^#\/(connected|signed-in)\b/;

const read = (win, key) => {
  try {
    return JSON.parse(win.sessionStorage.getItem(key));
  } catch {
    return null;
  }
};
const keep = (win, key, value) => {
  try {
    win.sessionStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // storage blocked
  }
};
const drop = (win, key) => {
  try {
    win.sessionStorage.removeItem(key);
  } catch {
    /* storage blocked */
  }
};

// Leave for another site's page. state: the trip's own secret word, which comes back with the reader.
export function leave(url, state, win = window) {
  const before = read(win, LEFT);
  // From the end of one trip straight into the next (keeping a purchase in the account): both end where the first began.
  const goesOn = before && RETURN_SCREEN.test(win.location.hash) && win.location.hash.includes(before.state);
  // A step of our own, which the other site's page then takes over. It clears anything ahead of us, so
  // the length of the history says where we are.
  win.history.pushState(null, '', win.location.href);
  keep(win, LEFT, { state, step: goesOn ? before.step : win.history.length - 2 });
  win.location.replace(url);
}

// Step back to the screen the reader left, then on to `to` if that is another one, and say `words` there.
// False: it can't be done. otherwise(): called if the browser didn't move after all.
export function comeHome(state, to, words = '', { win = window, otherwise = () => win.location.replace(to), wait = 3000 } = {}) {
  const left = read(win, LEFT);
  if (!left || left.state !== state || !Number.isInteger(left.step) || win.history.length >= FULL) return false;
  const steps = win.history.length - 1 - left.step;
  if (steps < 1 || left.step < 0 || !keep(win, LANDING, { to, words, at: Date.now() })) return false;
  win.history.go(-steps);
  win.setTimeout(() => takeLanding(win) && otherwise(), wait);
  return true;
}

export const isLanding = (win = window) => Boolean(read(win, LANDING));

// Once at start: did we just step back here? Puts the right screen in the address bar and gives the words.
export function takeLanding(win = window) {
  const l = read(win, LANDING);
  drop(win, LANDING);
  return l && typeof l.to === 'string' && l.to.startsWith('#/') && Date.now() - l.at < LANDING_MAX_MS ? l : null;
}
export function land(win = window) {
  const l = takeLanding(win);
  if (!l) return '';
  // The end of an earlier trip has nothing more to show; any other screen stays behind the Back button.
  if (l.to !== win.location.hash) win.history[RETURN_SCREEN.test(win.location.hash) ? 'replaceState' : 'pushState'](null, '', win.location.pathname + l.to);
  return String(l.words || '');
}
