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
import { cloudConfig, planFolder, uploadFolder, download } from '../cloud-sessions.js';

const DEFAULTS = { voice: 'ai', noise: 'soft', mins: {}, version: 'main' };

// A session can have two recordings: the main one and a "tones only" version.
const partOf = (rec, ver) => ver === 'tones' && rec.tones ? { key: rec.tones.fileKey, cloud: rec.tones } : { key: rec.fileKey, cloud: rec.cloud };
const fmtMB = b => b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / 1048576) + ' MB';
const downloading = new Map(); // file key -> progress text
// The upload lives outside the page, so it keeps going (and keeps showing) when the page is redrawn or you visit another screen.
const UP = { ctl: null, msg: '', view: null, refresh: null, queue: [] };
const upSay = m => { UP.msg = m; UP.view?.(m); };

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

async function playFile(rec, fromStart = false, ver = 'main') {
  const part = partOf(rec, ver);
  const blob = await db.blob.get(part.key);
  if (!blob) return toast(part.cloud ? 'Download it first with the ⬇ button.' : 'That file is not on this device yet. Tap “Add file here” to add it.');
  begin('file', rec.title + (part.cloud && ver === 'tones' && rec.tones ? ' · tones only' : ''));
  P.recId = rec.id; P.url = URL.createObjectURL(blob); P.total = rec.secs || 0;
  const pos = fromStart ? 0 : await db.kv.get(posKey(rec.id), 0);
  P.audio.src = P.url; P.audio.loop = false;
  P.audio.addEventListener('loadedmetadata', () => { const d = Math.round(P.audio.duration || 0); if (d && Math.abs(d - (rec.secs || 0)) > 5) db.get(rec.id).then(r => r && db.put({ ...r, secs: d })).catch(() => { }); }, { once: true });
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
        h('button.btn.danger', { onclick: async () => { if (!(await confirmBox(`Remove “${rec.title}” from the app on all your devices? The original file on your computer is not touched${rec.cloud ? ', and the uploaded copy stays in your private repository (uploading the folder again brings it back)' : ''}.`, 'Remove'))) return; if (P.recId === rec.id) stopHc(); await db.del(rec.id); await db.blob.delRaw(rec.fileKey).catch(() => { }); if (rec.tones) await db.blob.delRaw(rec.tones.fileKey).catch(() => { }); close(); after(); } }, 'Remove'),
        rec.cloud ? h('button.btn.ghost', { onclick: async () => { if (P.recId === rec.id) stopHc(); await db.blob.delRaw(rec.fileKey).catch(() => { }); if (rec.tones) await db.blob.delRaw(rec.tones.fileKey).catch(() => { }); toast('Removed from this device. It stays in your cloud copy.'); close(); after(); } }, 'Free up space') : null,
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

  const say = m => { status.textContent = m; };
  UP.view = m => { status.textContent = m; };
  UP.refresh = () => drawLibrary();
  const playRec = (r, fromStart) => playFile(r, fromStart, cfg.version).catch(e => toast('Could not play: ' + e.message));

  // Downloads one recording from your private repository (or several, one after another).
  async function fetchParts(list) {
    for (const [r, part] of list) {
      if (downloading.has(part.key)) continue;
      downloading.set(part.key, '0%'); drawLibrary();
      try {
        await download(part.cloud, part.key, (got, tot) => {
          const t = tot ? Math.round(got / tot * 100) + '%' : fmtMB(got);
          if (downloading.get(part.key) !== t) { downloading.set(part.key, t); const el = library.querySelector(`[data-dl="${part.key}"]`); if (el) el.textContent = t; }
        });
      } catch (e) { console.error(e); toast(`Could not download “${r.title}”: ${e.message}`, 4000); downloading.delete(part.key); drawLibrary(); return; }
      downloading.delete(part.key);
      drawLibrary();
    }
    toast(list.length > 1 ? 'Downloaded. They are saved on this device now.' : 'Ready. Tap ▶ Play.');
  }

  function uploadBox() {
    cloudConfig().then(cc => {
      if (!cc) return toast('Set up sync in Settings first. The recordings go to the same private repository, so your other devices can get them.', 5000);
      const inp = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
      inp.setAttribute('webkitdirectory', ''); inp.setAttribute('directory', '');
      inp.addEventListener('change', () => { const fs = [...inp.files]; inp.remove(); if (fs.length) confirmUpload(planFolder(fs)); });
      document.body.append(inp); inp.click();
    });
  }
  function confirmUpload(plan) {
    if (!plan.sessions.length) return toast('No audio files in that folder');
    const tones = plan.files.filter(i => i.tones), withT = plan.bytes, without = plan.bytes - tones.reduce((n, i) => n + i.file.size, 0);
    modal(close => {
      const box = h('input', { type: 'checkbox', checked: true });
      const size = h('span.small');
      const upd = () => { size.textContent = `About ${fmtMB(box.checked ? withT : without)} to upload.`; };
      box.addEventListener('change', upd); upd();
      return h('div', h('h2', '☁ Upload to all your devices'),
        h('p.sub', `Found ${plan.sessions.length} session${plan.sessions.length > 1 ? 's' : ''}${tones.length ? ` and ${tones.length} tones-only version${tones.length > 1 ? 's' : ''}` : ''}. They go to your private sync repository on GitHub (not the app's public code), and your other devices download each one the first time you play it.`),
        tones.length ? h('label.row', { style: { margin: '8px 0' } }, box, h('span', 'Include the tones-only versions')) : null,
        h('p', size),
        plan.tooBig.length ? h('p.small', `${plan.tooBig.length} file${plan.tooBig.length > 1 ? 's are' : ' is'} over 2 GB and will be skipped.`) : null,
        h('p.small', 'Keep this page open while it uploads. If it stops (closed tab, lost connection), pick the same folder again: anything already uploaded is skipped.'),
        h('div.row.end', h('button.btn.ghost', { onclick: close }, 'Cancel'),
          h('button.btn.primary', { onclick: () => { close(); runUpload(plan, !tones.length || box.checked); } }, 'Upload')));
    });
  }
  const openGroups = new Map();
  async function runUpload(plan, includeTones) {
    if (UP.ctl) { UP.queue.push([plan, includeTones]); UP.refresh?.(); return toast(`Added. It starts when the current upload finishes (${UP.queue.length} waiting).`, 3500); }
    UP.ctl = new AbortController();
    let lock = null; try { lock = await navigator.wakeLock?.request('screen'); } catch { }
    UP.refresh?.();
    let n = 0;
    try {
      const r = await uploadFolder(plan, { includeTones, say: upSay, signal: UP.ctl.signal, onSaved: () => { if (++n % 2 === 0) UP.refresh?.(); } });
      upSay(`Done: ${r.uploaded} uploaded${r.skipped ? `, ${r.skipped} were already there` : ''}. Your other devices will list them after their next sync.`);
      import('../sync.js').then(m => m.syncNow({ quiet: true })).catch(() => { });
    } catch (e) {
      console.error(e);
      const waiting = UP.queue.length; UP.queue = [];
      upSay((e?.name === 'AbortError' ? 'Upload stopped. Pick the same folder again to carry on.' : 'Upload stopped: ' + (e?.message || e)) + (waiting ? ` ${waiting} waiting folder${waiting > 1 ? 's were' : ' was'} not started.` : ''));
    }
    UP.ctl = null; try { await lock?.release(); } catch { }
    UP.refresh?.();
    if (UP.queue.length) { const [nextPlan, nextTones] = UP.queue.shift(); await new Promise(r => setTimeout(r, 1500)); return runUpload(nextPlan, nextTones); }
  }

  async function drawLibrary() {
    const recs = await db.all('hcsession');
    const logs = (await db.all('hclog')).slice(0, 8);
    const have = new Set(await db.blob.keys());
    const hasTones = recs.some(r => r.tones), ver = hasTones ? cfg.version : 'main';
    const groups = new Map();
    for (const r of recs.sort((a, b) => (a.sort || a.album || '').localeCompare(b.sort || b.album || '', undefined, { numeric: true }) || (a.track || 0) - (b.track || 0) || (a.created - b.created))) {
      if (!groups.has(r.album || 'My sessions')) groups.set(r.album || 'My sessions', []); groups.get(r.album || 'My sessions').push(r);
    }
    const rows = [];
    let gi = 0;
    for (const [album, list] of groups) {
      const done = list.filter(r => r.done).length;
      const missing = list.map(r => [r, partOf(r, ver)]).filter(([, p]) => p.cloud && !have.has(p.key) && !downloading.has(p.key));
      const open = openGroups.has(album) ? openGroups.get(album) : gi === 0 || list.some(r => P.recId === r.id) || (done > 0 && done < list.length); gi++;
      const items = await Promise.all(list.map(async r => {
        const part = partOf(r, ver), here = have.has(part.key), pos = here ? await db.kv.get(posKey(r.id), 0) : 0;
        const playing = P.active && P.recId === r.id, dl = downloading.get(part.key);
        const sub = [r.secs ? fmtTime(r.secs) : '', r.done ? `✓ done ${r.done}×` : '', pos > 5 ? `paused at ${fmtTime(pos)}` : '',
          !here && part.cloud ? `in your cloud · ${fmtMB(part.cloud.size)}` : !here ? 'file is on your other device' : '', ver === 'tones' && !r.tones ? 'no tones-only version' : ''].filter(Boolean).join(' · ');
        let action;
        if (here) action = [pos > 5 && !playing ? h('button.btn.sm.ghost', { title: 'Start from the beginning', onclick: () => playRec(r, true) }, '⟲') : null,
          h('button.btn.sm.primary', { onclick: () => playing ? stopHc() : playRec(r) }, playing ? '■' : pos > 5 ? '▶ Resume' : '▶ Play')];
        else if (dl) action = h('button.btn.sm', { disabled: true, 'data-dl': part.key }, dl);
        else if (part.cloud) action = h('button.btn.sm', { title: 'Download to this device', onclick: () => fetchParts([[r, part]]) }, '⬇ Get');
        else action = h('button.btn.sm', { onclick: () => pickFiles(false, fs => addFiles(fs, r, say).then(drawLibrary)) }, 'Add file here');
        return h('div.list-item', h('div.body', h('div.title', (r.track ? r.track + '. ' : '') + r.title), h('div.small', sub)),
          h('div.row', { style: { flexWrap: 'nowrap' } }, action, h('button.btn.sm.ghost', { 'aria-label': 'Edit', onclick: () => editBox(r, drawLibrary) }, '✎')));
      }));
      const det = h('details.layer', { open },
        h('summary', h('div.row.between', { style: { display: 'inline-flex', width: 'calc(100% - 20px)' } }, h('label', album), h('span.small', `${done} of ${list.length} done`))),
        missing.length > 1 ? h('div.row.end', { style: { margin: '6px 0' } }, h('button.btn.sm', { onclick: () => fetchParts(missing) }, `⬇ Get all ${missing.length} (${fmtMB(missing.reduce((n, [, p]) => n + (p.cloud.size || 0), 0))})`)) : null,
        items);
      det.addEventListener('toggle', () => openGroups.set(album, det.open));
      rows.push(det);
    }
    const anyCloud = recs.some(r => r.cloud);
    library.replaceChildren(); append(library, [
      h('div.row.between', h('h2', '🎧 My sessions'), h('div.row',
        UP.ctl ? h('button.btn', { onclick: () => UP.ctl?.abort() }, UP.queue.length ? `■ Stop upload (+${UP.queue.length} waiting)` : '■ Stop upload') : null,
        h('button.btn', { title: UP.ctl ? 'Pick another folder: it uploads after this one' : 'Upload a whole folder once and get it on every device. Pick the top folder to include every folder inside it.', onclick: uploadBox }, UP.ctl ? '☁ + Another folder' : '☁ Upload a folder'),
        h('button.btn.primary', { onclick: () => pickFiles(true, fs => addFiles(fs, null, say).then(drawLibrary)) }, '+ Add files'))),
      hasTones ? h('div', { style: { margin: '6px 0 10px' } }, chips([['main', '🗣 With voice'], ['tones', '〰 Tones only']], () => cfg.version, v => { cfg.version = v; drawLibrary(); })) : null,
      recs.length ? rows : h('p.small', 'Add your own session recordings (MP3, M4A or WAV). On a computer, “Upload a folder” puts a whole folder in your private sync repository once, and every device can then download from it. They are grouped by album, remember where you stopped, and count when you finish one.'),
      recs.length ? h('p.small', anyCloud ? 'Sessions marked “in your cloud” download once per device (tap ⬇) and then play offline. ✎ › Free up space removes the downloaded copy from this device only.' : 'Files added with “+ Add files” stay on the device you add them on, but their names and progress sync. “☁ Upload a folder” on a computer puts them on every device.') : null,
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
  if (UP.msg) status.textContent = UP.msg;
  return () => { clearInterval(tick); P.onChange = null; UP.view = UP.refresh = null; };
}
