// Extra Love focus tools: lock screen mode, photo collage, slideshow with sound,
// scripting journal and guided visualisation. Templates here are generic ({name} is filled in
// from the person's own data); anything personal comes from their imported pack.
import { h, modal, toast, confirmBox, tip, shuffle, pick, fmtDate } from '../ui.js';
import { db, uid, logActivity, todayKey } from '../db.js';
import { openStage, speak, stopSpeaking } from '../stage.js';
import { playbackNow } from '../playback.js';
import { getAiOn, prepare, playClip } from '../tts.js';
import { startRecording } from '../audio-engine.js';
import { refresh } from '../app.js';
import { notif, hers, byTime, liveOrder, startTone, tonesOf, fill, shownName } from './focus.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
// replaceChildren that skips empty values (the native one prints null as text)
const setKids = (el, ...kids) => el.replaceChildren(...kids.flat().filter(k => k !== null && k !== undefined && k !== false));

// ---------------------------------------------------------------------------------------------
// 1. Lock screen mode: a full-screen iPhone-style lock screen to screenshot as a wallpaper
// ---------------------------------------------------------------------------------------------
const agoLabel = m => m < 1 ? 'now' : m < 60 ? `${Math.round(m)}m ago` : `${Math.floor(m / 60)}h ago`;

export async function lockScreen(p, texts, bg) {
  const her = hers(texts);
  if (!her.length) return toast('Add some messages to the board first');
  const o = { clock: true, n: 4, random: null, ...(await db.kv.get('lockOpts', {})) };
  o.random = null;
  const el = h('div.lock');
  if (bg) el.style.backgroundImage = `linear-gradient(rgba(0,0,0,.18), rgba(0,0,0,.5)), url("${bg}")`;
  const time = h('div.lk-time'), date = h('div.lk-date'), stack = h('div.lk-stack');
  const head = h('div.lk-head', h('div.lk-pad', '🔒'), date, time);
  const foot = h('div.lk-foot', h('span.lk-btn', '🔦'), h('span.lk-mark', '✨ vision'), h('span.lk-btn', '📷'));

  const drawClock = () => {
    const d = new Date();
    time.textContent = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }).replace(/\s?[AP]M/i, '');
    date.textContent = d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  };
  const drawStack = () => {
    let list;
    if (o.random) list = o.random.slice(0, o.n).map((t, i) => ({ ...t, _label: agoLabel([0, 2, 9, 24, 47, 68][i] ?? 90) }));
    else if (p.live !== false) list = liveOrder(her).slice(-o.n).reverse().map(t => ({ ...t, _label: agoLabel(t._ago) }));
    else list = byTime(her).slice(-o.n).reverse().map((t, i) => ({ ...t, _label: agoLabel([0, 2, 9, 24, 47, 68][i] ?? 90) }));
    stack.replaceChildren(...list.map(t => notif(t, p)));
    // Drop the oldest ones until the stack fits the screen
    while (stack.children.length > 1 && stack.scrollHeight > stack.clientHeight + 1) stack.lastElementChild.remove();
  };
  const draw = () => { el.classList.toggle('no-clock', !o.clock); clockBtn.textContent = o.clock ? '🕘 Clock: on' : '🕘 Clock: off'; drawClock(); drawStack(); db.kv.set('lockOpts', { clock: o.clock, n: o.n }); };

  const stop = e => e.stopPropagation();
  const clockBtn = h('button.chip', { onclick: e => { stop(e); o.clock = !o.clock; draw(); } }, '');
  const ui = h('div.lk-ui', { onclick: stop },
    h('div.chips', { style: { justifyContent: 'center', flexWrap: 'wrap', margin: 0 } },
      clockBtn,
      h('button.chip', { onclick: () => { o.n = clamp(o.n - 1, 1, 7); draw(); } }, '− Fewer'),
      h('button.chip', { onclick: () => { o.n = clamp(o.n + 1, 1, 7); draw(); } }, '＋ More'),
      h('button.chip', { onclick: () => { o.random = shuffle(her); draw(); } }, '🔀 Shuffle'),
      h('button.chip.on', { onclick: () => close() }, '✕ Close')),
    h('p.small', 'Tap the screen to hide these buttons, then take a screenshot. For a wallpaper, turn the clock off so your real clock shows instead.'));

  const tick = setInterval(() => { drawClock(); if (!o.random) drawStack(); }, 20000);
  const key = e => { if (e.key === 'Escape') close(); };
  function close() { clearInterval(tick); document.removeEventListener('keydown', key); el.remove(); }
  document.addEventListener('keydown', key);
  el.addEventListener('click', () => el.classList.toggle('clean'));
  el.append(head, stack, foot, ui);
  document.body.append(el);
  draw();
  await logActivity('vision');
}

