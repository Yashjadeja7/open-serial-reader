// Signing in and buying on another site, and what the Back button does afterwards (away.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { leave, comeHome, land, isLanding } from '../app/js/away.js';

const APP = 'https://reader.example/';

// One browser tab: its history, and a memory of its own. arrive() is a page loading there.
function tab(...addresses) {
  const kept = new Map();
  const t = { list: [...addresses], at: addresses.length - 1, timers: [] };
  const open = (url, replace) => {
    if (!replace) t.list.splice(++t.at, Infinity, url);
    else t.list[t.at] = url;
  };
  const full = (url) => new URL(url, t.list[t.at]).href;
  t.go = (url) => open(full(url)); // a link, or a form on the other site
  t.back = () => t.at--;
  t.win = {
    sessionStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) },
    setTimeout: (fn) => t.timers.push(fn),
    get location() {
      const u = new URL(t.list[t.at]);
      return { href: u.href, hash: u.hash, pathname: u.pathname, replace: (url) => open(full(url), true) };
    },
    history: {
      get length() { return t.list.length; },
      pushState: (_s, _t, url) => open(full(url)),
      replaceState: (_s, _t, url) => open(full(url), true),
      go: (n) => t.list[t.at + n] && (t.at += n),
    },
  };
  t.kept = kept;
  t.hash = () => new URL(t.list[t.at]).hash;
  return t;
}
const service = (t, state, pages = 2) => {
  for (let i = 1; i < pages; i++) t.go(`https://accounts.example/page-${i}`);
  t.go(`${APP}?code=x&state=${state}`);
  t.win.history.replaceState(null, '', `/#/signed-in?s=${state}`);
};

test('back from signing in: the screen the reader left, and Back goes where it went before', () => {
  const t = tab(`${APP}#/library`, `${APP}#/settings?s=account`);
  leave('https://accounts.example/sign-in', 's1', t.win);
  assert.deepEqual(t.list.slice(1), [`${APP}#/settings?s=account`, 'https://accounts.example/sign-in'], 'one step, as with any link');
  service(t, 's1', 4);
  assert.equal(comeHome('s1', '#/settings?s=account', 'Signed in.', { win: t.win }), true);
  assert.equal(t.at, 1);
  assert.equal(isLanding(t.win), true);
  assert.equal(land(t.win), 'Signed in.');
  assert.equal(t.hash(), '#/settings?s=account');
  assert.equal(land(t.win), '', 'said once');
  t.back();
  assert.equal(t.hash(), '#/library');
});

test('screens ahead of the one the reader left don’t confuse the count', () => {
  const t = tab(`${APP}#/a`, `${APP}#/b`, `${APP}#/c`, `${APP}#/d`, `${APP}#/e`);
  t.at = 1;
  leave('https://accounts.example/sign-in', 's1', t.win);
  service(t, 's1');
  assert.ok(comeHome('s1', '#/b', '', { win: t.win }));
  assert.equal(t.at, 1);
});

test('bought from the novel’s page, reading on in the chapter: the novel stays behind the Back button', () => {
  const t = tab(`${APP}#/library`, `${APP}#/novel?a=n`);
  leave('https://author.example/connect', 's1', t.win);
  service(t, 's1');
  assert.ok(comeHome('s1', '#/read?a=n&e=2', 'Unlocked.', { win: t.win }));
  land(t.win);
  assert.equal(t.hash(), '#/read?a=n&e=2');
  t.back();
  assert.equal(t.hash(), '#/novel?a=n');
});

test('one trip straight after another: both end where the first began', () => {
  const t = tab(`${APP}#/library`, `${APP}#/read?a=n&e=2`);
  leave('https://author.example/connect', 's1', t.win);
  service(t, 's1', 3); // now asked: keep it in your account?
  leave('https://accounts.example/sign-in', 's2', t.win);
  service(t, 's2');
  assert.ok(comeHome('s2', '#/read?a=n&e=2', 'Signed in.', { win: t.win }));
  land(t.win);
  assert.equal(t.at, 1);
  assert.equal(t.hash(), '#/read?a=n&e=2');
});

test('when the steps can’t be counted it says no, and nothing moves', () => {
  const no = (t, state = 's1') => {
    const before = t.at;
    assert.equal(comeHome(state, '#/you', 'x', { win: t.win }), false);
    assert.equal(t.at, before);
    assert.equal(isLanding(t.win), false);
  };
  no(tab(`${APP}#/signed-in?s=s1`)); // came back in another tab, which never left
  const other = tab(`${APP}#/you`);
  leave('https://accounts.example/', 's1', other.win);
  service(other, 's1');
  no(other, 's2'); // some other trip
  const long = tab(...Array(47).fill(`${APP}#/you`)); // the browser is about to forget the oldest steps
  leave('https://accounts.example/', 's1', long.win);
  service(long, 's1', 3);
  no(long);
  const blocked = tab(`${APP}#/you`);
  blocked.win.sessionStorage.setItem = () => { throw new Error('blocked'); };
  leave('https://accounts.example/', 's1', blocked.win);
  assert.equal(blocked.list[blocked.at], 'https://accounts.example/', 'leaving still works');
  service(blocked, 's1');
  no(blocked);
});

test('a browser that doesn’t step back: the reader still gets to their screen', () => {
  const t = tab(`${APP}#/you`);
  leave('https://accounts.example/', 's1', t.win);
  service(t, 's1');
  t.win.history.go = () => {};
  assert.ok(comeHome('s1', '#/you', 'Signed in.', { win: t.win }));
  t.timers[0]();
  assert.equal(t.hash(), '#/you');
  assert.equal(isLanding(t.win), false);
  t.timers[0]();
  assert.equal(t.hash(), '#/you', 'only once');
});

test('an old or strange note for the landing is ignored', () => {
  for (const note of [{ to: '#/you', words: 'x', at: Date.now() - 60000 }, { to: 'https://evil.example/', words: 'x', at: Date.now() }, { to: 5, at: Date.now() }, 'x']) {
    const t = tab(`${APP}#/library`);
    t.kept.set('osr.landing', JSON.stringify(note));
    assert.equal(land(t.win), '');
    assert.equal(t.hash(), '#/library');
  }
});
