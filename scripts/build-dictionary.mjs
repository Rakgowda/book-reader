// Builds the reader's offline dictionary (dictionary/*.json) from WordNet 3.1.
//
//   node scripts/build-dictionary.mjs path/to/wordnet31
//
// The folder is WordNet's database: index.*, data.* and *.exc files (NLTK's "wordnet31"
// corpus has them all). Each output file holds the words starting with one letter:
//   { "w": { word: [[part of speech, definition, example?], ...] },
//     "x": { inflected form: [base form, ...] } }
// Words are lowercase, with spaces as underscores. To keep the files small, only the commonest
// senses are kept, multi-word nouns only if they're in everyday use, and no taxonomic names.
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';

const source = process.argv[2];
if (!source) { console.error('Usage: node scripts/build-dictionary.mjs path/to/wordnet31'); process.exit(1); }
const out = new URL('../dictionary/', import.meta.url);
const POS = { noun: 'n', verb: 'v', adj: 'a', adv: 'r' };
const SENSES_PER_POS = 2;
const MAX_WORDS = 3; // longer phrases aren't looked up

const lines = name => readFileSync(join(source, name), 'utf8').split('\n').filter(l => l && !l.startsWith('  '));
const chunkOf = word => (/^[a-z]/.test(word) ? word[0] : '_');
const chunks = {};
const chunk = word => (chunks[chunkOf(word)] ??= { w: {}, x: {} });
const TAXONOMY = /^(genus|family|order|class|subclass|phylum|subphylum|division|subfamily|suborder|superfamily|superorder|infraorder|tribe)_/;
const keep = word => word.split('_').length <= MAX_WORDS && !TAXONOMY.test(word);

// Definitions and examples, by synset.
const glosses = {};
for (const [name, pos] of Object.entries(POS)) {
  const byOffset = (glosses[pos] = new Map());
  for (const line of lines(`data.${name}`)) {
    const bar = line.indexOf(' | ');
    if (bar < 0) continue;
    const gloss = line.slice(bar + 3).trim();
    const quote = gloss.search(/;?\s*"/);
    const definition = (quote < 0 ? gloss : gloss.slice(0, quote)).replace(/[;\s]+$/, '');
    const example = gloss.match(/"([^"]+)"/)?.[1];
    byOffset.set(line.slice(0, 8), example ? [definition, example] : [definition]);
  }
}

// How often each word was seen as each part of speech in WordNet's tagged texts.
const SS_TYPE = { 1: 'n', 2: 'v', 3: 'a', 4: 'r', 5: 'a' };
const seen = new Map();
for (const line of lines('cntlist.rev')) {
  const [key, , count] = line.split(' ');
  const [lemma, rest] = key.split('%');
  const id = `${lemma.toLowerCase()} ${SS_TYPE[rest[0]]}`;
  seen.set(id, (seen.get(id) || 0) + Number(count));
}

// Each word's commonest senses in each part of speech, the most used part of speech first.
const words = new Map();
for (const [name, pos] of Object.entries(POS)) {
  for (const line of lines(`index.${name}`)) {
    const t = line.trim().split(' ');
    const word = t[0], count = Number(t[2]), tagged = seen.get(`${word} ${pos}`) || 0;
    if (!keep(word) || (pos === 'n' && word.includes('_') && !tagged)) continue;
    const senses = t.slice(-count).slice(0, SENSES_PER_POS).map(o => glosses[pos].get(o)).filter(Boolean)
      .map((sense, i) => (i ? sense.slice(0, 1) : sense)); // an example for the first sense only
    if (!senses.length) continue;
    if (!words.has(word)) words.set(word, []);
    words.get(word).push({ pos, tagged, senses });
  }
}
const order = 'nvar';
for (const [word, parts] of words) {
  parts.sort((a, b) => b.tagged - a.tagged || order.indexOf(a.pos) - order.indexOf(b.pos));
  chunk(word).w[word] = parts.flatMap(({ pos, senses }) => senses.map(s => [pos, ...s]));
}

// Irregular forms: "went" -> "go", "mice" -> "mouse".
for (const name of Object.keys(POS)) {
  for (const line of lines(`${name}.exc`)) {
    const [form, ...bases] = line.trim().split(' ');
    const known = bases.filter(b => words.has(b));
    if (!known.length || !keep(form)) continue;
    const x = chunk(form).x;
    x[form] = [...new Set([...(x[form] || []), ...known])];
  }
}

mkdirSync(out, { recursive: true });
let total = 0;
for (const [name, data] of Object.entries(chunks).sort()) {
  const json = JSON.stringify(data);
  writeFileSync(new URL(`${name}.json`, out), json);
  total += json.length;
}
copyFileSync(join(source, 'LICENSE'), new URL('LICENSE', out));
console.log(`${words.size} words in ${Object.keys(chunks).length} files, ${(total / 1048576).toFixed(1)} MB`);
