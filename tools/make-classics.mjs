// Builds the "classics" test sites: six public-domain books by five authors, as Open Serial novels.
//
//   node tools/make-classics.mjs <folder with the downloaded chapter files>
//
// Input: one folder per book holding EPUB-style XHTML chapter files plus order.txt (reading order),
// and an images/ folder. Output: test-sites/<author>.example/ (author profile, novels, chapters,
// covers) and test-sites/library.example/featured.json (a reading list). Every text is in the public
// domain; the transcriptions used were dedicated to the public domain too.
//
// What these test: long novels with archives (61 chapters), volumes, labels ("Letter 1"), the "book"
// kind, author profiles with several novels, pictures with descriptions, poems (line breaks and
// set-apart blocks), italics, permanent-copy permission, content hashes and real-sized chapters.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = process.argv[2];
if (!SRC || !fs.existsSync(SRC)) {
  console.error('Usage: node tools/make-classics.mjs <download folder>');
  process.exit(1);
}
const OUT = path.join(ROOT, 'test-sites');
const UPDATED = '2026-11-29T00:00:00Z';
const RIGHTS = 'Public domain. Free to read, copy and share.';

// ---------- a tiny XHTML reader (the input is well-formed) ----------

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m));

function parseXml(src) {
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  for (const m of src.matchAll(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) {
      stack[stack.length - 1].children.push({ text: decode(m[5]) });
      continue;
    }
    if (!m[2]) continue;
    if (m[1]) {
      while (stack.length > 1 && stack.pop().tag !== m[2]);
      continue;
    }
    const attrs = {};
    for (const a of m[3].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1]] = decode(a[2]);
    const node = { tag: m[2], attrs, children: [] };
    stack[stack.length - 1].children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

const find = (n, pred) => {
  if (pred(n)) return n;
  for (const c of n.children || []) {
    const f = find(c, pred);
    if (f) return f;
  }
  return null;
};
const textOf = (n) => (n.text !== undefined ? n.text : (n.children || []).map(textOf).join(''));
const clean = (s) => s.replace(/⁠/g, '').replace(/\s+/g, ' ').trim();
const type = (n) => n.attrs && (n.attrs['epub:type'] || '');

// ---------- XHTML -> Serial Markdown ----------

// Escape characters that mean something in Serial Markdown (text 6.4), so the words show exactly as written.
const escInline = (s) => s.replace(/\\/g, '\\\\').replace(/\*/g, '\\*').replace(/\+/g, '\\+');
function escLineStart(line) {
  if (/^\s*(#|>)/.test(line)) return line.replace(/^(\s*)([#>])/, '$1\\$2');
  if (/^\s*!\[/.test(line)) return line.replace('![', '!\\[');
  if (/^\s*(-\s*){3,}$/.test(line)) return '\\' + line.trim();
  return line;
}

function inline(n) {
  if (n.text !== undefined) return escInline(n.text.replace(/⁠/g, ''));
  if (type(n).includes('noteref')) return ''; // footnote markers
  const inner = () => n.children.map(inline).join('');
  switch (n.tag) {
    case 'em':
    case 'i': {
      const s = inner();
      return s.trim() ? `*${s}*` : s;
    }
    case 'b':
    case 'strong': {
      const s = inner();
      return s.trim() ? `**${s}**` : s;
    }
    case 'br':
      return '\u0000BR\u0000';
    case 'q':
      return `“${inner()}”`;
    default:
      return inner(); // abbr, span, time, a…: keep the words
  }
}

function paragraphText(n) {
  let s = inline(n).replace(/[ \t\r\n]+/g, ' ');
  // Line breaks (poems, letters): a backslash at the end of a line (text 6.4).
  s = s
    .split('\u0000BR\u0000')
    .map((x) => x.trim())
    .filter(Boolean)
    .map(escLineStart)
    .join('\\\n');
  return s.trim();
}

const isPoem = (n) => /poem|verse|song|z3998:lyrics/.test(type(n));

function blocks(n, out, ctx) {
  for (const c of n.children || []) {
    if (c.text !== undefined) continue;
    if (c === ctx.skip || c === ctx.skipHeader) continue;
    switch (c.tag) {
      case 'p': {
        const t = paragraphText(c);
        if (t) out.push(t);
        break;
      }
      case 'blockquote': {
        const inside = [];
        blocks(c, inside, ctx);
        const isLetter = find(c, (x) => x.tag === 'header' || x.tag === 'footer');
        if (!isPoem(c) && (isLetter || inside.length > 4)) out.push(...inside);
        else if (inside.length) out.push(inside.map((p) => p.split('\n').map((l) => '> ' + l).join('\n')).join('\n>\n'));
        break;
      }
      case 'hr':
        out.push('* * *');
        break;
      case 'h3':
      case 'h4':
      case 'h5': {
        const t = clean(textOf(c));
        if (t) out.push('### ' + escInline(t));
        break;
      }
      case 'figure': {
        const img = find(c, (x) => x.tag === 'img');
        const file = img && path.basename(img.attrs.src || '');
        if (img && ctx.images.has(file) && img.attrs.alt) {
          ctx.usedImages.add(file);
          out.push(`![${img.attrs.alt.replace(/[[\]\\]/g, (m) => '\\' + m)}](images/${file})`);
        }
        break;
      }
      case 'li': {
        const t = paragraphText(c);
        if (t) out.push('• ' + t);
        break;
      }
      case 'hgroup':
        break;
      default:
        blocks(c, out, ctx); // section, article, header, footer, div, ul…
    }
  }
}

const ROMAN = { I: 1, V: 5, X: 10, L: 50, C: 100 };
const fromRoman = (s) => [...s].reduce((t, ch, i, a) => (ROMAN[a[i + 1]] > ROMAN[ch] ? t - ROMAN[ch] : t + ROMAN[ch]), 0);

function readChapter(file, ctx) {
  const doc = parseXml(fs.readFileSync(file, 'utf8'));
  const headTitle = clean(textOf(find(doc, (n) => n.tag === 'title') || { text: '' }));
  const section = find(doc, (n) => n.tag === 'section' || n.tag === 'article');
  const hgroup = find(section, (n) => n.tag === 'hgroup' || n.tag === 'h2' || n.tag === 'h3');
  const titleP = hgroup && find(hgroup, (n) => n.tag === 'p' && type(n).includes('title'));
  const out = [];
  blocks(section, out, { ...ctx, skip: hgroup });
  // For titles: the text without a letter's address/date header.
  const header = find(section, (n) => n.tag === 'header');
  const body = [];
  if (header) blocks(section, body, { ...ctx, skip: hgroup, images: new Set(), usedImages: new Set(), skipHeader: header });
  // Scene breaks at the start or end are ignored by readers anyway; drop them.
  while (out[0] === '* * *') out.shift();
  while (out[out.length - 1] === '* * *') out.pop();
  return { headTitle, title: titleP ? clean(textOf(titleP)) : null, text: out.join('\n\n') + '\n', titleText: header ? body.join('\n\n') : null, isPart: section && type(section).includes('part') };
}

// ---------- output helpers ----------

const sha = (buf) => 'sha256-' + crypto.createHash('sha256').update(buf).digest('base64');
const words = (s) => s.replace(/[\\*>#]/g, ' ').split(/\s+/).filter(Boolean).length;
function write(rel, data) {
  const file = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 2) + '\n');
  return fs.readFileSync(file);
}
const firstWords = (text) => {
  const plain = text.split('\n\n').find((p) => !p.startsWith('>') && !p.startsWith('!['))?.replace(/\\(.)/g, '$1').replace(/[*]/g, '') || '';
  const w = plain.split(/\s+/).slice(0, 7).join(' ').replace(/[,;:.“”"’]+$/, '');
  return w + '…';
};

const xmlEsc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function coverSvg(title, author, [bg, fg]) {
  const lines = [];
  for (const w of title.split(' ')) {
    if (lines.length && (lines[lines.length - 1] + ' ' + w).length <= 14) lines[lines.length - 1] += ' ' + w;
    else lines.push(w);
  }
  const ty = 140 - lines.length * 18;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 300"><rect width="200" height="300" fill="${bg}"/><rect x="12" y="12" width="176" height="276" fill="none" stroke="${fg}" stroke-opacity="0.5"/>${lines.map((l, i) => `<text x="100" y="${ty + i * 36}" font-family="Georgia, serif" font-size="24" fill="${fg}" text-anchor="middle">${xmlEsc(l)}</text>`).join('')}<text x="100" y="262" font-family="Georgia, serif" font-size="13" fill="${fg}" fill-opacity="0.85" text-anchor="middle">${xmlEsc(author)}</text></svg>\n`;
}
const avatarSvg = (initials, [bg, fg]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="${bg}"/><text x="50" y="62" font-family="Georgia, serif" font-size="34" fill="${fg}" text-anchor="middle">${initials}</text></svg>\n`;

// ---------- the books ----------

const AUTHORS = [
  {
    host: 'austen.example',
    name: 'Jane Austen',
    initials: 'JA',
    colors: ['#6b2737', '#f6e7d8'],
    bio: 'English novelist (1775–1817). Sharp, funny stories about love, money and manners in country towns.',
    location: 'Hampshire, England',
    books: [
      {
        slug: 'pride-and-prejudice',
        folder: 'jane-austen_pride-and-prejudice',
        title: 'Pride and Prejudice',
        summary: 'Elizabeth Bennet has four sisters, a mother determined to marry them all off, and no patience at all for the proud Mr. Darcy. A comedy of first impressions.',
        tags: ['romance', 'classic', 'comedy'],
        rating: 'all',
        published: '1813-01-28T00:00:00Z',
        keepInMain: 20, // the rest go into archives of 21: shows how long novels work (core §5)
      },
    ],
  },
  {
    host: 'carroll.example',
    name: 'Lewis Carroll',
    initials: 'LC',
    colors: ['#1d4e6b', '#fdf3c4'],
    bio: 'Pen name of Charles Lutwidge Dodgson (1832–1898), an English writer and mathematician who loved puzzles and nonsense.',
    location: 'Oxford, England',
    books: [
      {
        slug: 'alice',
        folder: 'lewis-carroll_alices-adventures-in-wonderland_john-tenniel',
        title: 'Alice’s Adventures in Wonderland',
        summary: 'Alice follows a white rabbit down a hole into a world of riddles, mad tea parties and a very bad-tempered queen. With pictures by John Tenniel.',
        tags: ['fantasy', 'classic', 'children'],
        rating: 'all',
        published: '1865-11-26T00:00:00Z',
        authorsExtra: [{ name: 'John Tenniel', role: 'illustrator' }],
        // Short, spoiler-light chapter summaries (readers 13.3), written for these test files.
        summaries: {
          'chapter-1': 'Alice follows a White Rabbit down a hole and finds a tiny door to a lovely garden.',
          'chapter-2': 'Alice grows enormous, cries a pool of tears, then shrinks and falls into it.',
          'chapter-3': 'The soaking-wet animals run a race with no rules to get dry.',
          'chapter-4': 'Sent on an errand by the White Rabbit, Alice gets stuck inside his house.',
        },
      },
    ],
  },
  {
    host: 'wells.example',
    name: 'H. G. Wells',
    initials: 'HW',
    colors: ['#20302a', '#d8f0c8'],
    bio: 'English writer (1866–1946), one of the founders of science fiction.',
    location: 'Kent, England',
    books: [
      {
        slug: 'the-war-of-the-worlds',
        folder: 'h-g-wells_the-war-of-the-worlds',
        title: 'The War of the Worlds',
        summary: 'Cylinders fall from Mars onto the quiet English countryside. What climbs out of them changes everything.',
        tags: ['science fiction', 'classic'],
        rating: 'teen',
        warnings: ['death', 'violence'],
        published: '1898-01-01T00:00:00Z',
      },
      {
        slug: 'the-time-machine',
        folder: 'h-g-wells_the-time-machine',
        title: 'The Time Machine',
        summary: 'A Victorian inventor travels to the year 802,701 and finds that humanity has split into two very different peoples.',
        tags: ['science fiction', 'classic'],
        rating: 'all',
        published: '1895-05-07T00:00:00Z',
      },
    ],
  },
  {
    host: 'shelley.example',
    name: 'Mary Shelley',
    initials: 'MS',
    colors: ['#2b2233', '#e9dcf5'],
    bio: 'English novelist (1797–1851). She began writing Frankenstein at eighteen.',
    location: 'London, England',
    books: [
      {
        slug: 'frankenstein',
        folder: 'mary-shelley_frankenstein',
        title: 'Frankenstein',
        subtitle: 'or, The Modern Prometheus',
        summary: 'A young scientist gives life to a creature he has built, then runs from what he has made. Told in letters from an Arctic explorer.',
        tags: ['horror', 'science fiction', 'classic'],
        rating: 'teen',
        warnings: ['death', 'violence'],
        published: '1818-01-01T00:00:00Z',
      },
    ],
  },
  {
    host: 'doyle.example',
    name: 'Arthur Conan Doyle',
    initials: 'AD',
    colors: ['#3b2a1a', '#f3e2c0'],
    bio: 'Scottish writer and doctor (1859–1930), creator of Sherlock Holmes.',
    location: 'Edinburgh, Scotland',
    books: [
      {
        slug: 'the-adventures-of-sherlock-holmes',
        folder: 'arthur-conan-doyle_the-adventures-of-sherlock-holmes',
        kind: 'book', // a finished work released at once (core 2.3)
        title: 'The Adventures of Sherlock Holmes',
        summary: 'Twelve cases for the world’s most famous consulting detective, told by his friend Dr. Watson.',
        tags: ['mystery', 'detective', 'classic'],
        rating: 'teen',
        warnings: ['death'],
        published: '1892-10-14T00:00:00Z',
      },
    ],
  },
];

const KEEP_IMAGES = new Set(['illustration-2.svg', 'illustration-3.svg']);
const featured = [];

for (const author of AUTHORS) {
  const H = `https://${author.host}`;
  fs.rmSync(path.join(OUT, author.host), { recursive: true, force: true });
  write(`${author.host}/avatar.svg`, avatarSvg(author.initials, author.colors));
  const novelAddresses = [];

  for (const book of author.books) {
    const base = `${H}/${book.slug}/`;
    const self = base + 'novel.json';
    novelAddresses.push(self);
    const order = fs.readFileSync(path.join(SRC, book.folder, 'order.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
    const ctx = { images: KEEP_IMAGES, usedImages: new Set() };
    const entries = [];
    const volumes = [];
    let volume = null;
    let n = 0;
    const counters = {};
    for (const file of order) {
      const ch = readChapter(path.join(SRC, book.folder, file), ctx);
      if (ch.isPart) {
        // "Book I: The Coming of the Martians" -> a volume (core §4)
        volume = { id: file.replace(/\.xhtml$/, ''), number: volumes.length + 1, title: ch.headTitle };
        volumes.push(volume);
        continue;
      }
      if (!ch.text.trim()) continue;
      n++;
      const id = file.replace(/\.xhtml$/, '');
      const kindWord = /^letter-/.test(id) ? 'Letter' : /^epilogue/.test(id) ? 'Epilogue' : 'Chapter';
      counters[kindWord] = (counters[kindWord] || 0) + 1;
      // A label only when it differs from "Chapter <number>": letters, epilogues, chapters after letters.
      let label;
      if (kindWord === 'Epilogue') label = 'Epilogue';
      else if (kindWord === 'Letter') label = `Letter ${counters.Letter}`;
      else if (counters.Chapter !== n) label = `Chapter ${counters.Chapter}`;
      const roman = /^[IVXLC]+$/.test(ch.headTitle.split(/[:.]/)[0].trim());
      let title = ch.title || (roman || /^(Letter|Chapter) [IVXLC]+$/.test(ch.headTitle) || !ch.headTitle ? firstWords(ch.titleText || ch.text) : ch.headTitle);
      if (book.slug === 'the-adventures-of-sherlock-holmes') title = ch.headTitle.replace(/^[IVXLC]+[:.]\s*/, '');
      const rel = `chapters/${String(n).padStart(3, '0')}-${id}.md`;
      const bytes = write(`${author.host}/${book.slug}/${rel}`, ch.text);
      entries.push({
        id,
        number: n,
        ...(label ? { label } : {}),
        ...(volume ? { volume: volume.id } : {}),
        title,
        ...(book.summaries && book.summaries[id] ? { summary: book.summaries[id] } : {}),
        published: book.published,
        access: 'free',
        content: rel,
        word_count: words(ch.text),
        content_hash: sha(bytes),
      });
    }
    for (const img of ctx.usedImages) write(`${author.host}/${book.slug}/chapters/images/${img}`, fs.readFileSync(path.join(SRC, 'images', img)));
    const coverBytes = write(`${author.host}/${book.slug}/cover.svg`, coverSvg(book.title, author.name, author.colors));
    void coverBytes;

    // Long novels: newest entries in the main file, older ones in archives of 21 (core §5).
    const archives = [];
    let main = entries;
    if (book.keepInMain && entries.length > book.keepInMain) {
      const old = entries.slice(0, entries.length - book.keepInMain);
      main = entries.slice(entries.length - book.keepInMain);
      for (let i = 0; i < old.length; i += 21) {
        const part = old.slice(i, i + 21);
        const url = `archive-${String(archives.length + 1).padStart(3, '0')}.json`;
        const bytes = write(`${author.host}/${book.slug}/${url}`, { spec: '1.0', kind: 'archive', novel: self, entries: part });
        archives.push({ url, from: part[0].number, to: part[part.length - 1].number, count: part.length, updated: UPDATED, hash: sha(bytes) });
      }
    }

    const novel = {
      spec: '1.0',
      kind: book.kind || 'novel',
      id: 'urn:uuid:' + crypto.createHash('sha256').update(self).digest('hex').replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12}).*/, '$1-$2-4$3-a$4-$5'),
      self,
      page: base,
      title: book.title,
      ...(book.subtitle ? { subtitle: book.subtitle } : {}),
      summary: book.summary,
      language: 'en',
      authors: [{ name: author.name, url: `${H}/`, profile: `${H}/author.json`, role: 'author' }, ...(book.authorsExtra || [])],
      cover: 'cover.svg',
      cover_alt: `Plain cover with the title “${book.title}” and the author’s name.`,
      tags: book.tags,
      status: 'completed',
      rating: book.rating,
      ...(book.warnings ? { warnings: book.warnings } : {}),
      rights: RIGHTS,
      license: { id: 'CC-PDDC' }, // public domain, in a form apps understand (identity and rights 4.2)
      copies: { allowed: true },
      ...(volumes.length ? { volumes: volumes.map(({ id, number, title }) => ({ id, number, title })) } : {}),
      updated: UPDATED,
      ...(archives.length ? { total_entries: entries.length, archives } : {}),
      entries: main,
    };
    write(`${author.host}/${book.slug}/novel.json`, novel);
    write(`${author.host}/${book.slug}/index.html`, `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>${xmlEsc(book.title)}</title>\n  <link rel="alternate" type="application/vnd.openserial+json" href="novel.json" title="${xmlEsc(book.title)}">\n</head>\n<body>\n  <!-- Stand-in for the novel's web page, for local testing. -->\n  <h1>${xmlEsc(book.title)}</h1>\n  <p>by ${xmlEsc(author.name)}</p>\n  <p><a href="web+openserial:${self}">Follow</a></p>\n</body>\n</html>\n`);
    featured.push({ novel: self, title: book.title, note: book.summary });
    console.log(`${author.host}/${book.slug}: ${entries.length} entries, ${archives.length} archives, ${volumes.length} volumes, ${ctx.usedImages.size} pictures`);
  }

  write(`${author.host}/author.json`, {
    spec: '1.0',
    kind: 'author',
    self: `${H}/author.json`,
    name: author.name,
    bio: author.bio,
    avatar: 'avatar.svg',
    avatar_alt: `The initials ${author.initials} on a coloured circle.`,
    page: `${H}/`,
    location: author.location,
    languages: ['en'],
    novels: novelAddresses,
  });
  write(`${author.host}/index.html`, `<!doctype html>\n<html lang="en">\n<head>\n  <meta charset="utf-8">\n  <title>${xmlEsc(author.name)}</title>\n  <link rel="alternate" type="application/vnd.openserial+json" href="/author.json" title="${xmlEsc(author.name)}">\n</head>\n<body>\n  <!-- Stand-in for the author's web page, for local testing. -->\n  <h1>${xmlEsc(author.name)}</h1>\n  <p>${xmlEsc(author.bio)}</p>\n</body>\n</html>\n`);
}

// The featured reading list (readers 10.4) the app shows as "Stories to try".
write('library.example/featured.json', {
  spec: '1.0',
  kind: 'list',
  self: 'https://library.example/featured.json',
  title: 'Stories to try',
  description: 'Free classics anyone can read, plus a new serial.',
  by: 'Serial Reader',
  updated: UPDATED,
  items: [{ novel: 'https://saltlantern.example/novel.json', title: 'The Salt Lantern', note: 'A new ghost story, still being written. Chapter 4 is for supporters.' }, ...featured],
});
console.log('done');
