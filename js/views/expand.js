// Higher consciousness: binaural tone journeys made on the device (js/journey-engine.js)
// and a library for your own session recordings (MP3s and the like), with resume,
// progress and a short note after each session. One player at module level, so the
// sound keeps going while you use other screens and with the iPhone locked.
import { h, append, toast, pageHeader, tip, modal, confirmBox, fmtTime, fmtDate } from '../ui.js';
import { db, uid, logActivity } from '../db.js';
import { JOURNEYS, journeyById, NOISE, LENGTHS, INTRO_LINES, RETURN_LINES, buildJourney, planLength, readTags } from '../journey-engine.js';
import { aiSupported, aiLoaded, loadAi, getClip, MODEL_MB } from '../tts.js';
import { blessedAudio, setPlaybackSession } from '../ios-audio.js';
import { stopSleep } from './sleep.js';

const DEFAULTS = { voice: 'ai', noise: 'soft', mins: {} };

// ---- the player ----
const P = { active: false, kind: '', audio: null, title: '', ch: null, timeline: null, total: 0, t0: 0, pausedAt: 0, idx: -1, minIdx: 0, timer: null, recId: '', url: '', lastSave: 0, onChange: null, cache: null };
window.manifestHcPlaying = () => P.active;
const now = () => Date.now();
const changed = msg => P.onChange?.(msg);
export const elapsed = () => !P.active ? 0 : P.kind === 'file' ? (P.audio?.currentTime || 0) : ((P.pausedAt || now()) - P.t0) / 1000;

function playChapter(i) {
  const e = P.timeline[i], c = P.ch[e.key], a = P.audio;
  let off = elapsed() - e.at;
  if (c.loop) off %= c.secs;
  else if (off > c.secs - 0.5) { P.minIdx = i + 1; return P.minIdx >= P.timeline.length ? finish() : playChapter(P.minIdx); }
  P.idx = i; a.loop = !!c.loop; a.src = c.url;
  if (off > 1) a.addEventListener('loadedmetadata', () => { try { a.currentTime = off; } catch { } }, { once: true }); // catching up after the page was paused
  if (!P.pausedAt) a.play().catch(() => { });
}
// Decides by the clock which chapter should be playing. Safe to call as often as you like.
function sync() {
  if (!P.active || P.kind !== 'journey' || P.pausedAt) return;
  const t = elapsed();
  if (t >= P.total) return finish();
  let i = 0; P.timeline.forEach((e, k) => { if (e.at <= t) i = k; });
  i = Math.max(i, P.minIdx);
  if (i !== P.idx) playChapter(i);
}
function onEnded() {
  if (!P.active) return;
  if (P.kind === 'file') return finish();
  P.minIdx = P.idx + 1; if (P.minIdx >= P.timeline.length) finish(); else sync();
}
function onTime() {
  if (P.kind === 'journey') return sync();
  if (now() - P.lastSave > 5000) { P.lastSave = now(); savePos(P.recId, P.audio.currentTime); }
}
const posKey = id => 'hcpos-' + id; // kept on this device only, so listening does not set off a sync every few seconds
const savePos = (id, t) => db.kv.set(posKey(id), t).catch(() => { });

function release() {
  clearInterval(P.timer); P.timer = null;
  if (P.audio) { P.audio.removeEventListener('ended', onEnded); P.audio.removeEventListener('timeupdate', onTime); try { P.audio.pause(); P.audio.removeAttribute('src'); P.audio.load(); } catch { } }
  if (P.kind === 'file' && P.url) URL.revokeObjectURL(P.url);
  P.url = '';
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'none';
}
export function stopHc(msg = 'Stopped') {
  if (!P.active) return;
  if (P.kind === 'file') savePos(P.recId, P.audio.currentTime);
  P.active = false; release(); changed(msg);
}
window.addEventListener('manifest-sleep-start', () => stopHc()); // sleep mode takes over the speakers

async function finish() {
  if (!P.active) return;
  const { kind, title, recId, total } = P;
  const secs = kind === 'file' ? (P.audio.duration || total) : total;
  P.active = false; release();
  if (kind === 'file') {
    await db.kv.set(posKey(recId), 0);
    const r = await db.get(recId); if (r) await db.put({ ...r, done: (r.done || 0) + 1, last: now() });
  }
  logActivity('audio').catch(() => { });
  const log = await db.put({ kind: 'hclog', title, secs: Math.round(secs), sessionId: recId || P.journeyId });
  changed('Session complete');
  if (location.hash.startsWith('#/expand')) noteBox(log);
}

