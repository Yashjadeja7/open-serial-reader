// Reviews (community §3): collected from the account providers this app knows, plus the author's
// replies from the novel's own host.
//   - chapter reviews (`entry`) show on their chapter, and their stars don't count in the novel's rating (3.4)
//   - replies come only from the novel's own host (3.5.3), shown under the review they answer
//   - spoiler reviews stay hidden until tapped (3.2.6); averages say how many reviews they're based on (3.3)

import { sameHost } from './same-host.js';
import { fetchFile as defaultFetch, parseJson } from './net.js';
import { versionProblem } from './open-link.js';

const resolve = (l, base) => {
  try {
    return new URL(l, base).href;
  } catch {
    return null;
  }
};
const sameOrigin = (a, b) => {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
};

// A provider announces its addresses at /.well-known/openserial.json (readers 6.2).
export async function loadProvider(base, { fetchFile = defaultFetch } = {}) {
  const info = resolve('/.well-known/openserial.json', base);
  const res = info ? await fetchFile(info) : { ok: false };
  const data = res.ok ? parseJson(res.text) : null;
  if (!data || data.kind !== 'account-provider' || versionProblem(data)) return null;
  const reviews = data.reviews ? resolve(data.reviews, res.address) : null;
  // The reviews address must be on the provider's own host (readers 6.2).
  if (!reviews || !sameOrigin(reviews, data.issuer || res.address)) return null;
  return { name: data.name || new URL(res.address).hostname, reviews };
}

// Reviews of one novel from one provider (matched by address or permanent id, so moves don't split them).
export async function loadReviews(provider, novelAddress, novelId, { fetchFile = defaultFetch } = {}) {
  const q = new URLSearchParams({ novel: novelAddress });
  if (novelId) q.set('novel_id', novelId);
  const res = await fetchFile(`${provider.reviews}?${q}`);
  const data = res.ok ? parseJson(res.text) : null;
  if (!data || data.kind !== 'reviews' || !Array.isArray(data.items)) return [];
  return data.items.filter((r) => r && typeof r.id === 'string' && Number.isInteger(r.rating) && r.rating >= 1 && r.rating <= 5 && (r.novel === novelAddress || (novelId && r.novel_id === novelId)));
}

// The author's replies: only from the novel's own host (community 3.5.3). Returns Map(review id -> reply).
export async function loadReplies(novel, novelAddress, { fetchFile = defaultFetch } = {}) {
  const replies = new Map();
  const address = typeof novel.review_replies === 'string' ? resolve(novel.review_replies, novelAddress) : null;
  if (!address || !sameHost(address, novelAddress)) return replies;
  const res = await fetchFile(address);
  const data = res.ok ? parseJson(res.text) : null;
  if (!data || data.kind !== 'review-replies' || !Array.isArray(data.items) || !sameHost(res.address, novelAddress)) return replies;
  for (const r of data.items) if (r && typeof r.review === 'string' && typeof r.text === 'string' && r.text.trim()) replies.set(r.review, r);
  return replies;
}

// Everything at once, never counting a review twice (its id is a permanent address).
export async function reviewsFor(providers, novel, novelAddress, opts = {}) {
  const byId = new Map();
  for (const p of providers) for (const r of await loadReviews(p, novelAddress, novel.id, opts)) if (!byId.has(r.id)) byId.set(r.id, r);
  const replies = await loadReplies(novel, novelAddress, opts);
  return { reviews: [...byId.values()].sort((a, b) => Date.parse(b.published || 0) - Date.parse(a.published || 0)), replies };
}

export const novelReviews = (reviews) => reviews.filter((r) => !r.entry);
export const chapterReviews = (reviews, entryId) => reviews.filter((r) => r.entry === entryId);

// Average of whole-novel reviews only (chapter reviews don't count, 3.4), with how many it's based on.
export function average(reviews) {
  const list = novelReviews(reviews);
  if (!list.length) return null;
  return { stars: Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 10) / 10, count: list.length };
}
