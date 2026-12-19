// Love focus: one page per person you are calling in. Holds the intention, its own
// affirmations, a vision board with imagined texts, a morning and night ritual, and a signs log.
// Everything personal lives in the person's own data (IndexedDB + their private sync repo).
import { h, modal, form, toast, confirmBox, pageHeader, empty, tip, resizeImage, blobUrl, shuffle, pick, fmtDate } from '../ui.js';
import { getPlayback, playbackControls, pauseAfter } from '../playback.js';
import { db, uid, logActivity, todayKey, activityDays } from '../db.js';
import { SOLFEGGIO } from '../audio-engine.js';
import { trackContext, setPlaybackSession } from '../ios-audio.js';
import { openStage, speak, stopSpeaking } from '../stage.js';
import { practice } from './affirm.js';
import { refresh } from '../app.js';
import { lockScreen, collage, movie, scriptTab, sceneTab, lettersTab, selfTab, letGo, ownClips, say, affRow, recordAff } from './focus-extras.js';

const mins = t => { const m = /(\d{1,2}):(\d{2})\s*([ap])?/i.exec(t || ''); if (!m) return 9999; let hh = +m[1]; if (m[3]) { hh %= 12; if (m[3].toLowerCase() === 'p') hh += 12; } return hh * 60 + +m[2]; };
export const byTime = list => [...list].sort((a, b) => mins(a.time) - mins(b.time) || (a.created || 0) - (b.created || 0));
export const hers = list => list.filter(t => t.from !== 'me');
// Live timeline: each message "arrives" at its clock time. Returns oldest first, covering the last 24 hours,
// with _today (arrived today), _ago (minutes since it arrived) and _label.
export function liveOrder(list, now = new Date()) {
  const cur = now.getHours() * 60 + now.getMinutes();
  return list.map(t => { const m = mins(t.time), timed = m !== 9999, today = timed && m <= cur; const ago = !timed ? 3000 : today ? cur - m : cur + 1440 - m;
    return { ...t, _today: today, _ago: ago, _label: !timed ? '' : ago < 2 ? 'now' : `${today ? 'Today' : 'Yesterday'}, ${t.time}` }; })
    .sort((a, b) => b._ago - a._ago || (a.created || 0) - (b.created || 0));
}
// Milliseconds until the next message is due (null when none have a time)
export function nextArrival(list, now = new Date()) {
  const cur = now.getHours() * 60 + now.getMinutes(); let best = null;
  for (const t of list) { const m = mins(t.time); if (m === 9999) continue; const d = m > cur ? m - cur : m + 1440 - cur; if (best === null || d < best) best = d; }
  return best === null ? null : best * 60000 - (now.getSeconds() * 1000 + now.getMilliseconds()) + 500;
}
const staticOrder = list => byTime(list).map(t => ({ ...t, _today: true, _ago: 999, _label: t.time ? `Today, ${t.time}` : '' }));
export const fill = (s, p) => String(s || '').replaceAll('{name}', p.name || 'them');

export const PERSON_AFFIRMATIONS = [
  'I am worthy of deep, easy, reciprocated love.',
  'I feel calm and secure in my connection with {name}.',
  'I am relaxed, confident and fully myself around {name}.',
  'Love flows easily between {name} and me.',
  'Talking with {name} every day feels natural and warm.',
  'I give love freely and I receive it fully.',
  'I am grateful for every message and moment with {name}.',
  'Our connection grows warmer and more honest every day.',
  'I show up as the best version of myself, for me and for {name}.',
  'I am enough, exactly as I am.',
];

export const STARTER_TEXTS = [
  ['Good morning ☀️ thinking about you', '8:02 AM'],
  ['I can’t stop smiling about yesterday', '9:15 AM'],
  ['How’s your day going? 💕', '12:30 PM'],
  ['I miss you, can’t wait to see you', '4:48 PM'],
  ['You make me so happy, you know that?', '8:21 PM'],
  ['Goodnight 🌙 sweet dreams', '11:04 PM'],
];

export const RITUAL_PROMPTS = {
  am: [
    'How do I want to feel with {name} today?',
    'What would I do today if I knew {name} was already mine?',
    'One way I will show up as my best self today.',
    'One thing I love about {name}, and why.',
  ],
  pm: [
    'Thank you for… (write it as if it has already happened)',
    'One sign or good moment I noticed today.',
    'Script one moment from today with {name}, as if it happened.',
    'One thing I did today that made me proud of myself.',
  ],
};

export const tonesOf = p => p.tones?.length ? p.tones : p.tone ? [p.tone] : [];
const toneName = hz => SOLFEGGIO.find(x => x.hz === hz)?.name || '';
const DEFAULTS = { tones: [528, 639, 432], tone: 528, settle: 60, secs: 9, voice: true, toneVol: 0.18 };