// Takes the speakers: every other player in the app stops.
function begin(kind, title) {
  window.dispatchEvent(new Event('manifest-sleep-start')); // stops the Audio and Music player
  stopSleep('Stopped');
  if (P.active) { P.active = false; release(); }
  setPlaybackSession(); // keeps playing with the ring switch on silent
  P.audio = blessedAudio(false); // inside the tap, so iPhone lets it start later
  P.audio.addEventListener('ended', onEnded); P.audio.addEventListener('timeupdate', onTime);
  Object.assign(P, { kind, title, idx: -1, minIdx: 0, pausedAt: 0, recId: '', lastSave: 0 });
}
function mediaSession() {
  if (!('mediaSession' in navigator)) return;
  navigator.mediaSession.metadata = new MediaMetadata({ title: P.title, artist: 'Manifest Anything', artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
  navigator.mediaSession.setActionHandler('pause', () => togglePause(true));
  navigator.mediaSession.setActionHandler('play', () => togglePause(false));
  navigator.mediaSession.playbackState = 'playing';
}
export function togglePause(pause = !P.pausedAt) {
  if (!P.active) return;
  if (pause && !P.pausedAt) { P.pausedAt = now(); P.audio.pause(); if (P.kind === 'file') savePos(P.recId, P.audio.currentTime); }
  else if (!pause && P.pausedAt) {
    P.t0 += now() - P.pausedAt; P.pausedAt = 0;
    if (P.kind === 'journey') { P.idx = -1; sync(); } else P.audio.play().catch(() => { });
  }
  if ('mediaSession' in navigator) navigator.mediaSession.playbackState = P.pausedAt ? 'paused' : 'playing';
  changed();
}
document.addEventListener('visibilitychange', () => {
  if (!P.active || document.visibilityState !== 'visible') return;
  sync();
  if (P.audio.paused && !P.pausedAt) P.audio.play().catch(() => { }); // e.g. after a phone call
});

// Spoken guide lines with the AI voice (made once, then kept). Returns Blobs; empty if the voice is not available.
async function guideClips(lines, say) {
  if (!aiSupported()) return [];
  const out = [];
  try {
    if (!aiLoaded()) await loadAi(p => say(p.stage === 'starting' ? 'Starting the voice engine…' : `Downloading the AI voice… ${Math.round(p.loaded / 1048576)} of ${MODEL_MB} MB (one time)`));
    let n = 0;
    for (const t of lines) { say(`Preparing the guide… ${++n} of ${lines.length}`); const b = await getClip(t); if (b) out.push(b); }
  } catch (e) { console.warn(e); toast('The voice guide could not start here, so this plays as tones only', 3500); return []; }
  return out;
}

async function playJourney(j, cfg, say) {
  begin('journey', `${j.name} · ${j.band} ${j.beat} Hz`);
  P.journeyId = j.id;
  const mins = cfg.mins[j.id] || j.mins, key = JSON.stringify([j.id, mins, cfg.noise, cfg.voice]);
  let built = P.cache?.key === key ? P.cache : null;
  if (!built) {
    if (P.cache) for (const c of Object.values(P.cache.chapters)) URL.revokeObjectURL(c.url);
    P.cache = null;
    const voiced = cfg.voice === 'ai';
    const intro = voiced ? await guideClips([...INTRO_LINES, j.guide], say) : [], back = voiced && intro.length ? await guideClips(RETURN_LINES, say) : [];
    const b = await buildJourney(j, { mins, noise: cfg.noise, introClips: intro, returnClips: back }, say);
    for (const c of Object.values(b.chapters)) { c.url = URL.createObjectURL(c.blob); delete c.blob; }
    built = P.cache = { key, ...b };
  }
  if (P.kind !== 'journey' || P.title !== `${j.name} · ${j.band} ${j.beat} Hz`) return; // something else started meanwhile
  Object.assign(P, { active: true, ch: built.chapters, timeline: built.timeline, total: built.total, t0: now() });
  mediaSession();
  clearInterval(P.timer); P.timer = setInterval(sync, 1000);
  sync(); changed();
}

async function playFile(rec, fromStart = false) {
  const blob = await db.blob.get(rec.fileKey);
  if (!blob) return toast('That file is not on this device yet. Tap “Add file here” to add it.');
  begin('file', rec.title);
  P.recId = rec.id; P.url = URL.createObjectURL(blob); P.total = rec.secs || 0;
  const pos = fromStart ? 0 : await db.kv.get(posKey(rec.id), 0);
  P.audio.src = P.url; P.audio.loop = false;
  if (pos > 5 && (!rec.secs || pos < rec.secs - 10)) P.audio.addEventListener('loadedmetadata', () => { try { P.audio.currentTime = pos; } catch { } }, { once: true });
  P.active = true;
  try { await P.audio.play(); } catch (e) { P.active = false; release(); throw new Error(e?.name === 'NotAllowedError' ? 'your phone blocked the sound. Tap Play once more.' : (e?.message || String(e))); }
  const r = await db.get(rec.id); if (r) await db.put({ ...r, last: now() });
  mediaSession();
  clearInterval(P.timer); P.timer = setInterval(() => changed(), 1000);
  changed();
}

// ---- after a session: a short note ----
function noteBox(log) {
  modal(close => {
    const ta = h('textarea', { rows: 5, placeholder: 'What did you notice? Images, feelings, insights, anything at all…' });
    return h('div', h('h2', '✨ Welcome back'), h('p.sub', `${log.title}. Write down anything you noticed while it is fresh. Small details count.`), ta,
      h('div.row.end', h('button.btn.ghost', { onclick: close }, 'Skip'),
        h('button.btn.primary', { onclick: async () => { const t = ta.value.trim(); if (t) { await db.put({ ...log, note: t }); toast('Saved to your session log'); changed(); } close(); } }, 'Save note')));
  });
}

async function durationOf(blob) {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise(res => { const a = new Audio(); a.preload = 'metadata'; a.onloadedmetadata = () => res(isFinite(a.duration) ? a.duration : 0); a.onerror = () => res(0); setTimeout(() => res(0), 8000); a.src = url; });
  } finally { URL.revokeObjectURL(url); }
}
const cleanName = n => n.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[_]+/g, ' ').trim();

