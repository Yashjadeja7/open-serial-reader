// Being a good citizen when checking for new chapters (core 12.3).
//   - at most one check every 15 minutes per file, and less often for a novel that hasn't changed in a
//     while: every hour for one that changed yesterday, once a day for one that's been quiet for a month
//   - 429 / 503: wait for Retry-After
//   - repeated failures: double the wait, up to a day
//   - 404 can be temporary: keep trying for 30 days, then call the novel "not available"
//   - 410 or "gone": taken down, stop checking (core 13.3)
// Plain functions on a small state object per address, so the rules are tested without a network.

export const MIN_INTERVAL = 15 * 60 * 1000;
export const MAX_BACKOFF = 24 * 60 * 60 * 1000;
export const GIVE_UP_AFTER = 30 * 24 * 60 * 60 * 1000;

export const canCheck = (state, now) => !state || (state.status !== 'gone' && now >= (state.nextAllowed || 0));

// When to look again. Novels have a rhythm, so the longer nothing changed, the longer it can wait (a 24th of
// that time). A chapter the author has announced is looked for when it's due.
export function nextCheck(data, now) {
  const changed = Math.max(0, ...[data && data.updated, ...((data && Array.isArray(data.entries) && data.entries) || []).map((e) => e && e.published)].map((d) => Date.parse(d) || 0).filter((t) => t <= now));
  const wait = changed ? Math.min(MAX_BACKOFF, Math.max(MIN_INTERVAL, (now - changed) / 24)) : MIN_INTERVAL;
  const due = ((data && Array.isArray(data.upcoming) && data.upcoming) || []).map((u) => Date.parse(u && u.published)).filter((t) => t > now);
  return Math.min(now + wait, ...due.map((t) => Math.max(now + MIN_INTERVAL, t + 60e3)));
}

// res: { ok, status, retryAfter (seconds) } from net.fetchFile. data: the parsed file, if any.
export function afterCheck(state = {}, res, now, data) {
  if (res.ok) {
    if (data && data.gone === true) return { lastChecked: now, status: 'gone', failures: 0 };
    return { lastChecked: now, nextAllowed: nextCheck(data, now), status: 'ok', failures: 0 };
  }
  if (res.status === 410) return { lastChecked: now, status: 'gone', failures: 0 };
  const failures = (state.failures || 0) + 1;
  const firstFailure = state.firstFailure ?? now;
  const backoff = Math.min(MIN_INTERVAL * 2 ** (failures - 1), MAX_BACKOFF);
  const waitAsked = res.retryAfter ? res.retryAfter * 1000 : 0;
  const status = now - firstFailure >= GIVE_UP_AFTER ? 'unavailable' : 'retrying';
  return { lastChecked: now, nextAllowed: now + Math.max(backoff, waitAsked), status, failures, firstFailure };
}
