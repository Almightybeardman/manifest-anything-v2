import { h, pageHeader, fmtTime, toast } from '../ui.js';
import { db, logActivity } from '../db.js';
import { SESSIONS } from '../data.js';
import { openStage, speak, stopSpeaking, canSpeak } from '../stage.js';
import { refresh } from '../app.js';
import { getAiOn, prepare } from '../tts.js';
import { voiceLabel, shouldOfferAi, offerAiVoice } from '../ai-offer.js';

function fill(text, it) {
  const v = (k, pre, dflt) => it?.[k] ? pre + it[k].replace(/\.$/, '') + '.' : dflt;
  return text
    .replace('{wish}', it?.title ? `your wish: ${it.title}` : 'the wish that matters most to you right now')
    .replace('{outcome}', v('outcome', 'You wrote: ', ''))
    .replace('{obstacle}', v('obstacle', 'You named: ', ''))
    .replace('{plan}', v('plan', 'Your plan: ', 'If the obstacle shows up, then what will you do?'));
}

async function run(s, intention) {
  const prefs = await db.kv.get('vizSettings', { voice: true });
  if (prefs.voice && await shouldOfferAi().catch(() => false)) await offerAiVoice(); // before the session clock starts
  let prep = null;
  const warm = async () => { if (!prep && prefs.voice && await getAiOn()) { prep = prepare(s.steps.map(x => fill(x[1], intention))); prep.done.catch(() => { }); } };
  warm();
  const stage = openStage({ onClose: () => { clearInterval(tick); prep?.cancel(); refresh(); } });
  const total = s.steps.reduce((n, x) => n + x[0], 0);
  const text = h('div.big-text.serif'), clock = h('div.small'), bar = h('i'), vLabel = h('div.small');
  const showVoice = async () => { vLabel.textContent = prefs.voice ? '🔊 ' + await voiceLabel() : ''; };
  showVoice();
  let i = 0, left = s.steps[0][0], elapsed = 0, paused = false, tick, finished = false;
  const voiceBtn = h('button.btn', { onclick: async () => { prefs.voice = !prefs.voice; voiceBtn.textContent = prefs.voice ? '🔊 Narration on' : '🔇 Narration off'; if (!prefs.voice) stopSpeaking(); else warm(); showVoice(); await db.kv.set('vizSettings', prefs); } }, prefs.voice ? '🔊 Narration on' : '🔇 Narration off');
  const pauseBtn = h('button.btn', { onclick: () => { paused = !paused; pauseBtn.textContent = paused ? '▶ Resume' : '⏸ Pause'; if (paused) stopSpeaking(); } }, '⏸ Pause');
  stage.el.append(h('div.top', h('b', `${s.icon} ${s.title}`), clock, h('div.progress', { style: { margin: '8px 0' } }, bar), vLabel),
    h('div.breath', { style: { animationDuration: '10s' } }), text,
    h('div.controls', pauseBtn, voiceBtn, h('button.btn.primary', { onclick: () => next() }, 'Next ›')));
  function show() {
    const t = fill(s.steps[i][1], intention);
    const d = h('div', t); d.style.animation = 'rise .6s'; text.replaceChildren(d);
    stopSpeaking(); if (prefs.voice) speak(t, { slow: true }).then(() => { showVoice(); warm(); });
  }
  async function next() {
    elapsed += s.steps[i][0] - left;
    i++;
    if (i >= s.steps.length) {
      if (finished) return; finished = true;
      clearInterval(tick); stopSpeaking();
      await logActivity('visualize');
      text.replaceChildren('Session complete. Now take one real step toward it.');
      bar.style.width = '100%'; clock.textContent = '';
      stage.el.querySelector('.controls').replaceChildren(h('button.btn.primary', { onclick: stage.close }, 'Finish'));
      return;
    }
    left = s.steps[i][0]; show();
  }
  tick = setInterval(() => {
    if (paused || finished) return;
    left--; const done = elapsed + (s.steps[i][0] - left);
    clock.textContent = fmtTime(total - done) + ' left'; bar.style.width = (done / total * 100) + '%';
    if (left <= 0) next();
  }, 1000);
  clock.textContent = fmtTime(total) + ' left';
  show();
}

export async function render(root) {
  const intentions = (await db.all('intention')).filter(i => i.status !== 'done');
  let chosen = intentions.find(i => i.focus) || intentions[0];
  const sel = intentions.length ? h('select', { onchange: e => { chosen = intentions.find(i => i.id === e.target.value); } },
    intentions.map(i => h('option', { value: i.id, selected: i === chosen }, i.title))) : null;
  root.append(
    pageHeader('Visualise', 'Guided sessions. Headphones on, eyes closed, narration reads each step.'),
    sel ? h('div.card', h('label.field', { style: { margin: 0 } }, h('span.lbl', 'Visualise this intention'), sel))
      : h('div.card', h('p.sub', 'Sessions work best tied to a specific intention.'), h('a.btn.sm.primary', { href: '#/intentions/new' }, '＋ Set an intention')),
    h('div.grid.two', SESSIONS.map(s => h('div.card',
      h('div.row.between', h('h2', `${s.icon} ${s.title}`), h('span.tag', `${s.mins} min`)),
      h('p', s.blurb), h('p.small', '🔬 ' + s.why),
      h('button.btn.primary', { onclick: () => run(s, s.usesIntention ? chosen : null) }, '▶ Begin')))),
  );
}
