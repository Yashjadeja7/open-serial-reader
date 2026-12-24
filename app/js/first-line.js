// The opening line of a chapter, for "First lines" (views-lines.js). Plain functions, tested without a browser.

const SHORT = 45; // shorter openings bring the next sentence along ("Call me Ishmael.")
const LONG = 300; // longer ones end at a pause, with an ellipsis

const NOT_AN_END = /(?:^|[\s(“"‘'])(?:Mr|Mrs|Ms|Dr|St|Prof|Rev|Capt|Col|Gen|Lt|Sgt|Jr|Sr|No|vs|etc|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|[A-Z])\.$/;

export function sentences(text) {
  const out = [];
  let from = 0;
  const re = /[.!?…]+[”"’')\]]*(?=\s|$)|[。！？।॥؟]+[”"’')\]」』）]*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = m.index + m[0].length;
    if (NOT_AN_END.test(text.slice(from, end))) continue;
    // “Oh dear!” said the rabbit: the sentence goes on in lower case.
    if (/^\s+[a-z]/.test(text.slice(end))) continue;
    out.push(text.slice(from, end).trim());
    from = end;
  }
  const rest = text.slice(from).trim();
  if (rest) out.push(rest);
  return out;
}

function cut(line) {
  const words = [...line].slice(0, LONG).join('');
  const pause = Math.max(words.lastIndexOf(', '), words.lastIndexOf('; '), words.lastIndexOf(': '), words.lastIndexOf('—'));
  const at = pause > LONG * 0.5 ? pause : words.lastIndexOf(' ');
  return `${words.slice(0, at > 0 ? at : words.length).replace(/[\s,;:—-]+$/, '')} …`;
}

const ENDS = /[.!?…。！？।॥؟][”"’')\]」』）]*$/;
// A heading, or the top of a letter ("St. Petersburgh, Dec. 11th, 17—."): nothing but names and numbers.
// Scripts without small and large letters can't be told apart this way, so there length decides alone.
const isHeading = (p) => p !== p.toLowerCase() && !p.split(' ').some((w) => /^[^\p{L}\p{N}]*\p{Ll}/u.test(w) && !/^(of|the|de|von|van|and)$/.test(w));
const longEnough = (p) => p.split(' ').length >= 4 || (p === p.toUpperCase() && [...p].length >= 10);

// paragraphs: the chapter's paragraphs as plain text, in order. Headings, dates and lone names
// ("LETTER 1", "To Mrs. Saville, England") are passed over for the first real sentence.
export function firstLine(paragraphs) {
  const real = paragraphs.map((p) => String(p).replace(/\s+/g, ' ').trim()).filter(Boolean);
  const start = real.findIndex((p) => ENDS.test(p) && longEnough(p) && !isHeading(p));
  if (start === -1) return null;
  const list = sentences(real[start]);
  let line = list.shift() || '';
  const add = (next) => (line += /[。！？][”"’')\]」』）]*$/.test(line) ? next : ` ${next}`);
  while (line.length < SHORT && list.length) add(list.shift());
  if (line.length < SHORT && real[start + 1]) add(sentences(real[start + 1])[0]);
  return [...line].length > LONG ? cut(line) : line;
}
