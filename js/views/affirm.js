import { h, modal, form, toast, confirmBox, pageHeader, empty, tip, shuffle } from '../ui.js';
import { db, logActivity } from '../db.js';
import { AREAS, areaOf } from '../data.js';
import { openStage, speak, stopSpeaking, canSpeak } from '../stage.js';
import { refresh } from '../app.js';
import { getAiOn, prepare } from '../tts.js';
import { voiceLabel, shouldOfferAi, offerAiVoice } from '../ai-offer.js';
import { getPlayback, setPlayback, playbackControls, pauseAfter } from '../playback.js';

let filter = 'all';

function editor(aff = {}) {
  const close = modal(c => h('div', h('h2', aff.id ? 'Edit affirmation' : 'New affirmation'),
    form([
      { name: 'text', label: 'Affirmation', type: 'textarea', rows: 3, placeholder: 'I am becoming…', hint: 'Present tense, in your own words, and believable. If "I am rich" feels false, use a bridge: "I am learning to…", "I am becoming…", "I am open to…".' },
      { name: 'area', label: 'Area', type: 'select', options: AREAS.map(a => ({ value: a.id, label: `${a.icon} ${a.label}` })), default: 'self' },
    ], aff, {
      onSubmit: async d => {
        if (!d.text) return toast('Write your affirmation first');
        await db.put({ ...aff, kind: 'affirmation', ...d });
        c(); toast('Saved'); refresh();
      },
    })));
  return close;
}

export async function practice(list) {
  if (!list.length) return toast('Add an affirmation first');
  const settings = await db.kv.get('affirmSettings', { secs: 8, voice: false });
  await getPlayback();
  if (settings.voice && await shouldOfferAi().catch(() => false)) await offerAiVoice();
  const deck = shuffle(list);
  let i = 0, timer = null, paused = false, logged = false, again = false, prep = null;
  const warm = async () => { if (!prep && settings.voice && await getAiOn()) { prep = prepare(deck.map(a => a.text)); prep.done.catch(() => { }); } };
  warm();
  const stage = openStage({ onClose: () => { clearTimeout(timer); prep?.cancel(); sound?.close(); if (again) return; if (location.hash.includes('practice')) location.hash = '#/affirm'; else refresh(); } });
  const text = h('div.big-text.serif');
  const counter = h('div.small');
  const vLabel = h('div.small');
  const showVoice = async () => { vLabel.textContent = settings.voice ? '🔊 ' + await voiceLabel() : ''; };
  showVoice();
  const breath = h('div.breath');
  const pauseBtn = h('button.btn', { onclick: () => { paused = !paused; pauseBtn.textContent = paused ? '▶ Resume' : '⏸ Pause'; if (paused) { clearTimeout(timer); stopSpeaking(); } else show(); } }, '⏸ Pause');
  const voiceBtn = h('button.btn', { onclick: async () => { settings.voice = !settings.voice; await db.kv.set('affirmSettings', settings); warm(); showVoice(); if (settings.voice && !paused) { clearTimeout(timer); show(); } voiceBtn.textContent = settings.voice ? '🔊 Voice on' : '🔇 Voice off'; if (!settings.voice) stopSpeaking(); } }, settings.voice ? '🔊 Voice on' : '🔇 Voice off');
  let waiting = false;
  const sound = playbackControls(stage, { onGapChange: () => { if (waiting && !paused) { clearTimeout(timer); wait(); } } });
  stage.el.append(h('div.top', counter, h('div.small', 'Breathe with the circle. Say each line out loud and mean it.'), vLabel), breath, text,
    h('div.controls', h('button.btn', { onclick: () => step(-1) }, '‹ Back'), pauseBtn, voiceBtn, sound.button, h('button.btn.primary', { onclick: () => step(1) }, 'Next ›')));
  stage.el.addEventListener('stagekey', e => { if (e.detail === 'ArrowRight' || e.detail === ' ') step(1); if (e.detail === 'ArrowLeft') step(-1); });

  async function finish() {
    if (!logged) { logged = true; await logActivity('affirm'); }
    clearTimeout(timer);
    text.replaceChildren('Done. Carry that feeling into your next action.');
    breath.style.display = 'none';
    counter.textContent = `${deck.length} affirmations`;
    stage.el.querySelector('.controls').replaceChildren(h('button.btn', { onclick: () => { again = true; stage.close(); practice(list); } }, '↻ Again'), h('button.btn.primary', { onclick: stage.close }, 'Finish'));
  }
  function step(d) { waiting = false; clearTimeout(timer); stopSpeaking(); i += d; if (i < 0) i = 0; if (i >= deck.length) return finish(); show(); }
  async function show() {
    if (stage.closed) return;
    const a = deck[i];
    counter.textContent = `${i + 1} of ${deck.length} · ${areaOf(a.area).label}`;
    const t = h('div', '“' + a.text + '”'); t.style.animation = 'rise .6s';
    text.replaceChildren(t);
    const at = i;
    // a voice problem must never stop the session moving on
    if (settings.voice) { try { await speak(a.text); } catch (e) { console.warn('speak failed', e); } showVoice(); warm(); }
    if (stage.closed || paused || at !== i) return;
    wait();
  }
  // the pause after a line; restarted when the pause is changed in the Sound panel
  function wait() {
    clearTimeout(timer); waiting = true;
    timer = setTimeout(() => step(1), pauseAfter(deck[i]?.text, settings.voice) * 1000);
  }
  show();
}

