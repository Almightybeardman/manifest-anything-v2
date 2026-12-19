import { h, modal, toast, confirmBox, pageHeader, tip, fmtTime, shuffle } from '../ui.js';
import { db, uid, logActivity } from '../db.js';
import { SOLFEGGIO, BINAURAL, BEDS, VOICE_LEVELS, DEFAULT_CONFIG, renderTrack, startRecording } from '../audio-engine.js';
import { TRACKS, trackById } from '../music-engine.js';
import { refresh } from '../app.js';
import { blessedAudio, setPlaybackSession } from '../ios-audio.js';
import { aiSupported, aiDownloaded, aiLoaded, loadAi, getClip, hasClip, sentences, MODEL_MB } from '../tts.js';

// ---- Player: one <audio> element at module level, so sound keeps going while you
// use other screens and with the iPhone locked. A track is a seamless loop that
// plays natively on repeat (audio.loop), so even if iOS pauses the page's
// JavaScript the loop keeps playing; the session timer catches up when it runs.
export const SESSIONS = [[10, '10 min'], [20, '20 min'], [30, '30 min'], [60, '1 hr'], [120, '2 hrs'], [180, '3 hrs'], [0, '∞ Until I stop']];
const player = { audio: null, url: null, blob: null, endAt: 0, timer: null, key: '', title: '', listeners: new Set() };
window.manifestAudioPlaying = () => isPlaying();
export const isPlaying = () => !!(player.audio && !player.audio.paused && player.url && player.audio.src === player.url);
export const nowPlaying = () => (isPlaying() ? player.title : '');
export const savedTrack = () => player.blob && { blob: player.blob, url: player.url };
const notify = msg => player.listeners.forEach(fn => fn(msg));
export function onPlayer(fn) { player.listeners.add(fn); return () => player.listeners.delete(fn); }
export function timeLeft() { return player.endAt ? Math.max(0, (player.endAt - Date.now()) / 1000) : null; }

export function stop(msg = 'Stopped') {
  if (!player.audio) return;
  player.audio.pause(); clearInterval(player.timer); player.timer = null; player.endAt = 0;
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
  notify(msg);
}
window.addEventListener('manifest-sleep-start', () => stop()); // sleep mode takes over the speakers
const checkEnd = () => { if (player.endAt && Date.now() >= player.endAt && isPlaying()) stop('Session complete'); };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkEnd(); });

// Call first thing inside a tap: iOS only lets an element that started in a tap play later
export function unlock() {
  setPlaybackSession(); // keeps playing with the ring switch on silent
  if (isPlaying()) { player.audio.loop = true; return; }
  try { player.audio?.pause(); player.audio?.removeAttribute('src'); } catch { }
  player.audio = blessedAudio(true); // a fresh element each time: iOS can leave an old one stuck and silent
}
export function setSession(mins) {
  db.kv.set('audioSession', mins);
  if (isPlaying()) { player.endAt = mins ? Date.now() + mins * 60000 : 0; notify(); }
}
// Builds (or reuses) a track and plays it on repeat for the session length.
export async function playTrack(cfg, items, { key, title, say = () => { } }) {
  unlock();
  let out = null;
  if (key !== player.key || !player.url) {
    say('Building your track…');
    out = await renderTrack(cfg, items, say);
    if (player.url) URL.revokeObjectURL(player.url);
    player.blob = out.blob; player.url = URL.createObjectURL(out.blob); player.key = key;
  }
  player.title = title;
  player.audio.loop = true; player.audio.src = player.url; player.audio.currentTime = 0;
  try { await player.audio.play(); }
  catch (e) { notify(); throw new Error(e?.name === 'NotAllowedError' ? 'your phone blocked the sound. Tap Play once more and it will start (the track is ready now).' : (e?.message || String(e))); }
  const mins = await db.kv.get('audioSession', 60);
  player.endAt = mins ? Date.now() + mins * 60000 : 0;
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: 'Manifest Anything', artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
    navigator.mediaSession.setActionHandler('pause', () => stop('Paused'));
    navigator.mediaSession.setActionHandler('play', () => { player.audio.play(); navigator.mediaSession.playbackState = 'playing'; notify(); });
    navigator.mediaSession.playbackState = 'playing';
  }
  clearInterval(player.timer); player.timer = setInterval(() => { checkEnd(); notify(); }, 1000);
  notify(); logActivity('audio').catch(() => { });
  return out;
}
export function statusText() {
  if (!isPlaying()) return '';
  const left = timeLeft();
  return left === null ? `Playing ${player.title} · until you stop` : `Playing ${player.title} · ${left >= 3600 ? `${Math.floor(left / 3600)} h ${Math.round(left % 3600 / 60)} min` : fmtTime(left)} left`;
}
export function sessionChips() {
  const wrap = h('div.chips', { style: { justifyContent: 'center', margin: '6px 0 0', flexWrap: 'wrap' } });
  db.kv.get('audioSession', 60).then(cur => wrap.replaceChildren(...SESSIONS.map(([m, l]) => h('button.chip' + (cur === m ? '.on' : ''), { type: 'button', onclick: e => { setSession(m); wrap.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); e.target.classList.add('on'); } }, l))));
  return wrap;
}

