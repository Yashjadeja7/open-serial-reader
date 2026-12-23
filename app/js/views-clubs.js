// Clubs: the ones you're in, joining one (a code, a link or a QR code), starting one, and one club's
// own page. What a club is and how the service is asked: clubs.js.

import { h, clear, toast, externalLink } from './dom.js';
import { icon } from './icons.js';
import { state, link, go } from './app.js';
import { loadStories, savedCatalogs, storiesIn } from './stories.js';
import { bookCard, coverImage } from './covers.js';
import { openSheet, closeSheet } from './sheet.js';
import { share } from './views-novel.js';
import { forEveryone } from './club-shelves.js';
import { REASONS } from './report.js';
import * as C from './clubs.js';

// What a club is, said wherever someone meets one for the first time.
export const WHAT_A_CLUB_IS = 'A club is a list of stories you keep together with friends. Anyone with its code sees the same list.';
const count = (n) => (n ? (n === 1 ? '1 story' : `${n} stories`) : 'No stories yet');
const back = (href, label) => h('a', { class: 'back-link', href, 'aria-label': label }, icon('back'));
const toClub = (catalog, more) => link('club', { a: catalog, ...more });
const nameOf = (catalog) => (savedCatalogs()[catalog] || {}).name || 'Club';

// Three covers held like a hand of cards.
export function fan(items, cls = '') {
  const three = items.slice(0, 3);
  return h('span', { class: `fan ${cls}${three.length < 3 ? ' few' : ''}`, 'aria-hidden': 'true' }, three.length ? three.map((i) => coverImage(i.cover, i.title || '')) : h('span', { class: 'fan-none' }, icon('users')));
}

// ---------- joining ----------