// ---------- Editors ----------
function personEditor(p = {}) {
  modal(c => h('div', h('h2', p.id ? 'Edit focus' : 'New love focus'),
    h('p.small', 'Write in the first person and the present tense, about how you feel and who you are being.'),
    form([
      { name: 'name', label: 'Their name', placeholder: 'Name' },
      { name: 'display', label: 'Name as it shows on your phone', placeholder: 'First Last', hint: 'Used on the message notifications on your board.' },
      { name: 'feel', label: 'How the relationship feels', type: 'textarea', rows: 3, placeholder: 'I feel loved, chosen and completely at ease with…', hint: 'This becomes your intention statement at the top of the page.' },
      { name: 'love', label: 'What I love about them', type: 'textarea', rows: 3, placeholder: 'Her laugh, how she…' },
      { name: 'vision', label: 'What it looks like when it is real', type: 'textarea', rows: 3, placeholder: 'We text every day, we…' },
    ], p, {
      onSubmit: async d => {
        if (!d.name) return toast('Add their name first');
        const rec = await db.put({ ...DEFAULTS, ...p, kind: 'person', ...d });
        c(); toast('Saved 💞');
        if (!p.id) location.hash = '#/focus/' + rec.id; else refresh();
      },
      extra: p.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { if (await confirmBox('Delete this focus page? Its affirmations, board and signs stay in the rest of the app.')) { await db.del(p.id); c(); location.hash = '#/focus'; } } }, '🗑 Delete') : null,
    })), { wide: true });
}

function affEditor(p, a = {}) {
  modal(c => h('div', h('h2', a.id ? 'Edit affirmation' : 'New affirmation'),
    form([{ name: 'text', label: 'Affirmation', type: 'textarea', rows: 3, placeholder: 'I am…', hint: 'About how you feel and who you are becoming. Present tense, believable.' }], a, {
      onSubmit: async d => { if (!d.text) return toast('Write it first'); await db.put({ area: 'love', fav: false, ...a, kind: 'affirmation', person: p.id, ...d }); c(); refresh(); },
      extra: a.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { await db.del(a.id); c(); refresh(); } }, '🗑 Delete') : null,
    })));
}

function textEditor(p, t = {}) {
  modal(c => h('div', h('h2', t.id ? 'Edit message' : 'Add a message'),
    h('p.small', 'Write it the way they would text you. It shows on your board as a visualization.'),
    form([
      { name: 'caption', label: 'Message', type: 'textarea', rows: 3, placeholder: 'Good morning ☀️ thinking about you' },
      { name: 'time', label: 'Time it arrives', placeholder: '8:02 AM', hint: 'With Live on, the message shows up on your board at this time each day.' },
      { name: 'from', label: 'Sent by', type: 'select', options: [{ value: 'them', label: p.name }, { value: 'me', label: 'Me (my reply, shown in the conversation view)' }], default: 'them' },
    ], t, {
      onSubmit: async d => { if (!d.caption) return toast('Write the message first'); await db.put({ area: 'love', ...t, kind: 'vision', type: 'text', person: p.id, ...d }); c(); refresh(); },
      extra: t.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { await db.del(t.id); c(); refresh(); } }, '🗑 Remove') : null,
    })));
}

function wordEditor(p, w = {}) {
  modal(c => h('div', h('h2', w.id ? 'Edit' : 'Add a word or phrase'),
    form([{ name: 'caption', label: 'Word or phrase', placeholder: 'Chosen' }], w, {
      onSubmit: async d => { if (!d.caption) return toast('Type a word first'); await db.put({ area: 'love', ...w, kind: 'vision', type: 'word', person: p.id, ...d }); c(); refresh(); },
      extra: w.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { if (w.blobKey) await db.blob.del(w.blobKey); await db.del(w.id); c(); refresh(); } }, '🗑 Remove') : null,
    })));
}

function signEditor(p, s = {}) {
  modal(c => h('div', h('h2', s.id ? 'Edit sign' : '✨ Log a sign'),
    form([
      { name: 'text', label: 'What happened', type: 'textarea', rows: 3, placeholder: `${p.name} texted first… I saw her name on a sign… a song came on…` },
      { name: 'date', label: 'Date', type: 'date', default: todayKey() },
    ], s, {
      onSubmit: async d => { if (!d.text) return toast('Describe the sign first'); await db.put({ ...s, kind: 'sign', person: p.id, ...d }); if (!s.id) await logActivity('win'); c(); toast('Logged. Momentum ✨'); refresh(); },
      extra: s.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { await db.del(s.id); c(); refresh(); } }, '🗑 Delete') : null,
    })));
}