// Adds files to the library, or (with rec) attaches a file to a session that came from your other device.
async function addFiles(files, rec, say) {
  let n = 0;
  for (const f of files) {
    if (!/^audio\//.test(f.type) && !/\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i.test(f.name)) { toast(`${f.name} is not an audio file`); continue; }
    say(`Adding ${f.name}…`);
    const tags = /\.mp3$/i.test(f.name) || f.type === 'audio/mpeg' ? await readTags(f) : {};
    const secs = await durationOf(f);
    const blob = new Blob([await f.arrayBuffer()], { type: f.type || 'audio/mpeg' });
    const key = rec?.fileKey || 'hcfile-' + uid();
    await db.blob.put(key, blob);
    if (rec) await db.put({ ...rec, secs: rec.secs || Math.round(secs), size: blob.size });
    else await db.put({ kind: 'hcsession', title: tags.title || cleanName(f.name), album: tags.album || 'My sessions', track: tags.track || 0, fileKey: key, secs: Math.round(secs), size: blob.size, done: 0 });
    n++;
  }
  say('');
  if (n) toast(rec ? 'File added on this device' : `${n} session${n > 1 ? 's' : ''} added`);
}
function pickFiles(multiple, cb) {
  const inp = h('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.wav', multiple, style: { display: 'none' } });
  inp.addEventListener('change', () => { const fs = [...inp.files]; inp.remove(); if (fs.length) cb(fs); });
  document.body.append(inp); inp.click();
}

function editBox(rec, after) {
  modal(close => {
    const t = h('input', { type: 'text', value: rec.title }), a = h('input', { type: 'text', value: rec.album || '' }), n = h('input', { type: 'number', min: 0, value: rec.track || 0 });
    return h('div', h('h2', 'Edit session'),
      h('label.field', h('span.lbl', 'Name'), t), h('label.field', h('span.lbl', 'Group (for example the wave or series)'), a), h('label.field', h('span.lbl', 'Order in the group'), n),
      h('div.row.between',
        h('button.btn.danger', { onclick: async () => { if (!(await confirmBox(`Remove “${rec.title}” from the app? The original file on your device is not touched.`, 'Remove'))) return; if (P.recId === rec.id) stopHc(); await db.del(rec.id); await db.blob.delRaw(rec.fileKey).catch(() => { }); close(); after(); } }, 'Remove'),
        h('button.btn.primary', { onclick: async () => { await db.put({ ...rec, title: t.value.trim() || rec.title, album: a.value.trim() || 'My sessions', track: +n.value || 0 }); close(); after(); } }, 'Save')));
  });
}

