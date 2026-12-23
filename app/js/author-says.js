// What the author tells readers about the novel itself, in plain words: when the next chapter comes
// (`upcoming`, `schedule`), how it was made (`made`) and what they ask of AI (`ai`). Always their word,
// never a proof, and nothing is said about what they left out. Plain functions, no screens.

const time = (s) => (typeof s === 'string' ? Date.parse(s) : NaN);
const text = (s, max = 200) => (typeof s === 'string' && s.trim() ? s.trim().slice(0, max) : null);
const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

// ---------- the next chapter ----------

// The promised chapters that are still ahead and haven't come out (early) either, soonest first. One whose
// time has passed isn't shown, and never called late (core 3.7.5).
export function comingUp(novel, { now = Date.now(), have = [] } = {}) {
  const ids = new Set(have);
  return (Array.isArray(novel && novel.upcoming) ? novel.upcoming : [])
    .filter((u) => isObj(u) && ['chapter', 'extra', undefined].includes(u.type) && time(u.published) > now && !(u.id && ids.has(u.id)))
    .slice(0, 50)
    .sort((a, b) => time(a.published) - time(b.published));
}

const dayStart = (ms) => new Date(ms).setHours(0, 0, 0, 0);

// "today, 6 pm", "tomorrow, 6 pm", "Sunday, 6 pm", "10 January, 6 pm" (the reader's own time).
export function whenWords(at, { now = Date.now(), locale } = {}) {
  const ms = typeof at === 'number' ? at : time(at);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const clock = d.toLocaleTimeString(locale, { hour: 'numeric', ...(d.getMinutes() ? { minute: '2-digit' } : {}) }).replace(/\s?([AP])M$/, (_, x) => ` ${x.toLowerCase()}m`);
  const days = Math.round((dayStart(ms) - dayStart(now)) / 864e5);
  if (days === 0 || days === 1) return `${days ? 'tomorrow' : 'today'}, ${clock}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString(locale, { weekday: 'long' })}, ${clock}`;
  const thisYear = d.getFullYear() === new Date(now).getFullYear();
  return `${d.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(thisYear ? {} : { year: 'numeric' }) })}, ${clock}`;
}

// "Next chapter Sunday, 6 pm". one: what this novel calls a chapter. null when nothing is promised.
export function nextWords(novel, { one = 'chapter', have, now = Date.now(), locale } = {}) {
  const [u] = comingUp(novel, { now, have });
  if (!u) return null;
  return `Next ${u.type === 'extra' ? 'extra' : one} ${whenWords(u.published, { now, locale })}${u.access === 'locked' ? ', for supporters first' : ''}`;
}

// The author's own words about how often chapters come, and a break if there is one.
export function scheduleWords(novel, { now = Date.now(), locale } = {}) {
  const s = isObj(novel && novel.schedule) ? novel.schedule : null;
  if (!s) return null;
  const pause = time(s.pause_until);
  if (pause > now) {
    const d = new Date(pause);
    return `On a break until ${d.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })}`;
  }
  return text(s.text);
}

// ---------- how it was made, and what the author asks ----------

const MADE = {
  text: { human: 'written by a person', 'ai-assisted': 'written with AI help', ai: 'written by AI' },
  translation: { human: 'translated by a person', 'ai-assisted': 'translated with AI help', ai: 'translated by AI' },
  cover: { human: 'the cover was made by a person', 'ai-assisted': 'the cover was made with AI help', ai: 'the cover was made by AI' },
};

// "The author says: written by a person; the cover was made with AI help." Unknown words are left out.
export function madeWords(novel) {
  const m = isObj(novel && novel.made) ? novel.made : null;
  if (!m) return null;
  const parts = ['text', 'translation', 'cover'].map((k) => (Object.hasOwn(MADE[k], m[k]) ? MADE[k][m[k]] : null)).filter(Boolean);
  const note = text(m.note, 300);
  if (!parts.length && !note) return null;
  return `The author says: ${[parts.join('; '), note ? `“${note}”` : null].filter(Boolean).join('. ')}${note ? '' : '.'}`;
}

// What the author asks of AI. Only what they said: a missing answer is not a yes, and isn't shown.
export function aiWords(novel) {
  const a = isObj(novel && novel.ai) ? novel.ai : null;
  if (!a) return null;
  const out = [];
  if (a.training === false && a.answers === false) out.push('Please don’t use this text to train AI, or to answer other people’s questions with AI.');
  else if (a.training === false) out.push('Please don’t use this text to train AI.');
  else if (a.answers === false) out.push('Please don’t use this text to answer other people’s questions with AI.');
  if (a.training === true) out.push('The author allows training AI with this text.');
  if (a.search === false) out.push('Please keep it out of search engines.');
  return out.length ? out.join(' ') : null;
}

// May this app offer to translate it? Only a plain "no" switches the tool off. (Reading aloud and screen
// readers are never affected.)
export const mayTranslate = (novel) => !(isObj(novel && novel.ai) && novel.ai.translate === false);