// ---------- Import a pack (JSON written for you, kept out of the public code) ----------
export async function importPack(file, existing) {
  let pack;
  try { pack = JSON.parse(await file.text()); } catch { return toast('That file is not a valid pack'); }
  if (!pack?.person?.name) return toast('That file is not a love focus pack');
  const prev = existing.find(x => x.name.toLowerCase() === pack.person.name.toLowerCase());
  const p = await db.put({ ...DEFAULTS, ...(prev || {}), kind: 'person', ...pack.person, prompts: pack.prompts || prev?.prompts, scenes: pack.scenes || prev?.scenes, scriptPrompts: pack.scriptPrompts || prev?.scriptPrompts });
  const affs = new Set((await db.all('affirmation')).filter(a => a.person === p.id).map(a => a.text));
  // A pack can replace the earlier set of messages instead of adding to it
  if (pack.replaceTexts) for (const v of await db.all('vision')) if (v.person === p.id && v.type === 'text') await db.del(v.id);
  const viz = new Set((await db.all('vision')).filter(v => v.person === p.id).map(v => v.caption));
  let n = 0;
  // Large sets: star only the first dozen so Today and the general practice stay short
  const many = (pack.affirmations || []).length > 20;
  for (const [i, text] of (pack.affirmations || []).entries()) if (!affs.has(text)) { await db.put({ kind: 'affirmation', area: 'love', fav: !many || i < 12, person: p.id, text }); n++; }
  for (const text of pack.selfAffirmations || []) if (!affs.has(text)) { await db.put({ kind: 'affirmation', area: 'self', fav: false, person: p.id, self: true, text }); n++; }
  const base = Date.now(); // explicit, increasing timestamps keep same-minute messages in the order written
  for (const [i, t] of (pack.texts || []).entries()) { const [caption, time, from] = Array.isArray(t) ? t : [t.text, t.time, t.from]; if (pack.replaceTexts || !viz.has(caption)) { await db.put({ kind: 'vision', type: 'text', area: 'love', person: p.id, caption, time: time || '', from: from === 'me' ? 'me' : 'them', created: base + i }); n++; } }
  for (const w of pack.words || []) if (!viz.has(w)) { await db.put({ kind: 'vision', type: 'word', area: 'love', person: p.id, caption: w }); n++; }
  const signs = new Set((await db.all('sign')).filter(x => x.person === p.id).map(x => x.text));
  for (const sg of pack.signs || []) if (sg?.text && !signs.has(sg.text)) { await db.put({ kind: 'sign', person: p.id, text: sg.text, date: sg.date || todayKey() }); n++; }
  toast(`Imported ${p.name}: ${n} new items`);
  location.hash = '#/focus/' + p.id; refresh();
}

// ---------- Live tone for the ritual ----------
export function startTone(list, vol) {
  if (!list.length) return { stop() { }, resume() { }, next() { return 0; } };
  const AC = window.AudioContext || window.webkitAudioContext;
  setPlaybackSession();
  const ctx = trackContext(new AC()), osc = ctx.createOscillator(), g = ctx.createGain();
  let i = 0, stopped = false;
  osc.frequency.value = list[0]; osc.type = 'sine'; g.gain.value = 0;
  osc.connect(g).connect(ctx.destination); osc.start();
  g.gain.linearRampToValueAtTime(vol, ctx.currentTime + 3);
  ctx.resume?.().catch(() => { });
  return {
    resume() { if (ctx.state === 'suspended') ctx.resume().catch(() => { }); },
    next() { // fade out, change tone, fade back in
      if (stopped || list.length < 2) return list[i];
      i = (i + 1) % list.length; const t = ctx.currentTime;
      g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 1.5);
      osc.frequency.setValueAtTime(list[i], t + 1.5); g.gain.linearRampToValueAtTime(vol, t + 4);
      return list[i];
    },
    stop() { if (stopped || ctx.state === 'closed') return; stopped = true; try { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 1.2); setTimeout(() => ctx.close().catch(() => { }), 1500); } catch { } },
  };
}

export const shownName = p => p.display || p.name || '';
const initials = n => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
// One iPhone-style message notification
export const notif = (t, p) => h('div.notif',
  h('div.n-av', initials(shownName(p)), h('i')),
  h('div.n-body', h('div.n-top', h('b', shownName(p)), h('span', t._label ?? (t.time ? `Today, ${t.time}` : 'now'))), h('div.n-text', t.caption)));
export function phone(p, texts, { onAdd, onEdit, bg } = {}) {
  return h('div.notifs', { style: bg ? { backgroundImage: `linear-gradient(rgba(0,0,0,.25), rgba(0,0,0,.45)), url("${bg}")` } : {} },
    h('div.n-head', h('span.n-title', 'Messages'), h('span.tag.vz', '✨ Visualization')),
    h('div.thread', texts.length ? texts.map(t => onEdit ? h('div', { onclick: () => onEdit(t), style: { cursor: 'pointer' } }, notif(t, p)) : notif(t, p)) : h('p.small', { style: { textAlign: 'center' } }, 'No messages yet.')),
    onAdd ? h('div.row', { style: { justifyContent: 'center', marginTop: '10px' } }, h('button.btn.sm', { onclick: onAdd }, '＋ Message')) : null);
}