// ---------------------------------------------------------------------------------------------
// 2. Collage: drag photos and words anywhere, with frames and glow
// ---------------------------------------------------------------------------------------------
const FRAMES = ['polaroid', 'glow', 'gold', 'plain'];
const WORD_STYLES = ['glow', 'gold', 'pink', 'plain'];
// Tidy starting layout: photos in two columns up top, words in rows underneath
const autoLayout = list => {
  const photos = list.filter(it => it.type === 'image'), words = list.filter(it => it.type !== 'image');
  const pRows = Math.ceil(photos.length / 2), wRows = Math.ceil(words.length / 2);
  const split = !photos.length ? 0 : !words.length ? 100 : clamp(100 - wRows * 11 - 6, 45, 78);
  const out = new Map();
  photos.forEach((it, i) => { const row = Math.floor(i / 2), last = i === photos.length - 1 && photos.length % 2;
    out.set(it.id, { x: last ? 50 : 28 + (i % 2) * 44, y: split * (row + 0.5) / pRows + 1, r: [-5, 4, 3, -4, 6, -3][i % 6], w: pRows > 2 ? 24 : pRows === 2 ? 30 : 40, z: i + 1 }); });
  words.forEach((it, i) => { const row = Math.floor(i / 2), last = i === words.length - 1 && words.length % 2;
    out.set(it.id, { x: last ? 50 : 27 + (i % 2) * 46, y: split + (100 - split) * (row + 0.5) / Math.max(1, wRows), r: [-3, 2, 3, -2][i % 4], w: clamp(494 / Math.max(6, it.caption.length), 20, 47), z: photos.length + i + 1 }); });
  return out;
};

export function collage(p, items, urls, { onEditWord, onAddPhoto, onAddWord } = {}) {
  const list = items.filter(it => it.type === 'word' || (it.type === 'image' && urls[it.id]));
  const box = h('div.collage');
  let sel = null, selEl = null, topZ = Math.max(0, ...list.map(it => it.pos?.z || 0));
  const els = new Map();

  const place = (el, it) => {
    const q = it.pos;
    el.style.left = q.x + '%'; el.style.top = q.y + '%'; el.style.zIndex = q.z || 1;
    el.style.transform = `translate(-50%, -50%) rotate(${q.r || 0}deg)`;
    if (it.type === 'image') el.style.width = q.w + '%'; else el.style.fontSize = (q.w * 0.17) + 'cqw';
    el.className = 'cg-item ' + (it.type === 'image' ? 'cg-photo f-' + (it.frame || 'polaroid') : 'cg-word serif w-' + (it.frame || 'glow')) + (it === sel ? ' sel' : '');
  };
  const save = it => db.put(it).catch(e => console.warn(e));
  const select = (it, el) => { const prev = selEl, prevIt = sel; sel = it; selEl = el; if (prev && prevIt) place(prev, prevIt); if (el) place(el, it); bar.style.visibility = it ? 'visible' : 'hidden'; editBtn.style.display = it?.type === 'word' ? '' : 'none'; };

  const auto = autoLayout(list);
  list.forEach(it => {
    if (!it.pos) it.pos = auto.get(it.id);
    const el = it.type === 'image' ? h('div', h('img', { src: urls[it.id], alt: '', draggable: false }), it.caption ? h('span.cg-cap', it.caption) : null) : h('div', it.caption);
    els.set(it.id, el); place(el, it);
    el.addEventListener('pointerdown', e => {
      e.preventDefault(); e.stopPropagation();
      select(it, el);
      try { el.setPointerCapture(e.pointerId); } catch { }
      const rect = box.getBoundingClientRect(), start = { px: e.clientX, py: e.clientY, x: it.pos.x, y: it.pos.y };
      let moved = false;
      const move = ev => {
        const dx = (ev.clientX - start.px) / rect.width * 100, dy = (ev.clientY - start.py) / rect.height * 100;
        if (Math.abs(dx) + Math.abs(dy) > 0.6) moved = true;
        it.pos.x = clamp(start.x + dx, 3, 97); it.pos.y = clamp(start.y + dy, 3, 97); place(el, it);
      };
      const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); if (moved) save(it); };
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
    box.append(el);
  });
  box.addEventListener('pointerdown', () => select(null, null));

  const act = fn => () => { if (!sel) return; fn(sel); place(selEl, sel); save(sel); };
  const editBtn = h('button.btn.sm', { onclick: () => sel && onEditWord?.(sel) }, '✎ Edit');
  const bar = h('div.cg-bar', { style: { visibility: 'hidden' } },
    h('button.btn.sm', { title: 'Smaller', onclick: act(it => { it.pos.w = clamp(it.pos.w - 4, 10, 90); }) }, '−'),
    h('button.btn.sm', { title: 'Bigger', onclick: act(it => { it.pos.w = clamp(it.pos.w + 4, 10, 90); }) }, '＋'),
    h('button.btn.sm', { title: 'Tilt left', onclick: act(it => { it.pos.r = (it.pos.r || 0) - 6; }) }, '↺'),
    h('button.btn.sm', { title: 'Tilt right', onclick: act(it => { it.pos.r = (it.pos.r || 0) + 6; }) }, '↻'),
    h('button.btn.sm', { onclick: act(it => { const set = it.type === 'image' ? FRAMES : WORD_STYLES; it.frame = set[(set.indexOf(it.frame || set[0]) + 1) % set.length]; }) }, '🖼 Style'),
    h('button.btn.sm', { onclick: act(it => { it.pos.z = ++topZ; }) }, '⬆ Front'),
    editBtn);

  const full = h('button.btn.sm', { onclick: () => { const on = wrap.classList.toggle('full'); full.textContent = on ? '✕ Close' : '⛶ Full screen'; select(null, null); } }, '⛶ Full screen');
  const wrap = h('div.cg-wrap',
    h('div.row', { style: { marginBottom: '8px', justifyContent: 'center' } },
      onAddPhoto ? h('button.btn.sm', { onclick: onAddPhoto }, '＋ Photos') : null,
      onAddWord ? h('button.btn.sm', { onclick: onAddWord }, '＋ Word') : null,
      list.length ? h('button.btn.sm', { onclick: async () => { if (!await confirmBox('Put everything back in a tidy layout?', 'Reset')) return; const tidy = autoLayout(list); list.forEach(it => { it.pos = tidy.get(it.id); place(els.get(it.id), it); save(it); }); } }, '↺ Tidy up') : null,
      full),
    list.length ? box : h('div.collage.cg-empty', h('p.small', 'Add photos and words, then drag them anywhere.')),
    bar,
    list.length ? h('p.small', { style: { textAlign: 'center' } }, 'Drag to move. Tap one to resize, tilt, restyle or bring it to the front.') : null);
  return wrap;
}

