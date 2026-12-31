// Finds the sentences that say the most in a page of a book, in a worker: a summary in the book's
// own words, so nothing in it is made up.
//
// A small language model turns each sentence into a list of numbers that stands for what it means
// (an "embedding"); it's run with ONNX Runtime Web, as the voices are. The sentences closest to
// what the page is about as a whole are picked, each one saying something the others don't.
//
// Messages in:  { type: 'load', id, model: ArrayBuffer, tokenizer, config, prefix }
//               { type: 'pick', id, sentences: [text, ...] }
// Messages out: { type: 'loaded', id } · { type: 'picked', id, picks: [index, ...] } ·
//               { type: 'error', id, message }
import * as ort from '../speech/ort/ort.wasm.min.js';
import { Tokenizer } from './tokenizers.js';

ort.env.wasm.wasmPaths = {
  mjs: new URL('../speech/ort/ort-wasm-simd-threaded.js', import.meta.url).href,
  wasm: new URL('../speech/ort/ort-wasm-simd-threaded.wasm', import.meta.url).href,
};
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = 'error';

const MAX_TOKENS = 128; // of a sentence; the rest of a longer one isn't looked at
const BATCH = 8;

let model = null; // { session, tokenizer, prefix }
let queue = Promise.resolve();

self.onmessage = ({ data }) => {
  queue = queue.then(() => handle(data)).catch(err => {
    self.postMessage({ type: 'error', id: data.id, message: String(err?.message || err) });
  });
};

async function handle(msg) {
  if (msg.type === 'load') {
    const session = await ort.InferenceSession.create(new Uint8Array(msg.model), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    await model?.session.release().catch(() => {});
    model = { session, tokenizer: new Tokenizer(msg.tokenizer, msg.config), prefix: msg.prefix || '' };
    self.postMessage({ type: 'loaded', id: msg.id });
  } else if (msg.type === 'pick') {
    if (!model) throw new Error('No model loaded');
    self.postMessage({ type: 'picked', id: msg.id, picks: pick(msg.sentences, await embed(msg.sentences)) });
  }
}

/* ---------- What each sentence means ---------- */

async function embed(sentences) {
  const { session, tokenizer, prefix } = model;
  const ids = sentences.map(text => tokenizer.encode(prefix + text, { truncation: true, max_length: MAX_TOKENS }).ids);
  const order = ids.map((_, i) => i).sort((a, b) => ids[a].length - ids[b].length); // like lengths together
  const out = new Array(sentences.length);
  for (let at = 0; at < order.length; at += BATCH) {
    const batch = order.slice(at, at + BATCH), width = Math.max(...batch.map(i => ids[i].length));
    const shape = [batch.length, width], input = new BigInt64Array(batch.length * width), mask = new BigInt64Array(input.length);
    batch.forEach((i, row) => ids[i].forEach((id, col) => { input[row * width + col] = BigInt(id); mask[row * width + col] = 1n; }));
    const feeds = {
      input_ids: new ort.Tensor('int64', input, shape), attention_mask: new ort.Tensor('int64', mask, shape),
      token_type_ids: new ort.Tensor('int64', new BigInt64Array(input.length), shape),
    };
    const results = await session.run(Object.fromEntries(session.inputNames.map(name => [name, feeds[name]])));
    const { data, dims } = results.last_hidden_state || results[session.outputNames[0]], size = dims[2];
    batch.forEach((i, row) => { // the mean over the sentence's words
      const sum = new Float32Array(size);
      for (let col = 0; col < ids[i].length; col++) {
        for (let k = 0, from = (row * width + col) * size; k < size; k++) sum[k] += data[from + k];
      }
      out[i] = unit(sum);
    });
  }
  return out;
}

function unit(v) {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map(x => x / n);
}

const alike = (a, b) => { let sum = 0; for (let i = 0; i < a.length; i++) sum += a[i] * b[i]; return sum; };

/* ---------- Choosing ---------- */

// How many words a sentence has; languages written without spaces count two letters as a word.
const wordsIn = text => (text.match(/[\p{L}\p{N}]+/gu) || []).length
  + Math.floor((text.match(/[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}]/gu) || []).length / 2);
// How much of it is someone speaking.
const speech = text => (text.match(/[“„«"][^”“»"]*(?:[”“»"]|$)/gu) || []).join('').length / text.length;

// The picks, in the order they come in the text: about a fifth of it, two to five sentences.
export function pick(sentences, meanings) {
  const words = sentences.map(wordsIn), total = words.reduce((a, b) => a + b, 0);
  const about = new Float32Array(meanings[0].length);
  meanings.forEach((v, i) => { const w = Math.min(words[i], 40); for (let k = 0; k < v.length; k++) about[k] += v[k] * w; });
  const whole = unit(about);
  const worth = sentences.map((text, i) => alike(meanings[i], whole)
    - (words[i] < 8 ? 0.25 : words[i] > 60 ? 0.06 : 0)
    - (/[?？]["'”’»)]*$/.test(text) ? 0.08 : 0)
    - 0.14 * speech(text)); // what happens says more than what's said
  const room = Math.max(35, Math.min(110, total / 5));
  const picks = [];
  let used = 0;
  while (picks.length < 5) {
    let best = -1, top = -Infinity;
    for (let i = 0; i < sentences.length; i++) {
      if (picks.includes(i) || (picks.length >= 2 && used + words[i] > room * 1.25)) continue;
      const again = Math.max(0, ...picks.map(p => alike(meanings[i], meanings[p])));
      const score = 0.7 * worth[i] - 0.3 * again;
      if (score > top) { top = score; best = i; }
    }
    if (best < 0) break;
    picks.push(best);
    used += words[best];
    if (picks.length >= Math.min(2, sentences.length) && used >= room) break;
  }
  return picks.sort((a, b) => a - b);
}
