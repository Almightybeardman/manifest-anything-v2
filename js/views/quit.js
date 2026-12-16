// Quit nicotine: a live smoke-free streak, money saved, health milestones, a craving SOS,
// daily check-ins, reasons, affirmations and a craving log.
import { h, modal, form, toast, tip, fmtDate, pick, confirmBox, shuffle } from '../ui.js';
import { db, logActivity, todayKey } from '../db.js';
import { openStage, speak, stopSpeaking } from '../stage.js';
import { refresh } from '../app.js';
import { loadGoal, saveGoal, choice, checkinModal, checkins, dayStrip, tabs, affTab, itemEditor, session, countdown, mmss } from './goal-kit.js';

const GOAL = 'quit', AREA = 'health';
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

export const QUIT_AFFIRMATIONS = [
  'I am free. Nicotine has no hold on me.',
  'I am a non-smoker, and it feels natural.',
  'I breathe deeply and my lungs feel clean.',
  'Cravings are waves. I ride them out and they pass.',
  'Every craving I ride out makes me stronger.',
  'I do not need nicotine to feel calm. I create my own calm.',
  'My body is healing more every single hour.',
  'I am proud of every smoke-free day.',
  'I choose my health, my energy and my future.',
  'I handle stress with my breath, not a cigarette.',
  'I am in control. I decide what goes into my body.',
  'Not even one. One is how it starts again.',
  'I feel lighter, fresher and more alive every day.',
  'I am patient with myself while my body adjusts.',
  'I am the kind of person who keeps promises to myself.',
  'My mind gets clearer every day without nicotine.',
  'I enjoy food, air and mornings more now.',
  'I save money every day and spend it on things I love.',
  'I am stronger than any urge.',
  'A craving is just a feeling. It cannot make me do anything.',
  'I wake up proud and clear-headed.',
  'I am adding years to my life and life to my years.',
  'I love the person I am becoming without nicotine.',
  'My hands are free, my breath is free, I am free.',
  'I celebrate every hour, every day, every week.',
  'I have already done the hardest part: I decided.',
  'I replace the old habit with a deep breath and a glass of water.',
  'People I love get a healthier, happier me.',
  'If I slip, I learn and keep going. I never give up quitting.',
  'Being smoke-free is my new normal.',
];

const STARTER_REASONS = ['My health and my lungs', 'More energy and better sleep', 'The money I save', 'The people who need me around for a long time', 'Being free of something that controls me', 'Smelling and tasting things properly again'];
const TRIGGERS = ['Stress', 'After eating', 'Coffee', 'Alcohol', 'Boredom', 'Driving', 'Waking up', 'Work break', 'Around smokers', 'Phone / scrolling', 'Anger', 'Celebrating', 'Tired', 'Late night'];
const PRODUCTS = [['cigs', '🚬 Cigarettes'], ['vape', '💨 Vape'], ['pouch', '⚪ Pouches'], ['dip', 'Dip / chew'], ['cigar', 'Cigars']];
const UNITS = { cigs: 'cigarettes', vape: 'puffs', pouch: 'pouches', dip: 'dips', cigar: 'cigars' };
const FOUR_D = [
  ['Delay', 'Wait it out. The urge peaks and passes in a few minutes. Watch the timer.'],
  ['Deep breathe', 'Breathe in for 4, hold for 4, out for 6. Follow the circle.'],
  ['Drink water', 'Sip a full glass of cold water, slowly.'],
  ['Do something', 'Stand up, walk, chew gum, text a friend, wash your face. Change where you are.'],
];