// ---------------------------------------------------------------------------------------------
// 3. Slideshow with sound: photos, words and messages fading in over one or two minutes
// ---------------------------------------------------------------------------------------------
const SOUNDS = [['both', '🎵 + 🗣 Tone and voice'], ['tone', '🎵 Tone only'], ['voice', '🗣 Voice only'], ['none', '🔇 Silent']];

export async function movie(p, viz, urls, affs) {
  const items = viz.filter(v => v.from !== 'me' && (v.type !== 'image' || urls[v.id]));
  if (!items.length) return toast('Add photos, words or messages to the board first');
  const o = { mins: 1, sound: 'both', ...(await db.kv.get('movieOpts', {})) };
  modal(c => {
    const group = (key, opts) => { const row = h('div.chips'); const draw = () => row.replaceChildren(...opts.map(([v, l]) => h('button.chip' + (o[key] === v ? '.on' : ''), { type: 'button', onclick: () => { o[key] = v; draw(); } }, l))); draw(); return row; };
    return h('div.stack', h('h2', '▶ Slideshow'),
      h('p.small', 'Your photos, words and messages fade in one after another. Headphones make it better.'),
      h('label.field', h('span.lbl', 'Length'), group('mins', [[1, '1 minute'], [2, '2 minutes'], [5, '5 minutes']])),
      h('label.field', h('span.lbl', 'Sound'), group('sound', SOUNDS)),
      h('p.small', 'Voice reads your affirmations for this person, using the voice chosen in Settings.'),
      h('div.row.end', h('button.btn.primary', { onclick: async () => { await db.kv.set('movieOpts', o); c(); play(p, items, urls, affs, o); } }, '▶ Start')));
  });
}

function play(p, items, urls, affs, o) {
  const total = o.mins * 60, per = clamp(total / items.length, 4.5, 8), count = Math.max(1, Math.round(total / per));
  let deck = []; while (deck.length < count) deck = deck.concat(shuffle(items)); deck = deck.slice(0, count);
  const wantTone = o.sound === 'both' || o.sound === 'tone', wantVoice = (o.sound === 'both' || o.sound === 'voice') && affs.length > 0;
  let i = -1, timer, rot, ended = false;
  const tones = tonesOf(p).length ? tonesOf(p) : [528];
  const tone = wantTone ? startTone(tones, p.toneVol || 0.18) : null;
  if (tone && tones.length > 1) rot = setInterval(() => tone.next(), 30000);
  const stage = openStage({ onClose: () => { ended = true; clearTimeout(timer); clearInterval(rot); tone?.stop(); refresh(); } });
  stage.el.classList.add('movie');
  stage.el.addEventListener('pointerdown', () => tone?.resume());
  const center = h('div.mv-center'), sub = h('div.mv-sub.serif'), bar = h('i');
  stage.el.append(h('div.mv-progress', bar), center, sub);
  requestAnimationFrame(() => { bar.style.transition = `width ${count * per}s linear`; bar.style.width = '100%'; });

  function show() {
    if (ended) return;
    i++;
    if (i >= deck.length) return finish();
    const it = deck[i];
    if (it.type === 'image') {
      const img = h('img.mv-bg', { src: urls[it.id], alt: '' });
      const old = [...stage.el.querySelectorAll('img.mv-bg')];
      stage.el.prepend(img); setTimeout(() => old.forEach(x => x.remove()), 2200);
      center.replaceChildren(it.caption ? h('div.mv-cap.serif', it.caption) : '');
    } else if (it.type === 'text') {
      center.replaceChildren(h('div.mv-card', notif({ ...it, _label: 'now' }, p)));
    } else center.replaceChildren(h('div.mv-word.serif', it.caption));
    timer = setTimeout(show, per * 1000);
  }
  async function voiceLoop() {
    const list = shuffle(affs); let k = 0;
    await sleep(1800);
    while (!ended && !stage.closed) {
      const a = list[k++ % list.length];
      sub.textContent = '“' + a.text + '”'; sub.style.animation = 'none'; void sub.offsetWidth; sub.style.animation = 'rise .8s';
      await speak(a.text, { slow: true });
      if (ended || stage.closed) return;
      await sleep(2600);
    }
  }
  async function finish() {
    ended = true; clearInterval(rot); stopSpeaking(); tone?.stop();
    stage.el.querySelectorAll('img.mv-bg').forEach(x => { x.style.transition = 'opacity 2s'; x.style.opacity = '.25'; });
    sub.textContent = '';
    center.replaceChildren(h('div.mv-word.serif', 'It is already on its way.'),
      h('div.row', { style: { justifyContent: 'center', marginTop: '22px' } }, h('button.btn', { onclick: () => { stage.close(); play(p, items, urls, affs, o); } }, '↻ Again'), h('button.btn.primary', { onclick: stage.close }, 'Close')));
    await logActivity('vision');
  }
  show();
  if (wantVoice) voiceLoop();
  else if ((o.sound === 'both' || o.sound === 'voice') && !affs.length) toast('No affirmations yet, so there is no voice this time');
}

