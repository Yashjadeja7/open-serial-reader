// On-device translation with the browser's own translator (the Translator and LanguageDetector APIs,
// where the browser has them). The text is translated on this device and never sent anywhere; the
// screen says it's a machine translation. Without these APIs nothing is shown.

const api = (name) => (typeof self !== 'undefined' && name in self ? self[name] : null);
export const canTranslate = () => Boolean(api('Translator'));

export const base = (tag) => String(tag || '').toLowerCase().split(/[-_]/)[0];

// Languages offered to translate into: the reader's own first, then common ones; never the novel's.
const COMMON = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'uk', 'tr', 'ar', 'hi', 'bn', 'id', 'vi', 'th', 'ja', 'ko', 'zh'];
export function targetChoices(readerLanguages = [], novelLanguage = '') {
  const skip = base(novelLanguage);
  const out = [];
  for (const l of [...readerLanguages.map(base), ...COMMON]) if (l && l !== skip && !out.includes(l)) out.push(l);
  return out;
}

export function languageName(code, inLanguage = 'en') {
  try {
    return new Intl.DisplayNames([inLanguage], { type: 'language' }).of(code) || code;
  } catch {
    return code;
  }
}

// The novel's language: as the author says, else a good guess from the text (on the device).
export async function sourceLanguage(declared, sample) {
  if (declared) return base(declared);
  const Detector = api('LanguageDetector');
  if (!Detector || !sample) return null;
  try {
    const detector = await Detector.create();
    const [top] = await detector.detect(sample);
    return top && top.confidence >= 0.6 && top.detectedLanguage !== 'und' ? base(top.detectedLanguage) : null;
  } catch {
    return null;
  }
}

// 'ready', 'download' (the browser fetches the language pack first), or 'no'.
export async function availability(source, target) {
  const T = api('Translator');
  if (!T || !source || !target || source === target) return 'no';
  try {
    const a = await T.availability({ sourceLanguage: source, targetLanguage: target });
    return a === 'available' ? 'ready' : a === 'downloadable' || a === 'downloading' ? 'download' : 'no';
  } catch {
    return 'no';
  }
}

// Must be called straight from a tap (the browser may need to download the language pack).
export async function makeTranslator(source, target, onDownload = () => {}) {
  const T = api('Translator');
  if (!T) return null;
  try {
    return await T.create({
      sourceLanguage: source,
      targetLanguage: target,
      monitor(m) {
        m.addEventListener('downloadprogress', (e) => onDownload(e.loaded));
      },
    });
  } catch {
    return null;
  }
}

// Translates paragraphs one at a time, the one on screen first, then the rest in order.
// textOf(block) gives its words; apply(block, translated) shows the result. A paragraph that fails keeps
// its own words. Returns { done, failed, stopped }.
export async function translateBlocks(blocks, translator, { textOf, apply, startAt = 0, onProgress = () => {}, signal } = {}) {
  const order = [...blocks.slice(startAt), ...blocks.slice(0, startAt)];
  let done = 0;
  let failed = 0;
  for (const b of order) {
    if (signal && signal.aborted) return { done, failed, stopped: true };
    const text = textOf(b);
    if (text && text.trim()) {
      try {
        const out = await translator.translate(text);
        if (signal && signal.aborted) return { done, failed, stopped: true };
        if (typeof out === 'string' && out.trim()) apply(b, out);
        else failed++;
      } catch {
        failed++;
      }
    }
    done++;
    onProgress(done, order.length);
  }
  return { done, failed, stopped: false };
}
