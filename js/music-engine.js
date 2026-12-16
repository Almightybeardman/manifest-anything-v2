// Original manifestation music, composed on the device. Nothing here is a
// recording or a copy of any song: each track is a few rules (key, chords,
// tempo, instruments) plus a seeded random generator that writes the notes,
// and Web Audio synthesises every sound from plain oscillators and noise.
// The same seed always gives the same music, so a track sounds the same on
// every device. Tracks render as seamless loops of any requested length.

const A4 = 432; // a gentler tuning many manifestation listeners prefer
const mtof = m => A4 * Math.pow(2, (m - 69) / 12);
const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11] };

// parts: the lowest "intensity" (0 calm to 2 full) at which a part plays. Intensity
// rises and falls across the loop so long listening breathes instead of droning.
export const TRACKS = [
  { id: 'open-heart', name: 'Open Heart', icon: '💗', mood: 'Soft piano over warm pads. Loving and slow.', root: 61, scale: 'major', prog: [0, 4, 5, 3], bpm: 64, beats: 8, sev: false,
    arp: { inst: 'epiano', pattern: 'updown', rate: 1 }, mel: { inst: 'epiano' }, bells: 0.08, parts: { pad: 0, sub: 0, arp: 0, bell: 1, mel: 2 }, bright: 0.4, verb: 0.5, seed: 528 },
  { id: 'abundance-flow', name: 'Abundance Flow', icon: '🌟', mood: 'Bright and moving, with a soft heartbeat pulse. For the daytime.', root: 62, scale: 'major', prog: [0, 2, 3, 4], bpm: 76, beats: 8, sev: false,
    arp: { inst: 'pluck', pattern: 'broken', rate: 2 }, mel: { inst: 'lead' }, bells: 0.05, drums: 1, parts: { pad: 0, sub: 0, arp: 0, drums: 1, bell: 1, mel: 1 }, bright: 0.6, verb: 0.4, seed: 777 },
  { id: 'deep-receiving', name: 'Deep Receiving', icon: '🌌', mood: 'Dark, warm and spacious. Made to carry a subliminal voice.', root: 57, scale: 'dorian', prog: [0, 3, 0, 6], bpm: 52, beats: 8, sev: true,
    arp: { inst: 'bell', pattern: 'up', rate: 0.5 }, bells: 0.1, parts: { pad: 0, sub: 0, bell: 0, arp: 1 }, bright: 0.25, verb: 0.65, seed: 396 },
  { id: 'morning-light', name: 'Morning Light', icon: '🌅', mood: 'Airy, hopeful plucks and chimes. A fresh start.', root: 67, scale: 'lydian', prog: [0, 1, 5, 4], bpm: 84, beats: 8, sev: false,
    arp: { inst: 'pluck', pattern: 'up', rate: 2 }, mel: { inst: 'bell' }, bells: 0.12, parts: { pad: 0, sub: 0, arp: 0, bell: 0, mel: 1 }, bright: 0.7, verb: 0.45, seed: 417 },
  { id: 'already-mine', name: 'Already Mine', icon: '🔑', mood: 'A slow, sure melody. Like it has already happened.', root: 64, scale: 'major', prog: [0, 3, 5, 4], bpm: 68, beats: 8, sev: true,
    arp: { inst: 'epiano', pattern: 'broken', rate: 1 }, mel: { inst: 'lead' }, bells: 0.04, parts: { pad: 0, sub: 0, arp: 0, mel: 1, bell: 2 }, bright: 0.45, verb: 0.5, seed: 888 },
  { id: 'golden-hour', name: 'Golden Hour', icon: '🌇', mood: 'Laid-back keys and a soft beat. Easy and grateful.', root: 58, scale: 'major', prog: [1, 4, 0, 5], bpm: 72, beats: 8, sev: true,
    arp: { inst: 'epiano', pattern: 'chords', rate: 1 }, mel: { inst: 'bell' }, bells: 0, drums: 1, parts: { pad: 0, sub: 0, arp: 0, drums: 0, mel: 1 }, bright: 0.5, verb: 0.35, seed: 639 },
  { id: 'night-ocean', name: 'Night Ocean', icon: '🌙', mood: 'Slow drifting drones for sleep. No rhythm at all.', root: 53, scale: 'minor', prog: [0, 5, 3, 0], bpm: 40, beats: 8, sev: true,
    bells: 0.05, parts: { pad: 0, sub: 0, bell: 0 }, bright: 0.2, verb: 0.7, seed: 174 },
  { id: 'higher-self', name: 'Higher Self', icon: '🔮', mood: 'Crystal bowls over a shimmering drone. For meditation.', root: 60, scale: 'lydian', prog: [0, 1], bpm: 48, beats: 16, sev: false,
    bells: 0.18, bowl: true, parts: { pad: 0, sub: 0, bell: 0 }, bright: 0.3, verb: 0.7, seed: 963 },
];
export const trackById = id => TRACKS.find(t => t.id === id);

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// The natural length of one pass through the chords, in seconds
export const cycleSecs = t => t.prog.length * t.beats * 60 / t.bpm;
// A good loop length near `want` seconds: a whole number of passes
export function naturalSecs(t, want = 200) { const c = cycleSecs(t); return Math.max(1, Math.round(want / c)) * c; }