// ---------------------------------------------------------------------------------------------
// 4. Scripting journal: write a day with them as if it already happened
// ---------------------------------------------------------------------------------------------
export const SCRIPT_PROMPTS = [
  'Write about today with {name} as if it already happened. Start with the first message of the day.',
  'Describe an evening you and {name} just spent together. Where were you, what did you laugh about?',
  'It is a normal weekday and {name} is part of it. Walk through the day from morning to night.',
  'Write about the moment you knew things with {name} were different this time.',
  'Describe a small, ordinary thing {name} did today that made you feel loved.',
  'Write tonight\'s diary entry from one month in the future.',
];

function scriptEditor(p, entry, prompt) {
  modal(c => {
    const d = new Date(entry?.created || Date.now());
    const ta = h('textarea', { rows: 9, placeholder: `Today ${p.name} and I…` }, entry?.text || '');
    const action = h('input', { type: 'text', placeholder: 'One thing I will do today as the person in this story', value: entry?.action || '' });
    return h('div', h('h2', '✍️ ' + d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })),
      h('p.sub', '💡 ' + (entry?.prompt || prompt)),
      h('p.small', 'Past tense, as if you are writing tonight. Add what you saw, heard and felt.'),
      ta, h('label.field', { style: { marginTop: '12px' } }, h('span.lbl', 'Then act'), action),
      h('div.row.end', { style: { marginTop: '14px' } }, h('button.btn.primary', {
        onclick: async () => {
          const text = ta.value.trim(); if (!text) return toast('Write something first');
          await db.put({ ...(entry || {}), kind: 'journal', type: 'script', person: p.id, scripted: true, prompt: entry?.prompt || prompt, text, action: action.value.trim() || undefined });
          if (!entry) await logActivity('script');
          c(); toast('Saved ✨'); refresh();
        },
      }, 'Save')));
  }, { wide: true });
}

let promptIx = Math.floor(Math.random() * 100);
export function scriptTab(p, journal) {
  const prompts = (p.scriptPrompts?.length ? p.scriptPrompts : SCRIPT_PROMPTS).map(x => fill(x, p));
  const prompt = prompts[promptIx % prompts.length];
  const entries = journal.filter(j => j.person === p.id && j.scripted);
  return [
    h('div.card.gold', h('div.small', new Date().toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })),
      h('h2', { style: { margin: '6px 0 10px' } }, prompt),
      h('div.row', h('button.btn.primary', { onclick: () => scriptEditor(p, null, prompt) }, '✍️ Write it'), h('button.btn', { onclick: () => { promptIx++; refresh(); } }, '🔀 Another prompt'))),
    entries.length ? entries.map(e => h('div.card',
      h('div.row.between', h('span.small', fmtDate(e.created, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })),
        h('div', h('button.icon-btn', { title: 'Read aloud', onclick: () => { stopSpeaking(); speak(e.text, { slow: true }); } }, '🔊'),
          h('button.icon-btn', { title: 'Edit', onclick: () => scriptEditor(p, e) }, '✎'),
          h('button.icon-btn', { title: 'Delete', onclick: async () => { if (await confirmBox('Delete this entry?')) { await db.del(e.id); refresh(); } } }, '🗑'))),
      h('div.journal-entry', e.text), e.action ? h('p', h('b', 'Action: '), e.action) : null))
      : h('div.empty', h('div.empty-icon', '✍️'), h('h3', 'No entries yet'), h('p', `Write about a day with ${p.name} as if it already happened. Three or four sentences is plenty.`)),
    tip('Writing a goal as already achieved makes it concrete and easier to act on. Ending each entry with one real action keeps the good feeling pointed at effort.'),
  ];
}

