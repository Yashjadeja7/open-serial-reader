// Builds the edge.example test files. Run: node test-sites/edge.example/make.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const H = 'https://edge.example';
const write = (rel, data) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n');
};
const novel = (slug, extra) => ({ spec: '1.0', kind: 'novel', self: `${H}/${slug}/novel.json`, page: `${H}/${slug}/`, language: 'en', updated: '2026-11-20T12:00:00+05:30', entries: [], ...extra });
const ch = (id, number, extra) => ({ id, number, title: id.replace(/-/g, ' '), published: '2026-11-10T12:00:00+05:30', access: 'free', ...extra });

write('hostile/novel.json', novel('hostile', {
  title: 'Strange Inputs',
  summary: 'Test novel full of unusual values and unsafe text. Every one of them must be handled safely.',
  status: 'paused-for-a-bit',
  rating: 'teen',
  authors: [{ name: 'Test Writer', role: 'ghostwriter' }],
  links: [{ type: 'podcast-thing', title: 'Unknown link type', url: 'https://links.example/x' }],
  related: [{ rel: 'remix', url: `${H}/rtl/novel.json`, title: 'Unknown relation (must be ignored)' }],
  offers: [{ id: 'raffle', type: 'raffle', title: 'Unknown offer type (must not show)', price: [{ amount: 100, currency: 'USD' }] }],
  entries: [
    ch('unsafe-text', 1, { content: 'chapters/unsafe.md' }),
    ch('a-poll', 2, { type: 'poll', content: 'chapters/unsafe.md' }),
    ch('preview-access', 3, { access: 'preview' }),
    ch('with-warnings', 4, { content: 'chapters/warned.md', warnings: ['violence', 'spiders'] }),
    ch('locked-odd-offer', 5, { access: 'locked', price: [{ amount: 50, currency: 'USD' }] }),
    { id: 'bad-hash', number: 6, title: 'Changed after publishing', published: '2026-11-11T12:00:00+05:30', access: 'free', content: 'chapters/warned.md', content_hash: 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' },
  ],
}));
write('hostile/chapters/unsafe.md', [
  'This chapter tries to break the reader app. Nothing below may run or load from another site.',
  '',
  '<script>alert("this must show as text")</script>',
  '',
  '<img src=x onerror=alert(1)>',
  '',
  '![A picture from another site](https://tracker.example/pixel.png)',
  '',
  '![Sneaky backslash picture](/\\tracker.example/pixel.png)',
  '',
  '![Data picture](data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=)',
  '',
  '![](images/no-description.png)',
  '',
  'A [link in the story](https://spam.example) shows as text. So does **unclosed bold and 5 * 3 = 15.',
  '',
  '* * *',
  '',
  '> A set-apart block, like a status window.',
  '> Level: 3',
  '',
].join('\n'));
write('hostile/chapters/warned.md', 'A short chapter that has its own content warnings.\n\nIt should show them before the text.\n');

write('rtl/novel.json', novel('rtl', {
  title: 'ريح البحر',
  summary: 'رواية قصيرة للاختبار تكتب من اليمين إلى اليسار.',
  language: 'ar',
  rating: 'all',
  authors: [{ name: 'كاتب تجريبي' }],
  entries: [ch('first', 1, { title: 'الفصل الأول', content: 'chapters/001.md' })],
}));
write('rtl/chapters/001.md', 'كانت الريح تهب من البحر طوال الليل.\n\nأغلقت مريم النافذة، ثم جلست قرب المصباح وفتحت **الرسالة** القديمة.\n\n* * *\n\n> إلى من يجد هذه الرسالة: لا تتبع الضوء الثاني.\n');

write('japanese/novel.json', novel('japanese', {
  title: '灯台守の手紙',
  summary: 'ふりがなと縦の点、文字数の数え方を試すための短い話。',
  language: 'ja',
  rating: 'all',
  authors: [{ name: 'テスト作者' }],
  entries: [
    ch('first', 1, { title: '手紙', content: 'chapters/001.md', word_count: 118 }),
    ch('elsewhere', 2, { title: '返事', access: 'locked', page: `${H}/japanese/two.html` }),
  ],
}));
write('japanese/chapters/001.md', '{灯台|とうだい}の{守|も}り{人|びと}は、*毎晩*手紙を書いた。\n海は静かで、風だけが{扉|とびら}を叩いていた。\n\n「{火球|ファイアボール}！」と少年は叫んだ。\n\n手紙の最後には、こう書いてあった。二つ目の{灯|あか}りを追ってはいけない。\n\n[HP {120|300}]\n');
write('japanese/two.html', '<!doctype html><meta charset="utf-8"><title>返事</title><p>返事はここにある。</p>\n');

write('future/novel.json', { ...novel('future', { title: 'From the Future' }), spec: '2.0' });
write('gone/novel.json', novel('gone', { title: 'A Removed Novel', authors: [{ name: 'Test Writer' }], gone: true }));
write('moved-old/novel.json', novel('moved-old', { title: 'Moving Story (old address)', moved_to: `${H}/moved-new/novel.json`, entries: [ch('one', 1, { content: 'chapters/001.md' })] }));
write('moved-old/chapters/001.md', 'Old copy of chapter one.\n');
write('moved-new/novel.json', novel('moved-new', { title: 'Moving Story', moved_from: `${H}/moved-old/novel.json`, entries: [ch('one', 1, { content: 'chapters/001.md' }), ch('two', 2, { content: 'chapters/002.md' })] }));
write('moved-new/chapters/001.md', 'Chapter one, at the new address.\n');
write('moved-new/chapters/002.md', 'Chapter two, only at the new address.\n');
write('loop-a/novel.json', novel('loop-a', { title: 'Loop A', moved_to: `${H}/loop-b/novel.json` }));
write('loop-b/novel.json', novel('loop-b', { title: 'Loop B', moved_to: `${H}/loop-a/novel.json` }));
write('unknown-rating/novel.json', novel('unknown-rating', { title: 'Unknown Rating', rating: 'very-spicy', summary: 'Hidden unless the reader chose to see adult novels.', entries: [ch('one', 1, { content: 'chapters/001.md' })] }));
write('unknown-rating/chapters/001.md', 'Text.\n');
write('copied/novel.json', novel('copied', { title: 'Copied File', self: 'https://saltlantern.example/novel.json', summary: 'This copy claims to be The Salt Lantern. The app must keep using the address it fetched.', entries: [ch('one', 1, { content: 'chapters/001.md' })] }));
write('copied/chapters/001.md', 'A copied chapter.\n');

const links = [
  ['Unsafe text and unknown values', `${H}/hostile/novel.json`],
  ['Right-to-left novel', `${H}/rtl/novel.json`],
  ['Japanese novel, with a chapter that is only on its website', `${H}/japanese/novel.json`],
  ['Needs a newer app (version 2.0)', `${H}/future/novel.json`],
  ['Taken down', `${H}/gone/novel.json`],
  ['Moved, not confirmed (app must ask)', `${H}/moved-old/novel.json`],
  ['Move loop', `${H}/loop-a/novel.json`],
  ['Unknown rating (hidden by default)', `${H}/unknown-rating/novel.json`],
  ['Copied file claiming another address', `${H}/copied/novel.json`],
  ['Missing file', `${H}/nothing-here/novel.json`],
];
write('index.html', `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Edge cases</title></head>
<body>
<!-- Test links for the reader app. Paste any of these into the app's "Open a link" box. -->
<h1>Edge-case test novels</h1>
<ul>
${links.map(([t, u]) => `  <li>${t}: <code>${u}</code></li>`).join('\n')}
</ul>
</body></html>
`);