// ---------- instruments ----------
// Notes are synthesised straight into sample arrays: far faster than one Web Audio
// node per note, which matters on a phone. Each instrument writes into a Mix.
const TAU = Math.PI * 2;
class Mix {
  constructor(n, sr) { this.n = n; this.sr = sr; this.L = new Float32Array(n); this.R = new Float32Array(n); this.SL = new Float32Array(n); this.SR = new Float32Array(n); }
  // returns a writer for one note: w(i, v) adds sample v at index i, panned and sent to the reverb
  out(vol, pan, send) {
    const a = (pan + 1) * Math.PI / 4, l = Math.cos(a) * vol, r = Math.sin(a) * vol, sl = l * send, sr = r * send, { L, R, SL, SR, n } = this;
    return (i, v) => { if (i >= 0 && i < n) { L[i] += v * l; R[i] += v * r; SL[i] += v * sl; SR[i] += v * sr; } };
  }
}
const PART = { pad: [1, 0.7], sub: [1, 0.05], arp: [0.9, 0.55], mel: [1, 0.6], bell: [0.8, 0.9], drums: [0.8, 0.12] }; // [volume, reverb send]
const w = (mx, part, pan) => mx.out(PART[part][0], pan, PART[part][1]);

function epiano(mx, part, f, t, vel, dur, pan) { // soft electric piano: a sine phase-modulated by another sine
  const o = w(mx, part, pan), sr = mx.sr, i0 = Math.round(t * sr), tc = Math.min(1.4, 0.9 * Math.sqrt(300 / f)), len = Math.round((dur + 1.2) * sr), k = TAU * f / sr;
  for (let j = 0; j < len; j++) {
    const s = j / sr, idx = 1.1 * vel * Math.exp(-s / 0.35) + 0.05;
    let env = s < 0.008 ? s / 0.008 : Math.exp(-(s - 0.008) / tc); if (s > dur) env *= Math.exp(-(s - dur) / 0.25);
    if (env < 2e-4 && s > 0.1) break;
    o(i0 + j, Math.sin(k * j + idx * Math.sin(k * j)) * env * vel * 0.2);
  }
}
// Adds decaying sine partials using rotation (no Math.sin per sample): [ratio, amp, decay tc]
function partials(o, i0, f, sr, list, len, att, gain) {
  const ps = list.filter(([r]) => r * f < sr / 2.2).map(([r, a, tc]) => { const k = TAU * f * r / sr; return { c: Math.cos(k), s: Math.sin(k), x: 1, y: 0, a, m: Math.exp(-1 / (tc * sr)) }; });
  for (let j = 0; j < len; j++) {
    let v = 0;
    for (const p of ps) { const x = p.x * p.c - p.y * p.s; p.y = p.x * p.s + p.y * p.c; p.x = x; v += p.y * p.a; if (j > att * sr) p.a *= p.m; }
    o(i0 + j, v * (j < att * sr ? j / (att * sr) : 1) * gain);
  }
}
function pluck(mx, part, f, t, vel, dur, pan) { // soft plucked string: triangle harmonics, the high ones fading first
  const len = Math.round(Math.min(1.6, Math.max(dur, 0.3) + 0.9) * mx.sr);
  partials(w(mx, part, pan), Math.round(t * mx.sr), f, mx.sr, [1, 3, 5, 7].map((h, n) => [h, (n % 2 ? -1 : 1) / (h * h), 0.35 / (1 + (h - 1) * 0.5)]), len, 0.004, vel * 0.16);
}
const BELL = [[1, 1], [2.0, 0.45], [3.01, 0.2], [4.17, 0.12], [5.43, 0.07]];
const BOWL = [[1, 1], [1.003, 0.8], [2.71, 0.3], [5.1, 0.08]]; // two near partials beat slowly, like a singing bowl
function bell(mx, part, f, t, vel, dur, pan, bowl = false) {
  const decay = bowl ? 5 : 2.2;
  partials(w(mx, part, pan), Math.round(t * mx.sr), f, mx.sr, (bowl ? BOWL : BELL).map(([r, a], i) => [r, a, decay / (1 + i * 0.8)]), Math.round(decay * 4 * mx.sr), bowl ? 0.6 : 0.005, vel * (bowl ? 0.07 : 0.09));
}
function lead(mx, part, f, t, vel, dur, pan) { // breathy flute-like line with a little vibrato
  const o = w(mx, part, pan), sr = mx.sr, i0 = Math.round(t * sr), len = Math.round((dur + 0.5) * sr);
  let ph = 0;
  for (let j = 0; j < len; j++) {
    const s = j / sr, vib = 1 + 0.005 * Math.min(1, s / 0.6) * Math.sin(TAU * 4.8 * s);
    ph += TAU * f * vib / sr;
    const env = s < 0.08 ? s / 0.08 : s < dur ? 1 : Math.max(0, 1 - (s - dur) / 0.45);
    o(i0 + j, (Math.sin(ph) + 0.1 * Math.sin(2 * ph)) * env * vel * 0.11);
  }
}
const PLAY = { epiano, pluck, bell, lead };