// ---------------------------------------------------------------------------------------------
// 5. Guided visualisation: a calm scene read aloud, good before sleep
// ---------------------------------------------------------------------------------------------
export const SCENES = [
  { id: 'message', icon: '💬', title: 'The message arriving', mins: 3, blurb: 'Your phone lights up with their name, and the conversation flows.',
    steps: [
      [20, 'Get comfortable and close your eyes. Take a slow breath in, and let it go.'],
      [25, 'Picture where you are when your phone lights up. Notice the room, the light, what you were doing.'],
      [28, 'You glance down and see the name {name} on the screen. Feel that small lift in your chest.'],
      [28, 'You open it. It is warm and easy, the way {name} always writes to you now. Read it slowly.'],
      [26, 'You smile and write back without overthinking. The words come naturally.'],
      [26, 'An answer comes right away. The conversation flows, light and close.'],
      [24, 'Notice how calm you feel. Nothing to chase, nothing to prove. This is just how it is now.'],
      [20, 'Let that feeling settle into your body. Take one more slow breath, and when you are ready, open your eyes.'],
    ] },
  { id: 'evening', icon: '🌆', title: 'An easy evening together', mins: 4, blurb: 'An ordinary, happy evening with them, through your own eyes.',
    steps: [
      [20, 'Close your eyes and let your shoulders drop. Breathe in slowly, and out.'],
      [28, 'It is early evening. You are on your way to see {name}. Notice the air, the sounds, how relaxed you feel.'],
      [30, 'There is {name}, already smiling at you. See the face you know so well. Notice what you feel when your eyes meet.'],
      [30, 'You sit down together. The conversation is easy. Listen to that voice, that laugh.'],
      [30, 'You say something honest, and it is received with warmth. You feel safe being yourself.'],
      [30, 'Now {name} tells you something real, something that matters. You listen, calm and present.'],
      [28, 'Time passes without either of you noticing. This closeness feels normal, like it has always been here.'],
      [24, 'As the evening ends, you already know you will talk tomorrow. There is no doubt in it.'],
      [20, 'Hold that certainty for one more breath. Then gently open your eyes.'],
    ] },
  { id: 'sleep', icon: '🌙', title: 'Drifting off', mins: 5, sleep: true, blurb: 'A slow scene for bed. The screen goes dark and the sound fades when it ends.',
    steps: [
      [25, 'Lie back and close your eyes. Let the bed hold all of your weight.'],
      [30, 'Breathe in slowly through your nose. And let it out, longer than you breathed in.'],
      [30, 'Relax your forehead, your jaw, your shoulders. Let your hands go heavy.'],
      [32, 'Think back over a day that had {name} in it from morning to night. A message when you woke. Another one at lunch.'],
      [32, 'Remember the last thing {name} said to you tonight. Hear it in that familiar voice.'],
      [32, 'Feel how settled you are. You are loved, and you know it. There is nothing to figure out.'],
      [32, 'Tomorrow there will be another message, and another easy conversation. It is simply part of your life now.'],
      [30, 'Let a quiet thank you rise in your chest. For today. For what is already here.'],
      [30, 'Now let the pictures soften and blur. You do not need to hold on to them.'],
      [30, 'Let yourself drift. There is nothing left to do tonight.'],
    ] },
];

async function runScene(p, sc) {
  const steps = sc.steps.map(([s, t]) => [s, fill(t, p)]);
  const prefs = await db.kv.get('sceneOpts', { voice: true, tone: true });
  let prep = null;
  if (prefs.voice && await getAiOn().catch(() => false)) { prep = prepare(steps.map(x => x[1])); prep.done.catch(() => { }); }
  const hz = tonesOf(p)[0] || 432;
  const tone = prefs.tone ? startTone([hz], Math.min(0.1, p.toneVol || 0.1)) : null;
  let i = 0, gen = 0, paused = false, timer, done = false;
  const stage = openStage({ onClose: () => { gen++; clearTimeout(timer); prep?.cancel(); tone?.stop(); refresh(); } });
  stage.el.classList.add('scene');
  stage.el.addEventListener('pointerdown', () => tone?.resume());
  const total = steps.reduce((n, x) => n + x[0], 0);
  const text = h('div.big-text.serif'), bar = h('i'), count = h('div.small');
  const pauseBtn = h('button.btn', { onclick: () => { paused = !paused; pauseBtn.textContent = paused ? '▶ Resume' : '⏸ Pause'; gen++; clearTimeout(timer); stopSpeaking(); if (!paused) step(); } }, '⏸ Pause');
  const controls = h('div.controls', pauseBtn, h('button.btn', { onclick: () => { gen++; clearTimeout(timer); stopSpeaking(); i++; step(); } }, 'Skip ›'));
  stage.el.append(h('div.top', h('b', `${sc.icon || '🌙'} ${sc.title}`), count, h('div.progress', { style: { margin: '8px 0' } }, bar)),
    h('div.breath', { style: { animationDuration: '11s' } }), text, controls);

  async function step() {
    if (stage.closed || done) return;
    if (i >= steps.length) return finish();
    const my = ++gen, [secs, t] = steps[i];
    const d = h('div', t); d.style.animation = 'rise 1s'; text.replaceChildren(d);
    count.textContent = `${i + 1} of ${steps.length}`;
    bar.style.width = (steps.slice(0, i).reduce((n, x) => n + x[0], 0) / total * 100) + '%';
    const t0 = Date.now();
    if (prefs.voice) await speak(t, { slow: true });
    if (my !== gen || stage.closed) return;
    timer = setTimeout(() => { if (my !== gen) return; i++; step(); }, Math.max(1500, secs * 1000 - (Date.now() - t0)));
  }
  async function finish() {
    if (done) return; done = true; gen++;
    bar.style.width = '100%'; count.textContent = '';
    await logActivity('visualize');
    if (sc.sleep) {
      // Fade to black, let the tone run a little longer, then close so the phone can sleep
      text.replaceChildren(h('div', 'Goodnight.')); controls.replaceChildren();
      stage.el.classList.add('black');
      timer = setTimeout(() => { tone?.stop(); setTimeout(() => stage.close(), 1600); }, 60000);
    } else {
      text.replaceChildren(h('div', 'Carry this feeling with you.'));
      controls.replaceChildren(h('button.btn.primary', { onclick: stage.close }, 'Finish'));
    }
  }
  step();
}