// Smoking milestones as published by the WHO and CDC (ms from the quit time)
export const MILESTONES = [
  [20 * MIN, '20 minutes', 'Your heart rate and blood pressure drop.'],
  [12 * HOUR, '12 hours', 'The carbon monoxide level in your blood drops to normal.'],
  [3 * DAY, '3 days', 'Nicotine is mostly out of your body. Withdrawal is often strongest around now, then starts to ease.'],
  [14 * DAY, '2 weeks', 'Circulation and lung function begin to improve (2 weeks to 3 months).'],
  [30 * DAY, '1 month', 'Withdrawal symptoms have usually faded a lot. Cravings come less often.'],
  [90 * DAY, '3 months', 'Coughing and shortness of breath keep decreasing (1 to 9 months).'],
  [365 * DAY, '1 year', 'Your added risk of coronary heart disease is about half that of a smoker.'],
  [5 * 365 * DAY, '5 years', 'Risk of cancers of the mouth, throat, oesophagus and bladder is cut in half. Stroke risk keeps falling.'],
  [10 * 365 * DAY, '10 years', 'Your risk of dying from lung cancer is about half that of someone who still smokes.'],
  [15 * 365 * DAY, '15 years', 'Your risk of coronary heart disease is close to that of a non-smoker.'],
];

const PROMPTS = ['What will I do instead the next time a craving hits?', 'What am I most looking forward to as a non-smoker?', 'Which moment today might be hard, and what is my plan for it?', 'What am I proud of from yesterday?'];

function dur(ms) {
  if (ms < 0) return 'Starting soon';
  const d = Math.floor(ms / DAY), hh = Math.floor(ms % DAY / HOUR), m = Math.floor(ms % HOUR / MIN), s = Math.floor(ms % MIN / 1000);
  return d ? `${d}d ${hh}h ${m}m` : hh ? `${hh}h ${m}m ${s}s` : `${m}m ${s}s`;
}
const money = n => '$' + (n >= 100 ? Math.round(n).toLocaleString() : n.toFixed(2));
const localInput = ts => { const d = new Date(ts - new Date(ts).getTimezoneOffset() * MIN); return d.toISOString().slice(0, 16); };

function setup(g, { first } = {}) {
  const st = { products: g.products?.length ? [...g.products] : ['cigs'] };
  const when = h('input', { type: 'datetime-local', value: localInput(g.quitAt || Date.now()) });
  const cost = h('input', { type: 'text', inputmode: 'decimal', value: g.costPerDay ?? '', placeholder: '12' });
  const units = h('input', { type: 'text', inputmode: 'decimal', value: g.unitsPerDay ?? '', placeholder: '15' });
  const unit = h('input', { type: 'text', value: g.unit || '', placeholder: 'cigarettes, pouches, puffs…' });
  const unitHint = h('span.hint', 'Leave empty to use the usual unit for what you picked.');
  modal(c => h('div', h('h2', first ? '🚭 Start your quit' : 'Edit your quit'),
    h('div.field.g-field', h('span.lbl', 'What are you quitting?'), choice(st, 'products', PRODUCTS, true)),
    h('label.field.g-field', h('span.lbl', 'Quit date and time'), h('span.hint', 'Now, or the moment of your last one. You can set a date in the next two weeks too.'), when),
    h('div.grid.two', { style: { gap: '10px' } },
      h('label.field.g-field', h('span.lbl', 'What it cost per day ($)'), cost),
      h('label.field.g-field', h('span.lbl', 'How many per day'), units)),
    h('label.field.g-field', h('span.lbl', 'Counted as'), unitHint, unit),
    h('div.row.end', h('button.btn.primary', { onclick: async () => {
      const t = new Date(when.value).getTime();
      if (!Number.isFinite(t)) return toast('Pick a date and time');
      Object.assign(g, { products: st.products || [], quitAt: t, costPerDay: parseFloat(cost.value) || 0, unitsPerDay: parseFloat(units.value) || 0, unit: unit.value.trim() || UNITS[st.products?.[0]] || 'cigarettes', started: true });
      g.attempts ||= [];
      await saveGoal(g); c(); toast(first ? 'You did it. Day one starts now. 💪' : 'Saved'); refresh();
    } }, first ? 'Start my streak' : 'Save'))), { wide: true });
}

