// Shared building blocks for the goal focus pages (Trader focus, Quit nicotine).
// Records: a 'goal' record per page (fixed id 'goal-<id>'), affirmations tagged with `goal`,
// daily 'checkin' records with fixed ids so two synced devices never duplicate a day.
import { h, modal, form, toast, empty, shuffle, pick, confirmBox } from '../ui.js';
import { db, logActivity, todayKey } from '../db.js';
import { openStage, speak, stopSpeaking } from '../stage.js';
import { getPlayback, playbackControls, pauseAfter } from '../playback.js';
import { practice } from './affirm.js';
import { refresh } from '../app.js';

// Load the page's settings record, creating it (and the starter affirmations) on first open.
export async function loadGoal(id, defaults, starterAffs, area) {
  let g = await db.get('goal-' + id);
  if (!g) {
    g = await db.put({ ...defaults, id: 'goal-' + id, kind: 'goal', goal: id });
    await addStarter(id, starterAffs, area, true);
  }
  return g;
}

async function addStarter(goal, list, area, first) {
  const have = new Set((await db.all('affirmation')).filter(a => a.goal === goal).map(a => a.text));
  const base = Date.now(); let n = 0;
  // Fixed ids keep two devices that both seed from creating duplicates when they sync.
  for (const [i, text] of list.entries()) if (!have.has(text)) { await db.put({ id: `aff-${goal}-${i}`, kind: 'affirmation', area, goal, fav: first && i < 3, text, created: base - i }); n++; }
  return n;
}

export const saveGoal = g => db.put(g);

// ---------- Small inputs ----------
// Single choice (or multiple when multi=true) as large tappable buttons. Writes into state[key].
export function choice(state, key, opts, multi = false) {
  const wrap = h('div.g-choice');
  const draw = () => wrap.replaceChildren(...opts.map(o => {
    const [v, label] = Array.isArray(o) ? o : [o, o];
    const on = multi ? (state[key] || []).includes(v) : state[key] === v;
    return h('button.g-opt' + (on ? '.on' : ''), { type: 'button', onclick: () => {
      if (multi) { const cur = state[key] || []; state[key] = cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v]; }
      else state[key] = on ? undefined : v;
      draw();
    } }, label);
  }));
  draw();
  return wrap;
}

// fields: [{ name, label, hint, type: 'choice'|'multi'|'text'|'textarea'|'number', options, placeholder }]
export function checkinModal({ title, intro, goal, type, date = todayKey(), fields, existing, onSaved }) {
  const st = { ...(existing || {}) };
  const input = f => {
    if (f.type === 'choice' || f.type === 'multi') return choice(st, f.name, f.options, f.type === 'multi');
    const common = { placeholder: f.placeholder || '', oninput: e => { st[f.name] = f.type === 'number' ? (e.target.value === '' ? undefined : Number(e.target.value)) : e.target.value; } };
    if (f.type === 'textarea') return h('textarea', { ...common, rows: f.rows || 2 }, st[f.name] || '');
    return h('input', { ...common, type: 'text', inputmode: f.type === 'number' ? 'decimal' : null, value: st[f.name] ?? '' });
  };
  modal(c => h('div', h('h2', title), intro ? h('p.small', intro) : null,
    fields.map(f => h('div.field.g-field', h('span.lbl', f.label), f.hint ? h('span.hint', f.hint) : null, input(f))),
    h('div.row.end', h('button.btn.primary', { onclick: async () => {
      const rec = await db.put({ ...st, id: `ci-${goal}-${type}-${date}`, kind: 'checkin', goal, type, date });
      if (!existing) await logActivity('checkin');
      c(); toast('Checked in ✓');
      if (!(await onSaved?.(rec))) refresh();
    } }, existing ? 'Save changes' : 'Save check-in'))), { wide: true });
}

export async function checkins(goal) {
  const all = (await db.all('checkin')).filter(x => x.goal === goal);
  const by = {}; for (const c of all) by[`${c.type}|${c.date}`] = c;
  return { all, get: (type, date = todayKey()) => by[`${type}|${date}`] };
}