export function sceneTab(p) {
  const scenes = [...(p.scenes || []).map((s, i) => ({ id: 'own' + i, own: true, ...s })), ...SCENES];
  return [
    h('p.sub', { style: { marginBottom: '12px' } }, 'Headphones on, eyes closed. The voice from Settings walks you through a calm scene over a quiet tone.'),
    h('div.grid.two', scenes.map(sc => h('div.card' + (sc.own ? '.gold' : ''),
      h('div.row.between', h('h2', `${sc.icon || '🌙'} ${fill(sc.title, p)}`), h('span.tag', `${sc.mins || Math.round(sc.steps.reduce((n, x) => n + x[0], 0) / 60)} min`)),
      sc.blurb ? h('p', fill(sc.blurb, p)) : null,
      sc.sleep ? h('p.small', '🌙 For bed: the screen goes dark and the sound fades at the end.') : null,
      h('button.btn.primary', { onclick: () => runScene(p, sc) }, '▶ Begin')))),
    tip('Vivid first-person imagery lifts mood and expectation, and a calm body makes imagery easier. Use it to feel settled and confident, then let your actions during the day do the rest.'),
  ];
}

// ---------------------------------------------------------------------------------------------
// 6. Affirmations in your own voice. Saved as normal recordings, so the Audio studio and
//    Sleep mode ("My recordings") can use them too.
// ---------------------------------------------------------------------------------------------
export async function ownClips() {
  const map = new Map();
  for (const r of await db.all('recording')) if (r.aff) map.set(r.aff, r);
  return map;
}
// Says an affirmation: your own recording when there is one, otherwise the chosen voice
export async function say(a, clips, opts) {
  const r = clips?.get(a.id);
  if (r) { const b = await db.blob.get(r.blobKey); if (b) { stopSpeaking(); return playClip(b, playbackNow().speed); } }
  return speak(a.text, opts);
}

export function recordAff(p, list, start, clips) {
  let ix = start, rec = null, tick, blob = null, secs = 0, url = null;
  modal(c => {
    const text = h('div.serif', { style: { fontSize: '1.3rem', lineHeight: 1.35, margin: '6px 0 12px' } });
    const status = h('div.small'), count = h('div.small');
    const player = h('audio', { controls: true, style: { width: '100%', display: 'none' } });
    const recBtn = h('button.btn.big.violet', {}, '● Record');
    const saveBtn = h('button.btn.primary', { disabled: true }, 'Save');
    const nextBtn = h('button.btn', {}, 'Skip ›');
    const delBtn = h('button.btn.danger.sm', {}, '🗑 Delete my recording');
    const reset = () => { blob = null; if (url) URL.revokeObjectURL(url); url = null; player.style.display = 'none'; saveBtn.disabled = true; recBtn.textContent = '● Record'; };
    const load = () => {
      reset(); const a = list[ix];
      text.textContent = '“' + a.text + '”'; count.textContent = `${ix + 1} of ${list.length}`;
      const has = clips.get(a.id);
      status.textContent = has ? 'You already recorded this one. Record again to replace it.' : 'Say it slowly, like you mean it.';
      delBtn.style.display = has ? '' : 'none';
      nextBtn.style.display = list.length > 1 ? '' : 'none';
    };
    recBtn.onclick = async () => {
      if (!rec) {
        try { rec = await startRecording(); } catch { return toast('Microphone permission is needed to record'); }
        reset(); const t0 = Date.now(); recBtn.textContent = '■ Stop';
        tick = setInterval(() => status.replaceChildren(h('span.rec-dot'), ` Recording ${((Date.now() - t0) / 1000).toFixed(0)}s`), 250);
      } else {
        clearInterval(tick); const out = await rec.stop(); rec = null;
        if (out.secs < 0.6) { status.textContent = 'Too short, try again'; recBtn.textContent = '● Record'; return; }
        blob = out.blob; secs = out.secs; url = URL.createObjectURL(blob);
        player.src = url; player.style.display = ''; saveBtn.disabled = false; recBtn.textContent = '● Record again'; status.textContent = 'Listen back, then save.';
      }
    };
    const remove = async a => { const old = clips.get(a.id); if (old) { await db.blob.del(old.blobKey); await db.del(old.id); clips.delete(a.id); } };
    const advance = () => { if (ix < list.length - 1) { ix++; load(); } else { c(); refresh(); } };
    saveBtn.onclick = async () => {
      if (!blob) return; const a = list[ix];
      await remove(a);
      const key = 'rec-' + uid(); await db.blob.put(key, blob);
      const r = await db.put({ kind: 'recording', blobKey: key, mime: blob.type, label: a.text, secs, on: true, aff: a.id, person: p.id });
      clips.set(a.id, r); toast('Saved in your voice 🎙'); advance();
    };
    nextBtn.onclick = advance;
    delBtn.onclick = async () => { await remove(list[ix]); toast('Deleted'); load(); };
    load();
    return h('div.stack', h('div.row.between', h('h2', '🎙 Your voice'), count), text, status,
      h('div', { style: { textAlign: 'center', padding: '6px 0' } }, recBtn), player,
      h('div.row.between', delBtn, h('div.row', nextBtn, saveBtn)));
  }, { onClose: () => { clearInterval(tick); rec?.cancel(); if (url) URL.revokeObjectURL(url); refresh(); } });
}