// iMessage-style conversation. `list` is oldest first (from liveOrder or staticOrder).
export function chat(p, list, { onAdd, onEdit, typing } = {}) {
  const rows = []; let prev = null;
  for (const t of list) {
    const gap = !prev || prev._today !== t._today || Math.abs((prev._ago ?? 0) - (t._ago ?? 0)) >= 60;
    if (gap && t.time) rows.push(h('div.c-time', h('b', t._today === false ? 'Yesterday' : 'Today'), ' ' + t.time));
    const b = h('div.c-msg.' + (t.from === 'me' ? 'me' : 'them') + (prev && prev.from === t.from && !gap ? '.join' : ''), t.caption);
    if (onEdit) { b.style.cursor = 'pointer'; b.onclick = () => onEdit(t); }
    rows.push(b); prev = t;
  }
  if (prev?.from === 'me') rows.push(h('div.c-delivered', 'Delivered'));
  if (typing) rows.push(h('div.c-msg.them.c-typing', h('i'), h('i'), h('i')));
  const thread = h('div.c-thread', rows.length ? rows : h('p.small', { style: { textAlign: 'center' } }, 'No messages yet.'));
  setTimeout(() => { thread.scrollTop = thread.scrollHeight; }, 0);
  return h('div.chat',
    h('div.c-head', h('span.c-back', '‹'), h('div.c-who', h('div.n-av', initials(shownName(p))), h('span', shownName(p), ' ›')), h('span.tag.vz', '✨ Visualization')),
    thread,
    h('div.c-bar', { onclick: onAdd || null, style: onAdd ? { cursor: 'pointer' } : {} }, h('span.c-plus', '+'), h('span.c-input', onAdd ? 'Add a message…' : 'iMessage')));
}

// ---------- Ritual player ----------
async function ritual(p, when) {
  const affs = (await db.all('affirmation')).filter(a => a.person === p.id);
  const texts = byTime(hers((await db.all('vision')).filter(v => v.person === p.id && v.type === 'text')));
  const prompts = (p.prompts?.[when]?.length ? p.prompts[when] : RITUAL_PROMPTS[when]).map(x => fill(x, p));
  const deck = shuffle(affs).slice(0, when === 'am' ? 8 : 6);
  const clips = await ownClips();
  const settle = p.settle || DEFAULTS.settle, secs = p.secs || DEFAULTS.secs;
  let voice = p.voice !== false;
  let timer, step = 0, done = false;
  await getPlayback();
  const tones = tonesOf(p);
  const tone = startTone(tones, p.toneVol || DEFAULTS.toneVol);
  const toneLbl = hz => hz ? `${hz} Hz · ${toneName(hz)} playing${tones.length > 1 ? ` (${tones.indexOf(hz) + 1} of ${tones.length})` : ''}` : '';
  const rot = tones.length > 1 ? setInterval(() => { const hz = tone.next(); setTimeout(() => { toneInfo.textContent = toneLbl(hz); }, 1500); }, (p.toneSecs || 45) * 1000) : null;
  const stage = openStage({ onClose: () => { clearTimeout(timer); clearInterval(rot); tone.stop(); sound?.close(); if (/\/(am|pm)$/.test(location.hash)) location.hash = '#/focus/' + p.id; else refresh(); } });
  stage.el.addEventListener('pointerdown', () => tone.resume());
  const toneInfo = h('div.small', toneLbl(tones[0]));
  const top = h('div.top', h('b', when === 'am' ? `☀️ Wake-up ritual · ${p.name}` : `🌙 Bedtime ritual · ${p.name}`), toneInfo);
  const body = h('div', { style: { width: '100%', maxWidth: '760px' } });
  const voiceBtn = h('button.btn', { onclick: () => { voice = !voice; voiceBtn.textContent = voice ? '🔊 Voice on' : '🔇 Voice off'; if (!voice) stopSpeaking(); } }, voice ? '🔊 Voice on' : '🔇 Voice off');
  const sound = playbackControls(stage, { tone: false }); // this ritual already plays its own tones
  const controls = h('div.controls', voiceBtn, sound.button, h('button.btn.primary', { onclick: () => next() }, 'Next ›'));
  stage.el.append(top, body, controls);

  const phases = [
    async () => {
      body.replaceChildren(h('div.breath'), h('div.big-text.serif', when === 'am' ? 'Breathe with the circle.' : 'Let the day go. Breathe with the circle.'),
        p.feel ? h('p.serif', { style: { fontSize: '1.2rem', opacity: .9, marginTop: '18px' } }, '“' + p.feel + '”') : null);
      if (voice && p.feel) await speak(p.feel);
      return settle;
    },
    ...deck.map((a, i) => async () => {
      body.replaceChildren(h('div.small', `${i + 1} of ${deck.length}`), h('div.big-text.serif', '“' + a.text + '”'));
      if (voice) await say(a, clips);
      return voice ? pauseAfter(a.text, true) : secs;
    }),
    ...(texts.length ? [async () => {
      const shown = shuffle(texts).slice(0, 4);
      const ph = phone(p, []); const thread = ph.querySelector('.thread'); thread.replaceChildren();
      body.replaceChildren(h('div.small', { style: { marginBottom: '10px' } }, 'Read them like they just arrived. Feel it.'), ph);
      for (const t of byTime(shown)) { if (stage.closed) return 0; thread.append(notif(t, p)); await new Promise(r => setTimeout(r, 2200)); }
      return 8;
    }] : []),
    async () => {
      const prompt = pick(prompts);
      const ta = h('textarea', { rows: 3, placeholder: 'One line is enough…', style: { width: '100%', fontSize: '1.05rem' } });
      body.replaceChildren(h('div.big-text.serif', { style: { fontSize: '1.5rem' } }, prompt), ta);
      controls.replaceChildren(h('button.btn', { onclick: () => finish('') }, 'Skip'), h('button.btn.primary', { onclick: () => finish(ta.value.trim(), prompt) }, 'Save & finish'));
      setTimeout(() => ta.focus(), 300);
      return 0; // waits for the person
    },
  ];

  async function finish(text, prompt) {
    if (done) return; done = true; clearTimeout(timer); clearInterval(rot); stopSpeaking(); tone.stop();
    if (text) await db.put({ kind: 'journal', type: when === 'am' ? 'script' : 'gratitude', person: p.id, text: `${prompt}\n${text}` });
    await logActivity(when === 'am' ? 'ritualAm' : 'ritualPm');
    body.replaceChildren(h('div.big-text.serif', when === 'am' ? 'Done. Carry that feeling into your day.' : 'Done. Sleep on it. It is already on its way.'));
    controls.replaceChildren(h('button.btn', { onclick: stage.close }, 'Close'), h('button.btn.primary', { onclick: () => { stage.close(); setTimeout(() => letGo(p), 80); } }, '🍃 Let it go'));
  }
  async function run() {
    if (stage.closed || done || step >= phases.length) return;
    const at = step;
    const wait = await phases[step]();
    if (stage.closed || done || at !== step || !wait) return;
    timer = setTimeout(next, wait * 1000);
  }
  function next() { clearTimeout(timer); stopSpeaking(); if (step < phases.length - 1) { step++; run(); } }
  run();
}