export async function render(root, params) {
  const affs = await db.all('affirmation');
  if (params[0] === 'practice') { setTimeout(() => practice(affs.filter(a => a.fav).length >= 3 ? affs.filter(a => a.fav) : affs), 0); }
  if (params[0] === 'new') setTimeout(() => editor(), 0);
  const shown = affs.filter(a => filter === 'all' ? true : filter === 'fav' ? a.fav : a.area === filter);
  const pb = await getPlayback();

  root.append(
    pageHeader('Affirmations', `${affs.length} saved · ${affs.filter(a => a.fav).length} favourites`,
      h('button.btn', { onclick: () => editor() }, '＋ New'),
      h('button.btn.primary', { onclick: () => practice(shown) }, '▶ Practise')),
    tip('Affirming what you value protects your sense of self under stress and makes people more open to change, and the effects can last months. But over-the-top positive statements can backfire: in one study people with low self-esteem felt worse after repeating "I am a lovable person".',
      'So keep them believable. Bridge phrasing ("I am becoming", "I am learning to") gets the benefit without the inner argument. Star the ones that feel true and energising, and drop the rest.'),
    h('div.chips', [['all', 'All'], ['fav', '★ Favourites'], ...AREAS.map(a => [a.id, `${a.icon} ${a.label}`])].map(([id, label]) =>
      h('button.chip' + (filter === id ? '.on' : ''), { onclick: () => { filter = id; refresh(); } }, label))),
    shown.length ? h('div.card', shown.map(a => h('div.list-item',
      h('button.icon-btn' + (a.fav ? '.on' : ''), { title: 'Favourite', onclick: async () => { a.fav = !a.fav; await db.put(a); refresh(); } }, a.fav ? '★' : '☆'),
      h('div.body', h('div.title.serif', a.text), h('span.tag', `${areaOf(a.area).icon} ${areaOf(a.area).label}`)),
      h('button.icon-btn', { title: 'Speak', onclick: () => { stopSpeaking(); speak(a.text); } }, '🔊'),
      h('button.icon-btn', { title: 'Edit', onclick: () => editor(a) }, '✎'),
      h('button.icon-btn', { title: 'Delete', onclick: async () => { if (await confirmBox('Delete this affirmation?')) { await db.del(a.id); refresh(); } } }, '🗑'))))
      : empty('💬', 'Nothing here yet', 'Write an affirmation in your own words.', h('button.btn.primary', { onclick: () => editor() }, '＋ New affirmation')),
    h('div.card', h('h2', 'Practice settings'),
      h('label.field', h('span.lbl', 'Voice speed: ', h('b', { id: 'pb-speed' }, pb.speed + '×')),
        h('input', { type: 'range', min: 0.5, max: 2, step: 0.05, value: pb.speed, oninput: e => { document.getElementById('pb-speed').textContent = +e.target.value + '×'; setPlayback({ speed: +e.target.value }); } })),
      h('label.field', h('span.lbl', 'Pause between affirmations: ', h('b', { id: 'pb-gap' }, pb.gap + ' s')),
        h('input', { type: 'range', min: 0, max: 20, step: 0.5, value: pb.gap, oninput: e => { document.getElementById('pb-gap').textContent = +e.target.value + ' s'; setPlayback({ gap: +e.target.value }); } })),
      h('p.small', 'Practise uses your favourites when you have three or more starred. Turn on voice inside the practice screen to hear each line read aloud. While it plays, tap 🎚 Sound to change the speed, the pause and a background tone.')),
  );
}