// One row of an affirmation list, with speak / record / edit
export const affRow = (p, a, list, clips, onEdit) => h('div.list-item',
  h('div.body', h('div.title.serif', a.text), clips.get(a.id) ? h('span.tag.ok', '🎙 My voice') : null),
  h('button.icon-btn', { title: 'Play', onclick: () => { stopSpeaking(); say(a, clips); } }, '🔊'),
  h('button.icon-btn', { title: 'Record in my voice', onclick: () => recordAff(p, list, list.indexOf(a), clips) }, '🎙'),
  h('button.icon-btn', { title: 'Edit', onclick: () => onEdit(a) }, '✎'));

// ---------------------------------------------------------------------------------------------
// 7. Unsent letters: write to them freely. Nothing here is ever sent.
// ---------------------------------------------------------------------------------------------
function letterEditor(p, l) {
  modal(c => {
    const ta = h('textarea', { rows: 12, placeholder: `Dear ${p.name},\n\nSay everything you want to say…` }, l?.text || '');
    return h('div', h('h2', '💌 ' + (l ? fmtDate(l.created, { month: 'long', day: 'numeric', year: 'numeric' }) : `A letter to ${p.name}`)),
      h('p.small', 'This stays in your app. It is never sent, so write it exactly as you feel it.'), ta,
      h('div.row.between', { style: { marginTop: '14px' } },
        l ? h('button.btn.danger.sm', { onclick: async () => { if (await confirmBox('Delete this letter?')) { await db.del(l.id); c(); refresh(); } } }, '🗑 Delete') : h('span'),
        h('button.btn.primary', { onclick: async () => { const text = ta.value.trim(); if (!text) return toast('Write something first'); await db.put({ ...(l || {}), kind: 'letter', person: p.id, text }); c(); toast('Kept safe 💌'); refresh(); } }, 'Save')));
  }, { wide: true });
}

export function lettersTab(p, letters) {
  const mine = letters.filter(l => l.person === p.id);
  return [
    h('div.row', { style: { marginBottom: '12px' } }, h('button.btn.primary', { onclick: () => letterEditor(p) }, '💌 Write a letter'), h('span.tag', `${mine.length} unsent`)),
    mine.length ? mine.map(l => h('div.card', { onclick: () => letterEditor(p, l), style: { cursor: 'pointer' } },
      h('span.small', fmtDate(l.created, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })),
      h('div.journal-entry.letter', l.text.length > 320 ? l.text.slice(0, 320) + '…' : l.text)))
      : h('div.empty', h('div.empty-icon', '💌'), h('h3', 'No letters yet'), h('p', `Write to ${p.name} without holding back. Getting it out of your head and onto the page is the point. Nothing here is ever sent.`)),
    tip('Putting strong feelings into words lowers their grip and frees up attention. Writing a letter you will not send lets you be fully honest without any pressure on the other person.'),
  ];
}

// ---------------------------------------------------------------------------------------------
// 8. Self-concept: affirmations about who you are
// ---------------------------------------------------------------------------------------------
export const SELF_AFFIRMATIONS = [
  'I am calm, confident and easy to be around.',
  'I am comfortable in my own skin.',
  'My steady energy draws {name} toward me.',
  'I do not chase. I attract.',
  'I am secure in who I am, with or without a reply.',
  'I have a full, good life, and I enjoy it.',
  'I say what I mean, calmly and kindly.',
  'I am the kind of person people feel safe opening up to.',
  'I trust myself to handle whatever comes.',
  'I am patient, grounded and sure of my worth.',
  'I bring fun, warmth and calm wherever I go.',
  'I am proud of how far I have come.',
];

