// Built-in AI voice. Generates speech on this device with the Kokoro neural model
// (js/tts-worker.js), saves every line as a clip, and plays saved clips instantly.
// Clips sync like images do, so a phone can play lines that were generated on a PC.
import { db } from './db.js';
import { blessedAudio } from './ios-audio.js';

export const AI_VOICES = [
  { id: 'af_heart', name: 'Heart', desc: 'Warm, natural · female · US' },
  { id: 'af_bella', name: 'Bella', desc: 'Bright, expressive · female · US' },
  { id: 'af_nicole', name: 'Nicole', desc: 'Soft whisper · female · US' },
  { id: 'af_sarah', name: 'Sarah', desc: 'Calm, clear · female · US' },
  { id: 'am_michael', name: 'Michael', desc: 'Steady · male · US' },
  { id: 'am_fenrir', name: 'Fenrir', desc: 'Deep · male · US' },
  { id: 'am_puck', name: 'Puck', desc: 'Friendly · male · US' },
  { id: 'bf_emma', name: 'Emma', desc: 'Gentle · female · British' },
  { id: 'bm_george', name: 'George', desc: 'Measured · male · British' },
];
export const MODEL_MB = 88;
const PREF_ID = 'pref-aiVoice';
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const aiHeavyDevice = isIOS;
export const aiSupported = () => typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined';

// ---- preferences (voice + speed are shared across devices so clips match) ----
export async function getAiPrefs() { const r = await db.get(PREF_ID); return { voice: r?.voice || 'af_heart', speed: r?.speed || 0.95 }; }
export async function setAiPrefs(p) { const next = { ...(await getAiPrefs()), ...p }; await db.put({ id: PREF_ID, kind: 'pref', ...next }); }
export const getAiOn = async () => { const v = await db.kv.get('aiOn'); return v === undefined ? ((await aiDownloaded()) || (await clipCount()) > 0) : v; };
export const setAiOn = v => db.kv.set('aiOn', !!v);

// ---- worker plumbing ----
let worker = null, seq = 0, loaded = false, loadPromise = null;
const waiting = new Map(), progressFns = new Set();
function w() {
  if (worker) return worker;
  worker = new Worker(new URL('./tts-worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = e => {
    const m = e.data;
    if (m.type === 'progress') return progressFns.forEach(f => f(m));
    const p = waiting.get(m.id); if (!p) return; waiting.delete(m.id);
    m.ok ? p.res(m) : p.rej(new Error(m.error));
  };
  worker.onerror = e => { for (const p of waiting.values()) p.rej(new Error(e.message || 'The voice engine could not start on this device.')); waiting.clear(); worker = null; loaded = false; loadPromise = null; };
  return worker;
}
const call = msg => new Promise((res, rej) => { const id = ++seq; waiting.set(id, { res, rej }); w().postMessage({ ...msg, id }); });

export async function aiDownloaded() {
  if (loaded) return true;
  if (!aiSupported() || !('caches' in window)) return false;
  try { const c = await caches.open('manifest-tts-v1'); return !!(await c.match(new URL('../tts/model.part04', import.meta.url).href)); } catch { return false; }
}
export const aiLoaded = () => loaded;
// Downloads (first time) and starts the engine. onProgress({loaded,total,stage})
export function loadAi(onProgress) {
  if (onProgress) progressFns.add(onProgress);
  loadPromise ||= call({ type: 'load', threads: isIOS ? 1 : 4 }).then(() => { loaded = true; }).catch(e => { loadPromise = null; throw e; });
  return loadPromise.finally(() => onProgress && progressFns.delete(onProgress));
}

// ---- clips ----
function hash(s) { let h1 = 0xdeadbeef, h2 = 0x41c6ce57; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); } h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909); return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36); }
const clean = t => t.replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim();
const clipId = (text, p) => 'tts-' + hash(`${p.voice}|${p.speed}|${clean(text)}`);
export const clipCount = async () => (await db.all('ttsclip')).length;

