// "Something is wrong with this story": who can do something about it, and the words that say so
// honestly. Plain functions; the sheet itself is views-report.js.

import { fetchFile as defaultFetch, parseJson } from './net.js';

export const REASONS = [
  ['copied', 'It’s a copy of someone else’s story'],
  ['rating', 'The age rating is wrong'],
  ['illegal', 'It’s illegal or abusive'],
  ['broken', 'It doesn’t work'],
  ['spam', 'It’s spam or advertising'],
  ['other', 'Something else'],
];

// The website a story is on, and the address of its own report page if it has one we know how to find:
// a site that keeps many authors' stories (an account service: https://host/@name/…) answers at /report.
// Resolves to { host, report }.
export async function siteOf(address, { fetchFile = defaultFetch } = {}) {
  const u = new URL(address);
  const out = { host: u.hostname, report: null };
  if (!/^\/(@|%40)[^/]+\//i.test(u.pathname)) return out;
  const res = await fetchFile(new URL('/.well-known/openserial.json', u).href);
  const info = res.ok ? parseJson(res.text) : null;
  if (!info || info.kind !== 'account-provider') return out;
  let page;
  try {
    page = new URL(typeof info.report === 'string' ? info.report : '/report', u);
  } catch {
    return out;
  }
  if (page.origin !== u.origin) return out;
  page.searchParams.set('url', address);
  return { ...out, report: page.href };
}

// Who runs a website: the public register of web addresses names the company behind it.
export const whoRuns = (host) => `https://lookup.icann.org/en/lookup?name=${encodeURIComponent(host)}`;

const lists = (n) => (n === 1 ? 'one club that lists it' : `${n} clubs that list it`);

// sent: what sendReport (clubs.js) said. lists: names of other public lists that bring the story into this
// app, which nobody could be told about from here. Returns { got, next }: who has it now, and what they'll do.
export function sentWords(sent, { lists: others = [] } = {}) {
  const who = [sent.operator || sent.discover ? 'the person who runs Discover' : null, sent.clubs ? `${sent.clubs === 1 ? 'the owner of' : 'the owners of'} ${lists(sent.clubs)}` : null].filter(Boolean);
  if (!who.length) return { got: null, next: null };
  const listed = sent.discover || sent.clubs;
  const also = others.length ? ` It shows here because of ${others.length === 1 ? 'another list' : 'other lists'}: ${others.map((n) => `“${n}”`).join(', ')}. You can take ${others.length === 1 ? 'that list' : 'those lists'} off this app under Clubs.` : '';
  return {
    got: sent.again ? `You already told them today: ${who.join(' and ')}.` : `Sent to ${who.join(' and ')}.`,
    next: (listed ? 'A person reads it. If you’re right, they take the story off their list. They won’t always write back.' : `A person reads it. They don’t list this story, so there’s nothing for them to take off${others.length ? '' : ', and now they’ll know it if it turns up'}.`) + also,
  };
}
