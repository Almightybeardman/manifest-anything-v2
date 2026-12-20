// Higher consciousness tone journeys. Each journey is a binaural beat (a slightly
// different pitch in each ear, so the brain hears a slow pulse) that glides from
// a waking rhythm down to a deep one, holds there, and brings you back up.
// Everything is synthesised here, sample by sample, as stereo WAV "chapters":
//   in   - the glide down, with the spoken guide on top (a few minutes)
//   hold - one minute at the deep rhythm that loops natively for as long as needed
//   out  - the glide back up, with the return guide and a fade
// Short chapters keep memory low on iPhone, and each plays through a normal
// <audio> element, so the journey keeps going with the screen locked.
import { decode } from './audio-engine.js';

export const SR = 22050;
export const WAKE_BEAT = 12; // where every journey starts and returns to (relaxed, awake alpha)

// beat: the rhythm the journey settles at. carrier: the tone itself (left ear; right ear = carrier + beat).
export const JOURNEYS = [
  { id: 'settle', icon: '🌅', name: 'Settle in', band: 'Alpha', beat: 10, carrier: 200, mins: 15, down: 4, up: 2,
    about: 'A gentle first step: relaxed, calm and still fully awake. A good one to start with and for daytime.',
    guide: 'Let your body grow heavy while your mind stays awake and clear.' },
  { id: 'calm', icon: '🌊', name: 'Deep calm', band: 'Theta', beat: 6, carrier: 200, mins: 20, down: 5, up: 3,
    about: 'Slower, dreamier and deeper. Good for imagery, visualising your goals and letting thoughts quiet down.',
    guide: 'Let any thoughts drift past like clouds. There is nowhere to go and nothing to do.' },
  { id: 'aware', icon: '🌀', name: 'Expanded awareness', band: 'Theta', beat: 4, carrier: 180, mins: 30, down: 6, up: 4,
    about: 'Body deeply relaxed, mind awake and open. The classic state for meditation beyond the everyday self.',
    guide: 'Your body is deeply asleep, and your mind is awake. Notice how much bigger you are than your body.' },
  { id: 'higher', icon: '✨', name: 'Higher self', band: 'Theta', beat: 5, carrier: 216, mins: 30, down: 6, up: 4,
    about: 'A journey to meet the wisest version of you. Ask a question as you settle and listen for what comes.',
    guide: 'Become aware of your higher self, the part of you that already knows. Ask your question now, and simply listen.' },
  { id: 'stillness', icon: '🌌', name: 'Deep stillness', band: 'Delta', beat: 2.5, carrier: 160, mins: 40, down: 6, up: 4,
    about: 'The deepest rhythm, the one of dreamless sleep. Best lying down. It is fine if you drift off.',
    guide: 'Sink into the stillness beneath all thought. Simply be.' },
];
export const journeyById = id => JOURNEYS.find(j => j.id === id);
export const NOISE = [['none', 'None', 0], ['soft', 'Soft', 0.05], ['more', 'More', 0.11]];
export const LENGTHS = [15, 20, 30, 45, 60];

// Spoken guide (original words). The journey's own line goes after the intro.
export const INTRO_LINES = ['Find a comfortable position, and close your eyes.', 'Take a slow, deep breath in.', 'And let it all go.',
  'Again, breathe in.', 'And release.', 'With every breath, you relax a little more.', 'Set your intention for this session now.'];
export const RETURN_LINES = ['Begin to come back now.', 'Feel your body again, and the room around you.', 'Bring back everything that is useful to you.',
  'Take a deep breath.', 'When you are ready, open your eyes, wide awake and refreshed.'];

export function planLength(j, mins) {
  const total = Math.max(mins || j.mins, j.down + j.up + 2) * 60;
  return { total, inSecs: j.down * 60, outSecs: j.up * 60, holdSecs: total - (j.down + j.up) * 60 };
}

const ease = x => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x))); // smooth glide

