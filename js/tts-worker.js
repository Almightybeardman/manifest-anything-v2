// Runs the Kokoro neural voice entirely on this device (no server, no account).
// Lives in a worker so speech generation never freezes the app.
import * as ort from '../tts/ort.wasm.min.mjs';
import { toPhonemes } from '../tts/kokoro-text.js';

const BASE = new URL('../tts/', import.meta.url).href;
const CACHE = 'manifest-tts-v1'; // kept across app updates so the model downloads only once
const PARTS = ['model.part00', 'model.part01', 'model.part02', 'model.part03', 'model.part04'];
const MODEL_BYTES = 92361271;
const SAMPLE_RATE = 24000;

ort.env.wasm.wasmPaths = BASE;

let session = null, vocab = null, loading = null;
const voices = new Map();

async function cached(name, onBytes) {
  const url = BASE + name;
  let cache = null;
  try { cache = await caches.open(CACHE); } catch { }
  let res = await cache?.match(url);
  if (!res) {
    res = await fetch(url);
    if (!res.ok) throw new Error(`Download failed (${res.status}) for ${name}`);
    if (cache) { try { await cache.put(url, res.clone()); } catch { } }
  }
  if (!onBytes || !res.body) { const buf = await res.arrayBuffer(); onBytes?.(buf.byteLength); return buf; }
  const reader = res.body.getReader(); const chunks = []; let n = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); n += value.length; onBytes(value.length); }
  const out = new Uint8Array(n); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

function load(threads = 1) {
  loading ||= (async () => {
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(threads, navigator.hardwareConcurrency || 1)) : 1;
    let got = 0;
    const model = new Uint8Array(MODEL_BYTES); let off = 0;
    for (const p of PARTS) {
      const buf = new Uint8Array(await cached(p, n => { got += n; postMessage({ type: 'progress', loaded: got, total: MODEL_BYTES }); }));
      model.set(buf, off); off += buf.length;
    }
    if (off !== MODEL_BYTES) throw new Error('Voice model download was incomplete. Please try again.');
    vocab = JSON.parse(new TextDecoder().decode(await cached('vocab.json')));
    postMessage({ type: 'progress', loaded: MODEL_BYTES, total: MODEL_BYTES, stage: 'starting' });
    session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    await toPhonemes('ready'); // warms up the phoneme engine
  })().catch(e => { loading = null; throw e; });
  return loading;
}

async function voice(id) {
  if (!voices.has(id)) voices.set(id, new Float32Array(await cached(`voices/${id}.bin`)));
  return voices.get(id);
}

async function synth(text, voiceId, speed) {
  await load();
  const lang = voiceId[0] === 'b' ? 'b' : 'a';
  const ph = await toPhonemes(text, lang);
  const ids = [...ph].map(c => vocab[c]).filter(x => x !== undefined).slice(0, 508);
  const tokens = [0, ...ids, 0];
  const style = (await voice(voiceId)).slice(ids.length * 256, ids.length * 256 + 256);
  const feeds = {};
  const [tokName, styleName, speedName] = ['tokens', 'style', 'speed'].map(n => session.inputNames.find(x => x === n) || (n === 'tokens' ? 'input_ids' : n));
  feeds[tokName] = new ort.Tensor('int64', BigInt64Array.from(tokens.map(BigInt)), [1, tokens.length]);
  feeds[styleName] = new ort.Tensor('float32', style, [1, 256]);
  feeds[speedName] = new ort.Tensor('float32', new Float32Array([speed]), [1]);
  const out = await session.run(feeds);
  const audio = out[session.outputNames[0]].data;
  // trim leading/trailing near-silence so clips sit tightly together
  let a = 0, b = audio.length - 1; const th = 0.004;
  while (a < b && Math.abs(audio[a]) < th) a++;
  while (b > a && Math.abs(audio[b]) < th) b--;
  const pad = Math.round(SAMPLE_RATE * 0.06);
  return Float32Array.from(audio.subarray(Math.max(0, a - pad), Math.min(audio.length, b + pad)));
}

// one job at a time, in order
let queue = Promise.resolve();
onmessage = e => {
  const m = e.data;
  queue = queue.then(async () => {
    try {
      if (m.type === 'load') { await load(m.threads); postMessage({ id: m.id, ok: true, threads: ort.env.wasm.numThreads }); }
      else if (m.type === 'synth') { const t0 = performance.now(); const pcm = await synth(m.text, m.voice, m.speed || 1); postMessage({ id: m.id, ok: true, pcm, sampleRate: SAMPLE_RATE, ms: performance.now() - t0 }, [pcm.buffer]); }
      else if (m.type === 'has') { let has = false; try { const c = await caches.open(CACHE); has = !!(await c.match(BASE + PARTS.at(-1))); } catch { } postMessage({ id: m.id, ok: true, has }); }
    } catch (err) { postMessage({ id: m.id, ok: false, error: String(err?.message || err) }); }
  });
};
