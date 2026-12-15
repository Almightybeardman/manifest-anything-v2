// Sleep mode: a tone, a background sound and spoken affirmations on repeat for the
// whole sleep, with fades, a voice that sinks to a whisper, a black screen and an
// optional wake-up. Built for iPhone first: see js/sleep-engine.js for how it keeps
// playing with the screen locked.
import { h, toast, pageHeader, tip, shuffle } from '../ui.js';
import { db, logActivity } from '../db.js';
import { SOLFEGGIO } from '../audio-engine.js';
import { buildNight, SLEEP_LEVELS, WAKE_MINUTES } from '../sleep-engine.js';
import { aiSupported, aiDownloaded, aiLoaded, loadAi, getClip, hasClip, sentences, MODEL_MB } from '../tts.js';

const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
const SOUNDS = [['rain', '🌧 Rain'], ['ocean', '🌊 Ocean'], ['brown', '🟤 Brown noise'], ['fan', '🌀 Fan'], ['none', 'None']];
const LENGTHS = [[1, '1 hr'], [3, '3 hrs'], [6, '6 hrs'], [8, '8 hrs'], ['wake', 'Until wake time']];
const PRESETS = { day: { label: '☀️ Day sleep', wake: '17:00', hint: 'For sleeping through the day after a night shift' }, night: { label: '🌙 Night sleep', wake: '07:30', hint: 'For a normal night' } };
const DEFAULT_WAKE = 'Good morning.\nI wake up rested and clear.\nI am grateful for this new day.\nGood things are already on their way to me.\nI feel calm, loved and ready.';
const DEFAULTS = { length: 'wake', wakeTime: '07:30', wakeUp: true, wakeText: DEFAULT_WAKE, tone: 528, toneVol: 0.25, bed: 'rain', bedVol: 0.5, source: 'ai', group: 'fav', level: 'soft', whisper: true, gap: 6, black: true, preset: '', presetWake: {} };

// ---- the session lives at module level so it survives moving around the app ----
const S = { active: false, audio: null, ch: {}, plan: null, idx: -1, minIdx: 0, timer: null, userPaused: false, black: null, lock: null, onChange: null, info: '' };
let clock = () => Date.now();
export const _setClock = fn => { clock = fn; }; // tests only
window.manifestSleepPlaying = () => S.active;

