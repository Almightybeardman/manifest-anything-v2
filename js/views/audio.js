import { h, modal, toast, confirmBox, pageHeader, tip, fmtTime } from '../ui.js';
import { db, uid, logActivity } from '../db.js';
import { SOLFEGGIO, BINAURAL, BEDS, VOICE_LEVELS, DEFAULT_CONFIG, renderTrack, startRecording } from '../audio-engine.js';
import { refresh } from '../app.js';
import { aiSupported, aiDownloaded, aiLoaded, loadAi, getClip, sentences, MODEL_MB } from '../tts.js';

// Player state lives at module level so audio keeps playing while you use other screens.
window.manifestAudioPlaying = () => !!(player.audio && !player.audio.paused && player.endAt !== -1 && player.url);
const player = { audio: null, url: null, blob: null, endAt: 0, timer: null, key: '', logged: false };

function stop() {
  player.audio?.pause(); clearInterval(player.timer); player.timer = null; player.endAt = 0;
}
window.addEventListener('manifest-sleep-start', stop); // sleep mode takes over the speakers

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

export async function render(root) {
  const cfg = { ...DEFAULT_CONFIG, ...(await db.kv.get('audioConfig', {})) };
  const recs = (await db.all('recording')).reverse();
  const mixes = await db.all('mix');
  const session = await db.kv.get('audioSession', 20);
  let mins = session;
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

  // --- Player ---
  const status = h('div.small', player.audio && !player.audio.paused ? 'Playing' : 'Ready');
  const playBtn = h('button.btn.big.primary', {}, player.audio && !player.audio.paused ? '■ Stop' : '▶ Build & play');
  const dl = h('button.btn', { disabled: !player.blob, onclick: () => { const a = h('a', { href: player.url, download: 'manifest-track.wav' }); document.body.append(a); a.click(); a.remove(); } }, '⬇ Save track');
  const showTime = () => { if (!player.audio || player.audio.paused) return; status.textContent = player.endAt ? `Playing · ${fmtTime((player.endAt - Date.now()) / 1000)} left` : 'Playing · until you stop'; };
  const startTimer = () => { clearInterval(player.timer); player.timer = setInterval(() => { if (player.endAt && Date.now() >= player.endAt) { stop(); status.textContent = 'Session complete'; playBtn.textContent = '▶ Build & play'; } else showTime(); }, 1000); };
  if (player.audio && !player.audio.paused) startTimer();

  playBtn.onclick = async () => {
    if (player.audio && !player.audio.paused) { stop(); playBtn.textContent = '▶ Build & play'; status.textContent = 'Stopped'; return; }
    const active = recs.filter(r => r.on !== false);
    if (!cfg.tone && !cfg.beat && cfg.bed === 'none' && !active.length) return toast('Turn on at least one layer');
    if (cfg.voiceLevel === 'subliminal' && active.length && !cfg.tone && cfg.bed === 'none') toast('Tip: add a noise bed or tone to mask a subliminal voice');
    // Create/unlock the audio element inside the tap so iOS allows playback after rendering
    if (!player.audio) {
      player.audio = new Audio(); player.audio.loop = true;
      player.audio.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
      player.audio.play().catch(() => { });
    }
    const key = JSON.stringify([cfg, active.map(r => r.blobKey)]);
    try {
      if (key !== player.key || !player.url) {
        playBtn.disabled = true; status.textContent = 'Building your track…';
        const blobs = []; for (const r of active) { const b = await db.blob.get(r.blobKey); if (b) blobs.push(b); }
        const out = await renderTrack(cfg, blobs);
        if (player.url) URL.revokeObjectURL(player.url);
        player.blob = out.blob; player.url = URL.createObjectURL(out.blob); player.key = key; player.audio.src = player.url;
        if (out.skipped) toast(`${out.skipped} recording(s) left out: tracks hold about 4 minutes of voice`);
      }
      player.audio.currentTime = 0;
      await player.audio.play();
      player.endAt = mins ? Date.now() + mins * 60000 : 0;
      if ('mediaSession' in navigator) { navigator.mediaSession.metadata = new MediaMetadata({ title: cfg.tone ? `${cfg.tone} Hz manifestation track` : 'Manifestation track', artist: 'Manifest Anything', artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] }); navigator.mediaSession.setActionHandler('pause', () => { stop(); }); navigator.mediaSession.setActionHandler('play', () => player.audio.play()); }
      playBtn.textContent = '■ Stop'; dl.disabled = false; startTimer(); showTime();
      await logActivity('audio');
    } catch (e) { console.error(e); status.textContent = 'Could not build the track: ' + (e?.message || e); }
    playBtn.disabled = false;
  };

  const filePick = h('input', { type: 'file', accept: 'audio/*', multiple: true, style: { display: 'none' }, onchange: e => importAudio([...e.target.files]) });
  const previews = new Map();

  root.append(filePick,
    pageHeader('Audio studio', 'Layer a sound frequency, a brainwave beat, a noise bed and your own voice.'),
    h('div.card.glow', { style: { textAlign: 'center' } },
      h('div.row', { style: { justifyContent: 'center' } }, playBtn, dl), h('p', status),
      h('div.chips', { style: { justifyContent: 'center', margin: '6px 0 0' } }, [[5, '5 min'], [10, '10 min'], [20, '20 min'], [30, '30 min'], [60, '1 hr'], [0, '∞']].map(([m, l]) =>
        h('button.chip' + (mins === m ? '.on' : ''), { onclick: e => { mins = m; db.kv.set('audioSession', m); e.target.parentNode.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); e.target.classList.add('on'); if (player.audio && !player.audio.paused) { player.endAt = m ? Date.now() + m * 60000 : 0; showTime(); } } }, l))),
      h('p.small', 'Changes apply the next time you press play. The track keeps playing while you use the rest of the app, and with the screen locked.')),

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
      h('p.small', { style: { marginTop: '8px' } }, 'Voice level in the mix'), levels,
      h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', 'Pause between recordings (seconds)'), h('input', { type: 'range', min: 1, max: 15, step: 1, value: cfg.gap, oninput: e => set('gap', +e.target.value) }))),

    h('div.card', h('div.row.between', h('h2', 'Saved mixes'), h('button.btn.sm', { onclick: () => modal(c => { const name = h('input', { type: 'text', placeholder: 'Name, e.g. "Sleep 528"' }); return h('div.stack', h('h2', 'Save this mix'), name, h('div.row.end', h('button.btn.primary', { onclick: async () => { await db.put({ kind: 'mix', name: name.value.trim() || 'My mix', cfg: { ...cfg } }); c(); refresh(); } }, 'Save'))); }) }, '＋ Save current')),
      mixes.length ? mixes.map(m => h('div.list-item', h('div.body', h('div.title', m.name), h('span.small', [m.cfg.tone ? m.cfg.tone + ' Hz' : null, m.cfg.beat ? m.cfg.beat + ' Hz beat' : null, m.cfg.bed !== 'none' ? m.cfg.bed : null, 'voice ' + m.cfg.voiceLevel].filter(Boolean).join(' · '))),
        h('button.btn.sm', { onclick: async () => { await db.kv.set('audioConfig', m.cfg); toast('Mix loaded'); refresh(); } }, 'Load'),
        h('button.icon-btn', { onclick: async () => { await db.del(m.id); refresh(); } }, '🗑'))) : h('p.small', 'Dial in a combination you like, then save it here.')),

    tip('Relaxing sound lowers arousal, and a calm, focused state makes affirmations and imagery land better. Binaural beats showed a modest effect on anxiety in a meta-analysis of 22 studies. One small study found 528 Hz music lowered stress markers.',
      'Be clear-eyed about the rest. The meanings attached to solfeggio tones are tradition, not medicine: no tone repairs DNA or heals tissue. And in a controlled test of subliminal self-help tapes, people improved only in what they believed the tape was for, even when the labels were secretly swapped. Belief and attention are doing the work, so use these to set a mood and keep your intention in mind, alongside clear affirmations you can actually hear. Keep the volume comfortable, and skip binaural beats if you have epilepsy.'),
  );
}
