import { renderMusic, trackById, cycleSecs } from './music-engine.js';
// Renders a seamless looping track (music + tone + binaural beat + noise bed + your voice)
// to a WAV file, so it can play through a normal <audio> element. That keeps it
// playing with the screen locked on iPhone, which live Web Audio does not.
export const SOLFEGGIO = [
  { hz: 174, name: 'Relaxation', trad: 'Traditionally used for easing tension and feeling safe.', area: 'calm', aff: ['I am safe.', 'I release tension.', 'I relax deeply.'] },
  { hz: 285, name: 'Restoration', trad: 'Traditionally associated with rest and physical renewal.', area: 'health', aff: ['My body knows how to restore itself.', 'I give my body the rest it needs.', 'I feel stronger every day.'] },
  { hz: 396, name: 'Release fear & guilt', trad: 'Traditionally used for letting go of fear, guilt and feeling stuck.', area: 'calm', aff: ['I release fear.', 'I forgive myself.', 'I am free.'] },
  { hz: 417, name: 'Facilitate change', trad: 'Traditionally used for clearing old patterns and starting fresh.', area: 'growth', aff: ['I embrace change.', 'I let go of the old.', 'I move forward.'] },
  { hz: 432, name: 'Calm tuning', trad: 'A slightly lower tuning many people find warmer and calming.', area: 'calm', aff: ['I am at peace.', 'I am in harmony with my life.', 'I breathe and I soften.'] },
  { hz: 528, name: 'Transformation & miracles', trad: 'Known as the "love frequency". Traditionally used for transformation and manifesting.', area: 'love', aff: ['I am love.', 'I am whole.', 'I attract miracles.'] },
  { hz: 639, name: 'Relationships & harmony', trad: 'Traditionally used for connection and healing relationships.', area: 'love', aff: ['I connect with love.', 'I communicate with harmony.', 'I give and receive in balance.'] },
  { hz: 741, name: 'Intuition & clarity', trad: 'Traditionally used for clear thinking and problem solving.', area: 'growth', aff: ['I trust my intuition.', 'I see clearly.', 'I make wise choices.'] },
  { hz: 852, name: 'Spiritual awareness', trad: 'Traditionally used for awakening intuition and inner alignment.', area: 'growth', aff: ['I am connected.', 'I am aligned.', 'I return to divine order.'] },
  { hz: 963, name: 'Higher self', trad: 'Traditionally used for spiritual connection and higher consciousness.', area: 'self', aff: ['I am one with my highest self.', 'I am guided.', 'I am limitless.'] },
];
export const BINAURAL = [
  { hz: 2, name: 'Delta', use: 'Deep rest, sleep' },
  { hz: 6, name: 'Theta', use: 'Meditation, imagery' },
  { hz: 10, name: 'Alpha', use: 'Relaxed focus' },
  { hz: 18, name: 'Beta', use: 'Alert, active' },
  { hz: 40, name: 'Gamma', use: 'Sharp focus' },
];
export const BEDS = [['none', 'None'], ['brown', 'Brown noise'], ['pink', 'Pink noise'], ['white', 'White noise'], ['rain', 'Soft rain'], ['ocean', 'Ocean waves'], ['fan', 'Fan']];
export const VOICE_LEVELS = [['clear', 'Clear', 0.9], ['soft', 'Soft', 0.3], ['whisper', 'Whisper', 0.09], ['subliminal', 'Subliminal', 0.022]];
export const DEFAULT_CONFIG = { music: 'open-heart', musicVol: 0.6, tone: 528, toneVol: 0.35, beat: 0, beatVol: 0.3, bed: 'brown', bedVol: 0.5, voiceLevel: 'soft', gap: 3, clips: 'all', voiceSpeed: 1 };

const SR = 24000; // plenty for voice and music, and keeps long tracks small enough for a phone

