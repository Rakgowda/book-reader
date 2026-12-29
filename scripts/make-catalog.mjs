// Makes books/catalog.bin, the list behind the library's Free books page, from the catalogue
// Project Gutenberg publishes for programs to use, which it renews every week:
//   https://www.gutenberg.org/ebooks/offline_catalogs.html
//
//   node scripts/make-catalog.mjs            downloads the catalogue
//   node scripts/make-catalog.mjs feed.csv   uses one already downloaded
//
// The result is gzipped text (named .bin because Android's build tools unpack a .gz). Its first
// line is the date; each other line is a book, the best known first:
//   number <tab> title <tab> authors, separated by "; " <tab> languages <tab> topics' letters
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';

const FEED = 'https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz';

// The topics on the page, and what the library's subjects and shelves for them say. Each subject
// is looked at by itself, so a novel set in the past isn't history.
const TOPICS = {
  a: s => /adventure/.test(s),
  m: s => /mystery|detective/.test(s),
  s: s => /science.fiction/.test(s),
  l: s => /love stories|love -- fiction|courtship -- fiction|category: romance/.test(s),
  c: s => /children's|juvenile (fiction|literature|poetry)|fairy tales/.test(s),
  h: s => /horror|ghost stories|gothic fiction/.test(s),
  u: s => /humor|humour|satire/.test(s),
  r: s => /short stories/.test(s),
  i: s => /\bhistory\b/.test(s) && !/fiction|juvenile|literature|poetry|drama/.test(s),
  p: s => /philosophy|ethics/.test(s) && !/fiction/.test(s),
  o: s => /poetry|\bpoems\b/.test(s),
};

// The catalogue doesn't say what's read most, so the best-known books are listed here, with part
// of the title to be sure of the number. The rest follow by the shelves they're on.
const KNOWN = `1342 pride and prejudice|84 frankenstein|2701 moby|11 alice|1661 sherlock holmes|345 dracula|1513 romeo|64317 gatsby|98 two cities|174 dorian gray
43 jekyll|5200 metamorphosis|1260 jane eyre|768 wuthering|37106 little women|120 treasure island|74 tom sawyer|76 huckleberry|1400 great expectations|2554 crime and punishment
145 middlemarch|2641 room with a view|1184 monte cristo|2600 war and peace|1399 anna karenina|28054 karamazov|2852 baskervilles|35 time machine|36 war of the worlds|5230 invisible man
164 twenty thousand|103 eighty days|55 wizard of oz|16 peter pan|113 secret garden|236 jungle book|215 call of the wild|45 green gables|289 wind in the willows|271 black beauty
158 emma|161 sense and sensibility|105 persuasion|46 christmas carol|730 oliver twist|766 copperfield|829 gulliver|521 crusoe|135 rables|1257 musketeers|996 quixote
1727 odyssey|6130 iliad|2680 meditations|1497 republic|132 art of war|1232 prince|1998 zarathustra|4363 good and evil|205 walden|844 earnest|2542 doll|1524 hamlet|1533 macbeth|100 shakespeare
219 heart of darkness|4300 ulysses|2814 dubliners|25344 scarlet letter|541 age of innocence|160 awakening|1952 yellow wallpaper|209 turn of the screw|155 moonstone|583 woman in white
244 study in scarlet|2097 sign of the four|863 styles|61262 poirot|2591 grimm|910 white fang|1322 leaves of grass|2147 poe|2148 poe|19942 candide|8800 divine comedy|16328 beowulf
20203 franklin|23 douglass|408 souls of black folk|1080 modest proposal|3207 leviathan|7370 government`.split(/[|\n]/).map(entry => entry.match(/^(\d+) (.+)$/).slice(1));

const SHELVES = [[/best books ever|best loved/, 8], [/movie books/, 5], [/banned books/, 4], [/classics of literature/, 4], [/bestsellers/, 3], [/harvard classics/, 2]];

function* rowsOf(csv) {
  let row = [], field = '', quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const c = csv[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (csv[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); yield row; row = []; field = ''; }
    else if (c !== '\r') field += c;
  }
  if (field || row.length) { row.push(field); yield row; }
}

const plain = text => text.replace(/\s+/g, ' ').trim();
const list = text => plain(text).split(/\s*;\s*/).filter(Boolean);