function pad(mx, notes, t, dur, bright, r) { // detuned saws softened by a slowly opening filter
  const sr = mx.sr, i0 = Math.round(t * sr), attack = Math.min(2.5, dur * 0.35), rel = 3, len = Math.round((dur + 0.6 + rel) * sr);
  const L = w(mx, 'pad', -0.6), R = w(mx, 'pad', 0.6), cut = 350 + bright * 1400, peak = cut * (1.1 + r() * 0.3);
  const osc = notes.flatMap(m => [-7, 7].map(c => ({ inc: mtof(m) * Math.pow(2, (c + (r() - 0.5) * 4) / 1200) / sr, ph: r() })));
  const st = [0, 0, 0, 0]; let a = 0; // two 2-pole low-pass filters, one per side
  for (let j = 0; j < len; j++) {
    if (j % 64 === 0) { const s = j / sr, c = s < dur * 0.6 ? cut * 0.7 + (peak - cut * 0.7) * s / (dur * 0.6) : peak + (cut * 0.8 - peak) * Math.min(1, (s - dur * 0.6) / (dur * 0.4 + rel)); a = 1 - Math.exp(-TAU * c / sr); }
    let vl = 0, vr = 0;
    for (let q = 0; q < osc.length; q++) { // PolyBLEP sawtooth: a cheap saw without harsh aliasing
      const x = osc[q]; let p = x.ph + x.inc; if (p >= 1) p -= 1; x.ph = p;
      let v = 2 * p - 1, d = x.inc;
      if (p < d) { const u = p / d; v -= u + u - u * u - 1; } else if (p > 1 - d) { const u = (p - 1) / d; v -= u * u + u + u + 1; }
      if (q & 1) vr += v; else vl += v;
    }
    st[0] += a * (vl - st[0]); st[1] += a * (st[0] - st[1]); st[2] += a * (vr - st[2]); st[3] += a * (st[2] - st[3]);
    const s = j / sr, env = (s < attack ? s / attack : s < dur + 0.6 ? 1 : Math.max(0, 1 - (s - dur - 0.6) / rel)) * 0.05;
    L(i0 + j, st[1] * env * 1.2); R(i0 + j, st[3] * env * 1.2);
  }
}
function sub(mx, m, t, dur) {
  const o = w(mx, 'sub', 0), sr = mx.sr, i0 = Math.round(t * sr), k = TAU * mtof(m) / sr, at = Math.min(1, dur * 0.2), len = Math.round((dur + 1.8) * sr);
  for (let j = 0; j < len; j++) { const s = j / sr, env = s < at ? s / at : s < dur + 0.2 ? 1 : Math.max(0, 1 - (s - dur - 0.2) / 1.6); o(i0 + j, Math.sin(k * j) * env * 0.16); }
}
function kick(mx, t, vel) {
  const o = w(mx, 'drums', 0), sr = mx.sr, i0 = Math.round(t * sr), len = Math.round(0.6 * sr); let ph = 0;
  for (let j = 0; j < len; j++) { const s = j / sr; ph += TAU * (42 + 68 * Math.exp(-s / 0.06)) / sr; o(i0 + j, Math.sin(ph) * (s < 0.004 ? s / 0.004 : Math.exp(-(s - 0.004) / 0.11)) * vel * 0.5); }
}
function shaker(mx, t, vel, pan, r) {
  const o = w(mx, 'drums', pan), sr = mx.sr, i0 = Math.round(t * sr), len = Math.round(0.2 * sr); let lp = 0;
  for (let j = 0; j < len; j++) { const s = j / sr, x = r() * 2 - 1; lp += 0.6 * (x - lp); o(i0 + j, (x - lp) * (s < 0.01 ? s / 0.01 : Math.exp(-(s - 0.01) / 0.035)) * vel * 0.05); }
}
function impulse(ctx, secs) { // a smooth, dark room for the reverb
  const n = Math.round(ctx.sampleRate * secs), b = ctx.createBuffer(2, n, ctx.sampleRate), r = rng(7);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { lp += 0.35 * ((r() * 2 - 1) - lp); d[i] = lp * Math.exp(-6.9 * i / n) * (i < 200 ? i / 200 : 1); } }
  return b;
}

