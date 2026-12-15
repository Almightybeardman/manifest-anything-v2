// Sleep mode audio. A whole night as one WAV would be gigabytes, so the night is
// built from a handful of short "chapters" (fade in, a loop per whisper stage,
// fade out, silence, wake-up). Each plays through one normal <audio> element,
// which keeps going with the screen locked on iPhone. The steady chapters loop
// natively (audio.loop), so if iOS pauses the page's JavaScript the sound simply
// keeps looping, and the player catches up by the clock when it runs again.
import { noiseBuffer, decode } from './audio-engine.js';

const SR = 22050;
export const SLEEP_LEVELS = [['soft', 'Soft', 0.3], ['whisper', 'Whisper', 0.12], ['subliminal', 'Subliminal', 0.03]];
// With whisper mode on, the voice steps down through these as the night goes on.
// [share of the night, voice level multiplier, how muffled (0 clear to 1 soft)]
const STAGES = [[0.15, 1, 0], [0.2, 0.55, 0.4], [0.25, 0.3, 0.75], [0.4, 0.16, 1]];
const MAX_VOICE = 240; // seconds of voice in one loop
export const WAKE_MINUTES = 15;

const AC = () => window.OfflineAudioContext || window.webkitOfflineAudioContext;
const yieldUi = () => new Promise(r => setTimeout(r, 0));

// items: [[Blob, Blob], [Blob]] = one array of sentence clips per affirmation
async function decodeItems(items) {
  const probe = new (AC())(1, SR, SR), out = [];
  for (const parts of items) {
    const bufs = [];
    for (const b of parts) { try { bufs.push(await decode(probe, b)); } catch (e) { console.warn('decode failed', e); } }
    if (bufs.length) out.push(bufs);
  }
  return out;
}
const itemSecs = bufs => bufs.reduce((n, b) => n + b.duration, 0) + (bufs.length - 1) * 0.4;

// Renders one loop: channel 0 tone + background, 1 voice, 2 voice with the edge taken off
async function renderStems({ tone, toneVol, bed, bedVol }, items, gap) {
  let used = [], voiceLen = 0;
  for (const it of items) { const d = itemSecs(it) + gap; if (voiceLen + d > MAX_VOICE) break; used.push(it); voiceLen += d; }
  const secs = Math.max(60, Math.ceil(voiceLen / 2) * 2); // even, so the half-octave tone loops cleanly
  const ctx = new (AC())(3, SR * secs, SR);
  const merge = ctx.createChannelMerger(3); merge.connect(ctx.destination);
  const mono = () => { const g = ctx.createGain(); g.channelCount = 1; g.channelCountMode = 'explicit'; return g; };
  const music = mono(); music.connect(merge, 0, 0);
  if (tone) {
    const g = ctx.createGain(); g.gain.value = toneVol * 0.28; g.connect(music);
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = Math.round(secs / 10) / secs; lg.gain.value = toneVol * 0.08; lfo.connect(lg); lg.connect(g.gain); lfo.start(0);
    for (const [mult, amp] of [[1, 1], [0.5, 0.35], [2, 0.06]]) { const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.value = tone * mult; og.gain.value = amp; o.connect(og); og.connect(g); o.start(0); }
  }
  if (bed && bed !== 'none') { const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = noiseBuffer(ctx, bed, secs, SR); g.gain.value = bedVol * 0.9; src.connect(g); g.connect(music); src.start(0); }
  if (used.length) {
    const dry = mono(), wet = mono(), lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1900; lp.Q.value = 0.5;
    dry.connect(merge, 0, 1); dry.connect(lp); lp.connect(wet); wet.connect(merge, 0, 2);
    const spare = (secs - voiceLen) / used.length; let t = gap / 2;
    for (const it of used) { let at = t; for (const b of it) { const s = ctx.createBufferSource(); s.buffer = b; s.connect(dry); s.start(at); at += b.duration + 0.4; } t += itemSecs(it) + gap + spare; }
  }
  const r = await ctx.startRendering();
  const peak = a => { let p = 0; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > p) p = v; } return p; };
  const m = r.getChannelData(0), v = r.getChannelData(1), w = r.getChannelData(2);
  return { secs, n: m.length, m, v, w, pm: peak(m), pv: Math.max(peak(v), peak(w)), voiceCount: used.length, skipped: items.length - used.length };
}

// Mixes a chapter from one loop's stems. music / voice / muffle are [from, to] ramps.
function chapter(st, secs, { music = [1, 1], voice = [0, 0], muffle = [0, 0] }, norm) {
  const n = Math.round(secs * SR), dv = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, SR, true); dv.setUint32(28, SR * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, 'data'); dv.setUint32(40, n * 2, true);
  const ramp = music[0] !== music[1]; // fades use a squared curve, which sounds even to the ear
  for (let i = 0, j = 0; i < n; i++, j++) {
    if (j === st.n) j = 0;
    const x = i / n;
    let mg = music[0] + (music[1] - music[0]) * x; if (ramp) mg *= mg;
    const vg = voice[0] + (voice[1] - voice[0]) * x, mf = muffle[0] + (muffle[1] - muffle[0]) * x;
    const s = (st.m[j] * mg + (st.v[j] * (1 - mf) + st.w[j] * mf * 1.25) * vg * (ramp ? Math.sqrt(mg / Math.max(music[0], music[1], 1e-6)) : 1)) * norm;
    dv.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true);
  }
  return { secs, blob: new Blob([dv], { type: 'audio/wav' }) };
}