export function noiseBuffer(ctx, type, secs, sr = SR) {
  const n = sr * secs, fade = sr * 2, buf = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const raw = new Float32Array(n + fade);
    let b0 = 0, b1 = 0, b2 = 0, last = 0;
    for (let i = 0; i < raw.length; i++) {
      const w = Math.random() * 2 - 1;
      if (type === 'white') raw[i] = w * 0.35;
      else if (type === 'brown' || type === 'ocean') { last = (last + 0.02 * w) / 1.02; raw[i] = last * 3.2; }
      else { b0 = 0.99765 * b0 + w * 0.0990460; b1 = 0.96300 * b1 + w * 0.2965164; b2 = 0.57000 * b2 + w * 1.0526913; raw[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16; }
    }
    if (type === 'fan') { // low, steady whoosh: pink noise with the hiss taken off, plus a faint motor hum added below
      let lp = 0, lp2 = 0; for (let i = 0; i < raw.length; i++) { lp += 0.09 * (raw[i] - lp); lp2 += 0.09 * (lp - lp2); raw[i] = lp2 * 5.5 + lp * 0.6; }
    }
    if (type === 'rain') { let p = 0; for (let i = 0; i < raw.length; i++) { const x = raw[i]; raw[i] = (x - p) * 1.6 + x * 0.35; p = x; } } // brighten pink noise
    const out = buf.getChannelData(ch);
    for (let i = 0; i < n; i++) out[i] = raw[i];
    for (let i = 0; i < fade; i++) { const t = i / fade; out[i] = raw[i] * Math.sqrt(t) + raw[n + i] * Math.sqrt(1 - t); } // seamless loop
    if (type === 'fan') { const turns = Math.round(secs * 2.5), hum = 110; for (let i = 0; i < n; i++) { out[i] = out[i] * (1 + 0.07 * Math.sin(2 * Math.PI * turns * i / n + ch)) + 0.012 * Math.sin(2 * Math.PI * hum * i / sr); } }
    if (type === 'ocean') { const waves = Math.max(1, Math.round(secs / 9)); for (let i = 0; i < n; i++) { const s = 0.5 - 0.5 * Math.cos(2 * Math.PI * waves * i / n + ch * 0.6); out[i] *= 0.25 + 0.75 * s * s; } }
  }
  return buf;
}

// Changes how fast speech plays without changing the pitch (WSOLA: overlapping
// slices are re-spaced, each nudged to where it lines up best with the last one).
export function stretch(ctx, buf, speed) {
  if (!speed || Math.abs(speed - 1) < 0.01) return buf;
  const N = 1024, Hs = N / 2, Ha = Hs * speed, tol = 160;
  const chans = [...Array(buf.numberOfChannels)].map((_, c) => buf.getChannelData(c)), x = chans[0], len = x.length;
  const outLen = Math.ceil(len / speed) + N, outs = chans.map(() => new Float32Array(outLen));
  const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N);
  let prev = 0, k = 0;
  for (; ; k++) {
    const target = Math.round(k * Ha), outPos = k * Hs;
    if (target + N + tol >= len) break;
    let best = target;
    if (k && prev + Hs + N < len) { // find the slice that best continues the previous one
      const nat = prev + Hs; let bestC = -Infinity;
      for (let d = -tol; d <= tol; d += 2) {
        const p = target + d; if (p < 0) continue;
        let c = 0; for (let i = 0; i < N; i += 4) c += x[p + i] * x[nat + i];
        if (c > bestC) { bestC = c; best = p; }
      }
    }
    for (let ch = 0; ch < chans.length; ch++) { const src = chans[ch], o = outs[ch]; for (let i = 0; i < N; i++) o[outPos + i] += src[best + i] * win[i]; }
    prev = best;
  }
  const n = Math.max(1, Math.min(outLen, k * Hs + N));
  const out = ctx.createBuffer(chans.length, n, buf.sampleRate);
  outs.forEach((o, c) => out.copyToChannel(o.subarray(0, n), c));
  return out;
}

export async function decode(ctx, blob) {
  const ab = await blob.arrayBuffer();
  return await new Promise((res, rej) => { const p = ctx.decodeAudioData(ab, res, rej); if (p?.catch) p.catch(rej); });
}