export function codeBox({ label = 'Got a club code?' } = {}) {
  const status = h('p', { class: 'problem', role: 'alert', hidden: true });
  const input = h('input', { type: 'text', name: 'code', inputmode: 'text', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', placeholder: '000 000', 'aria-label': 'Club code or link', enterkeyhint: 'go' });
  // Six numbers read best as two threes; a pasted link is left alone.
  input.addEventListener('input', () => {
    status.hidden = true;
    const d = C.digits(input.value);
    if (/^\d{4,6}$/.test(d) && input.selectionStart === input.value.length) input.value = C.spaced(d);
  });
  return h(
    'form',
    {
      class: 'code-box',
      onsubmit: async (ev) => {
        ev.preventDefault();
        const button = ev.target.querySelector('button');
        button.disabled = true;
        const r = await C.findClub(input.value);
        button.disabled = false;
        if (r.error) return clear(status, r.error), (status.hidden = false);
        if (r.novel) return go('open', { link: input.value.trim() });
        found.set(r.club.address, r.club);
        go('join', { c: r.club.address });
      },
    },
    h('label', {}, h('strong', {}, label), input),
    h('button', { type: 'submit', class: 'primary' }, 'Join'),
    status,
  );
}

// Clubs just looked up, so the next screen doesn't have to ask again.
const found = new Map();

// The invitation (#/join?c=<code or address>): what it is, and one button.
export async function renderJoin(root, params) {
  clear(root, h('p', { class: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Finding the club…'));
  const r = found.has(params.c) ? { club: found.get(params.c) } : await C.findClub(params.c);
  if (!r.club) return clear(root, h('div', { class: 'narrow' }, h('h1', {}, 'No club here'), h('p', {}, r.error || 'That link leads somewhere else.'), codeBox({ label: 'Try the code again' })));
  const { club } = r;
  if (C.isMember(club.catalog)) return location.replace(toClub(club.catalog));
  const covers = h('div', {}, fan([], 'big'));
  storiesIn(club.catalog, { fetchIt: true }).then((items) => items.length && clear(covers, fan(items, 'big')));
  const status = h('p', { role: 'alert' });
  clear(
    root,
    h(
      'section',
      { class: 'invite bleed' },
      covers,
      h('p', { class: 'invite-line' }, 'You’re invited to'),
      h('h1', {}, club.name),
      club.about ? h('p', {}, club.about) : null,
      club.total ? h('p', { class: 'invite-count' }, count(club.total)) : null,
      h('button', {
        type: 'button',
        class: 'button join-now',
        onclick: async (ev) => {
          ev.target.disabled = true;
          const problem = await C.joinClub(club);
          ev.target.disabled = false;
          if (problem) return clear(status, problem);
          toast(`You’re in ${club.name}`);
          location.replace(toClub(club.catalog));
        },
      }, 'Join'),
      status,
    ),
  );
}

// ---------- the clubs you're in ----------

export async function renderClubs(root) {
  await loadStories();
  await C.learnMainClub();
  const row = async ([catalog, m]) => h('li', {}, h('a', { href: toClub(catalog) }, fan(await storiesIn(catalog)), h('span', { class: 'club-text' }, h('strong', {}, m.name), h('span', { class: 'muted' }, count(m.total), (C.clubOf(catalog) || {}).key ? ' · yours' : '')), icon('right')));
  const all = Object.entries(savedCatalogs());
  const clubs = await Promise.all(all.filter(([a]) => !C.isBuiltIn(a)).map(row));
  const lists = await Promise.all(all.filter(([a]) => C.isBuiltIn(a)).map(row));
  clear(
    root,
    h(
      'div',
      { class: 'narrow' },
      h('div', { class: 'page-head' }, back('#/discover', 'Back to Discover'), h('h1', {}, 'Clubs'), C.clubService() ? h('button', { type: 'button', onclick: () => openStart() }, icon('plus'), 'Start one') : null),
      h('p', {}, WHAT_A_CLUB_IS),
      codeBox(),
      clubs.length ? h('ul', { class: 'club-list' }, clubs) : null,
      // The lists the app came with aren't clubs anybody joined.
      lists.length ? [h('h2', {}, 'Public lists'), h('p', { class: 'muted' }, 'Where the stories in Discover come from.'), h('ul', { class: 'club-list' }, lists)] : null,
    ),
  );
}

// ---------- starting one ----------

const ADDING = [
  ['anyone', 'Anyone with the code'],
  ['checked', 'Anyone, but I check first'],
  ['owner', 'Only me'],
];
const addingPicker = (value) => h('fieldset', { class: 'pick' }, h('legend', {}, 'Who can add stories?'), ADDING.map(([v, words]) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'adding', value: v, checked: v === value }), words)));

// novel: a story to put in as the club's first.
export function openStart({ novel } = {}) {
  const status = h('p', { class: 'problem', role: 'alert' });
  openSheet(
    'Start a club',
    h(
      'form',
      {
        class: 'club-form',
        onsubmit: async (ev) => {
          ev.preventDefault();
          const button = ev.target.querySelector('[type=submit]');
          const fd = new FormData(ev.target);
          button.disabled = true;
          const r = await C.startClub({ name: fd.get('name'), adding: fd.get('adding') });
          button.disabled = false;
          if (r.error) return clear(status, r.message);
          if (novel) toast((await C.addToClub(r.club.catalog, novel)).words);
          closeSheet();
          go('club', { a: r.club.catalog, invite: '1' });
        },
      },
      h('label', {}, 'Name', h('input', { type: 'text', name: 'name', required: true, maxlength: 60, autocomplete: 'off', placeholder: 'Night Readers' })),
      addingPicker('anyone'),
      status,
      h('button', { type: 'submit', class: 'primary wide' }, 'Start club'),
    ),
  );
}

// ---------- the invitation to send ----------

// started: it was made a moment ago, by this reader.
function openInvite(catalog, { started = false } = {}) {
  const c = C.clubOf(catalog);
  openSheet(
    `Invite to ${nameOf(catalog)}`,
    h(
      'div',
      { class: 'invite-sheet' },
      c.image ? h('img', { class: 'qr', src: c.image, alt: 'QR code: scan it with a phone’s camera to join', width: 220, height: 220 }) : null,
      c.code ? h('p', { class: 'code', 'aria-label': `Code ${[...c.code].join(' ')}` }, C.spaced(c.code)) : null,
      h(
        'div',
        { class: 'button-row centred' },
        navigator.share ? h('button', { type: 'button', class: 'primary', onclick: () => share(c.link, `Join ${nameOf(catalog)}`) }, icon('share'), 'Send link') : null,
        h('button', { type: 'button', class: navigator.share ? null : 'primary', onclick: async () => toast((await copy(c.link)) ? 'Link copied' : c.link) }, icon('link'), 'Copy link'),
      ),
      started ? h('div', { class: 'owner-link' }, h('p', {}, h('strong', {}, 'Save your owner link too. '), 'It’s the only way back into your club if you change phones.'), copyOwnerLink(catalog)) : null,
    ),
  );
}
const copy = (text) => navigator.clipboard.writeText(text).then(() => true, () => false);

// A link that lets its holder run the club: for the owner's other devices, and for when this one is lost.
function copyOwnerLink(catalog) {
  const c = C.clubOf(catalog);
  const to = `${location.origin}${location.pathname}${toClub(catalog, { via: c.link, k: c.key })}`;
  return h('button', { type: 'button', onclick: async () => toast((await copy(to)) ? 'Owner link copied. Keep it somewhere safe: whoever has it can run your club.' : 'Copying isn’t allowed here.') }, icon('phone'), 'Copy my owner link');
}

// ---------- one club ----------

export async function renderClub(root, params) {
  const catalog = params.a;
  // The owner's own link, opened on another device: keep the key, and take it out of the address bar.
  if (params.k) {
    const r = await C.findClub(params.via || '');
    const problem = r.club && r.club.catalog === catalog ? await C.joinClub(r.club, { key: params.k }) : r.error || 'That link is broken.';
    if (problem) toast(problem);
    return location.replace(problem ? '#/clubs' : toClub(catalog));
  }
  if (!C.isMember(catalog)) return location.replace(link('join', { c: catalog }));
  await loadStories(() => root.isConnected && renderClub(root, { a: catalog }));
  await C.learnMainClub();
  const c = C.clubOf(catalog) || {};
  const all = await storiesIn(catalog);
  const items = state.settings.showAdult ? all : all.filter(forEveryone);
  const hidden = all.length - items.length;
  const waiting = h('div', {});
  clear(
    root,
    h(
      'div',
      {},
      h('div', { class: 'page-head' }, back('#/clubs', 'Back to Clubs'), h('h1', {}, nameOf(catalog)), h('button', { type: 'button', class: 'icon-button', 'aria-label': c.key ? 'Club settings' : 'More', title: c.key ? 'Club settings' : 'More', onclick: () => openMore(catalog, () => renderClub(root, { a: catalog })) }, icon(c.key ? 'sliders' : 'more'))),
      c.about ? h('p', { class: 'club-about' }, c.about) : null,
      c.link ? h('div', { class: 'button-row' }, h('button', { type: 'button', class: 'primary', onclick: () => openInvite(catalog) }, icon('users'), 'Invite'), c.code ? h('span', { class: 'muted' }, C.spaced(c.code)) : null) : null,
      waiting,
      items.length ? h('div', { class: 'card-grid club-grid' }, items.map((i) => bookCard(i))) : h('div', { class: 'empty' }, icon('book'), h('strong', {}, all.length ? 'Nothing to show' : 'No stories yet'), all.length ? null : c.submit && (c.adding !== 'owner' || c.key) ? 'Open any story, tap ••• and choose “Add to a club”.' : 'Check back soon.', all.length ? null : h('div', {}, h('a', { class: 'button', href: '#/discover' }, 'Find a story'))),
      hidden ? h('p', { class: 'muted' }, `${count(hidden)} hidden: for adults, or with no age rating. `, h('a', { href: link('settings', { s: 'reading' }) }, 'Change')) : null,
    ),
  );
  if (params.invite && c.link) openInvite(catalog, { started: Boolean(c.key) });
  if (c.key) drawWaiting(waiting, catalog, () => renderClub(root, { a: catalog }));
}

const WHY = { 'same-title': 'Same title and author as', 'same-text': 'Starts exactly like' };
const SEAL_WHY = {
  'new-seal': 'Its seal has changed since it was added. Is it still the same author? If you’re not sure, ask them somewhere else than on this page.',
  'other-seal': 'It had another seal when it was seen before. Is it still the same author? If you’re not sure, ask them somewhere else than on this page.',
};
const reasonWords = (r) => (REASONS.find(([id]) => id === r) || [])[1] || 'Something is wrong';

// What people wrote when they reported it.
const said = (list) =>
  (list || []).length
    ? h('ul', { class: 'said' }, list.map((r) => h('li', {}, h('strong', {}, reasonWords(r.reason)), r.note ? h('span', {}, `“${r.note}”`) : null, /^https:/.test(r.original || '') ? externalLink(r.original, 'The original they mean') : null, r.contact ? h('span', {}, 'From ', /^[^\s@]+@[^\s@?&]+$/.test(r.contact) ? h('a', { href: `mailto:${r.contact}` }, r.contact) : r.contact) : null)))
    : null;

// For its owner: stories waiting for a yes, and ones somebody reported. For whoever runs Discover, also
// reported ones that are only in other clubs, or in none.
async function drawWaiting(box, catalog, redraw) {
  const r = await C.clubWaiting(catalog);
  const elsewhere = (r.elsewhere || []).filter((i) => i.novel);
  if (r.error || !(r.waiting.length + r.reported.length + elsewhere.length)) return;
  const row = (i, words, { yes = 'Keep', no = 'Remove', others = false } = {}) => {
    const decide = (keep, options) => async (ev) => {
      ev.target.closest('li').querySelectorAll('button').forEach((b) => (b.disabled = true));
      const d = await C.decideInClub(catalog, i.novel, keep, options);
      if (d.error) toast(d.message);
      redraw();
    };
    const title = i.title || i.novel;
    const renamed = i.today && i.today.title && i.today.title !== i.title ? h('span', { class: 'muted' }, `Now called “${i.today.title}”`) : null;
    return h(
      'li',
      {},
      h('a', { href: link('open', { link: i.novel }) }, coverImage(i.cover, title)),
      h(
        'div',
        { class: 'waiting-text' },
        h('strong', {}, title),
        h('span', { class: 'muted' }, words, i.like ? [' ', h('a', { href: link('open', { link: i.like.novel }) }, i.like.title)] : null),
        renamed,
        said(i.said),
        h('span', { class: 'button-row' }, yes ? h('button', { type: 'button', onclick: decide(true) }, yes) : null, no ? h('button', { type: 'button', onclick: decide(false) }, no) : null, others ? h('button', { type: 'button', onclick: decide(false, { everywhere: true }) }, 'Take off every club here') : null),
      ),
    );
  };
  const waiting = (i) => (SEAL_WHY[i.why] ? row(i, SEAL_WHY[i.why], { yes: 'It’s still them' }) : row(i, WHY[i.why] || (i.authors || []).join(', ')));
  const operator = Array.isArray(r.elsewhere);
  clear(
    box,
    r.waiting.length + r.reported.length ? h('section', { class: 'waiting-list' }, h('h2', {}, 'Needs a look'), h('ul', {}, r.waiting.map(waiting), r.reported.map((i) => row(i, i.reports === 1 ? 'Reported once' : `Reported ${i.reports} times`, { others: operator })))) : null,
    elsewhere.length ? h('section', { class: 'waiting-list' }, h('h2', {}, 'Reported, but not in Discover'), h('ul', {}, elsewhere.map((i) => row(i, i.clubs ? (i.clubs === 1 ? 'In one other club' : `In ${i.clubs} other clubs`) : 'In no club here', { yes: 'Nothing wrong', no: null, others: true })))) : null,
  );
}

function openMore(catalog, redraw) {
  const c = C.clubOf(catalog) || {};
  const name = nameOf(catalog);
  const list = C.isBuiltIn(catalog);
  const leave = h('button', { type: 'button', onclick: () => (C.leaveClub(catalog), closeSheet(), toast(list ? `${name} is off this app` : `You left ${name}`), go('clubs')) }, icon('x'), list ? 'Take this list off the app' : 'Leave club');
  if (!c.key) return openSheet(name, h('div', { class: 'menu' }, leave));
  const status = h('p', { class: 'problem', role: 'alert' });
  openSheet(
    'Club settings',
    h(
      'form',
      {
        class: 'club-form',
        onsubmit: async (ev) => {
          ev.preventDefault();
          const fd = new FormData(ev.target);
          const r = await C.changeClub(catalog, { name: fd.get('name'), about: fd.get('about'), adding: fd.get('adding') });
          if (r.error) return clear(status, r.message);
          closeSheet();
          redraw();
        },
      },
      h('label', {}, 'Name', h('input', { type: 'text', name: 'name', required: true, maxlength: 60, value: name })),
      h('label', {}, 'About', h('input', { type: 'text', name: 'about', maxlength: 300, value: c.about || '' })),
      addingPicker(c.adding),
      status,
      h('button', { type: 'submit', class: 'primary wide' }, 'Save'),
    ),
    h(
      'div',
      { class: 'menu' },
      copyOwnerLink(catalog),
      h('button', { type: 'button', class: 'danger', onclick: async (ev) => {
        const b = ev.currentTarget;
        if (!b.dataset.sure) return (b.dataset.sure = '1'), clear(b, icon('trash'), 'Tap again to close it for everyone');
        const r = await C.closeClub(catalog);
        if (r.error) return clear(status, r.message);
        closeSheet();
        toast(`${name} is closed`);
        go('clubs');
      } }, icon('trash'), 'Close club'),
    ),
  );
}

// ---------- from a story's page ----------

export async function openAddToClub(novel, title) {
  await C.learnMainClub();
  const status = h('p', { class: 'small', role: 'status' });
  const open = C.openClubs();
  const add = (catalog, label) => h('button', { type: 'button', onclick: async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    clear(status, 'Adding…');
    const r = await C.addToClub(catalog, novel);
    b.disabled = false;
    clear(status, h('span', { class: r.ok ? null : 'problem' }, r.words));
  } }, icon(C.isBuiltIn(catalog) ? 'compass' : 'users'), label);
  openSheet(
    'Add to a club',
    h(
      'div',
      { class: 'menu' },
      open.filter((c) => !C.isBuiltIn(c)).map((c) => add(c, nameOf(c))),
      C.clubService() ? h('button', { type: 'button', onclick: () => openStart({ novel, title }) }, icon('plus'), 'Start a club with this story') : null,
    ),
    // Everyone sees these, so they aren't one tap away among friends' clubs.
    open.filter((c) => C.isBuiltIn(c)).map((c) => h('details', { class: 'fold' }, h('summary', {}, 'Suggest it for Discover'), h('p', {}, `“${nameOf(c)}” is a public list: the story will show in Discover for everyone.`), h('div', { class: 'menu' }, add(c, `Add to ${nameOf(c)}`)))),
    status,
  );
}

// Where this story is listed in this app: clubs (their addresses), which can be told about a problem, and
// plain lists (their names), which can't.
export async function listsWith(novel) {
  await C.learnMainClub();
  const out = { clubs: [], lists: [] };
  for (const catalog of Object.keys(savedCatalogs())) {
    if (!(await storiesIn(catalog)).some((i) => i.novel === novel)) continue;
    if ((C.clubOf(catalog) || {}).submit) out.clubs.push(catalog);
    else out.lists.push(nameOf(catalog));
  }
  return out;
}