function wav(pcm, rate) {
  const dv = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, pcm.length * 2, true);
  let peak = 0; for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  const gain = peak > 0 ? Math.min(0.89 / peak, 3) : 1; // even loudness from line to line
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i] * gain)) * 32767, true);
  return new Blob([dv], { type: 'audio/wav' });
}

// Small fixes so money shorthand is read the way a person would say it
const spoken = t => t.replace(/\$(\d+(?:\.\d+)?)\s?k\b/gi, '$1 thousand dollars').replace(/\$(\d+(?:\.\d+)?)\s?m\b/gi, '$1 million dollars').replace(/\$(\d+(?:\.\d+)?)\s?b\b/gi, '$1 billion dollars');
const pending = new Map();
// Returns a WAV Blob for one sentence, or null if there is no saved clip and
// this device cannot (or should not) generate one right now.
export async function getClip(text, { generate = true } = {}) {
  text = clean(text); if (!text) return null;
  const p = await getAiPrefs(); const id = clipId(text, p);
  const hit = await db.blob.get(id); if (hit) return hit;
  if (!generate || !(loaded || await aiDownloaded())) return null;
  if (!pending.has(id)) pending.set(id, (async () => {
    await loadAi();
    const r = await call({ type: 'synth', text: spoken(text), voice: p.voice, speed: p.speed });
    const blob = wav(r.pcm, r.sampleRate);
    await db.blob.put(id, blob);
    await db.put({ id, kind: 'ttsclip', blobKey: id, mime: 'audio/wav', text, voice: p.voice, secs: r.pcm.length / r.sampleRate });
    return blob;
  })().finally(() => pending.delete(id)));
  return pending.get(id);
}
export async function hasClip(text) { return !!(await db.get(clipId(clean(text), await getAiPrefs()))); }

export const sentences = text => clean(text).match(/[^.!?…]+[.!?…]*\s*/g)?.map(x => x.trim()).filter(Boolean) || [];

// Generates clips for many lines in the background. Returns { cancel }.
export function prepare(texts, onProgress) {
  let cancelled = false;
  const parts = [...new Set(texts.flatMap(sentences))];
  const done = (async () => {
    let n = 0, made = 0;
    for (const s of parts) {
      if (cancelled) break;
      try { if (!(await hasClip(s))) { await getClip(s); made++; } } catch (e) { if (!n) throw e; }
      onProgress?.(++n, parts.length);
    }
    return made;
  })();
  return { done, cancel: () => { cancelled = true; } };
}

export async function clearClips() {
  for (const r of await db.all('ttsclip')) { await db.blob.del(r.blobKey); await db.del(r.id); }
}

// ---- playback through one shared element, unlocked by the first tap (iOS requirement) ----
let el = null, unlocked = false, playGen = 0;
function audioEl() { el ||= new Audio(); return el; }
function unlock() {
  if (unlocked) return; unlocked = true;
  el = blessedAudio(false);
}
for (const ev of ['touchend', 'pointerdown', 'keydown']) window.addEventListener(ev, unlock, { capture: true, passive: true });
// coming back from the background: unlock a fresh element on the next tap (iOS can leave the old one silent)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !(el && !el.paused)) unlocked = false; });

export function playClip(blob, speed = 1) {
  const gen = ++playGen; const a = audioEl(); const url = URL.createObjectURL(blob);
  return new Promise(res => {
    const end = () => { a.removeEventListener('ended', end); a.removeEventListener('error', end); clearInterval(poll); URL.revokeObjectURL(url); res(); };
    const poll = setInterval(() => { if (gen !== playGen) end(); }, 100);
    a.addEventListener('ended', end); a.addEventListener('error', end);
    a.src = url;
    // after a new src the rate resets, so set both; keep the pitch natural when sped up
    try { a.preservesPitch = a.webkitPreservesPitch = true; a.defaultPlaybackRate = a.playbackRate = Math.max(0.5, Math.min(2.5, +speed || 1)); } catch { }
    a.play().catch(end);
  });
}
export function stopClip() { playGen++; try { el?.pause(); } catch { } }