export async function render(root) {
  const cfg = { ...DEFAULTS, ...(await db.kv.get('hcConfig', {})) };
  const save = () => db.kv.set('hcConfig', cfg);
  let busy = '';

  // now playing
  const npTitle = h('h2'), npTime = h('p.small'), bar = h('i'), status = h('p.small', { 'aria-live': 'polite' });
  const pauseBtn = h('button.btn', { onclick: () => togglePause() }), stopBtn = h('button.btn', { onclick: () => stopHc() }, '■ Stop');
  const np = h('div.card.glow', { style: { textAlign: 'center' } }, npTitle, h('div.progress', { style: { margin: '10px 0' } }, bar), npTime,
    h('div.row', { style: { justifyContent: 'center' } }, pauseBtn, stopBtn), status);
  const journeyBtns = new Map(), library = h('div');

  const paint = msg => {
    if (msg !== undefined) status.textContent = msg;
    const on = P.active;
    npTitle.textContent = on ? (P.pausedAt ? '⏸ ' : '▶ ') + P.title : 'Nothing playing';
    const t = elapsed(), tot = P.kind === 'file' ? (P.audio?.duration || P.total) : P.total;
    bar.style.width = on && tot ? Math.min(100, t / tot * 100) + '%' : '0%';
    let stage = '';
    if (on && P.kind === 'journey') { const e = P.timeline[Math.max(0, P.idx)]?.key; stage = e === 'in' ? ' · settling down' : e === 'hold' ? ' · deep' : e === 'out' ? ' · coming back' : ''; }
    npTime.textContent = on ? `${fmtTime(t)} of ${fmtTime(tot || 0)}${stage}` : busy ? '' : 'Pick a journey or one of your sessions. Use headphones: the effect needs a different tone in each ear.';
    pauseBtn.textContent = P.pausedAt ? '▶ Resume' : '⏸ Pause';
    pauseBtn.style.display = stopBtn.style.display = on ? '' : 'none';
    for (const [id, b] of journeyBtns) { b.disabled = !!busy; b.textContent = busy === id ? 'Making…' : on && P.kind === 'journey' && P.journeyId === id ? '■ Stop' : '▶ Start'; }
  };
  P.onChange = m => { paint(m); if (m === 'Session complete') drawLibrary(); };
  const tick = setInterval(() => { if (P.active) paint(); }, 1000);

  const chips = (items, val, set) => {
    const wrap = h('div.chips');
    const draw = () => wrap.replaceChildren(...items.map(([v, l]) => h('button.chip' + (val() === v ? '.on' : ''), { type: 'button', onclick: () => { set(v); save(); draw(); } }, l)));
    draw(); return wrap;
  };

  const startJourney = async j => {
    if (P.active && P.kind === 'journey' && P.journeyId === j.id) return stopHc();
    busy = j.id; paint('');
    try { await playJourney(j, cfg, m => { status.textContent = m; }); paint(''); }
    catch (e) { console.error(e); paint('Could not play: ' + (e?.message || e)); }
    busy = ''; paint();
  };

  const journeyCard = j => {
    const b = h('button.btn.primary', { onclick: () => startJourney(j) }); journeyBtns.set(j.id, b);
    const lens = [...new Set([j.mins, ...LENGTHS])].filter(m => m >= j.down + j.up + 2).sort((x, y) => x - y);
    return h('div.card', h('div.row.between', h('h2', `${j.icon} ${j.name}`), b),
      h('p.small', `${j.band} · glides from 12 Hz down to ${j.beat} Hz and back · ${j.carrier} Hz tone`),
      h('p', j.about),
      chips(lens.map(m => [m, m + ' min']), () => cfg.mins[j.id] || j.mins, v => { cfg.mins[j.id] = v; }));
  };

  async function drawLibrary() {
    const recs = await db.all('hcsession');
    const logs = (await db.all('hclog')).slice(0, 8);
    const have = new Set(await db.blob.keys());
    const groups = new Map();
    for (const r of recs.sort((a, b) => (a.album || '').localeCompare(b.album || '') || (a.track || 0) - (b.track || 0) || (a.created - b.created))) {
      if (!groups.has(r.album || 'My sessions')) groups.set(r.album || 'My sessions', []); groups.get(r.album || 'My sessions').push(r);
    }
    const rows = [];
    for (const [album, list] of groups) {
      const done = list.filter(r => r.done).length;
      rows.push(h('div.layer', h('div.row.between', h('label', album), h('span.small', `${done} of ${list.length} done`)),
        await Promise.all(list.map(async r => {
          const here = have.has(r.fileKey), pos = here ? await db.kv.get(posKey(r.id), 0) : 0;
          const playing = P.active && P.recId === r.id;
          const sub = [r.secs ? fmtTime(r.secs) : '', r.done ? `✓ done ${r.done}×` : '', pos > 5 ? `paused at ${fmtTime(pos)}` : '', !here ? 'file is on your other device' : ''].filter(Boolean).join(' · ');
          return h('div.list-item', h('div.body', h('div.title', (r.track ? r.track + '. ' : '') + r.title), h('div.small', sub)),
            h('div.row', { style: { flexWrap: 'nowrap' } },
              here ? [pos > 5 && !playing ? h('button.btn.sm.ghost', { title: 'Start from the beginning', onclick: () => playFile(r, true).catch(e => toast('Could not play: ' + e.message)) }, '⟲') : null,
                h('button.btn.sm.primary', { onclick: () => playing ? stopHc() : playFile(r).catch(e => toast('Could not play: ' + e.message)) }, playing ? '■' : pos > 5 ? '▶ Resume' : '▶ Play')]
                : h('button.btn.sm', { onclick: () => pickFiles(false, fs => addFiles(fs, r, m => { status.textContent = m; }).then(drawLibrary)) }, 'Add file here'),
              h('button.btn.sm.ghost', { 'aria-label': 'Edit', onclick: () => editBox(r, drawLibrary) }, '✎')));
        }))));
    }
    library.replaceChildren(); append(library, [
      h('div.row.between', h('h2', '🎧 My sessions'), h('button.btn.primary', { onclick: () => pickFiles(true, fs => addFiles(fs, null, m => { status.textContent = m; }).then(drawLibrary)) }, '+ Add audio files')),
      recs.length ? rows : h('p.small', 'Add your own session recordings (MP3, M4A or WAV) from Files or your computer. They are grouped by album, remember where you stopped, and count when you finish one.'),
      recs.length ? h('p.small', 'Recordings stay on the device you add them on (they are too big to sync), but their names and progress sync. Add the same file on your other device to play it there.') : null,
      logs.length ? h('div', { style: { marginTop: '14px' } }, h('h3', '📓 Session log'),
        logs.map(l => h('div.list-item', h('div.body', h('div.title', l.title), h('div.small', `${fmtDate(l.created)} · ${fmtTime(l.secs || 0)}`), l.note ? h('p', { style: { margin: '6px 0 0', whiteSpace: 'pre-wrap' } }, l.note) : null),
          h('button.btn.sm.ghost', { onclick: () => noteBox(l) }, l.note ? '✎' : '+ Note')))) : null]);
  }

  root.append(
    pageHeader('Higher consciousness', 'Tone journeys into deep relaxation and expanded awareness, plus your own session recordings. Use headphones.'),
    np,
    h('div.layer', h('label', '🗣 Voice guide'),
      chips([['ai', 'Guide me in and back'], ['none', 'Tones only']], () => cfg.voice, v => { cfg.voice = v; }),
      h('p.small', 'Uses the AI voice: a short relaxation at the start and a gentle return at the end, with silence in between.'),
      h('label', '🌫 Background hiss'), chips(NOISE.map(([v, l]) => [v, l]), () => cfg.noise, v => { cfg.noise = v; })),
    h('div.card', library),
    h('h2', { style: { margin: '18px 0 10px' } }, '🌀 Tone journeys'),
    h('div.grid.two', JOURNEYS.map(journeyCard)),
    tip('Binaural beats play a slightly different tone in each ear, and the brain perceives the difference as a slow pulse. A 2018 meta-analysis of 22 studies found a small-to-medium effect on anxiety, attention and pain perception; claims about higher states of consciousness come from meditation traditions rather than lab research. Many people simply find them a reliable way into deep, focused relaxation.',
      'Each journey starts at 12 Hz (relaxed and awake), glides down to its rhythm, holds there, and brings you back up before the end, so you finish alert. Do not listen while driving. Headphones are needed for the beat; speakers still give you the tones and the guide.'),
  );
  paint(); drawLibrary();
  return () => { clearInterval(tick); P.onChange = null; };
}