// Consecutive days (ending today, or yesterday if today is not done yet) where has(dateKey) is true
export function dayStreak(has) {
  let n = 0; const d = new Date();
  if (!has(todayKey(d))) d.setDate(d.getDate() - 1);
  while (has(todayKey(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

// A strip of the last n days. status(dateKey) returns '', 'ok', 'mid' or 'bad'.
export function dayStrip(n, status, title) {
  const cells = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(); d.setDate(d.getDate() - i); const k = todayKey(d);
    const s = status(k);
    cells.push(h('div.g-day' + (s ? '.' + s : '') + (i === 0 ? '.today' : ''), { title: k }, h('b', d.toLocaleDateString(undefined, { weekday: 'narrow' })), h('span', d.getDate())));
  }
  return h('div', title ? h('div.small', { style: { marginBottom: '6px' } }, title) : null, h('div.g-strip', cells));
}

export const tabs = (list, cur, set) => h('div.chips', list.map(([id, label]) => h('button.chip' + (cur === id ? '.on' : ''), { onclick: () => set(id) }, label)));

// ---------- Affirmations tab ----------
function affEditor(goal, area, a = {}) {
  modal(c => h('div', h('h2', a.id ? 'Edit affirmation' : 'New affirmation'),
    form([{ name: 'text', label: 'Affirmation', type: 'textarea', rows: 3, placeholder: 'I am…', hint: 'Present tense, about who you are being. If it feels false, try "I am becoming…" or "I am learning to…".' }], a, {
      onSubmit: async d => { if (!d.text) return toast('Write it first'); await db.put({ area, fav: false, ...a, kind: 'affirmation', goal, ...d }); c(); refresh(); },
      extra: a.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { await db.del(a.id); c(); refresh(); } }, '🗑 Delete') : null,
    })));
}

export function affTab(goal, area, affs, starter) {
  const missing = starter.some(t => !affs.some(a => a.text === t));
  return [h('div.row', { style: { marginBottom: '12px' } },
    h('button.btn.primary', { onclick: () => affs.length ? practice(shuffle(affs).slice(0, 15)) : toast('Add some first') }, affs.length > 15 ? '▶ Practise 15' : '▶ Practise'),
    affs.length > 15 ? h('button.btn', { onclick: () => practice(affs) }, `▶ All ${affs.length}`) : null,
    h('button.btn', { onclick: () => affEditor(goal, area) }, '＋ New'),
    missing ? h('button.btn', { onclick: async () => { const n = await addStarter(goal, starter, area, false); toast(n ? `Added ${n} affirmations` : 'Already added'); refresh(); } }, '✨ Restore starter set') : null),
  affs.length ? h('div.card', affs.map(a => h('div.list-item',
    h('div.body', h('div.title.serif', a.text)),
    h('button.icon-btn' + (a.fav ? '.on' : ''), { title: a.fav ? 'Shown on Today' : 'Show on Today', 'aria-label': 'Favourite', onclick: async () => { a.fav = !a.fav; await db.put(a); refresh(); } }, a.fav ? '★' : '☆'),
    h('button.icon-btn', { title: 'Speak', 'aria-label': 'Speak', onclick: () => { stopSpeaking(); speak(a.text); } }, '🔊'),
    h('button.icon-btn', { title: 'Edit', 'aria-label': 'Edit', onclick: () => affEditor(goal, area, a) }, '✎'))))
    : empty('💬', 'No affirmations yet', 'Write your own or restore the starter set.'),
  h('p.small', 'Starred ones also show up on Today and in the main Affirm practice. For an audio track, open 🎧 Audio and add them with ✨ AI voice.')];
}

// ---------- Simple list of short items (rules, reasons) ----------
export function itemEditor({ kind, goal, title, label, placeholder, hint, item = {} }) {
  modal(c => h('div', h('h2', item.id ? 'Edit' : title),
    form([{ name: 'text', label, type: 'textarea', rows: 2, placeholder, hint }], item, {
      onSubmit: async d => { if (!d.text) return toast('Write it first'); await db.put({ ...item, kind, goal, ...d }); c(); refresh(); },
      extra: item.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { if (await confirmBox('Delete this?')) { await db.del(item.id); c(); refresh(); } } }, '🗑 Delete') : null,
    })));
}