// Spoken AI-voice clips for a list of affirmations: [[sentence Blob, …] per line].
// Lines spoken before are reused instantly (and sync between devices).
export async function speakItems(texts, say, limit = 60) {
  const lines = texts.slice(0, limit), items = [];
  let missing = 0; for (const t of lines) for (const s of sentences(t)) if (!(await hasClip(s))) missing++;
  let canMake = false;
  if (missing && aiSupported()) {
    try {
      if (!aiLoaded()) await loadAi(p => say(p.stage === 'starting' ? 'Starting the voice engine…' : `Downloading the AI voice… ${Math.round(p.loaded / 1048576)} of ${MODEL_MB} MB (one time)`));
      canMake = true;
    } catch (e) { console.warn(e); toast('The AI voice could not start here, so only lines already spoken are used'); }
  }
  let n = 0;
  for (const t of lines) {
    n++; if (missing) say(`Preparing the voice… ${n} of ${lines.length}${n === 1 && missing > 20 ? ' (first time only)' : ''}`);
    const parts = [];
    for (const s of sentences(t)) { try { const b = await getClip(s, { generate: canMake }); if (b) parts.push(b); } catch (e) { console.warn(e); } }
    if (parts.length) items.push(parts);
  }
  return items;
}
// Affirmation groups: one per Love focus person, then favourites, then all
export async function affirmationGroups() {
  const affs = await db.all('affirmation'), people = await db.all('person');
  return [...people.map(p => ({ id: 'p-' + p.id, person: p.id, label: `💞 ${p.name}`, list: affs.filter(a => a.person === p.id).map(a => a.text) })),
    { id: 'fav', label: '★ Favourites', list: affs.filter(a => a.fav).map(a => a.text) },
    { id: 'all', label: 'All affirmations', list: affs.map(a => a.text) }].filter(g => g.list.length);
}

