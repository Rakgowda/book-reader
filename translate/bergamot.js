// The translation worker: Bergamot, the engine Firefox translates with, running Mozilla's language
// models here, on the device. The page sends it a language model's files (as Mozilla publishes
// them, gzipped) to load, then text to translate.
//
// Messages in:   { type: 'load', id, pair: 'en-kn', files: { model, lex, vocabs: [...] } }
//                { type: 'translate', id, pairs: ['en-kn'] or ['kn-en', 'en-hi'], text }
// Messages out:  { type: 'loaded', id }, { type: 'translated', id, text },
//                { type: 'error', id, message, missing? } (missing: a model not loaded, or let go)
// Two pairs translate through the language between them (English).
import createBergamotModule from './bergamot-translator-worker.js';

// Firefox's settings for these models: fast, one translation at a time.
const CONFIG = `beam-size: 1
normalize: 1.0
word-penalty: 0
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
skip-cost: true
cpu-threads: 0
quiet: true
quiet-translation: true
gemm-precision: int8shiftAlphaAll
alignment: soft
`;
const MAX_MODELS = 4; // models kept loaded; the one used longest ago is let go first

let engine = null, service = null;
const models = new Map(); // pair -> TranslationModel, the most recently used last

function start() {
  engine ??= (async () => {
    const wasmBinary = await (await fetch(new URL('bergamot-translator-worker.wasm', import.meta.url))).arrayBuffer();
    const B = await createBergamotModule({ wasmBinary, print: () => {}, printErr: () => {} });
    service = new B.BlockingService({ cacheSize: 4096 });
    return B;
  })();
  return engine;
}

async function gunzip(data) {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function load({ pair, files }) {
  const B = await start();
  if (models.has(pair)) return;
  const memory = async (data, alignment) => {
    const bytes = await gunzip(data);
    const aligned = new B.AlignedMemory(bytes.byteLength, alignment);
    aligned.getByteArrayView().set(bytes);
    return aligned;
  };
  const vocabs = new B.AlignedMemoryList();
  for (const vocab of files.vocabs) vocabs.push_back(await memory(vocab, 64));
  const model = new B.TranslationModel(CONFIG, await memory(files.model, 256), await memory(files.lex, 64), vocabs, null);
  models.set(pair, model);
  while (models.size > MAX_MODELS) {
    const [oldest, old] = models.entries().next().value;
    old.delete();
    models.delete(oldest);
  }
}

function use(pair) {
  const model = models.get(pair);
  if (!model) throw Object.assign(new Error(`${pair} isn't loaded`), { missing: pair });
  models.delete(pair);
  models.set(pair, model);
  return model;
}

async function translate({ pairs, text }) {
  const B = await start();
  const [first, second] = pairs.map(use);
  const input = new B.VectorString();
  const options = new B.VectorResponseOptions();
  input.push_back(text);
  options.push_back({ alignment: false, html: false, qualityScores: false });
  const response = second ? service.translateViaPivoting(first, second, input, options) : service.translate(first, input, options);
  const out = response.get(0).getTranslatedText();
  response.delete();
  input.delete();
  options.delete();
  return out;
}

// One request at a time, in order.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'load') { await load(data); self.postMessage({ type: 'loaded', id: data.id }); }
      else if (data.type === 'translate') self.postMessage({ type: 'translated', id: data.id, text: await translate(data) });
    } catch (err) {
      self.postMessage({ type: 'error', id: data.id, message: String(err?.message || err), missing: err?.missing });
    }
  });
};
