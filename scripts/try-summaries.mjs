// Tries models at finding the key sentences of a book's pages, in Chrome, with the reader's own
// code (ai/sentences.js) and public-domain books from Project Gutenberg, to choose one or check it:
//   node scripts/try-summaries.mjs <model on Hugging Face>[|<text put before a sentence>] ...
// Needs `npm i --no-save playwright-core` first.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const root = new URL('../', import.meta.url);
const book = async (id, from, words) => {
  const text = (await (await fetch(`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`)).text()).replace(/\r/g, '').replace(/_/g, '');
  const start = text.indexOf(from);
  if (start < 0) throw new Error(`No “${from}” in ${id}`);
  return text.slice(start).replace(/\[Illustration[^\]]*\]/g, '').split(/\s+/).slice(0, words).join(' ');
};
const texts = await Promise.all([
  ['Alice in Wonderland', 'en', 11, 'Alice was beginning to get very tired', 330], ['The tea party', 'en', 11, 'There was a table set out under a tree', 300],
  ['Pride and Prejudice', 'en', 1342, 'Mr. Bennet was so odd a mixture', 300], ['Origin of Species', 'en', 1228, 'It may be said that natural selection is daily', 300],
  ['Sherlock Holmes', 'en', 1661, 'To Sherlock Holmes she is always', 300], ['Die Verwandlung', 'de', 22367, 'Als Gregor Samsa eines Morgens', 300],
  ['Don Quijote', 'es', 2000, 'En un lugar de la Mancha', 300], ['Les Misérables', 'fr', 17489, 'En 1815, M. Charles', 300],
].map(async ([name, lang, ...where]) => ({ name, lang, text: await book(...where) })));

const TYPES = { js: 'text/javascript', wasm: 'application/wasm' };
const server = createServer((req, res) => {
  const type = TYPES[req.url.split('.').pop()];
  res.writeHead(200, { 'content-type': type || 'text/html' });
  res.end(type ? readFileSync(new URL('.' + req.url, root)) : '<!doctype html><title>Try</title>');
}).listen(8123);

const browser = await chromium.launch({ channel: 'chrome' });
for (const arg of process.argv.slice(2)) {
  const [model, prefix = ''] = arg.split('|');
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:8123/');
  try {
    const out = await page.evaluate(async ({ model, prefix, texts }) => {
      const from = `https://huggingface.co/${model}/resolve/main/`, get = async name => { const r = await fetch(from + name); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r; };
      const [weights, tokenizer, config] = [await (await get('onnx/model_quantized.onnx')).arrayBuffer(), await (await get('tokenizer.json')).json(), await (await get('tokenizer_config.json')).json()];
      const mb = weights.byteLength / 1e6, worker = new Worker('/ai/sentences.js', { type: 'module' });
      const ask = msg => new Promise((resolve, reject) => {
        worker.onmessage = ({ data }) => (data.type === 'error' ? reject(new Error(data.message)) : resolve(data));
        worker.onerror = e => reject(new Error(e.message));
        worker.postMessage(msg);
      });
      let t = performance.now();
      await ask({ type: 'load', model: weights, tokenizer, config, prefix });
      const lines = [`\n=== ${model}: ${mb.toFixed(0)} MB, tokenizer ${(JSON.stringify(tokenizer).length / 1e6).toFixed(1)} MB, loaded in ${((performance.now() - t) / 1000).toFixed(1)} s`];
      for (const { name, lang, text } of texts) {
        const sentences = [...new Intl.Segmenter(lang, { granularity: 'sentence' }).segment(text)].map(s => s.segment.trim()).filter(Boolean);
        t = performance.now();
        const { picks } = await ask({ type: 'pick', sentences });
        lines.push(`\n--- ${name} [${((performance.now() - t) / 1000).toFixed(2)} s, ${picks.map(i => i + 1).join(', ')} of ${sentences.length}]`, ...picks.map(i => `• ${sentences[i]}`));
      }
      return lines.join('\n');
    }, { model, prefix, texts });
    console.log(out);
  } catch (err) { console.log(`\n=== ${model} failed:`, String(err.message).slice(0, 500)); }
  await page.close();
}
await browser.close();
server.close();