// Works out what plays when. Times are milliseconds. Returns [{ key, at, loop }] plus the moment it all ends.
export function planNight({ start, end, wakeAt, loopSecs, whisper, hasWake, wakeSecs = 60 }) {
  const L = loopSecs * 1000, tl = [];
  const loops = Math.max(3, Math.floor((end - start) / L)); // whole loops, so every change lands in a pause between affirmations
  const inN = Math.max(1, Math.min(Math.round(120000 / L), Math.floor(loops / 4)));
  const outN = Math.max(1, Math.min(Math.round(300000 / L), Math.floor(loops / 3)));
  const mainN = loops - inN - outN;
  tl.push({ key: 'in', at: start, loop: false });
  let at = start + inN * L;
  const stages = whisper ? STAGES : [[1, 1, 0]];
  let left = mainN;
  stages.forEach(([share], i) => {
    const n = i === stages.length - 1 ? left : Math.min(left, Math.round(mainN * share));
    if (n > 0) { tl.push({ key: 's' + i, at, loop: true }); at += n * L; left -= n; }
  });
  tl.push({ key: 'out', at, loop: false }); at += outN * L;
  const lastStage = tl[tl.length - 2].key;
  let stopAt = at;
  if (hasWake && wakeAt) {
    const w = Math.max(wakeAt, at);
    if (w > at + 1000) tl.push({ key: 'quiet', at, loop: true });
    tl.push({ key: 'rise', at: w, loop: false }, { key: 'wake', at: w + wakeSecs * 1000, loop: true });
    stopAt = w + WAKE_MINUTES * 60000;
  }
  return { timeline: tl, stopAt, inSecs: inN * loopSecs, outSecs: outN * loopSecs, lastStage, fadeOutAt: tl.find(e => e.key === 'out').at };
}

// cfg: { tone, toneVol, bed, bedVol, level, whisper, gap }. items / wakeItems: arrays of sentence-clip arrays.
// Returns { chapters: { key: { blob, secs } }, plan, voiceCount, skipped }.
export async function buildNight(cfg, items, wakeItems, { start, end, wakeAt }, onStep = () => { }) {
  onStep('Mixing the loop…');
  const st = await renderStems(cfg, await decodeItems(items), Math.max(1, +cfg.gap || 6));
  const base = st.voiceCount ? (SLEEP_LEVELS.find(l => l[0] === cfg.level)?.[2] ?? 0.3) : 0;
  const stages = cfg.whisper && base ? STAGES : [[1, 1, 0]];
  let wst = null;
  if (wakeAt) { onStep('Mixing the wake-up…'); wst = await renderStems({ ...cfg, toneVol: Math.max(cfg.toneVol, 0.3), bedVol: cfg.bedVol * 0.5 }, await decodeItems(wakeItems), 4); }
  const plan = planNight({ start, end, wakeAt, loopSecs: st.secs, whisper: stages.length > 1, hasWake: !!wst, wakeSecs: wst?.secs });
  const norm = Math.min(1, 0.95 / (st.pm + st.pv * base * 1.25 || 1));
  const ch = {}, last = stages[+plan.lastStage.slice(1)];
  const steps = [['in', () => chapter(st, plan.inSecs, { music: [0, 1], voice: [base, base] }, norm)],
    ...stages.map(([, lvl, mf], i) => ['s' + i, () => chapter(st, st.secs, { voice: [base * lvl, base * lvl], muffle: [mf, mf] }, norm)]),
    ['out', () => chapter(st, plan.outSecs, { music: [1, 0], voice: [base * last[1], base * last[1]], muffle: [last[2], last[2]] }, norm)]];
  if (wst) {
    const wv = wst.voiceCount ? 0.7 : 0, wn = Math.min(1, 0.95 / (wst.pm + wst.pv * wv || 1));
    steps.push(['quiet', () => chapter({ n: 1, m: [0], v: [0], w: [0] }, 30, {}, 1)],
      ['rise', () => chapter(wst, wst.secs, { music: [0, 1], voice: [wv, wv] }, wn)],
      ['wake', () => chapter(wst, wst.secs, { voice: [wv, wv] }, wn)]);
  }
  for (const [i, [key, make]] of steps.entries()) {
    if (!plan.timeline.some(e => e.key === key)) continue;
    onStep(`Building the night… ${i + 1} of ${steps.length}`); await yieldUi();
    ch[key] = make();
  }
  return { chapters: ch, plan, loopSecs: st.secs, voiceCount: st.voiceCount, skipped: st.skipped, wakeVoices: wst?.voiceCount || 0 };
}