// "Carroll, Lewis, 1832-1898; Tenniel, John, 1820-1914 [Illustrator]" → "Carroll, Lewis"
function authorsOf(text) {
  const all = list(text);
  const wrote = all.filter(name => !/\[[^\]]+\]$/.test(name));
  return (wrote.length ? wrote : all.filter(name => /\[(Editor|Compiler|Translator)\]$/.test(name)).slice(0, 1))
    .map(name => name.replace(/\s*\[[^\]]+\]$/, '').replace(/,\s*(active |approximately |born |died )?-?\??\d[^,]*$/i, '').replace(/,\s*(active|approximately) [^,]*$/i, '').trim()).slice(0, 3);
}

async function download() {
  const response = await fetch(FEED);
  if (!response.ok) throw new Error(`${FEED}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

const [file, target = 'books/catalog.bin'] = process.argv.slice(2);
let data = file ? readFileSync(file) : await download();
if (data[0] === 0x1f && data[1] === 0x8b) data = gunzipSync(data);

const rows = rowsOf(data.toString('utf8').replace(/^\uFEFF/, ''));
const columns = rows.next().value;
const at = Object.fromEntries(['Text#', 'Type', 'Title', 'Language', 'Authors', 'Subjects', 'Bookshelves'].map(name => {
  if (!columns.includes(name)) throw new Error(`The catalogue has no “${name}” column any more: ${columns}`);
  return [name, columns.indexOf(name)];
}));

const books = [];
for (const row of rows) {
  if (row[at.Type] !== 'Text' || !row[at.Title]) continue;
  const shelves = list(row[at.Bookshelves]);
  const about = [...list(row[at.Subjects]), ...shelves].map(s => s.toLowerCase().replace(/’/g, "'"));
  const magazine = /^various\b/i.test(row[at.Authors]) || about.some(s => /periodicals|journals$/.test(s));
  books.push({
    id: Number(row[at['Text#']]), title: plain(row[at.Title].replace(/\s*\r?\n\s*/g, ': ').replace(/([:;,.!?]):/g, '$1')), authors: authorsOf(row[at.Authors]),
    languages: list(row[at.Language]),
    topics: Object.keys(TOPICS).filter(letter => about.some(TOPICS[letter]) && !(letter === 'i' && about.includes('category: novels'))).join(''),
    rank: SHELVES.reduce((sum, [shelf, points]) => sum + (about.some(s => shelf.test(s)) ? points : 0), Math.min(shelves.length, 6) / 4) - (magazine ? 50 : 0),
  });
}

const known = new Map();
const byId = new Map(books.map(book => [book.id, book]));
for (const [id, title] of KNOWN) {
  const book = byId.get(Number(id));
  if (book?.title.toLowerCase().includes(title)) known.set(book.id, known.size);
  else console.warn(`Not in the catalogue as number ${id}: “${title}”${book ? `, which is “${book.title}”` : ''}`);
}
const place = book => known.get(book.id) ?? Infinity;
const order = (a, b) => (place(a) === place(b) ? b.rank - a.rank || a.id - b.id : place(a) - place(b));
books.sort(order);
// Another edition of a book further up goes after the rest.
const editions = new Set();
for (const book of books) {
  const edition = `${book.title.toLowerCase().split(/[:;,.(]/)[0].replace(/^(the|a|an) |[^\p{L}\p{N}]/gu, '')} ${book.authors[0]?.split(',')[0]}`;
  if (editions.has(edition) && !known.has(book.id)) book.rank -= 20;
  editions.add(edition);
}
books.sort(order);

const lines = books.map(b => [b.id, b.title, b.authors.join('; '), b.languages.join(' '), b.topics].map(field => String(field).replace(/\t/g, ' ')).join('\t'));
const text = [new Date().toISOString().slice(0, 10), ...lines].join('\n');
mkdirSync('books', { recursive: true });
writeFileSync(target, gzipSync(text, { level: 9 }));
console.log(`${books.length} books, ${(readFileSync(target).length / 1e6).toFixed(1)} MB (${(text.length / 1e6).toFixed(1)} MB unpacked)`);
for (const letter of Object.keys(TOPICS)) console.log(letter, books.filter(b => b.topics.includes(letter)).length, books.filter(b => b.topics.includes(letter)).slice(0, 5).map(b => b.title.slice(0, 40)).join(' | '));