function recordModal(suggest = '') {
  let rec = null, tick;
  modal(c => {
    const label = h('input', { type: 'text', placeholder: 'Label, e.g. "I am safe"', value: suggest });
    const status = h('div.small', 'Say one affirmation, or several with a pause between them. Speak slowly, like you mean it.');
    const btn = h('button.btn.big.violet', {
      onclick: async () => {
        if (!rec) {
          try { rec = await startRecording(); } catch { return toast('Microphone permission is needed to record'); }
          const t0 = Date.now(); btn.textContent = '■ Stop and save';
          tick = setInterval(() => status.replaceChildren(h('span.rec-dot'), ' Recording ' + fmtTime((Date.now() - t0) / 1000)), 250);
        } else {
          clearInterval(tick); const { blob, secs } = await rec.stop(); rec = null;
          if (secs < 0.6) return toast('Too short, try again');
          const key = 'rec-' + uid(); await db.blob.put(key, blob);
          await db.put({ kind: 'recording', blobKey: key, mime: blob.type, label: label.value.trim() || 'Affirmation ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }), secs, on: true });
          c(); toast('Recording saved'); refresh();
        }
      },
    }, '● Start recording');
    return h('div.stack', h('h2', 'Record your voice'), label, status, h('div', { style: { textAlign: 'center', padding: '10px 0' } }, btn));
  }, { onClose: () => { clearInterval(tick); rec?.cancel(); } });
}

// Generates AI voice clips for chosen affirmations and adds them as voice layers
async function aiClipsModal(tone) {
  const affs = await db.all('affirmation');
  const have = new Set((await db.all('recording')).filter(r => r.ai).map(r => r.label));
  const people = await db.all('person');
  const groups = [...people.map(p => ['p-' + p.id, `💞 ${p.name}`, affs.filter(a => a.person === p.id)]), ['fav', '★ Favourites', affs.filter(a => a.fav)], ...(tone ? [['set', `${tone} Hz set`, affs.filter(a => a.set === tone)]] : []), ['all', 'All affirmations', affs]].filter(g => g[2].length);
  if (!groups.length) return toast('Add some affirmations first');
  const ready = await aiDownloaded();
  modal(c => {
    let pickId = groups[0][0], busy = false, cancelled = false;
    const status = h('p.small', ready ? 'Each line takes a few seconds the first time.' : `The AI voice (${MODEL_MB} MB) will download first. This happens once.`);
    const bar = h('i', { style: { width: '0%' } });
    const chips = h('div.chips', groups.map(([id, label, list]) => h('button.chip' + (id === pickId ? '.on' : ''), { type: 'button', onclick: e => { pickId = id; chips.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); e.target.classList.add('on'); } }, `${label} (${list.length})`)));
    const go = h('button.btn.primary', { onclick: async () => {
      if (busy) return; busy = true; go.disabled = true;
      const list = groups.find(g => g[0] === pickId)[2].filter(a => !have.has(a.text));
      try {
        if (!aiLoaded()) await loadAi(p => { bar.style.width = Math.round(p.loaded / p.total * 100) + '%'; status.textContent = p.stage === 'starting' ? 'Starting the voice engine…' : `Downloading voice… ${Math.round(p.loaded / 1048576)} of ${MODEL_MB} MB`; });
        let n = 0;
        for (const a of list) {
          if (cancelled) return;
          status.textContent = `Generating ${n + 1} of ${list.length}: “${a.text}”`; bar.style.width = Math.round(n / list.length * 100) + '%';
          const parts = []; for (const s of sentences(a.text)) { const b = await getClip(s); if (b) parts.push(b); }
          if (parts.length) { const key = 'rec-' + uid(); const blob = parts.length === 1 ? parts[0] : await joinWavs(parts); await db.blob.put(key, blob); await db.put({ kind: 'recording', blobKey: key, mime: 'audio/wav', label: a.text, secs: 0, on: true, ai: true }); }
          n++;
        }
        c(); toast(list.length ? `Added ${list.length} AI voice clips` : 'Those are already in your voice list'); refresh();
      } catch (e) { status.textContent = '⚠️ ' + (e.message || e); busy = false; go.disabled = false; }
    } }, '✨ Generate');
    return h('div.stack', h('h2', 'Add AI voice clips'), h('p.small', 'Turns your affirmations into spoken clips with the AI voice chosen in Settings. They join your recordings below and play in the track at whatever level you choose, down to subliminal.'), chips, h('div.progress', bar), status, h('div.row.end', go));
  });
}
// Joins 16-bit mono WAV blobs of the same sample rate, with a short gap between
async function joinWavs(blobs) {
  const bufs = await Promise.all(blobs.map(b => b.arrayBuffer()));
  const rate = new DataView(bufs[0]).getUint32(24, true), gap = new Uint8Array(Math.round(rate * 0.35) * 2);
  const chunks = []; bufs.forEach((b, i) => { if (i) chunks.push(gap); chunks.push(new Uint8Array(b, 44)); });
  const len = chunks.reduce((n, c) => n + c.length, 0), head = new Uint8Array(bufs[0].slice(0, 44)), dv = new DataView(head.buffer);
  dv.setUint32(4, 36 + len, true); dv.setUint32(40, len, true);
  return new Blob([head, ...chunks], { type: 'audio/wav' });
}

async function importAudio(files) {
  for (const f of files) { const key = 'rec-' + uid(); await db.blob.put(key, f); await db.put({ kind: 'recording', blobKey: key, mime: f.type, label: f.name.replace(/\.[^.]+$/, ''), secs: 0, on: true }); }
  toast('Imported'); refresh();
}

export async function render(root, params = []) {
  const cfg = { ...DEFAULT_CONFIG, ...(await db.kv.get('audioConfig', {})) };
  const recs = (await db.all('recording')).reverse();
  const mixes = await db.all('mix');
  const save = () => db.kv.set('audioConfig', cfg);
  const set = (k, v) => { cfg[k] = v; save(); };

  const slider = (key, label) => h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', label),
    h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: cfg[key], oninput: e => set(key, +e.target.value) }));
  const picks = (items, key, render, cls = 'freq') => {
    const wrap = h('div.freqs');
    const draw = () => wrap.replaceChildren(...items.map(it => { const v = it.value; return h('button.' + cls + (cfg[key] === v ? '.on' : ''), { type: 'button', onclick: () => { set(key, v); draw(); onPick?.(); } }, render(it)); }));
    let onPick; draw();
    return Object.assign(wrap, { onPick: fn => { onPick = fn; } });
  };

  // Voice speed: shared by the one-tap subliminal and your own voice layer
  const speedSliders = [];
  const fmtSpeed = v => `${(+v).toFixed(2).replace(/0$/, '')}×`;
  const speedSlider = () => {
    const out = h('b', fmtSpeed(cfg.voiceSpeed || 1));
    const input = h('input', { type: 'range', min: 0.6, max: 1.8, step: 0.05, value: cfg.voiceSpeed || 1, 'aria-label': 'Voice speed',
      oninput: e => { set('voiceSpeed', +e.target.value); speedSliders.forEach(s => { s.out.textContent = fmtSpeed(cfg.voiceSpeed); if (s.input !== e.target) s.input.value = cfg.voiceSpeed; }); } });
    speedSliders.push({ out, input });
    return h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', 'Voice speed: ', out), input);
  };

  // --- Tone layer ---
  const toneInfo = h('div');
  const drawToneInfo = () => {
    const s = SOLFEGGIO.find(x => x.hz === cfg.tone);
    toneInfo.replaceChildren(...(s ? [h('p.small', h('b', `${s.hz} Hz · ${s.name}. `), s.trad),
      h('p.small.serif', s.aff.map(a => `“${a}”`).join('  ')),
      h('div.row', h('button.btn.sm', {
        onclick: async () => {
          const have = new Set((await db.all('affirmation')).map(a => a.text));
          let n = 0; for (const [i, text] of s.aff.entries()) if (!have.has(text)) { await db.put({ id: `set-${s.hz}-${i}`, kind: 'affirmation', area: s.area, text, fav: true, set: s.hz }); n++; }
          toast(n ? `Added ${n} affirmations to your favourites` : 'Already in your affirmations');
        },
      }, '＋ Add these affirmations'), h('button.btn.sm', { onclick: () => recordModal(s.aff.join(' … ')) }, '🎙 Record them'))] : [h('p.small', 'No tone. Pick a frequency to add one.')]));
  };
  const tones = picks([{ value: 0, hz: 'Off', name: 'No tone' }, ...SOLFEGGIO.map(s => ({ ...s, value: s.hz }))], 'tone', it => [h('b', it.value ? it.hz + ' Hz' : 'Off'), h('span', it.name)]);
  tones.onPick(drawToneInfo); drawToneInfo();
  const custom = h('input', { type: 'number', min: 40, max: 1200, step: 1, placeholder: 'Custom Hz', style: { maxWidth: '140px' }, value: SOLFEGGIO.some(s => s.hz === cfg.tone) || !cfg.tone ? '' : cfg.tone,
    onchange: e => { const v = Math.round(+e.target.value); if (v >= 40 && v <= 1200) { set('tone', v); tones.querySelectorAll('.on').forEach(x => x.classList.remove('on')); drawToneInfo(); } } });

  const beats = picks([{ value: 0, name: 'Off', use: 'No beat' }, ...BINAURAL.map(b => ({ ...b, value: b.hz }))], 'beat', it => [h('b', it.value ? `${it.name} ${it.hz} Hz` : 'Off'), h('span', it.use)]);
  const beds = picks(BEDS.map(([value, name]) => ({ value, name })), 'bed', it => [h('b', { style: { fontSize: '.85rem' } }, it.name)]);
  const levels = picks(VOICE_LEVELS.map(([value, name]) => ({ value, name })), 'voiceLevel', it => [h('b', { style: { fontSize: '.85rem' } }, it.name)]);

  const musics = picks([{ value: 'none', icon: '∅', name: 'No music' }, ...TRACKS.map(t => ({ ...t, value: t.id }))], 'music', it => [h('b', it.icon + ' ' + it.name)]);
  const musicInfo = h('p.small');
  const drawMusicInfo = () => { const t = trackById(cfg.music); musicInfo.replaceChildren(t ? t.mood : 'No music. Pick a track to play behind your voice and tone.', ' ', h('a', { href: '#/music' }, 'Listen to the tracks ›')); };
  musics.onPick(drawMusicInfo); drawMusicInfo();

  // --- Player ---
  const status = h('div.small');
  const playBtn = h('button.btn.big.primary');
  const dl = h('button.btn', { onclick: () => { const t = savedTrack(); if (!t) return; const a = h('a', { href: t.url, download: 'manifest-track.wav' }); document.body.append(a); a.click(); a.remove(); } }, '⬇ Save track');
  let busy = false;
  const paint = msg => {
    playBtn.textContent = isPlaying() ? '■ Stop' : busy ? 'Building…' : '▶ Build & play'; playBtn.disabled = busy;
    dl.disabled = !savedTrack();
    if (msg) status.textContent = msg; else if (isPlaying()) status.textContent = statusText(); else if (!busy) status.textContent ||= 'Ready';
    quickBtns.forEach(b => { b.disabled = busy; });
  };
  const quickBtns = [];
  const off = onPlayer(paint);

  playBtn.onclick = async () => {
    if (isPlaying()) return stop();
    unlock();
    const active = recs.filter(r => r.on !== false);
    if (!cfg.tone && !cfg.beat && cfg.bed === 'none' && cfg.music === 'none' && !active.length) return toast('Turn on at least one layer');
    if (cfg.voiceLevel === 'subliminal' && active.length && !cfg.tone && cfg.bed === 'none' && cfg.music === 'none') toast('Tip: add music, a tone or a background sound to mask a subliminal voice');
    busy = true; paint();
    try {
      const blobs = []; for (const r of active) { const b = await db.blob.get(r.blobKey); if (b) blobs.push(b); }
      const t = trackById(cfg.music);
      const out = await playTrack(cfg, blobs, { key: JSON.stringify([cfg, active.map(r => r.blobKey)]), title: t ? t.name + (cfg.tone ? ` · ${cfg.tone} Hz` : '') : cfg.tone ? `${cfg.tone} Hz manifestation track` : 'Manifestation track', say: m => { status.textContent = m; } });
      if (out?.skipped) toast(`${out.voiceCount} recordings fit in one loop. The loop repeats for the whole session.`, 3500);
    } catch (e) { console.error(e); status.textContent = 'Could not build the track: ' + (e?.message || e); }
    busy = false; paint();
  };

  // --- One-tap subliminal from a set of affirmations (e.g. a Love focus person) ---
  const groups = await affirmationGroups();
  let quickLevel = await db.kv.get('quickLevel', 'subliminal');
  const want = params[0] === 'sub' && params[1] ? 'p-' + params[1] : '';
  const quick = async g => {
    if (isPlaying()) stop();
    unlock(); // must happen inside the tap, before any waiting
    busy = true; paint();
    try {
      const limit = quickLevel === 'subliminal' ? 160 : 60;
      const items = await speakItems(shuffle(g.list), m => { status.textContent = m; }, limit);
      if (!items.length) { status.textContent = aiSupported() ? 'No spoken lines are ready yet. Try again once the AI voice has downloaded.' : 'This browser cannot run the AI voice. Generate the lines on your computer and sync.'; busy = false; return paint(); }
      const qGap = await db.kv.get('quickGap', null);
      const mix = { ...cfg, voiceLevel: quickLevel, gap: qGap ?? (quickLevel === 'subliminal' ? 1.5 : 3) };
      if (mix.music === 'none' && mix.bed === 'none' && !mix.tone) Object.assign(mix, { music: 'deep-receiving', musicVol: 0.6 });
      const name = VOICE_LEVELS.find(v => v[0] === quickLevel)?.[1] || '';
      const out = await playTrack(mix, items, { key: JSON.stringify(['quick', g.id, quickLevel, mix, items.length]), title: `${g.label.replace(/^\S+\s/, '')} · ${name}`, say: m => { status.textContent = m; } });
      if (out && out.voiceCount < items.length) toast(`${out.voiceCount} of ${items.length} affirmations fit in one loop`, 3500);
    } catch (e) { console.error(e); status.textContent = 'Could not build the subliminal: ' + (e?.message || e); }
    busy = false; paint();
  };
  let quickGap = await db.kv.get('quickGap', null);
  const gapOut = h('b'), gapInput = h('input', { type: 'range', min: 0, max: 15, step: 0.5, 'aria-label': 'Pause between lines',
    oninput: e => { quickGap = +e.target.value; db.kv.set('quickGap', quickGap); drawGap(); } });
  const drawGap = () => { const v = quickGap ?? (quickLevel === 'subliminal' ? 1.5 : 3); gapInput.value = v; gapOut.textContent = v + ' s'; };
  const gapField = h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', 'Pause between lines: ', gapOut), gapInput);
  drawGap();
  const quickCard = groups.length ? h('div.card' + (want ? '.glow' : ''), { id: 'quick-sub' },
    h('h2', '⚡ One-tap subliminal'),
    h('p.small', 'Speaks every affirmation in a set with the AI voice and tucks it under the music, tone and background sound you pick below. It loops for the session length above.'),
    h('div.row', { style: { flexWrap: 'wrap' } }, groups.filter(g => g.id !== 'all' || groups.length === 1).map(g => { const b = h('button.btn' + ((want ? g.id === want : g === groups[0]) ? '.primary' : ''), { onclick: () => quick(g) }, `${g.label} (${g.list.length})`); quickBtns.push(b); return b; })),
    h('p.small', { style: { marginTop: '10px' } }, 'Voice level'),
    (() => { const w = h('div.chips'); const draw = () => w.replaceChildren(...VOICE_LEVELS.filter(v => v[0] !== 'clear').reverse().map(([v, l]) => h('button.chip' + (quickLevel === v ? '.on' : ''), { type: 'button', onclick: () => { quickLevel = v; db.kv.set('quickLevel', v); draw(); drawGap(); } }, l))); draw(); return w; })(),
    speedSlider(),
    gapField,
    h('p.small', 'Changed something while it plays? Tap the set again to rebuild it with your new settings.'),
    h('p.small', 'The first time, each line takes a few seconds to speak. After that it starts in seconds, and the lines sync to your other devices, so you can prepare them on your computer.'))
    : null;
  if (want) setTimeout(() => document.getElementById('quick-sub')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
  paint(statusText() || 'Ready');

  const filePick = h('input', { type: 'file', accept: 'audio/*', multiple: true, style: { display: 'none' }, onchange: e => importAudio([...e.target.files]) });
  const previews = new Map();

  root.append(filePick,
    pageHeader('Audio studio', 'Layer music, a sound frequency, a brainwave beat, a background sound and your affirmations.', h('a.btn.sm', { href: '#/music' }, '🎶 Music')),
    h('div.card.glow', { style: { textAlign: 'center' } },
      h('div.row', { style: { justifyContent: 'center' } }, playBtn, dl), h('p', status),
      h('p.small', { style: { margin: '8px 0 0' } }, 'How long to play'), sessionChips(),
      h('p.small', 'Changes apply the next time you press play. The track loops for the whole session, while you use the rest of the app and with the screen locked.')),
    quickCard,
    h('div.layer', h('label', '🎶 Music'), musics, musicInfo, slider('musicVol', 'Music volume')),

    h('div.layer', h('label', '🎵 Sound frequency'), tones, h('div.row', custom, h('span.small', '40 to 1200 Hz')), toneInfo, slider('toneVol', 'Tone volume')),
    h('div.layer', h('label', '🧠 Binaural beat'), h('p.small', 'Needs headphones. Each ear gets a slightly different tone and your brain hears the difference as a pulse.'), beats, slider('beatVol', 'Beat volume')),
    h('div.layer', h('label', '🌧 Background bed'), beds, slider('bedVol', 'Bed volume')),
    h('div.layer', h('div.row.between', h('label', '🎙 Your voice'), h('div.row', aiSupported() ? h('button.btn.sm.primary', { onclick: () => aiClipsModal(cfg.tone) }, '✨ AI voice') : null, h('button.btn.sm', { onclick: () => filePick.click() }, 'Import'), h('button.btn.sm.violet', { onclick: () => recordModal() }, '● Record'))),
      recs.length ? recs.map(r => h('div.list-item', { style: { padding: '8px 0' } },
        h('input', { type: 'checkbox', checked: r.on !== false, 'aria-label': 'Include in track', onchange: async e => { r.on = e.target.checked; await db.put(r); } }),
        h('div.body', h('div.title', r.label), r.ai ? h('span.tag', '✨ AI voice') : r.secs ? h('span.small', fmtTime(r.secs)) : null),
        h('button.icon-btn', { title: 'Play', onclick: async () => { let a = previews.get(r.id); if (!a) { const b = await db.blob.get(r.blobKey); if (!b) return toast('Recording not on this device yet. Sync first.'); a = new Audio(URL.createObjectURL(b)); previews.set(r.id, a); } if (a.paused) a.play(); else { a.pause(); a.currentTime = 0; } } }, '▶'),
        h('button.icon-btn', { title: 'Delete', onclick: async () => { if (await confirmBox('Delete this recording?')) { await db.blob.del(r.blobKey); await db.del(r.id); refresh(); } } }, '🗑')))
        : h('p.small', 'Add spoken affirmations to the track: record them in your own voice, or tap AI voice to have them spoken for you.'),
      h('p.small', { style: { marginTop: '8px' } }, 'Voice level in the mix'), levels, speedSlider(),
      h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', 'Pause between recordings (seconds)'), h('input', { type: 'range', min: 0, max: 15, step: 0.5, value: cfg.gap, oninput: e => set('gap', +e.target.value) }))),

    h('div.card', h('div.row.between', h('h2', 'Saved mixes'), h('button.btn.sm', { onclick: () => modal(c => { const name = h('input', { type: 'text', placeholder: 'Name, e.g. "Sleep 528"' }); return h('div.stack', h('h2', 'Save this mix'), name, h('div.row.end', h('button.btn.primary', { onclick: async () => { await db.put({ kind: 'mix', name: name.value.trim() || 'My mix', cfg: { ...cfg } }); c(); refresh(); } }, 'Save'))); }) }, '＋ Save current')),
      mixes.length ? mixes.map(m => h('div.list-item', h('div.body', h('div.title', m.name), h('span.small', [m.cfg.tone ? m.cfg.tone + ' Hz' : null, m.cfg.beat ? m.cfg.beat + ' Hz beat' : null, m.cfg.bed !== 'none' ? m.cfg.bed : null, 'voice ' + m.cfg.voiceLevel].filter(Boolean).join(' · '))),
        h('button.btn.sm', { onclick: async () => { await db.kv.set('audioConfig', m.cfg); toast('Mix loaded'); refresh(); } }, 'Load'),
        h('button.icon-btn', { onclick: async () => { await db.del(m.id); refresh(); } }, '🗑'))) : h('p.small', 'Dial in a combination you like, then save it here.')),

    tip('Relaxing sound lowers arousal, and a calm, focused state makes affirmations and imagery land better. Binaural beats showed a modest effect on anxiety in a meta-analysis of 22 studies. One small study found 528 Hz music lowered stress markers.',
      'Be clear-eyed about the rest. The meanings attached to solfeggio tones are tradition, not medicine: no tone repairs DNA or heals tissue. And in a controlled test of subliminal self-help tapes, people improved only in what they believed the tape was for, even when the labels were secretly swapped. Belief and attention are doing the work, so use these to set a mood and keep your intention in mind, alongside clear affirmations you can actually hear. Keep the volume comfortable, and skip binaural beats if you have epilepsy.'),
  );
  return off;
}
