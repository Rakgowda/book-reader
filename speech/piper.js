// Reads text aloud with a Piper voice (https://github.com/rhasspy/piper), in a worker, and says
// when each word is spoken, so the page can highlight it.
//
// Piper voices are VITS models in ONNX format, run here with ONNX Runtime Web. Text becomes sounds
// (IPA phonemes) with eSpeak NG, as the voices were trained on, and the sounds become the voice's
// phoneme ids. The model works out how long each sound lasts before it makes the audio; that step
// isn't one of its outputs, so it's added as one when the voice loads, and word timings come from
// the model itself rather than being guessed.
//
// Messages in:  { type: 'load', id, model: ArrayBuffer, config }
//               { type: 'speak', id, text, words: [[start, end], ...], speed }
// Messages out: { type: 'loaded', id } · { type: 'spoken', id, audio, sampleRate, times } ·
//               { type: 'error', id, message }
// `words` are the words of `text`, as character ranges; `times` says when each is spoken, in
// seconds from the start of `audio`.
import * as ort from './ort/ort.wasm.min.js';
import { phonemize } from './phonemizer.js';

ort.env.wasm.wasmPaths = {
  mjs: new URL('./ort/ort-wasm-simd-threaded.js', import.meta.url).href,
  wasm: new URL('./ort/ort-wasm-simd-threaded.wasm', import.meta.url).href,
};
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
ort.env.logLevel = 'error';

const MAX_PHONEMES = 400; // longer sentences are spoken in parts, split between clauses

let voice = null; // { session, config, durations, ids, lang, speakers }
let queue = Promise.resolve(); // one thing at a time: a session runs one request at once

self.onmessage = ({ data }) => {
  queue = queue.then(() => handle(data)).catch(err => {
    self.postMessage({ type: 'error', id: data.id, message: String(err?.message || err) });
  });
};

async function handle(msg) {
  if (msg.type === 'load') {
    const patched = exposeDurations(new Uint8Array(msg.model));
    const session = await ort.InferenceSession.create(patched?.bytes || new Uint8Array(msg.model), {
      executionProviders: ['wasm'], graphOptimizationLevel: 'all',
    });
    await voice?.session.release().catch(() => {});
    const map = msg.config.phoneme_id_map;
    voice = {
      session, config: msg.config, durations: patched?.name || null,
      lang: msg.config.espeak?.voice || 'en-us', speakers: session.inputNames.includes('sid'),
      id: c => map[c]?.[0],
    };
    self.postMessage({ type: 'loaded', id: msg.id });
  } else if (msg.type === 'speak') {
    if (!voice) throw new Error('No voice loaded');
    const { audio, sampleRate, times } = await speak(msg.text, msg.words, msg.speed || 1);
    self.postMessage({ type: 'spoken', id: msg.id, audio, sampleRate, times }, [audio.buffer]);
  }
}

/* ---------- Text to sounds ---------- */