async function slip(g) {
  if (!(await confirmBox('Restart your streak from now? Your longest streak is kept. A slip is not failure: most people who quit for good had several tries.', 'Restart from now'))) return;
  const now = Date.now();
  g.attempts = [...(g.attempts || []), { start: g.quitAt, end: now }];
  g.best = Math.max(g.best || 0, now - g.quitAt);
  g.quitAt = now; await saveGoal(g);
  toast('Fresh start. You already know you can do it.', 3500); refresh();
}

async function sos(g, reasons, affs) {
  const started = Date.now();
  const stage = openStage({ onClose: () => { stopSpeaking(); clearInterval(rot); refresh(); } });
  stage.el.classList.add('g-sos-stage');
  const left = h('div.g-count', '5:00');
  const card = h('div.g-sos-card');
  const items = shuffle([
    ...reasons.map(r => ['💚 Remember why', r.text]),
    ...shuffle(affs).slice(0, 6).map(a => ['💬 Say it', a.text]),
    ...FOUR_D.map(([t, d]) => ['🛟 ' + t, d]),
  ]);
  let i = 0;
  const show = () => { const [t, d] = items[i % items.length]; i++; card.replaceChildren(h('div.small', t), h('div.big-text.serif', d)); };
  show();
  const rot = setInterval(show, 12000);
  const done = async beaten => {
    clearInterval(rot); stopSpeaking();
    const st = { intensity: undefined, trigger: undefined };
    stage.el.querySelector('.controls').replaceChildren();
    card.replaceChildren(h('div.big-text.serif', beaten ? 'You rode it out. 💪' : 'Okay. Be kind to yourself.'),
      h('p.sub', beaten ? 'That is one more craving your brain learned it can live without.' : 'One slip does not erase your progress. Learn the trigger and keep going.'),
      h('div', { style: { textAlign: 'left', marginTop: '12px' } }, h('span.lbl', 'How strong was it?'), choice(st, 'intensity', [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']]),
        h('span.lbl', { style: { marginTop: '10px' } }, 'What set it off?'), choice(st, 'trigger', TRIGGERS)),
      h('div.row', { style: { justifyContent: 'center', marginTop: '14px' } }, h('button.btn.primary', { onclick: async () => {
        await db.put({ kind: 'craving', goal: GOAL, at: started, date: todayKey(), beaten, intensity: st.intensity || null, trigger: st.trigger || null, secs: Math.round((Date.now() - started) / 1000) });
        await logActivity(beaten ? 'cravingBeaten' : 'craving');
        stage.close();
        if (!beaten) slip(g);
      } }, 'Save')));
    left.textContent = '';
  };
  stage.el.append(h('div.top', h('b', '🆘 Craving SOS'), h('div.small', 'Cravings rise and fall like a wave, usually within a few minutes.')),
    h('div', { style: { width: '100%', maxWidth: '720px' } }, h('div.breath'), left, card),
    h('div.controls', h('a.btn', { href: 'tel:18007848669' }, '📞 Quitline'), h('button.btn', { onclick: () => done(false) }, 'I slipped'), h('button.btn.primary', { onclick: () => done(true) }, '✓ It passed')));
  speak('Breathe in slowly. This will pass. You do not have to act on it.');
  const ok = await countdown(stage, 300, s => { if (left.isConnected && left.textContent !== '') left.textContent = mmss(s); });
  if (ok && left.textContent !== '') { left.textContent = '0:00'; card.replaceChildren(h('div.big-text.serif', 'Five minutes. Still standing. 💪'), h('p.sub', 'Tap "It passed" to log the win, or keep breathing a little longer.')); }
}

const CHECKIN = [
  { name: 'free', label: 'Nicotine-free today?', type: 'choice', options: [['yes', '✅ Yes'], ['slip', '❌ I slipped']] },
  { name: 'cravings', label: 'How many cravings?', type: 'choice', options: [[0, 'None'], [2, 'A few'], [5, 'Several'], [9, 'Lots']] },
  { name: 'strongest', label: 'Strongest craving', type: 'choice', options: [[1, '1 mild'], [2, '2'], [3, '3'], [4, '4'], [5, '5 intense']] },
  { name: 'mood', label: 'Mood', type: 'choice', options: [[1, '😣'], [2, '😕'], [3, '😐'], [4, '🙂'], [5, '😄']] },
  { name: 'triggers', label: 'Triggers today', type: 'multi', options: TRIGGERS },
  { name: 'win', label: 'One win today', type: 'textarea', placeholder: 'Drank my coffee without one…' },
];

let tab = 'today', ticker = null;

export async function render(root) {
  const g = await loadGoal(GOAL, { started: false, attempts: [] }, QUIT_AFFIRMATIONS, AREA);
  const [allAffs, allReasons, allCravings, ci] = await Promise.all([db.all('affirmation'), db.all('reason'), db.all('craving'), checkins(GOAL)]);
  const affs = allAffs.filter(a => a.goal === GOAL);
  const reasons = allReasons.filter(r => r.goal === GOAL).reverse();
  const cravings = allCravings.filter(c => c.goal === GOAL).sort((a, b) => b.at - a.at);
  clearInterval(ticker);

  if (!g.started) {
    root.append(h('div.hero.g-hero.g-quit', h('div.small', 'Quit nicotine'), h('h1', 'Become nicotine-free'),
      h('p.sub', 'A live smoke-free streak, money saved, what your body is repairing, a craving SOS button, daily check-ins and affirmations.'),
      h('button.btn.primary.big', { onclick: () => setup(g, { first: true }) }, '🚭 Start my quit')),
    tip('Planning ahead for triggers, riding out cravings with a delay and breathing, and support (quitlines, nicotine replacement or medicines) each raise your chances of quitting for good.'));
    return;
  }

  const now = Date.now(), span = now - g.quitAt;
  const best = Math.max(g.best || 0, span);
  const days = Math.max(0, span / DAY);
  const saved = days * (g.costPerDay || 0), avoided = Math.floor(days * (g.unitsPerDay || 0));
  const counter = h('div.g-big', dur(span));
  const savedEl = h('b', money(saved));
  ticker = setInterval(() => { if (!counter.isConnected) return clearInterval(ticker); const s = Date.now() - g.quitAt; counter.textContent = dur(s); savedEl.textContent = money(Math.max(0, s / DAY) * (g.costPerDay || 0)); }, 1000);
  const next = MILESTONES.find(m => m[0] > span);
  const prev = [...MILESTONES].reverse().find(m => m[0] <= span);
  const today = ci.get('daily');

  const morning = () => session({ title: '🌅 Daily commitment', intro: 'Today I stay nicotine-free. I breathe through every craving and it passes.', affs, count: 6, list: reasons.map(r => r.text), listTitle: 'My reasons. Feel each one.', prompts: PROMPTS, goal: GOAL, activity: 'quitRitual', doneText: 'Done. Just today. You can do just today.' });

  const hero = h('div.hero.g-hero.g-quit',
    h('div.row.between', h('div.small', span < 0 ? 'Quit day coming up' : 'Nicotine-free for'), h('button.btn.sm.ghost', { onclick: () => setup(g) }, '✎ Edit')),
    counter,
    h('div.g-mini',
      h('div', savedEl, h('span', 'saved')),
      h('div', h('b', avoided.toLocaleString()), h('span', `${g.unit || 'cigarettes'} not used`)),
      h('div', h('b', Math.floor(best / DAY) + 'd'), h('span', 'longest streak'))),
    next ? h('div', { style: { margin: '12px 0 4px' } }, h('div.row.between.small', h('span', `Next: ${next[1]}`), h('span', dur(next[0] - span) + ' to go')),
      h('div.progress', h('i', { style: { width: Math.max(2, Math.min(100, (span - (prev?.[0] || 0)) / (next[0] - (prev?.[0] || 0)) * 100)) + '%' } }))) : null,
    h('div.row', { style: { marginTop: '12px' } },
      h('button.btn.g-sos', { onclick: () => sos(g, reasons, affs) }, '🆘 Craving SOS'),
      h('button.btn.primary', { onclick: () => checkinModal({ title: '✓ Daily check-in', goal: GOAL, type: 'daily', fields: CHECKIN, existing: today, onSaved: async r => { if (r.free === 'slip' && !today) { await slip(g); return true; } } }) }, (today ? '✓ ' : '') + 'Check in'),
      h('button.btn', { onclick: morning }, '🌅 Daily commitment')));

  const T = [['today', '📋 Today'], ['health', '🫁 Healing'], ['why', `💚 Reasons (${reasons.length})`], ['affirm', `💬 Affirmations (${affs.length})`], ['cravings', `🌊 Cravings (${cravings.length})`], ['help', '📞 Support']];
  let body;
  if (tab === 'today') {
    const beatenWeek = cravings.filter(c => c.beaten && now - c.at < 7 * DAY).length;
    body = [h('div.card', h('div.row.between', h('h2', 'Today'), h('span.tag' + (today ? '.ok' : ''), today ? 'Checked in' : 'Not yet')),
      today ? h('div.g-summary', h('p', today.free === 'slip' ? '❌ Slipped, streak restarted' : '✅ Nicotine-free'), today.cravings != null ? h('p', h('b', 'Cravings: '), { 0: 'None', 2: 'A few', 5: 'Several', 9: 'Lots' }[today.cravings]) : null, today.triggers?.length ? h('p.small', today.triggers.join(' · ')) : null, today.win ? h('p.journal-entry', h('b', 'Win: '), today.win) : null)
        : h('p.sub', 'Takes 20 seconds: cravings, mood, triggers and one win.'),
      dayStrip(14, k => { const c = ci.get('daily', k); return c ? (c.free === 'slip' ? 'bad' : 'ok') : ''; }, 'Last 14 days of check-ins')),
    h('div.grid.three.g-stats',
      h('div.card.stat', h('b', String(Math.floor(Math.max(0, days)))), h('span', 'days free')),
      h('div.card.stat', h('b', String(beatenWeek)), h('span', 'cravings beaten this week')),
      h('div.card.stat', h('b', money((g.costPerDay || 0) * 365)), h('span', 'saved per year'))),
    prev ? h('div.card.gold', h('div.small', `✓ Reached: ${prev[1]}`), h('p', prev[2])) : null,
    tip('Most cravings peak and fade within a few minutes. Delaying, slow breathing and changing what you are doing are proven ways to ride them out, and every time you do, the habit loop gets weaker.',
      'Nicotine replacement (patch plus gum or lozenge) or prescription medicines roughly double the chance of quitting. A pharmacist or doctor can help you pick one.')];
  } else if (tab === 'health') {
    body = [h('div.card', MILESTONES.map(([ms, label, text]) => {
      const done = span >= ms, pct = done ? 100 : Math.max(0, span / ms * 100);
      return h('div.g-mile' + (done ? '.done' : ''), h('span.check' + (done ? '.done' : ''), '✓'),
        h('div.body', h('div.row.between', h('b', label), h('span.small', done ? 'Reached' : dur(ms - span) + ' to go')), h('p', text), !done ? h('div.progress', h('i', { style: { width: pct + '%' } })) : null));
    })),
    h('p.small', 'Milestones are for quitting cigarettes, from the World Health Organization and the US CDC. For vapes and pouches the nicotine and withdrawal milestones apply; the rest depend on what you used. This is not medical advice.')];
  } else if (tab === 'why') {
    const edit = item => itemEditor({ kind: 'reason', goal: GOAL, title: 'Add a reason', label: 'Reason', placeholder: 'I want to…', hint: 'Make it personal. These show in the craving SOS.', item });
    const missing = STARTER_REASONS.filter(t => !reasons.some(r => r.text === t));
    body = [h('div.row', { style: { marginBottom: '12px' } }, h('button.btn.primary', { onclick: () => edit() }, '＋ Reason'),
      missing.length && reasons.length < 3 ? h('button.btn', { onclick: async () => { const base = Date.now(); for (const [i, text] of STARTER_REASONS.entries()) if (missing.includes(text)) await db.put({ kind: 'reason', goal: GOAL, text, created: base + i }); refresh(); } }, '✨ Add suggestions') : null),
    reasons.length ? h('div.card', reasons.map(r => h('div.list-item', { onclick: () => edit(r), style: { cursor: 'pointer' } }, h('span', '💚'), h('div.body', h('div.title', r.text)), h('span.icon-btn', '✎'))))
      : h('div.card', h('p.sub', 'Why are you quitting? Write the real reasons, the ones that hit you in the chest. You will see them every time a craving hits.'))];
  } else if (tab === 'affirm') {
    body = affTab(GOAL, AREA, affs, QUIT_AFFIRMATIONS);
  } else if (tab === 'cravings') {
    const trig = {}; for (const c of cravings) if (c.trigger) trig[c.trigger] = (trig[c.trigger] || 0) + 1;
    for (const c of ci.all) for (const t of c.triggers || []) trig[t] = (trig[t] || 0) + 1;
    const top = Object.entries(trig).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const hours = Array(24).fill(0); for (const c of cravings) hours[new Date(c.at).getHours()]++;
    const peak = cravings.length ? hours.indexOf(Math.max(...hours)) : null;
    const beaten = cravings.filter(c => c.beaten).length;
    body = [h('div.grid.three.g-stats',
      h('div.card.stat', h('b', String(beaten)), h('span', 'cravings beaten')),
      h('div.card.stat', h('b', cravings.length ? Math.round(beaten / cravings.length * 100) + '%' : '–'), h('span', 'ridden out')),
      h('div.card.stat', h('b', peak == null ? '–' : new Date(2000, 0, 1, peak).toLocaleTimeString(undefined, { hour: 'numeric' })), h('span', 'busiest hour'))),
    top.length ? h('div.card', h('h2', 'Your top triggers'), top.map(([t, n]) => h('div.list-item', h('div.body', t), h('b', String(n)))), h('p.small', 'Plan for these: "If I feel stressed after work, then I take a 5 minute walk."')) : null,
    cravings.length ? h('div.card', h('h2', 'Craving log'), cravings.slice(0, 40).map(c => h('div.list-item', h('span', c.beaten ? '🌊' : '❌'), h('div.body', h('div.title', (c.trigger || 'Craving') + (c.intensity ? ` · ${c.intensity}/5` : '')), h('span.small', `${fmtDate(c.at)} ${new Date(c.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`)))))
      : h('div.card', h('p.sub', 'Tap 🆘 Craving SOS the next time an urge hits. Each one you ride out is logged here.'))];
  } else {
    body = [h('div.card', h('h2', '📞 Free help (US)'),
      h('div.list-item', h('div.body', h('div.title', 'Quitline: 1-800-QUIT-NOW'), h('span.small', 'Free coaching by phone, and often free patches or gum.')), h('a.btn.sm.primary', { href: 'tel:18007848669' }, 'Call')),
      h('div.list-item', h('div.body', h('div.title', 'SmokefreeTXT'), h('span.small', 'Text QUIT to 47848 for daily support messages.')), h('a.btn.sm', { href: 'sms:47848&body=QUIT' }, 'Text')),
      h('div.list-item', h('div.body', h('div.title', 'smokefree.gov'), h('span.small', 'Quit plans, vaping help and the free quitSTART app.')), h('a.btn.sm', { href: 'https://smokefree.gov', target: '_blank', rel: 'noopener' }, 'Open'))),
    h('div.card', h('h2', '💊 Nicotine replacement and medicines'), h('p', 'Patches, gum, lozenges and prescription medicines make quitting much more likely, especially a patch combined with gum or a lozenge. Ask a pharmacist or doctor which fits you.')),
    h('div.card', h('h2', 'If you slip'), h('p', 'A slip is information, not failure. Note the trigger, restart your streak, and plan for that moment next time.'), h('button.btn.danger', { onclick: () => slip(g) }, 'Restart my streak')),
    h('p.small', 'This page supports your quit. It is not medical advice.')];
  }

  root.append(hero, tabs(T, tab, id => { tab = id; refresh(); }), body);
  return () => clearInterval(ticker);
}
