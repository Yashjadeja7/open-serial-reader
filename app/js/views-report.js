// The report sheet: what's wrong, a note, and then the truth about who has it now and what they can do.
// Opened from a story's ••• menu, and from "Is this a stolen copy?" under its rights.

import { h, clear, externalLink, contactLink } from './dom.js';
import { icon } from './icons.js';
import { openSheet, closeSheet } from './sheet.js';
import { sendReport, clubService } from './clubs.js';
import { listsWith } from './views-clubs.js';
import { REASONS, siteOf, whoRuns, sentWords } from './report.js';
import { rightsContact } from './novel.js';

// address: where the novel file is. d: the novel, if it's loaded. reason: chosen already.
export function openReport(address, d = {}, { reason } = {}) {
  const status = h('p', { role: 'alert' });
  const copied = h('label', { hidden: reason !== 'copied' }, 'Link to the original, if you have one', h('input', { type: 'url', name: 'original', placeholder: 'https://', inputmode: 'url', autocomplete: 'off' }));
  const pick = h('fieldset', { class: 'pick' }, h('legend', {}, 'What’s wrong?'), REASONS.map(([value, words]) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'reason', value, required: true, checked: value === reason || null, onchange: () => (copied.hidden = value !== 'copied') }), words)));
  const form = h(
    'form',
    {
      class: 'club-form report-form',
      onsubmit: async (ev) => {
        ev.preventDefault();
        const button = form.querySelector('[type=submit]');
        const fd = new FormData(form);
        const given = Object.fromEntries(['reason', 'note', 'contact'].map((k) => [k, String(fd.get(k) || '').trim()]));
        if (given.reason === 'copied') given.original = String(fd.get('original') || '').trim();
        button.disabled = true;
        clear(status, 'Sending…');
        const { clubs, lists } = await listsWith(address);
        const [sent, site] = await Promise.all([sendReport(address, given, { listedIn: clubs }), siteOf(address)]);
        button.disabled = false;
        const words = sentWords(sent, { lists });
        if (sent.failed && !words.got) return clear(status, h('span', { class: 'problem' }, `Not sent. ${sent.failed}`));
        done(given, sent, words, site);
      },
    },
    pick,
    h('label', {}, 'Anything that helps', h('textarea', { name: 'note', rows: 3, maxlength: 1000 })),
    copied,
    clubService() ? h('label', {}, 'Your email, if they may write to you', h('input', { type: 'email', name: 'contact', autocomplete: 'email' }), h('span', { class: 'muted small' }, 'Only the person who runs Discover sees it.')) : null,
    status,
    h('button', { type: 'submit', class: 'primary wide' }, 'Send'),
  );

  function done({ reason: why }, sent, words, site) {
    const strong = why === 'copied' || why === 'illegal';
    const author = !strong && rightsContact(d.rights_contact);
    openSheet(
      words.got ? 'Thank you' : 'Who can help',
      h(
        'div',
        { class: 'report-done' },
        words.got ? [h('p', {}, h('strong', {}, words.got)), h('p', {}, words.next)] : h('p', {}, 'This copy of the app has no list to send it to.'),
        sent.failed && words.got ? h('p', { class: 'problem' }, 'One club couldn’t be told just now.') : null,
        sent.contact ? h('p', {}, contactLink(sent.contact, 'Write to the person who runs Discover'), ' to say more. It’s private.') : null,
        h('h3', {}, 'The page itself'),
        h('p', {}, `It’s on ${site.host}, a website of its own. Neither this app nor Discover can remove it from there. The people who run that website can.`),
        site.report
          ? h('p', {}, h('a', { class: 'button primary', href: site.report, target: '_blank', rel: 'noopener noreferrer' }, icon('flag'), `Tell ${site.host}`))
          : strong
            ? h('p', {}, externalLink(whoRuns(site.host), `See who runs ${site.host}`), '. Write to the “abuse” address you find there, with a link to this story', why === 'copied' ? ' and to the original.' : '.')
            : null,
        author ? h('p', {}, contactLink(author, 'Tell the author'), '. They can fix it at the source.') : null,
        h('p', {}, h('button', { type: 'button', onclick: () => closeSheet() }, 'Done')),
      ),
    );
  }

  openSheet('Report this story', form);
}