// ---------- composition ----------
function degree(t, x) { const s = SCALES[t.scale], o = Math.floor(x / 7), k = ((x % 7) + 7) % 7; return t.root + 12 * o + s[k]; }
const near = (m, center) => { while (m < center - 6) m += 12; while (m >= center + 6) m -= 12; return m; };
function chordNotes(t, d) { return [0, 2, 4, ...(t.sev ? [6] : [])].map(k => degree(t, d + k)); }

// Melody phrase for one pass of the chords: [{ at (beats from cycle start), len, m }]
const RHYTHMS = [[3, 1, 2, 2], [2, 2, 4], [-2, 1, 1, 4], [4, 2, 2], [-4, 2, 2], [2, 1, 1, 2, 2], [6, 2], [-1, 1, 2, 4]];
function phrase(t, r) {
  const notes = [];
  let cur = 74, beat = 0;
  t.prog.forEach((d, ci) => {
    const rh = ci === t.prog.length - 1 ? [4, -4] : RHYTHMS[Math.floor(r() * RHYTHMS.length)];
    const scale = rh.reduce((n, x) => n + Math.abs(x), 0) / t.beats;
    const tones = chordNotes(t, d).map(m => m % 12);
    let first = true;
    for (const x of rh) {
      const len = Math.abs(x) / scale;
      if (x > 0) {
        let m;
        if (first || len >= 2) { // land on a chord tone near the last note
          m = [...Array(25)].map((_, i) => cur - 12 + i).filter(v => tones.includes(((v % 12) + 12) % 12)).sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur) + (r() - 0.5) * 2)[0];
        } else { // step along the scale, drifting back to the middle
          const step = (r() < 0.5 ? 1 : 2) * (cur > 79 ? -1 : cur < 67 ? 1 : r() < 0.5 ? -1 : 1);
          let deg = 0; for (let i = 0; i < 40; i++) { if (degree(t, i - 14) >= cur) { deg = i - 14; break; } }
          m = degree(t, deg + step);
        }
        m = Math.max(64, Math.min(84, m)); cur = m; first = false;
        notes.push({ at: beat, len: len * 0.92, m });
      }
      beat += len;
    }
  });
  return notes;
}