export function selfTab(p, selfAffs, clips, { onEdit, onNew, practise }) {
  const editSelf = () => modal(c => {
    const ta = h('textarea', { rows: 4, placeholder: 'I am the calm, confident one. I am…' }, p.self || '');
    return h('div', h('h2', '🪞 Who I am'), h('p.small', 'A few sentences, first person, present tense. Describe yourself as the person in this relationship.'), ta,
      h('div.row.end', { style: { marginTop: '12px' } }, h('button.btn.primary', { onclick: async () => { p.self = ta.value.trim(); await db.put(p); c(); refresh(); } }, 'Save')));
  });
  return [
    h('div.card.gold', h('div.row.between', h('h2', '🪞 Who I am'), h('button.icon-btn', { title: 'Edit', onclick: editSelf }, '✎')),
      p.self ? h('p.serif', { style: { fontSize: '1.15rem', lineHeight: 1.4 } }, p.self) : h('p.sub', 'Describe yourself as the calm, confident person you are in this relationship.'),
      !p.self ? h('button.btn.sm', { onclick: editSelf }, '✎ Write it') : null),
    h('div.row', { style: { marginBottom: '12px' } },
      h('button.btn.primary', { onclick: () => selfAffs.length ? practise(shuffle(selfAffs).slice(0, 15)) : toast('Add some first') }, '▶ Practise'),
      h('button.btn', { onclick: onNew }, '＋ New'),
      h('button.btn', { onclick: async () => { const have = new Set(selfAffs.map(a => a.text)); let n = 0; for (const t of SELF_AFFIRMATIONS) { const text = fill(t, p); if (!have.has(text)) { await db.put({ kind: 'affirmation', area: 'self', fav: false, person: p.id, self: true, text }); n++; } } toast(n ? `Added ${n} affirmations` : 'Already added'); refresh(); } }, '✨ Add starter set'),
      selfAffs.length ? h('button.btn', { onclick: () => recordAff(p, selfAffs, Math.max(0, selfAffs.findIndex(a => !clips.get(a.id))), clips) }, '🎙 Record in my voice') : null),
    selfAffs.length ? h('div.card', selfAffs.map(a => affRow(p, a, selfAffs, clips, onEdit)))
      : h('div.empty', h('div.empty-icon', '🪞'), h('h3', 'Nothing here yet'), h('p', 'Add the starter set, or write your own. These are about you, not about them.')),
    tip('How you see yourself shapes how you act, and how you act is what other people respond to. Affirmations work best when they describe values and behaviour you can actually live out today.'),
  ];
}

// ---------------------------------------------------------------------------------------------
// 9. Let it go: release it after the ritual and turn your attention to your own day
// ---------------------------------------------------------------------------------------------
const LET_GO = [
  [14, 'I have felt it. Now I let it go.'],
  [14, 'I do not need to check, chase or force anything. It is handled.'],
  [12, 'My attention comes back to me, and to today.'],
];

export async function letGo(p) {
  let i = 0, gen = 0, timer, done = false;
  const stage = openStage({ onClose: () => { gen++; clearTimeout(timer); refresh(); } });
  stage.el.classList.add('letgo');
  const body = h('div', { style: { width: '100%', maxWidth: '720px' } });
  const controls = h('div.controls', h('button.btn.primary', { onclick: () => { gen++; clearTimeout(timer); stopSpeaking(); i++; step(); } }, 'Next ›'));
  stage.el.append(h('div.top', h('b', '🍃 Let it go'), h('div.small', 'Breathe out slowly with each line.')), body, controls);
  // Light links to the other goal pages, when the app has them
  const goals = [...document.querySelectorAll('#nav a')].map(a => ({ href: a.getAttribute('href'), label: a.textContent.trim() })).filter(g => /trad|quit|smok|nicotin/i.test(g.href));

  async function step() {
    if (stage.closed || done) return;
    if (i >= LET_GO.length) return ask();
    const my = ++gen, [secs, t] = LET_GO[i];
    const d = h('div.big-text.serif', t); d.style.animation = 'rise 1s';
    body.replaceChildren(h('div.breath', { style: { animationDuration: '12s' } }), d);
    const t0 = Date.now();
    await speak(t, { slow: true });
    if (my !== gen || stage.closed) return;
    timer = setTimeout(() => { if (my !== gen) return; i++; step(); }, Math.max(1500, secs * 1000 - (Date.now() - t0)));
  }
  function ask() {
    gen++;
    const input = h('input', { type: 'text', placeholder: 'The one thing I am giving my focus to now', style: { width: '100%', fontSize: '1.05rem' } });
    setKids(body, h('div.big-text.serif', { style: { fontSize: '1.5rem', marginBottom: '14px' } }, 'What gets my focus now?'), input,
      goals.length ? h('div.chips', { style: { justifyContent: 'center', marginTop: '12px', flexWrap: 'wrap' } }, goals.map(g => h('button.chip', { type: 'button', onclick: () => { input.value = g.label.replace(/^[^\p{L}]+/u, ''); } }, g.label))) : null);
    controls.replaceChildren(h('button.btn', { onclick: () => finish('') }, 'Skip'), h('button.btn.primary', { onclick: () => finish(input.value.trim()) }, 'Release'));
  }
  async function finish(text) {
    if (done) return; done = true;
    await db.put({ kind: 'letgo', person: p.id, date: todayKey(), text });
    await logActivity('letgo');
    const go = goals.find(g => text && g.label.includes(text));
    setKids(body, h('div.big-text.serif', 'Released. Go live your day.'), text ? h('p.sub', { style: { marginTop: '12px' } }, 'Focus: ' + text) : null);
    setKids(controls, go ? h('a.btn', { href: go.href, onclick: () => setTimeout(stage.close, 0) }, 'Open ' + go.label) : null, h('button.btn.primary', { onclick: stage.close }, 'Done'));
  }
  step();
}