// Clauses end at punctuation that makes a pause; the voice hears that punctuation, for its pauses
// and tone. A full stop after a title or an initial ("Dr.", "J.") doesn't end one.
const SHORT = /(?:^|[\s(“"'])(?:mr|mrs|ms|dr|st|jr|sr|prof|rev|gen|capt|lt|col|sgt|mt|vs|etc|cf|no|vol|pp|fig|[a-z])$/i;

function clauses(text) {
  const out = [];
  let start = 0;
  const push = (end, mark, next) => {
    if (/[\p{L}\p{N}]/u.test(text.slice(start, end))) out.push({ start, end, mark });
    start = next;
  };
  const re = /[.!?…]+(?=[\s"'”’)\]]|$)|[,;:]+(?=\s|$)|\s*[—–]\s*|\s-\s/gu;
  for (let m; (m = re.exec(text));) {
    const p = m[0].trim()[0] || ',';
    if (p === '.' && m[0] === '.' && SHORT.test(text.slice(0, m.index))) continue;
    const mark = p === '…' || p === '—' || p === '–' || p === '-' ? ',' : p;
    push(m.index, mark, m.index + m[0].length);
  }
  push(text.length, '.', text.length);
  if (out.length) {
    const last = out[out.length - 1];
    if (last.mark === ',' || last.mark === ';' || last.mark === ':') last.mark = '.';
  }
  return out;
}

const clean = s => s.replace(/\u00ad/g, '').replace(/[“”«»„]/g, '"').replace(/[‘’]/g, "'");
const ipaWords = async s => (await phonemize(clean(s), voice.lang)).join(' ').split(' ').filter(Boolean);
const counts = new Map(); // how many sound-words a written word makes ("1984" makes three)
async function wordCount(w) {
  const key = w.toLowerCase();
  if (!counts.has(key)) {
    if (counts.size > 5000) counts.clear();
    counts.set(key, (await ipaWords(w)).length);
  }
  return counts.get(key);
}

/* ---------- Speaking ---------- */

async function speak(text, words, speed) {
  // Each clause's sounds, and which written words each sound-word belongs to.
  const parts = [];
  for (const c of clauses(text)) {
    const ipa = await ipaWords(text.slice(c.start, c.end));
    const inside = words.map((w, i) => [w, i]).filter(([[a, b]]) => a < c.end && b > c.start);
    let owner = null; // for each sound-word, the written word it's part of
    const n = await Promise.all(inside.map(([[a, b]]) => wordCount(text.slice(a, b))));
    if (n.reduce((x, y) => x + y, 0) === ipa.length) owner = inside.flatMap(([, i], k) => Array(n[k]).fill(i));
    parts.push({ ...c, ipa, inside, owner });
  }

  // Spoken in runs of whole clauses, each no longer than the model handles well.
  const runs = [];
  for (const part of parts) {
    const size = part.ipa.join(' ').length;
    const run = runs[runs.length - 1];
    if (run && run.size + size <= MAX_PHONEMES) { run.parts.push(part); run.size += size; } else runs.push({ parts: [part], size });
  }

  const sampleRate = voice.config.audio?.sample_rate || 22050;
  const times = words.map(() => null);
  const chunks = [];
  let offset = 0;
  for (const run of runs) {
    const { audio, seconds } = await synthesize(run.parts, speed, sampleRate);
    for (const part of run.parts) placeWords(part, seconds, offset, times);
    chunks.push(audio);
    offset += audio.length / sampleRate;
  }
  // Words with no time of their own (a lone symbol, say) take the time where they fall.
  let last = 0;
  for (let i = 0; i < times.length; i++) times[i] ??= [last, last], last = times[i][1];

  const audio = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { audio.set(c, at); at += c.length; }
  return { audio, sampleRate, times };
}

// Runs the voice on some clauses. Returns the audio, and for each clause's sound-words when they
// start and end (with the durations output), in seconds.
async function synthesize(parts, speed, sampleRate) {
  const ids = [voice.id('^'), voice.id('_')];
  const marks = []; // for each id: [part, sound-word] or null
  const pad = voice.id('_'), space = voice.id(' ');
  parts.forEach((part, p) => {
    part.ipa.forEach((word, w) => {
      if (w) { ids.push(space, pad); marks.push(null, null); }
      for (const ch of word.normalize('NFD')) {
        const id = voice.id(ch);
        if (id == null) continue;
        ids.push(id, pad);
        marks.push([p, w], [p, w]);
      }
    });
    const mark = voice.id(part.mark);
    if (mark != null) { ids.push(mark, pad); marks.push(null, null); }
    if (p < parts.length - 1) { ids.push(space, pad); marks.push(null, null); }
  });
  ids.push(voice.id('$'));
  marks.unshift(null, null);
  marks.push(null);

  const inf = voice.config.inference || {};
  const feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale ?? 0.667, (inf.length_scale ?? 1) / speed, inf.noise_w ?? 0.8]), [3]),
  };
  if (voice.speakers) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
  const out = await voice.session.run(feeds);
  const audio = Float32Array.from(out.output.data);
  const seconds = parts.map(part => part.ipa.map(() => null));
  const durations = voice.durations && out[voice.durations]?.data;
  if (durations?.length === ids.length) {
    const frames = durations.reduce((a, b) => a + b, 0);
    const perFrame = frames ? audio.length / frames / sampleRate : 0;
    let t = 0;
    for (let i = 0; i < ids.length; i++) {
      const d = durations[i] * perFrame;
      const m = marks[i];
      if (m) {
        const span = seconds[m[0]][m[1]];
        if (span) span[1] = t + d; else seconds[m[0]][m[1]] = [t, t + d];
      }
      t += d;
    }
  } else {
    // A voice the durations couldn't be added to: spread the time by the number of sounds.
    const total = audio.length / sampleRate, n = marks.filter(Boolean).length || 1;
    let k = 0;
    marks.forEach(m => {
      if (!m) return;
      const t = (k++ / n) * total, span = seconds[m[0]][m[1]];
      if (span) span[1] = t + total / n; else seconds[m[0]][m[1]] = [t, t + total / n];
    });
  }
  for (const part of parts) part.seconds = seconds[parts.indexOf(part)];
  return { audio, seconds };
}

// When each written word in a clause is spoken: from its own sound-words where they line up one
// for one; otherwise spread over the clause by length.
function placeWords(part, _seconds, offset, times) {
  const spans = part.seconds.filter(Boolean);
  if (!spans.length) return;
  if (part.owner) {
    part.owner.forEach((i, w) => {
      const s = part.seconds[w];
      if (!s) return;
      const t = times[i];
      times[i] = t ? [t[0], s[1] + offset] : [s[0] + offset, s[1] + offset];
    });
    return;
  }
  const start = spans[0][0], end = spans[spans.length - 1][1];
  const total = part.inside.reduce((n, [[a, b]]) => n + (b - a), 0) || 1;
  let done = 0;
  for (const [[a, b], i] of part.inside) {
    const t0 = start + (done / total) * (end - start);
    done += b - a;
    times[i] = [t0 + offset, start + (done / total) * (end - start) + offset];
  }
}

/* ---------- Durations as an output ---------- */

// Adds the output of the model's one Ceil node (each phoneme's length, in frames) to the model's
// outputs, by editing its ONNX protobuf: a ValueInfoProto appended to the graph's outputs.
// Returns null, leaving the model as it is, if it doesn't look as expected.
function exposeDurations(bytes) {
  try {
    const varint = (pos) => { let v = 0, s = 0, b; do { b = bytes[pos++]; v += (b & 0x7f) * 2 ** s; s += 7; } while (b & 0x80); return [v, pos]; };
    const fields = function* (start, end) {
      let pos = start;
      while (pos < end) {
        const at = pos;
        let key, len, value = null;
        [key, pos] = varint(pos);
        const wire = key & 7;
        if (wire === 0) [, pos] = varint(pos);
        else if (wire === 2) { [len, pos] = varint(pos); value = [pos, pos + len]; pos += len; }
        else if (wire === 1) pos += 8;
        else if (wire === 5) pos += 4;
        else throw new Error('Unexpected wire type');
        yield { field: Math.floor(key / 8), wire, value, at };
      }
    };
    const text = ([a, b]) => new TextDecoder().decode(bytes.subarray(a, b));
    let graph = null;
    for (const f of fields(0, bytes.length)) if (f.field === 7 && f.wire === 2) graph = f; // ModelProto.graph
    if (!graph) return null;
    let name = null;
    for (const f of fields(...graph.value)) {
      if (f.field !== 1 || f.wire !== 2) continue; // GraphProto.node
      let op = '', output = null;
      for (const g of fields(...f.value)) {
        if (g.field === 4 && g.wire === 2) op = text(g.value); // NodeProto.op_type
        else if (g.field === 2 && g.wire === 2 && output == null) output = text(g.value); // NodeProto.output
      }
      if (op === 'Ceil') { if (name) return null; name = output; }
    }
    if (!name) return null;
    const enc = (n) => { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n); return out; };
    const field = (f, payload) => [...enc(f * 8 + 2), ...enc(payload.length), ...payload];
    const type = field(1, [8, 1]); // TypeProto { tensor_type { elem_type: FLOAT } }
    const output = field(12, [...field(1, [...new TextEncoder().encode(name)]), ...field(2, type)]);
    const [start, end] = graph.value;
    const head = [...enc(7 * 8 + 2), ...enc(end - start + output.length)];
    const out = new Uint8Array(graph.at + head.length + (end - start) + output.length + (bytes.length - end));
    let p = 0;
    for (const piece of [bytes.subarray(0, graph.at), head, bytes.subarray(start, end), output, bytes.subarray(end)]) {
      out.set(piece, p);
      p += piece.length;
    }
    return { bytes: out, name };
  } catch {
    return null;
  }
}