// ---------- Guided session (breath, affirmations spoken, a list to read, one-line prompt) ----------
export async function session({ title, intro, affs, count = 6, secs = 9, settle = 40, list, listTitle, prompts, goal, journalType = 'script', activity, doneText }) {
  const deck = shuffle(affs).slice(0, count);
  let voice = (await db.kv.get('affirmSettings', { voice: false })).voice !== false;
  let timer, step = 0, done = false;
  await getPlayback();
  const stage = openStage({ onClose: () => { clearTimeout(timer); sound.close(); refresh(); } });
  const sound = playbackControls(stage);
  const body = h('div', { style: { width: '100%', maxWidth: '760px' } });
  const voiceBtn = h('button.btn', { onclick: () => { voice = !voice; voiceBtn.textContent = voice ? '🔊 Voice on' : '🔇 Voice off'; if (!voice) stopSpeaking(); } }, voice ? '🔊 Voice on' : '🔇 Voice off');
  const controls = h('div.controls', voiceBtn, sound.button, h('button.btn.primary', { onclick: () => next() }, 'Next ›'));
  stage.el.append(h('div.top', h('b', title)), body, controls);
  const phases = [
    async () => {
      body.replaceChildren(h('div.breath'), h('div.big-text.serif', 'Breathe with the circle.'), intro ? h('p.serif', { style: { fontSize: '1.2rem', opacity: .9, marginTop: '18px' } }, '“' + intro + '”') : null);
      if (voice && intro) await speak(intro);
      return settle;
    },
    ...deck.map((a, i) => async () => {
      body.replaceChildren(h('div.small', `${i + 1} of ${deck.length}`), h('div.big-text.serif', '“' + a.text + '”'));
      if (voice) await speak(a.text);
      return pauseAfter(a.text, voice);
    }),
    ...(list?.length ? [async () => {
      body.replaceChildren(h('div.small', { style: { marginBottom: '10px' } }, listTitle), h('ol.g-stage-list', list.map(t => h('li', t))));
      return Math.min(60, 8 + list.length * 4);
    }] : []),
    async () => {
      const prompt = pick(prompts);
      const ta = h('textarea', { rows: 3, placeholder: 'One line is enough…', style: { width: '100%', fontSize: '1.05rem' } });
      body.replaceChildren(h('div.big-text.serif', { style: { fontSize: '1.5rem' } }, prompt), ta);
      controls.replaceChildren(sound.button, h('button.btn', { onclick: () => finish('') }, 'Skip'), h('button.btn.primary', { onclick: () => finish(ta.value.trim(), prompt) }, 'Save & finish'));
      return 0;
    },
  ];
  async function finish(text, prompt) {
    if (done) return; done = true; clearTimeout(timer); stopSpeaking();
    if (text) await db.put({ kind: 'journal', type: journalType, goal, text: `${prompt}\n${text}` });
    await logActivity(activity);
    body.replaceChildren(h('div.big-text.serif', doneText || 'Done. Carry that feeling with you.'));
    controls.replaceChildren(h('button.btn.primary', { onclick: stage.close }, 'Close'));
  }
  async function run() {
    if (stage.closed || done || step >= phases.length) return;
    const at = step; const wait = await phases[step]();
    if (stage.closed || done || at !== step || !wait) return;
    timer = setTimeout(next, wait * 1000);
  }
  function next() { clearTimeout(timer); stopSpeaking(); if (step < phases.length - 1) { step++; run(); } }
  run();
  return stage;
}

// Countdown on a stage element; calls onTick(secondsLeft) and resolves when it hits 0 or the stage closes.
export function countdown(stage, secs, onTick) {
  return new Promise(res => {
    const end = Date.now() + secs * 1000;
    const tick = () => {
      if (stage.closed) return res(false);
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      onTick(left);
      if (left <= 0) return res(true);
      setTimeout(tick, 250);
    };
    tick();
  });
}
export const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
