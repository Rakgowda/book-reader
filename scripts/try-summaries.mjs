// Tries small open models at summarising a book's pages, in Chrome, the way the reader would run
// them (ONNX Runtime Web on one processor thread), to choose the one the reader uses:
//   node scripts/try-summaries.mjs <model on Hugging Face> <weights, such as q4> [<weights> ...]
// Needs `npm i --no-save @huggingface/transformers esbuild playwright-core` first.
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const [model, ...weights] = process.argv.slice(2);
const root = new URL('../', import.meta.url);

const info = await (await fetch(`https://huggingface.co/api/models/${model}?blobs=true`)).json();
console.log(model, '· licence', info.cardData?.license || info.tags?.find(t => t.startsWith('license:')), '· type', info.config?.model_type);
for (const f of info.siblings || []) if (/onnx/.test(f.rfilename)) console.log('  ', f.rfilename, (f.size / 1e6).toFixed(1), 'MB');

const book = async (id, from, words) => {
  const text = (await (await fetch(`https://www.gutenberg.org/cache/epub/${id}/pg${id}.txt`)).text()).replace(/\r/g, '');
  const start = text.indexOf(from, text.indexOf(from) + 1) > 0 && from.startsWith('CHAPTER') ? text.lastIndexOf(from) : text.indexOf(from);
  if (start < 0) throw new Error(`No “${from}” in ${id}`);
  return text.slice(start).split(/\s+/).slice(0, words).join(' ');
};
const texts = {
  'Alice, a page': await book(11, 'There was a table set out under a tree', 300),
  'Pride and Prejudice, a page': await book(1342, 'Mr. Bennet was so odd a mixture', 300),
  'Origin of Species, a page': await book(1228, 'It may be said that natural selection is daily', 260),
  'Sherlock Holmes, a paragraph': await book(1661, 'To Sherlock Holmes she is always', 130),
};

await build({
  stdin: { contents: `export * from '@huggingface/transformers';`, resolveDir: root.pathname },
  bundle: true, minify: true, format: 'esm', outfile: '/tmp/try/tf.js',
  alias: { 'onnxruntime-web/webgpu': `${root.pathname}speech/ort/ort.wasm.min.js` },
});
const files = { '/tf.js': '/tmp/try/tf.js', '/ort.mjs': `${root.pathname}speech/ort/ort-wasm-simd-threaded.js`, '/ort.wasm': `${root.pathname}speech/ort/ort-wasm-simd-threaded.wasm` };
const server = createServer((req, res) => {
  const f = files[req.url];
  res.writeHead(200, { 'content-type': f ? (f.endsWith('wasm') ? 'application/wasm' : 'text/javascript') : 'text/html' });
  res.end(f && existsSync(f) ? readFileSync(f) : '<!doctype html><title>Try</title>');
}).listen(8123);

const browser = await chromium.launch({ channel: 'chrome' });
for (const dtype of weights) {
  const page = await browser.newPage();
  page.on('console', m => { if (m.type() === 'error') console.log('   page:', m.text().slice(0, 300)); });
  await page.goto('http://127.0.0.1:8123/');
  try {
    console.log(`\n=== ${model} ${dtype}: ready in`, await page.evaluate(async ({ model, dtype }) => {
      const tf = self.tf = await import('/tf.js');
      tf.env.backends.onnx.wasm.wasmPaths = { mjs: '/ort.mjs', wasm: '/ort.wasm' };
      tf.env.backends.onnx.wasm.numThreads = 1;
      const t = performance.now();
      const seq = /bart|t5|pegasus/i.test(model);
      const sizes = {};
      self.pipe = await tf.pipeline(seq ? 'summarization' : 'text-generation', model, {
        dtype, device: 'wasm', progress_callback: p => { if (p.total) sizes[p.file] = p.total; },
      });
      self.seq = seq;
      return `${((performance.now() - t) / 1000).toFixed(1)} s, ${(Object.values(sizes).reduce((a, b) => a + b, 0) / 1e6).toFixed(0)} MB`;
    }, { model, dtype }));
    for (const [name, text] of Object.entries(texts)) {
      const out = await page.evaluate(async ({ text }) => {
        const t = performance.now();
        let first = 0, tokens = 0;
        const streamer = new tf.TextStreamer(pipe.tokenizer, { skip_prompt: true, callback_function: () => { first ||= performance.now(); }, token_callback_function: () => { tokens++; } });
        const done = r => `[first words ${((first - t) / 1000).toFixed(1)} s, all ${((performance.now() - t) / 1000).toFixed(1)} s, ${tokens} tokens] ${r}`;
        if (seq) {
          const [{ summary_text }] = await pipe(text, { max_new_tokens: 110, min_length: 30, num_beams: 1, no_repeat_ngram_size: 3, streamer });
          return done(summary_text);
        }
        const messages = [
          { role: 'system', content: 'You summarise passages from books for the person reading them.' },
          { role: 'user', content: `Passage:\n\n${text}\n\nSummarise the passage above in two or three short sentences. Use only what it says, in your own words.` },
        ];
        const [{ generated_text }] = await pipe(messages, { max_new_tokens: 140, do_sample: false, repetition_penalty: 1.05, streamer, tokenizer_encode_kwargs: { enable_thinking: false } });
        return done(generated_text.at(-1).content);
      }, { text });
      console.log(`\n--- ${name}\n${out}`);
    }
  } catch (err) {
    console.log('   failed:', String(err.message).slice(0, 600));
  }
  await page.close();
}
await browser.close();
server.close();
