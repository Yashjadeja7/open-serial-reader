// Showing prices and every way to unlock a locked chapter (monetization §3–§4).
// Buying happens on the author's own site, through the connect flow (connect.js, views-connect.js).

import { pickPrice, onSale } from './lib/offers.js';

// Amounts are whole numbers in the smallest unit: 1000 INR = ₹10.00, 25 USD = $0.25 (monetization 4.1).
export function formatPrice(p, locale) {
  if (!p) return '';
  if (p.currency === 'coins') return `${p.amount} coin${p.amount === 1 ? '' : 's'}`;
  try {
    const fmt = new Intl.NumberFormat(locale, { style: 'currency', currency: p.currency });
    const digits = fmt.resolvedOptions().maximumFractionDigits;
    return fmt.format(p.amount / 10 ** digits);
  } catch {
    return `${p.amount} ${p.currency}`;
  }
}

function priceText(price, prefs, now) {
  const p = pickPrice(price, prefs);
  if (!p) return '';
  let s = formatPrice(p, prefs.locale);
  if (onSale(p, now)) s += ` (was ${formatPrice({ ...p, amount: p.was }, prefs.locale)}, sale until ${formatDate(p.until, prefs.locale)})`;
  return s;
}

export function formatDate(iso, locale) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' });
}

// ISO 8601 durations used by passes and wait offers: P1D, PT23H, P1W, P1M …
export function formatDuration(iso) {
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?$/.exec(iso || '');
  if (!m) return '';
  const names = ['year', 'month', 'week', 'day', 'hour', 'minute'];
  return m
    .slice(1)
    .map((v, i) => (v ? `${v} ${names[i]}${v === '1' ? '' : 's'}` : null))
    .filter(Boolean)
    .join(' ');
}

const PERIOD = { week: 'week', month: 'month', year: 'year' };

// option: one item from unlockOptions(). Returns { title, detail, price, gift } in plain words.
export function describeOption(option, prefs = {}, now = new Date().toISOString()) {
  const o = option.offer || {};
  const gift = Boolean(o.giftable);
  const by = option.author ? ' (from the author, covers all their novels)' : '';
  switch (option.route) {
    case 'chapter':
      return { title: 'Buy this chapter', price: priceText(option.price, prefs, now), gift: false };
    case 'subscription':
      return { title: `Included in ${o.title || 'a membership'}${by}`, detail: o.description, price: priceText(o.price, prefs, now) + (o.price ? ` / ${PERIOD[o.period]}` : ''), gift };
    case 'pass':
      return { title: `${o.title || 'Pass'}${by}`, detail: o.description || (o.duration ? `Everything for ${formatDuration(o.duration)}` : ''), price: priceText(o.price, prefs, now), gift };
    case 'bundle':
      return { title: o.title || 'A set of chapters', detail: o.description || 'This chapter and others, in one go', price: priceText(o.price, prefs, now), gift };
    case 'book':
      return { title: `${o.title || 'The whole book'}${by}`, detail: o.description || 'Every chapter of it', price: priceText(o.price, prefs, now), gift };
    case 'tip':
      return { title: o.title || 'Send a tip', detail: o.description || 'Unlocks nothing: just a thank-you to the author.', price: o.price ? priceText(o.price, prefs, now) : 'Any amount', gift: false };
    case 'wait':
      // It opens one chapter at once; then the reader waits before the next one (monetization 2.1.7).
      return { title: o.interval && formatDuration(o.interval) ? `One free chapter every ${formatDuration(o.interval)}` : o.title || 'One free chapter at a time', detail: o.interval ? '' : o.description || '', price: 'Free', gift: false };
    case 'free_on': {
      const past = Date.parse(option.date) <= Date.parse(now);
      return {
        title: past ? `Free for everyone since ${formatDate(option.date, prefs.locale)}` : `Free for everyone on ${formatDate(option.date, prefs.locale)}`,
        detail: past ? "The author's site hasn't updated this chapter yet. Check again later." : '',
        price: '',
        gift: false,
      };
    }
    default:
      return null; // never describe something the app doesn't understand
  }
}

// Guess the reader's currency from their language setting (e.g. en-IN -> INR). Readers can change it.
const REGION_CURRENCY = { IN: 'INR', US: 'USD', GB: 'GBP', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', JP: 'JPY', CA: 'CAD', AU: 'AUD' };
export function guessCurrency(locale) {
  const region = String(locale || '').split('-')[1];
  return { currency: REGION_CURRENCY[region], region };
}