const hm = ms => { const m = Math.max(0, Math.round(ms / 60000)); return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`; };
const clockTime = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function nextTime(hhmm, from) {
  const [hh, mm] = hhmm.split(':').map(Number), d = new Date(from); d.setHours(hh, mm, 0, 0);
  if (d.getTime() < from + 5 * 60000) d.setDate(d.getDate() + 1);
  return d.getTime();
}
// Start, end of the fade-out, and wake-up moment (0 = none) for these settings
export function schedule(cfg, start) {
  const wake = nextTime(cfg.wakeTime || '07:30', start);
  if (cfg.length === 'wake') return { start, end: wake, wakeAt: cfg.wakeUp ? wake : 0 };
  let end = start + cfg.length * 3600000, wakeAt = cfg.wakeUp && wake - end < 12 * 3600000 ? wake : 0;
  if (wakeAt && wakeAt < end) end = wakeAt;
  return { start, end, wakeAt };
}

function play(i, now) {
  const tl = S.plan.timeline, e = tl[i], c = S.ch[e.key], a = S.audio;
  let off = Math.max(0, (now - e.at) / 1000);
  if (e.loop) off %= c.secs;
  else if (off > c.secs - 0.5) { S.minIdx = i + 1; return S.minIdx >= tl.length ? finish() : play(S.minIdx, now); }
  S.idx = i; a.loop = e.loop; a.src = c.url;
  if (off > 1.5) a.addEventListener('loadedmetadata', () => { try { a.currentTime = off; } catch { } }, { once: true }); // catching up after the page was paused
  if (!S.userPaused) a.play().catch(() => { });
  S.onChange?.();
}
// Decides by the clock which chapter should be playing. Safe to call as often as you like.
function sync() {
  if (!S.active) return;
  const now = clock(), tl = S.plan.timeline;
  if (now >= S.plan.stopAt) return finish();
  let i = 0; tl.forEach((e, k) => { if (e.at <= now) i = k; });
  i = Math.max(i, S.minIdx);
  if (i !== S.idx) play(i, now);
}
function onEnded() { if (!S.active) return; S.minIdx = S.idx + 1; if (S.minIdx >= S.plan.timeline.length) finish(); else sync(); }

async function keepAwake(on) {
  try { if (on) { if (!S.lock && navigator.wakeLock) { S.lock = await navigator.wakeLock.request('screen'); S.lock.addEventListener('release', () => { S.lock = null; }); } } else { await S.lock?.release(); S.lock = null; } } catch { S.lock = null; }
}
document.addEventListener('visibilitychange', () => {
  if (!S.active || document.visibilityState !== 'visible') return;
  sync(); if (S.black) keepAwake(true);
  if (S.audio.paused && !S.userPaused) S.audio.play().catch(() => { }); // e.g. after a phone call
});

function blackScreen(on) {
  if (!on) { S.black?.remove(); S.black = null; keepAwake(false); document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#0d0b1e'); return; }
  if (S.black) return;
  let lastTap = 0, lastXY = [0, 0], hideT;
  const hint = h('div.sleep-hint');
  const show = () => {
    const now = clock(), e = S.plan.timeline[S.idx], waking = e && (e.key === 'rise' || e.key === 'wake');
    hint.replaceChildren(h('b', 'Double tap to stop'), h('span', waking ? 'Good morning' : now < S.plan.fadeOutAt ? `${hm(S.plan.fadeOutAt - now)} until it fades out` : 'Fading out'));
    hint.classList.add('show'); clearTimeout(hideT); hideT = setTimeout(() => hint.classList.remove('show'), 2600);
  };
  S.black = h('div.sleep-black', { role: 'button', 'aria-label': 'Sleep mode is playing. Double tap to stop.', onpointerdown: e => {
    e.preventDefault();
    const t = performance.now(), near = Math.hypot(e.clientX - lastXY[0], e.clientY - lastXY[1]) < 90;
    if (t - lastTap < 450 && near) return stopSleep('Stopped');
    lastTap = t; lastXY = [e.clientX, e.clientY]; show();
  } }, hint);
  document.body.append(S.black);
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', '#000000');
  keepAwake(true); show();
}

function finish() { stopSleep('Sleep session complete'); }
export function stopSleep(msg = 'Stopped') {
  if (!S.active) return;
  S.active = false; clearInterval(S.timer);
  S.audio.pause(); S.audio.removeAttribute('src'); S.audio.load();
  for (const c of Object.values(S.ch)) URL.revokeObjectURL(c.url);
  S.ch = {}; S.idx = -1; S.info = msg;
  blackScreen(false);
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
  S.onChange?.();
}

// Gathers the spoken clips: [[sentence Blob, …] per affirmation]
async function aiItems(texts, say, limit = 24) {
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
    say(`Preparing the voice… ${++n} of ${lines.length}`);
    const parts = [];
    for (const s of sentences(t)) { try { const b = await getClip(s, { generate: canMake }); if (b) parts.push(b); } catch (e) { console.warn(e); } }
    if (parts.length) items.push(parts);
  }
  return items;
}

async function start(cfg, groups, say) {
  // Make and unlock the audio element inside the tap: iOS only lets a "blessed" element start sound later
  if (!S.audio) {
    S.audio = new Audio(); S.audio.preload = 'auto'; S.audio.setAttribute('playsinline', '');
    S.audio.addEventListener('ended', onEnded); S.audio.addEventListener('timeupdate', sync);
  }
  S.audio.loop = false; S.audio.src = SILENT; S.audio.play().catch(() => { });
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { } // keeps playing with the ring switch on silent

  let items = [];
  if (cfg.source === 'ai') items = await aiItems(shuffle(groups.find(g => g.id === cfg.group)?.list || groups[0]?.list || []), say);
  else if (cfg.source === 'rec') for (const r of (await db.all('recording')).filter(r => r.on !== false)) { const b = await db.blob.get(r.blobKey); if (b) items.push([b]); }
  let wakeItems = [];
  if (schedule(cfg, clock()).wakeAt && (cfg.source === 'ai' || aiLoaded() || await aiDownloaded())) wakeItems = await aiItems((cfg.wakeText || '').split('\n').map(s => s.trim()).filter(Boolean), say, 12);
  const when = schedule(cfg, clock() + 1500);
  const night = await buildNight(cfg, items, wakeItems, when, say);
  const t0 = clock(), shift = t0 + 300 - when.start; // building took a moment: slide the whole plan so it starts now
  night.plan.timeline.forEach(e => { if (e.key !== 'rise' && e.key !== 'wake') e.at += shift; });
  night.plan.fadeOutAt += shift; if (!when.wakeAt) night.plan.stopAt += shift;
  for (const c of Object.values(night.chapters)) c.url = URL.createObjectURL(c.blob);
  Object.assign(S, { active: true, ch: night.chapters, plan: night.plan, idx: -1, minIdx: 0, userPaused: false, when, voiceCount: night.voiceCount, info: '' });
  if ('mediaSession' in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: 'Sleep mode', artist: 'Manifest Anything', artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
    navigator.mediaSession.setActionHandler('pause', () => { S.userPaused = true; S.audio.pause(); navigator.mediaSession.playbackState = 'paused'; });
    navigator.mediaSession.setActionHandler('play', () => { S.userPaused = false; S.idx = -1; sync(); navigator.mediaSession.playbackState = 'playing'; });
    for (const a of ['seekbackward', 'seekforward', 'previoustrack', 'nexttrack']) { try { navigator.mediaSession.setActionHandler(a, null); } catch { } }
    navigator.mediaSession.playbackState = 'playing';
  }
  clearInterval(S.timer); S.timer = setInterval(sync, 1000);
  sync();
  if (cfg.black) blackScreen(true);
  logActivity('audio').catch(() => { });
  if (cfg.source !== 'none' && !night.voiceCount) toast('No spoken lines were ready, so tonight is sound only', 4000);
  else if (night.skipped) toast(`${night.voiceCount} affirmations fit in the loop tonight`, 3500);
}

export async function render(root) {
  const cfg = { ...DEFAULTS, ...(await db.kv.get('sleepConfig', {})) };
  const save = () => db.kv.set('sleepConfig', cfg);
  const affs = await db.all('affirmation'), people = await db.all('person'), recs = (await db.all('recording')).filter(r => r.on !== false);
  const groups = [...people.map(p => ({ id: 'p-' + p.id, label: `💞 ${p.name}`, list: affs.filter(a => a.person === p.id).map(a => a.text) })),
    { id: 'fav', label: '★ Favourites', list: affs.filter(a => a.fav).map(a => a.text) },
    { id: 'all', label: 'All affirmations', list: affs.map(a => a.text) }].filter(g => g.list.length);
  if (!groups.some(g => g.id === cfg.group)) cfg.group = groups[0]?.id || 'all';
  if (cfg.source === 'ai' && !groups.length) cfg.source = recs.length ? 'rec' : 'none';

  const status = h('p.small', { 'aria-live': 'polite' });
  const summary = h('p.sleep-summary');
  const go = h('button.btn.big.primary');
  const blackBtn = h('button.btn', { onclick: () => blackScreen(true) }, '⬛ Black screen');
  let busy = false;
  const describe = () => {
    const w = schedule(cfg, clock());
    summary.replaceChildren(`Plays until ${clockTime(w.end)} (${hm(w.end - w.start)}) and fades out`, w.wakeAt ? (w.wakeAt - w.end > 5 * 60000 ? `, then wakes you gently at ${clockTime(w.wakeAt)}.` : ', then wakes you gently.') : '.');
  };
  const draw = () => {
    go.textContent = S.active ? '■ Stop' : busy ? 'Getting ready…' : '😴 Start sleep mode'; go.disabled = busy;
    blackBtn.style.display = S.active ? '' : 'none';
    if (S.active) {
      const now = clock(), e = S.plan.timeline[S.idx];
      status.textContent = e?.key === 'rise' || e?.key === 'wake' ? 'Good morning. Wake-up affirmations are playing.' : e?.key === 'quiet' ? `Quiet until your wake-up at ${clockTime(S.when.wakeAt)}.` : now < S.plan.fadeOutAt ? `Playing. Fades out in ${hm(S.plan.fadeOutAt - now)}.` : 'Fading out…';
    } else if (!busy) status.textContent = S.info || '';
    if (!S.active) describe();
  };
  S.onChange = draw;
  const tick = setInterval(draw, 15000);
  go.onclick = async () => {
    if (S.active) return stopSleep('Stopped');
    if (busy) return;
    busy = true; S.info = ''; draw();
    window.dispatchEvent(new Event('manifest-sleep-start')); // lets other players stop
    try { await start(cfg, groups, m => { status.textContent = m; }); }
    catch (e) { console.error(e); S.info = 'Could not start sleep mode: ' + (e?.message || e); try { S.audio?.pause(); } catch { } }
    busy = false; draw();
  };

  // --- controls ---
  const chips = (items, get, set, after) => {
    const wrap = h('div.chips');
    const paint = () => wrap.replaceChildren(...items.map(([v, label]) => h('button.chip' + (get() === v ? '.on' : ''), { type: 'button', onclick: () => { set(v); save(); paint(); after?.(); draw(); } }, label)));
    paint(); return Object.assign(wrap, { paint });
  };
  const slider = (key, label) => h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', label), h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: cfg[key], oninput: e => { cfg[key] = +e.target.value; save(); } }));
  const check = (key, label, hint) => h('label.sleep-check', h('input', { type: 'checkbox', checked: !!cfg[key], onchange: e => { cfg[key] = e.target.checked; save(); extras(); draw(); } }), h('span', h('b', label), hint && h('span.small', hint)));

  const wakeInput = h('input', { type: 'time', value: cfg.wakeTime, 'aria-label': 'Wake time', onchange: e => { if (!e.target.value) return; cfg.wakeTime = e.target.value; if (cfg.preset) cfg.presetWake = { ...cfg.presetWake, [cfg.preset]: cfg.wakeTime }; save(); draw(); } });
  const lengths = chips(LENGTHS, () => cfg.length, v => { cfg.length = v; });
  const presets = h('div.chips');
  const paintPresets = () => presets.replaceChildren(...Object.entries(PRESETS).map(([id, p]) => h('button.chip' + (cfg.preset === id ? '.on' : ''), { type: 'button', title: p.hint, onclick: () => {
    if (cfg.preset === id) cfg.preset = '';
    else { Object.assign(cfg, { preset: id, length: 'wake', wakeUp: true, wakeTime: cfg.presetWake?.[id] || p.wake }); wakeInput.value = cfg.wakeTime; }
    save(); paintPresets(); lengths.paint(); refreshChecks(); draw();
  } }, `${p.label} · wake ${clockTime(nextTime(cfg.presetWake?.[id] || p.wake, 0))}`)));
  paintPresets();

  const toneSel = h('select', { 'aria-label': 'Tone', onchange: e => { cfg.tone = +e.target.value; save(); } }, [{ hz: 0, name: 'No tone' }, ...SOLFEGGIO].map(s => h('option', { value: s.hz, selected: cfg.tone === s.hz }, s.hz ? `${s.hz} Hz · ${s.name}` : s.name)));
  const sources = [['ai', '✨ AI voice'], ['rec', `🎙 My recordings (${recs.length})`], ['none', 'No voice']].filter(([v]) => v !== 'ai' || groups.length);
  const voiceExtra = h('div');
  const wakeBox = h('div');
  const extras = () => {
    voiceExtra.replaceChildren(...(cfg.source === 'ai' ? [h('p.small', 'Which affirmations'), chips(groups.map(g => [g.id, `${g.label} (${g.list.length})`]), () => cfg.group, v => { cfg.group = v; })]
      : cfg.source === 'rec' ? [h('p.small', recs.length ? 'Uses the recordings ticked in the Audio studio.' : 'No recordings yet. Record some in the Audio studio, or choose the AI voice.')] : []),
    ...(cfg.source !== 'none' ? [h('p.small', { style: { marginTop: '10px' } }, 'How loud the voice starts'), chips(SLEEP_LEVELS.map(([v, l]) => [v, l]), () => cfg.level, v => { cfg.level = v; }),
      h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', 'Pause between affirmations (seconds)'), h('input', { type: 'range', min: 2, max: 20, step: 1, value: cfg.gap, oninput: e => { cfg.gap = +e.target.value; save(); } }))] : []));
    wakeBox.replaceChildren(...(cfg.wakeUp ? [h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', 'Wake-up lines, one per line (spoken by the AI voice)'), h('textarea', { rows: 5, onchange: e => { cfg.wakeText = e.target.value; save(); } }, cfg.wakeText))] : []));
  };
  extras();
  const sourceChips = chips(sources, () => cfg.source, v => { cfg.source = v; }, extras);
  const checksWrap = h('div');
  const refreshChecks = () => { checksWrap.replaceChildren(check('wakeUp', 'Gentle wake-up', `At your wake time the tone rises again with clear morning affirmations for ${WAKE_MINUTES} minutes.`)); extras(); };
  refreshChecks();

  draw();
  root.append(
    pageHeader('Sleep mode', 'A tone, a background sound and your affirmations on repeat while you sleep.'),
    h('div.card.glow', { style: { textAlign: 'center' } }, h('div.row', { style: { justifyContent: 'center' } }, go, blackBtn), summary, status),
    h('div.layer', h('label', '⏱ How long'), presets, lengths, h('div.row', { style: { marginTop: '10px', alignItems: 'center' } }, h('span.small', 'Wake time'), wakeInput), checksWrap, wakeBox),
    h('div.layer', h('label', '💬 Affirmations'), sourceChips, voiceExtra,
      check('whisper', 'Whisper mode', 'The voice gets quieter and softer through the night, tucked under the sound.')),
    h('div.layer', h('label', '🌧 Sound'), chips(SOUNDS, () => cfg.bed, v => { cfg.bed = v; }), slider('bedVol', 'Background volume'),
      h('div.row', { style: { marginTop: '10px', alignItems: 'center' } }, h('span.small', 'Tone'), toneSel), slider('toneVol', 'Tone volume')),
    h('div.layer', h('label', '⬛ Screen'), check('black', 'Black screen', 'The screen goes fully black so it does not light the room. Double tap anywhere to stop.')),
    h('details.tip', h('summary', '📱 On iPhone'),
      h('p', 'Sleep mode plays as ordinary audio, so it keeps going with the screen locked and with the ring switch on silent. Set your volume before you start, low enough to sleep through.'),
      h('p.small', 'For the most reliable night, plug the phone in and leave the black screen up: the app stays awake and every fade happens on time. If the phone locks instead, the sound still loops all night, and the fades catch up whenever iOS lets the app run. Use the app from your Home Screen, keep it open (do not swipe it away), and keep your normal alarm: the wake-up here is a gentle extra, not an alarm clock.')),
    tip('A steady, quiet sound masks sudden noises, which is what most often wakes people. Calm, familiar words as you drift off help set the mood you fall asleep in.',
      'Be clear-eyed about the rest: there is no good evidence that people learn new information while asleep, and tones are tradition, not medicine. Treat this as a soothing way to fall asleep with your intention in mind. Keep the volume low; if it disturbs your sleep, shorten it or turn the voice off.'),
  );
  return () => { clearInterval(tick); if (S.onChange === draw) S.onChange = null; };
}