// cfg: see DEFAULT_CONFIG. clips: one entry per affirmation, each a Blob or an
// array of sentence Blobs (spoken one after another). Returns { blob, secs }.
// A longer session just loops this track, so it holds as much voice as fits in
// MAX_VOICE seconds. At subliminal level three quiet streams overlap, the way
// subliminal tracks are usually layered, so three times as many lines fit.
const MAX_VOICE = 360;
export async function renderTrack(cfg, clipBlobs = [], onStep = () => { }) {
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const probe = new AC(2, SR, SR);
  const items = [];
  for (const entry of clipBlobs) {
    const bufs = [];
    for (const b of [].concat(entry)) { try { bufs.push(stretch(probe, await decode(probe, b), +cfg.voiceSpeed || 1)); } catch (e) { console.warn('decode failed', e); } }
    if (bufs.length) items.push(bufs);
  }
  const itemLen = bufs => bufs.reduce((n, b) => n + b.duration, 0) + (bufs.length - 1) * 0.4;
  const gap = Math.max(0.3, cfg.gap === 0 ? 0.3 : +cfg.gap || 3);
  const streams = cfg.voiceLevel === 'subliminal' && items.length > 5 ? 3 : 1;
  const lanes = [...Array(streams)].map(() => ({ list: [], len: 0 }));
  let used = 0;
  for (const it of items) { // deal lines into the shortest stream until the loop is full
    const lane = lanes.reduce((a, b) => (b.len < a.len ? b : a)), d = itemLen(it) + gap;
    if (lane.len + d > MAX_VOICE) break;
    lane.list.push(it); lane.len += d; used++;
  }
  const voiceLen = Math.max(0, ...lanes.map(l => l.len));
  const track = cfg.music && cfg.music !== 'none' ? trackById(cfg.music) : null;
  // with music on, the loop is at least a few minutes so the music has room to move
  let secs = Math.max(cfg.minSecs || (track ? 150 : 60), Math.ceil(voiceLen / 2) * 2);
  if (track) secs = Math.ceil(secs / cycleSecs(track) - 0.01) * cycleSecs(track); // whole passes of the chords
  secs = Math.ceil(secs / 2) * 2; // even number so half-Hz values still loop cleanly
  let music = null;
  if (track) { onStep('Composing the music…'); music = await renderMusic(track.id, secs, SR); }
  onStep('Mixing your track…');
  const ctx = new AC(2, SR * secs, SR);
  const master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);

  if (music) {
    const buf = ctx.createBuffer(2, music.L.length, SR); buf.copyToChannel(music.L, 0); buf.copyToChannel(music.R, 1);
    const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = buf; g.gain.value = (cfg.musicVol ?? 0.6) * 1.1; src.connect(g); g.connect(master); src.start(0);
  }
  if (cfg.tone) {
    const g = ctx.createGain(); g.gain.value = cfg.toneVol * 0.28; g.connect(master);
    // gentle swell so a pure tone is not fatiguing; whole number of cycles keeps the loop seamless
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = Math.round(secs / 10) / secs; lg.gain.value = cfg.toneVol * 0.08; lfo.connect(lg); lg.connect(g.gain); lfo.start(0);
    for (const [mult, amp] of [[1, 1], [0.5, 0.35], [2, 0.06]]) {
      const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine'; o.frequency.value = cfg.tone * mult; og.gain.value = amp; o.connect(og); og.connect(g); o.start(0);
    }
  }
  if (cfg.beat) {
    const carrier = 200;
    [[carrier, -1], [carrier + cfg.beat, 1]].forEach(([f, pan]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), m = ctx.createChannelMerger(2);
      o.frequency.value = f; g.gain.value = cfg.beatVol * 0.3; o.connect(g); g.connect(m, 0, pan < 0 ? 0 : 1); m.connect(master); o.start(0);
    });
  }
  if (cfg.bed && cfg.bed !== 'none') {
    const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = noiseBuffer(ctx, cfg.bed, secs); g.gain.value = cfg.bedVol * 0.9; src.connect(g); g.connect(master); src.start(0);
  }
  if (used) {
    const level = VOICE_LEVELS.find(v => v[0] === cfg.voiceLevel)?.[2] ?? 0.3;
    lanes.forEach((lane, li) => {
      if (!lane.list.length) return;
      // a short list repeats so the voice carries on through a long music loop
      let list = lane.list, len = lane.len;
      while (len * 2 <= secs && list.length < 400) { list = [...list, ...lane.list]; len += lane.len; }
      const g = ctx.createGain(), p = ctx.createStereoPanner(); g.gain.value = level * (streams > 1 ? 0.8 : 1); p.pan.value = streams > 1 ? [0, -0.45, 0.45][li] : 0; g.connect(p); p.connect(master);
      const spare = Math.max(0, secs - len) / list.length; let t = gap / 2 + li * (gap + 1.7);
      for (const it of list) {
        let at = t; for (const b of it) { if (at + b.duration > secs) break; const s = ctx.createBufferSource(); s.buffer = b; s.connect(g); s.start(at); at += b.duration + 0.4; }
        t += itemLen(it) + gap + spare;
      }
    });
  }
  const rendered = await ctx.startRendering();
  return { blob: wav(rendered), secs, voiceCount: used, skipped: items.length - used, streams };
}

function wav(buf) {
  const ch = buf.numberOfChannels, n = buf.length, bytes = n * ch * 2;
  const dv = new DataView(new ArrayBuffer(44 + bytes));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + bytes, true); str(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, ch, true);
  dv.setUint32(24, buf.sampleRate, true); dv.setUint32(28, buf.sampleRate * ch * 2, true); dv.setUint16(32, ch * 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, bytes, true);
  const data = [...Array(ch)].map((_, c) => buf.getChannelData(c));
  let peak = 0; for (const d of data) for (let i = 0; i < n; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
  const norm = peak > 0.98 ? 0.98 / peak : 1;
  let o = 44;
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) { dv.setInt16(o, Math.max(-1, Math.min(1, data[c][i] * norm)) * 32767, true); o += 2; }
  return new Blob([dv], { type: 'audio/wav' });
}

// ---- Microphone recording ----
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mime = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(m => window.MediaRecorder?.isTypeSupported?.(m)) || '';
  const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  const chunks = []; const t0 = Date.now();
  rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  rec.start();
  return {
    stop: () => new Promise(res => {
      rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); res({ blob: new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' }), secs: (Date.now() - t0) / 1000 }); };
      rec.stop();
    }),
    cancel: () => { try { rec.stop(); } catch { } stream.getTracks().forEach(t => t.stop()); },
  };
}