// Pink noise (Paul Kellet's filter) as a running generator, so long chapters need no big buffers.
function pinkGen(seed) {
  let s = seed >>> 0 || 1, b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  return () => {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5; const w = (s >>> 0) / 4294967296 * 2 - 1;
    b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
    b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
    const out = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11; b6 = w * 0.115926; return out;
  };
}
// For the looping chapter: noise whose end flows straight back into its start (the tail is crossfaded into the head).
function pinkLoop(n, seed) {
  const x = Math.round(SR * 1.5), g = pinkGen(seed), out = new Float32Array(n), tail = new Float32Array(x);
  for (let i = 0; i < n; i++) out[i] = g();
  for (let i = 0; i < x; i++) tail[i] = g();
  for (let i = 0; i < x; i++) { const k = i / x; out[i] = tail[i] * (1 - k) + out[i] * k; }
  let i = 0; return () => out[i++ % n];
}

// voices: [{ data: Float32Array at SR, at: seconds }], in time order. Writes straight into a stereo 16-bit WAV.
export function renderChapter({ secs, carrier, beatFrom, beatTo, noise = 0.05, voices = [], fadeIn = 0, fadeOut = 0, loop = false, seed = 1 }) {
  const n = Math.round(secs * SR), dv = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 4, true); str(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
  dv.setUint32(24, SR, true); dv.setUint32(28, SR * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 4, true);
  const nl = noise ? (loop ? pinkLoop(n, seed * 7 + 1) : pinkGen(seed * 7 + 1)) : null, nr = noise ? (loop ? pinkLoop(n, seed * 13 + 5) : pinkGen(seed * 13 + 5)) : null;
  const vs = voices.map(v => ({ d: v.data, o: Math.round(v.at * SR) }));
  let vi = 0;
  const fi = Math.max(Math.round(fadeIn * SR), loop ? 0 : Math.round(SR * 0.03)), fo = Math.max(Math.round(fadeOut * SR), loop ? 0 : Math.round(SR * 0.03));
  const TWO = 2 * Math.PI / SR, c = v => Math.max(-1, Math.min(1, v)) * 32767;
  let pl = 0, pr = 0, ql = 0, qr = 0;
  for (let i = 0, o = 44; i < n; i++, o += 4) {
    const beat = beatFrom + (beatTo - beatFrom) * ease(i / n), fl = carrier, fr = carrier + beat;
    // a soft octave below carries the same beat at half speed
    let L = Math.sin(pl) * 0.16 + Math.sin(ql) * 0.055, R = Math.sin(pr) * 0.16 + Math.sin(qr) * 0.055;
    pl += fl * TWO; pr += fr * TWO; ql += fl * TWO / 2; qr += fr * TWO / 2;
    if (pl > 1e4) { pl %= 2 * Math.PI; pr %= 2 * Math.PI; ql %= 2 * Math.PI; qr %= 2 * Math.PI; }
    if (nl) { L += nl() * noise; R += nr() * noise; }
    while (vi < vs.length && i >= vs[vi].o + vs[vi].d.length) vi++;
    if (vi < vs.length && i >= vs[vi].o) { const v = vs[vi].d[i - vs[vi].o] * 0.75; L += v; R += v; }
    let a = 1; if (i < fi) a = ease(i / fi); if (n - 1 - i < fo) a *= ease((n - 1 - i) / fo);
    dv.setInt16(o, c(L * a), true); dv.setInt16(o + 2, c(R * a), true);
  }
  return new Blob([dv], { type: 'audio/wav' });
}

// Lays the spoken lines out one after another from `start`, with `gap` seconds between them.
function layout(bufs, start, gap) {
  const out = []; let t = start;
  for (const d of bufs) { out.push({ data: d, at: t }); t += d.length / SR + gap; }
  return { voices: out, end: t };
}
async function decodeAll(blobs) {
  const AC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const probe = new AC(1, SR, SR), out = [];
  for (const b of blobs) {
    try {
      const buf = await decode(probe, b), d = buf.getChannelData(0);
      let p = 0; for (let i = 0; i < d.length; i++) p = Math.max(p, Math.abs(d[i]));
      const k = p > 0.01 ? 0.9 / p : 1; out.push(d.map(v => v * k)); // even loudness for every line
    } catch (e) { console.warn('decode failed', e); }
  }
  return out;
}