async function addImages(p, files) {
  let n = 0;
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    try { const blob = await resizeImage(f); const key = 'img-' + uid(); await db.blob.put(key, blob); await db.put({ kind: 'vision', type: 'image', blobKey: key, caption: '', area: 'love', person: p.id }); n++; } catch { toast('Could not read ' + f.name); }
  }
  if (n) { toast(`Added ${n} photo${n > 1 ? 's' : ''}`); refresh(); }
}

let tab = 'intention', boardView = 'notifs';

export async function render(root, params) {
  const people = (await db.all('person')).reverse();
  const packPick = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: e => e.target.files[0] && importPack(e.target.files[0], people) });
  if (!params[0] && people.length === 1) { location.replace('#/focus/' + people[0].id); return; }
  const p = people.find(x => x.id === params[0]);
  if (!p) {
    root.append(packPick, pageHeader('Love focus', 'A page for the relationship you are calling in.', h('button.btn', { onclick: () => packPick.click() }, '⬇ Import pack'), h('button.btn.primary', { onclick: () => personEditor() }, '＋ New focus')),
      people.length ? h('div.tiles', people.map(x => h('a.tile', { href: '#/focus/' + x.id }, h('div.ic', '💞'), h('b', x.name), h('span', x.feel || 'Open')))) :
        empty('💞', 'No focus yet', 'Name the person, how you want it to feel, and the app builds your affirmations, board and ritual around it.', h('button.btn.primary', { onclick: () => personEditor() }, '＋ New focus')));
    return;
  }
  if (params[1] === 'am' || params[1] === 'pm') setTimeout(() => ritual(p, params[1]), 0);

  const [allAffs, allViz, allSigns, days, journal, letters, clips] = await Promise.all([db.all('affirmation'), db.all('vision'), db.all('sign'), activityDays(), db.all('journal'), db.all('letter'), ownClips()]);
  const affs = allAffs.filter(a => a.person === p.id && !a.self), selfAffs = allAffs.filter(a => a.person === p.id && a.self);
  const viz = allViz.filter(v => v.person === p.id);
  const texts = byTime(viz.filter(v => v.type === 'text'));
  const signs = allSigns.filter(s => s.person === p.id).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.created - a.created);
  const counts = days[todayKey()] || {};
  const urls = {};
  for (const it of viz) if (it.blobKey) { const b = await db.blob.get(it.blobKey); if (b) urls[it.id] = blobUrl(it.blobKey, b); }
  const photo = viz.find(v => v.type === 'image' && urls[v.id]);
  const live = p.live !== false;
  const SOON = 5 * 60000;
  // Live timeline: re-render when the next message is due, and announce it
  const nextMs = live && tab === 'board' ? nextArrival(texts) : null;
  let liveTimer = null;
  if (nextMs !== null) {
    const fire = () => {
      if (document.querySelector('.modal-back, .stage')) { liveTimer = setTimeout(fire, 20000); return; }
      const fresh = liveOrder(texts).filter(t => t._ago < 2).pop();
      const y = window.scrollY;
      refresh().then(() => { window.scrollTo(0, y); if (fresh && fresh.from !== 'me') toast(`💬 ${shownName(p)}: ${fresh.caption}`, 4500); });
    };
    // Wake up five minutes early as well, so the typing dots can show before a message lands
    liveTimer = setTimeout(fire, nextMs > SOON + 1000 ? nextMs - SOON : nextMs);
  }
  let ritualStreak = 0; { const d = new Date(); if (!(days[todayKey(d)]?.ritualAm || days[todayKey(d)]?.ritualPm)) d.setDate(d.getDate() - 1); while (days[todayKey(d)]?.ritualAm || days[todayKey(d)]?.ritualPm) { ritualStreak++; d.setDate(d.getDate() - 1); } }

  const imgPick = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' }, onchange: e => addImages(p, [...e.target.files]) });
  const TABS = [['intention', '💞 Intention'], ['self', '🪞 Me'], ['affirm', `💬 Affirmations (${affs.length})`], ['board', '🖼️ Board'], ['ritual', '☀️ Ritual'], ['script', '✍️ Script'], ['scene', '🌙 Visualise'], ['letters', '💌 Letters'], ['signs', `✨ Signs (${signs.length})`]];

  const hero = h('div.hero.focus-hero',
    photo ? h('img.focus-photo', { src: urls[photo.id], alt: '' }) : null,
    h('div.row.between', h('div', h('div.small', 'Love focus'), h('h1', p.name)), h('span.streak', '🔥 ', `${ritualStreak} day ritual streak`)),
    p.feel ? h('p.aff.serif', '“' + p.feel + '”') : h('p.sub', 'Add how you want the relationship to feel.'),
    h('div.row',
      h('button.btn.primary', { onclick: () => ritual(p, 'am') }, (counts.ritualAm ? '✓ ' : '') + '☀️ Wake-up ritual'),
      h('button.btn.primary', { onclick: () => ritual(p, 'pm') }, (counts.ritualPm ? '✓ ' : '') + '🌙 Bedtime ritual'),
      h('button.btn', { onclick: () => letGo(p) }, '🍃 Let it go'),
      h('button.btn', { onclick: () => personEditor(p) }, '✎ Edit')));

  let body;
  if (tab === 'intention') {
    const sec = (t, v) => v ? h('div.card', h('h2', t), h('p.journal-entry', v)) : null;
    body = [sec('How it feels', p.feel), sec(`What I love about ${p.name}`, p.love), sec('What it looks like when it is real', p.vision),
      !p.love && !p.vision ? h('div.card', h('p.sub', 'Fill in what you love about them and what the relationship looks like. It feeds your scripting and visualisation.'), h('button.btn.sm', { onclick: () => personEditor(p) }, '✎ Fill in')) : null,
      tip('Framing affirmations around how you feel and who you are being keeps them believable and in your control, and it is the part that changes how you show up.',
        'Pair the feeling with one small, kind action toward the relationship each day.')];
  } else if (tab === 'affirm') {
    body = [h('div.row', { style: { marginBottom: '12px' } },
      h('button.btn.primary', { onclick: () => affs.length ? practice(shuffle(affs).slice(0, 15)) : toast('Add some first') }, affs.length > 15 ? '▶ Practise 15' : '▶ Practise'),
      affs.length > 15 ? h('button.btn', { onclick: () => practice(affs) }, `▶ All ${affs.length}`) : null,
      h('button.btn', { onclick: () => affEditor(p) }, '＋ New'),
      h('button.btn', { onclick: async () => { const have = new Set(affs.map(a => a.text)); let n = 0; for (const t of PERSON_AFFIRMATIONS) { const text = fill(t, p); if (!have.has(text)) { await db.put({ kind: 'affirmation', area: 'love', fav: true, person: p.id, text }); n++; } } toast(n ? `Added ${n} affirmations` : 'Already added'); refresh(); } }, '✨ Add starter set'),
      affs.length ? h('button.btn', { onclick: () => { const fav = affs.filter(a => a.fav), list = fav.length ? fav : affs; recordAff(p, list, Math.max(0, list.findIndex(a => !clips.get(a.id))), clips); } }, '🎙 Record in my voice') : null,
      h('a.btn', { href: '#/audio/sub/' + p.id }, '🎧 Make subliminal')),
    affs.length ? h('div.card', affs.map(a => affRow(p, a, affs, clips, x => affEditor(p, x))))
      : empty('💬', 'No affirmations yet', 'Add the starter set, or write your own.'),
    h('p.small', 'Tap 🎙 on any line to record it in your own voice. Your recordings play in the ritual and slideshow, and show up in the Audio studio and in Sleep mode under "My recordings".'),
    h('p.small', 'Tap 🎧 Make subliminal to hear these spoken under music and a tone, at any level from soft to subliminal, for as long as you like.')];
  } else if (tab === 'board') {
    const other = viz.filter(v => v.type !== 'text');
    const ordered = live ? liveOrder(texts) : staticOrder(texts);
    body = [imgPick, h('div.row', { style: { marginBottom: '12px' } },
      h('button.btn', { onclick: () => imgPick.click() }, '＋ Photos'), h('button.btn', { onclick: () => wordEditor(p) }, '＋ Word'), h('button.btn', { onclick: () => textEditor(p) }, '＋ Message'),
      !texts.length ? h('button.btn', { onclick: async () => { for (const [caption, time] of STARTER_TEXTS) await db.put({ kind: 'vision', type: 'text', area: 'love', person: p.id, caption, time, from: 'them' }); refresh(); } }, '✨ Add starter messages') : null,
      hers(texts).length ? h('button.btn', { onclick: () => lockScreen(p, texts, photo && urls[photo.id]) }, '🔒 Lock screen') : null,
      viz.length ? h('button.btn.primary', { onclick: () => movie(p, viz, urls, [...affs, ...selfAffs]) }, '▶ Slideshow') : null),
    h('div.chips', [['notifs', '🔔 Notifications'], ['chat', '💬 Conversation'], ['collage', '🧩 Collage']].map(([id, label]) => h('button.chip' + (boardView === id ? '.on' : ''), { onclick: () => { boardView = id; refresh(); } }, label)),
      h('button.chip' + (live ? '.on' : ''), { title: 'Messages arrive at their real times through the day', onclick: async () => { p.live = !live; await db.put(p); refresh(); } }, live ? '🕒 Live: on' : '🕒 Live: off')),
    live && nextMs !== null ? h('p.small', { style: { marginTop: '-4px' } }, 'Live: each message arrives at its own time. The board updates by itself while it is open.') : null,
    boardView === 'collage'
      ? collage(p, other, urls, { onEditWord: it => wordEditor(p, it), onAddPhoto: () => imgPick.click(), onAddWord: () => wordEditor(p) })
      : h('div.grid.two', h('div', boardView === 'chat'
      ? chat(p, ordered, { onAdd: () => textEditor(p), onEdit: t => textEditor(p, t), typing: live && nextMs !== null && nextMs <= SOON && liveOrder(texts).find(t => t._ago < 3000)?.from !== 'me' })
      : phone(p, hers(ordered).reverse(), { onAdd: () => textEditor(p), onEdit: t => textEditor(p, t), bg: photo && urls[photo.id] })),
      h('div', other.length ? h('div.board.board-2', other.map(it => it.type === 'word' ? h('div.pin.word.serif', { onclick: () => wordEditor(p, it) }, it.caption)
        : h('div.pin', { onclick: async () => { if (await confirmBox('Remove this photo?')) { await db.blob.del(it.blobKey); await db.del(it.id); refresh(); } } }, urls[it.id] ? h('img', { src: urls[it.id], alt: '', loading: 'lazy' }) : h('div.small', { style: { padding: '30px 10px' } }, 'Syncing…'))))
        : empty('🖼️', 'Add photos and words', 'Photos of the two of you, places you will go, words for how it feels.'))),
    h('p.small', 'Messages are marked as a visualization: they are you picturing the texts arriving, not real messages.')];
  } else if (tab === 'ritual') {
    const set = async (k, v) => { p[k] = v; await db.put(p); };
    const prompts = (w) => (p.prompts?.[w]?.length ? p.prompts[w] : RITUAL_PROMPTS[w]).map(x => fill(x, p));
    body = [h('div.grid.two',
      ['am', 'pm'].map(w => h('div.card', h('div.row.between', h('h2', w === 'am' ? '☀️ Wake-up' : '🌙 Bedtime'), h('span.tag' + (counts[w === 'am' ? 'ritualAm' : 'ritualPm'] ? '.ok' : ''), counts[w === 'am' ? 'ritualAm' : 'ritualPm'] ? 'Done today' : 'Not yet')),
        h('ol.small', h('li', `Breathe ${Math.round((p.settle || 60) / 60 * 10) / 10} min with ${tonesOf(p).length ? tonesOf(p).join(', ') + ' Hz' : 'silence'} and your intention`), h('li', `${Math.min(affs.length, w === 'am' ? 8 : 6)} affirmations, read aloud`), hers(texts).length ? h('li', `Read ${Math.min(4, hers(texts).length)} messages from ${p.name}`) : null, h('li', 'One-line journal prompt')),
        h('p.small', h('b', 'Prompts: '), prompts(w).join(' · ')),
        h('button.btn.primary', { onclick: () => ritual(p, w) }, '▶ Start')))),
    h('div.card', h('h2', 'Settings'),
      h('label.field', h('span.lbl', 'Breathing at the start (seconds): ', h('b', { id: 'settle-out' }, p.settle || 60)), h('input', { type: 'range', min: 20, max: 300, step: 10, value: p.settle || 60, oninput: e => { document.getElementById('settle-out').textContent = e.target.value; }, onchange: e => set('settle', +e.target.value) })),
      h('label.field', h('span.lbl', 'Seconds per affirmation: ', h('b', { id: 'secs-out2' }, p.secs || 9)), h('input', { type: 'range', min: 5, max: 20, step: 1, value: p.secs || 9, oninput: e => { document.getElementById('secs-out2').textContent = e.target.value; }, onchange: e => set('secs', +e.target.value) })),
      h('label.field', h('span.lbl', 'Tones (tap to turn on or off, they play in this order)'),
        h('div.freqs', SOLFEGGIO.map(x => h('button.freq' + (tonesOf(p).includes(x.hz) ? '.on' : ''), { type: 'button', onclick: async () => { const cur = tonesOf(p); p.tones = cur.includes(x.hz) ? cur.filter(v => v !== x.hz) : [...cur, x.hz]; p.tone = p.tones[0] || 0; await db.put(p); refresh(); } }, h('b', x.hz + ' Hz'), h('span', x.name))))),
      h('label.field', h('span.lbl', 'Switch tone every (seconds): ', h('b', { id: 'tsecs-out' }, p.toneSecs || 45)), h('input', { type: 'range', min: 20, max: 180, step: 5, value: p.toneSecs || 45, oninput: e => { document.getElementById('tsecs-out').textContent = e.target.value; }, onchange: e => set('toneSecs', +e.target.value) })),
      h('label.field', h('span.lbl', 'Tone volume'), h('input', { type: 'range', min: 0.02, max: 0.5, step: 0.01, value: p.toneVol || DEFAULTS.toneVol, onchange: e => set('toneVol', +e.target.value) })),
      h('label.row', h('input', { type: 'checkbox', checked: p.voice !== false, onchange: e => set('voice', e.target.checked) }), ' Read affirmations aloud (uses your voice from Settings)')),
    journal.some(j => j.person === p.id) ? h('div.card', h('h2', 'Recent ritual journal'), journal.filter(j => j.person === p.id).slice(0, 5).map(j => h('div.list-item', h('div.body', h('span.small', fmtDate(j.created)), h('div.journal-entry', j.text))))) : null];
  } else if (tab === 'self') {
    body = selfTab(p, selfAffs, clips, { onEdit: a => affEditor(p, a), onNew: () => affEditor(p, { self: true, area: 'self' }), practise: practice });
  } else if (tab === 'script') {
    body = scriptTab(p, journal);
  } else if (tab === 'scene') {
    body = sceneTab(p);
  } else if (tab === 'letters') {
    body = lettersTab(p, letters);
  } else {
    const week = signs.filter(s => (Date.now() - new Date((s.date || todayKey()) + 'T12:00')) < 7 * 864e5).length;
    body = [h('div.row', { style: { marginBottom: '12px' } }, h('button.btn.primary', { onclick: () => signEditor(p) }, '＋ Log a sign'), h('span.tag', `${week} this week`), h('span.tag', `${signs.length} total`)),
      signs.length ? h('div.card', signs.map(s => h('div.list-item', { onclick: () => signEditor(p, s), style: { cursor: 'pointer' } }, h('div.body', h('span.small', s.date ? fmtDate(s.date + 'T12:00') : ''), h('div.title', s.text)))))
        : empty('✨', 'No signs yet', `Note every synchronicity: ${p.name} texting first, her name showing up, a song, a dream. Watching them add up builds belief.`, h('button.btn.primary', { onclick: () => signEditor(p) }, '＋ Log a sign'))];
  }

  root.append(packPick,
    h('div.row.between', { style: { marginBottom: '10px' } }, people.length > 1 ? h('a.small', { href: '#/focus' }, '‹ All focus pages') : h('span'), h('button.btn.sm', { onclick: () => packPick.click() }, '⬇ Import pack')),
    hero,
    h('div.chips', TABS.map(([id, label]) => h('button.chip' + (tab === id ? '.on' : ''), { onclick: () => { tab = id; refresh(); } }, label))),
    body);
  return () => clearTimeout(liveTimer);
}