// Renders `secs` seconds of track `id` as a seamless loop. Returns { L, R, sr }.
export async function renderMusic(id, secs, sr = 24000) {
  const t = trackById(id) || TRACKS[0];
  const TAIL = 7, n = Math.round(secs * sr), N = n + TAIL * sr;
  const mx = new Mix(N, sr), r = rng(t.seed);
  const cycles = Math.max(1, Math.round(secs / cycleSecs(t)));
  const chordSec = secs / (cycles * t.prog.length), beat = chordSec / t.beats;
  const phrases = [phrase(t, r), phrase(t, r)];
  const yieldUi = () => new Promise(res => setTimeout(res, 0));
  for (let c = 0; c < cycles; c++) {
    // intensity swells through the loop and settles back, so the loop point is calm
    const lvl = cycles === 1 ? 2 : Math.min(2, Math.floor(2.7 * Math.sin(Math.PI * (c + 0.5) / cycles)));
    const on = part => t.parts[part] !== undefined && lvl >= t.parts[part];
    for (const [ci, d] of t.prog.entries()) {
      const t0 = (c * t.prog.length + ci) * chordSec;
      const voicing = chordNotes(t, d).map(m => near(m, 62)).sort((a, b) => a - b);
      if (on('pad')) pad(mx, voicing, t0, chordSec, t.bright, r);
      if (on('sub')) sub(mx, near(degree(t, d), 41), t0, chordSec);
      if (on('arp') && t.arp) {
        const up = [...voicing, ...voicing.map(m => m + 12)], steps = Math.round(t.beats * t.arp.rate), play = PLAY[t.arp.inst];
        if (t.arp.pattern === 'chords') {
          for (const b of [0, 1.5, 4, 5.5].filter(b => b < t.beats)) for (const m of voicing) play(mx, 'arp', mtof(m + 12), t0 + b * beat + r() * 0.012, b % 4 === 0 ? 0.55 : 0.4, beat * (b % 4 === 0 ? 1.4 : 2.2), (m % 5) / 5 - 0.4);
        } else for (let k = 0; k < steps; k++) {
          const seq = t.arp.pattern === 'up' ? k % up.length : t.arp.pattern === 'updown' ? [0, 1, 2, 3, 4, 3, 2, 1][k % 8] % up.length : [0, 2, 1, 3, 2, 4, 3, 5][k % 8] % up.length;
          const at = t0 + k * (beat / t.arp.rate) + (k % 2 ? beat / t.arp.rate * 0.04 : 0); // a touch of swing
          play(mx, 'arp', mtof(up[seq]), at, (k % Math.max(1, 2 * t.arp.rate) === 0 ? 0.6 : 0.45) + r() * 0.1, beat / t.arp.rate * 1.5, (seq / up.length - 0.5) * 0.7);
        }
      }
      if (on('drums')) for (let b = 0; b < t.beats; b++) {
        if (b % 4 === 0 || (b % 4 === 2 && r() < 0.35)) kick(mx, t0 + b * beat, b % 4 === 0 ? 0.9 : 0.6);
        for (const half of [0, 0.5]) shaker(mx, t0 + (b + half) * beat + (half ? beat * 0.06 : 0), half ? 0.6 : 1, 0.3, r);
      }
      if (on('bell') && t.bells) for (let b = 0; b < t.beats; b++) if (r() < t.bells) {
        const m = voicing[Math.floor(r() * voicing.length)] + (t.bowl ? 0 : 24);
        bell(mx, 'bell', mtof(m), t0 + b * beat, 0.5 + r() * 0.4, beat, (r() - 0.5) * 1.2, t.bowl);
      }
      await yieldUi();
    }
    if (on('mel') && t.mel) {
      const cycleStart = c * t.prog.length * chordSec;
      for (const x of phrases[c % 2]) PLAY[t.mel.inst](mx, 'mel', mtof(x.m), cycleStart + x.at * beat, 0.7, x.len * beat, 0.1);
    }
  }
  // Reverb and gentle compression in one small Web Audio pass over the finished notes
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new AC(2, N, sr);
  const buf = (a, b) => { const x = ctx.createBuffer(2, N, sr); x.copyToChannel(a, 0); x.copyToChannel(b, 1); return x; };
  const master = ctx.createDynamicsCompressor(); master.threshold.value = -16; master.ratio.value = 3; master.attack.value = 0.02; master.release.value = 0.3; master.connect(ctx.destination);
  const dry = ctx.createBufferSource(); dry.buffer = buf(mx.L, mx.R); dry.connect(master); dry.start(0);
  const send = ctx.createBufferSource(); send.buffer = buf(mx.SL, mx.SR);
  const verb = ctx.createConvolver(); verb.normalize = true; verb.buffer = impulse(ctx, 4.5);
  const wet = ctx.createGain(); wet.gain.value = t.verb * 1.1; send.connect(verb); verb.connect(wet); wet.connect(master); send.start(0);
  const out = await ctx.startRendering();
  const L = new Float32Array(n), R = new Float32Array(n), tail = out.length - n;
  [L, R].forEach((dst, ch) => { const src = out.getChannelData(ch); dst.set(src.subarray(0, n)); for (let i = 0; i < tail && i < n; i++) dst[i] += src[n + i]; }); // wrap the reverb tail onto the start: a seamless loop
  return { L, R, sr };
}