const yieldUi = () => new Promise(r => setTimeout(r, 0));

// introClips / returnClips: Blobs of spoken lines (may be empty for tones only).
// Returns { chapters: { in, hold, out: { blob, secs, loop } }, timeline: [{ key, at }], total } with times in seconds.
export async function buildJourney(j, { mins, noise = 'soft', introClips = [], returnClips = [] } = {}, onStep = () => { }) {
  const { total, inSecs, outSecs, holdSecs } = planLength(j, mins);
  const nz = NOISE.find(x => x[0] === noise)?.[2] ?? 0.05;
  const [intro, back] = [await decodeAll(introClips), await decodeAll(returnClips)];
  const iv = layout(intro, 8, 3.5), rv = layout(back, 6, 3.5);
  // The guide must fit inside its chapter; if a long one does not, the chapter grows and the hold shrinks.
  const inLen = Math.max(inSecs, Math.ceil(iv.end + 20)), outLen = Math.max(outSecs, Math.ceil(rv.end + 15));
  const hold = Math.max(60, total - inLen - outLen);
  const ch = {};
  onStep('Making the tones… 1 of 3'); await yieldUi();
  ch.in = { blob: renderChapter({ secs: inLen, carrier: j.carrier, beatFrom: WAKE_BEAT, beatTo: j.beat, noise: nz, voices: iv.voices, fadeIn: 6, seed: 1 }), secs: inLen };
  onStep('Making the tones… 2 of 3'); await yieldUi();
  // 60 s holds a whole number of cycles of every tone (beats like 2.5 Hz included), so the loop is seamless
  ch.hold = { blob: renderChapter({ secs: 60, carrier: j.carrier, beatFrom: j.beat, beatTo: j.beat, noise: nz, loop: true, seed: 2 }), secs: 60, loop: true };
  onStep('Making the tones… 3 of 3'); await yieldUi();
  ch.out = { blob: renderChapter({ secs: outLen, carrier: j.carrier, beatFrom: j.beat, beatTo: WAKE_BEAT, noise: nz, voices: rv.voices, fadeOut: 12, seed: 3 }), secs: outLen };
  const timeline = [{ key: 'in', at: 0 }, { key: 'hold', at: inLen }, { key: 'out', at: inLen + hold }];
  return { chapters: ch, timeline, total: inLen + hold + outLen, voiced: intro.length + back.length };
}

// ---- reading the title, album and track number from an MP3's ID3v2 tag ----
export async function readTags(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (String.fromCharCode(head[0], head[1], head[2]) !== 'ID3') return {};
    const ver = head[3], size = (head[6] << 21) | (head[7] << 14) | (head[8] << 7) | head[9];
    const b = new Uint8Array(await file.slice(10, 10 + Math.min(size, 256 * 1024)).arrayBuffer());
    const tags = {}; let i = 0;
    if (ver < 3) return {};
    while (i + 10 <= b.length) {
      const id = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
      if (!/^[A-Z0-9]{4}$/.test(id)) break;
      const len = ver === 4 ? (b[i + 4] << 21) | (b[i + 5] << 14) | (b[i + 6] << 7) | b[i + 7] : (b[i + 4] << 24) | (b[i + 5] << 16) | (b[i + 6] << 8) | b[i + 7];
      if (['TIT2', 'TALB', 'TRCK', 'TPE1'].includes(id) && len > 1) {
        const enc = b[i + 10], raw = b.subarray(i + 11, i + 10 + len);
        const txt = enc === 1 || enc === 2 ? new TextDecoder(enc === 2 ? 'utf-16be' : 'utf-16').decode(raw) : new TextDecoder(enc === 3 ? 'utf-8' : 'latin1').decode(raw);
        tags[id] = txt.replace(/\0/g, '').trim();
      }
      i += 10 + len;
    }
    return { title: tags.TIT2 || '', album: tags.TALB || '', track: parseInt(tags.TRCK) || 0, artist: tags.TPE1 || '' };
  } catch { return {}; }
}
