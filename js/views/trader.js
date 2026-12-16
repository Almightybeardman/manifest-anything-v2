// Trader focus: becoming a calm, disciplined, consistent trader.
// Identity affirmations, pre-market and post-session check-ins, written rules with a pre-trade
// checklist, a trade journal that compares plan-followed vs plan-broken results, and a tilt reset.
import { h, modal, form, toast, tip, fmtDate, pick } from '../ui.js';
import { db, logActivity, todayKey } from '../db.js';
import { openStage, speak, stopSpeaking } from '../stage.js';
import { refresh } from '../app.js';
import { loadGoal, saveGoal, checkinModal, checkins, dayStrip, tabs, affTab, itemEditor, session, countdown, mmss } from './goal-kit.js';

const GOAL = 'trader', AREA = 'wealth';

export const TRADER_AFFIRMATIONS = [
  'I am a calm, disciplined trader.',
  'I follow my plan, every trade, every day.',
  'I protect my capital first. Profits follow.',
  'I only take setups that meet my rules.',
  'I am patient. I wait for my price.',
  'Sitting on my hands is a winning position.',
  'A loss is a cost of doing business, not a verdict on me.',
  'I take my stop without hesitation.',
  'I let my winners work and cut my losers fast.',
  'I trade what I see, not what I hope.',
  'I am detached from any single trade. My edge plays out over many.',
  'I risk the same small amount on every trade.',
  'I never revenge trade. After a loss, I reset.',
  'I am fine missing a move. There is always another setup.',
  'Boredom is not a reason to trade.',
  'I respect my daily loss limit as a hard wall.',
  'I stop when I hit my limit, and I am proud of it.',
  'I am consistent, and consistency compounds.',
  'My job is to execute my process well. The money is the by-product.',
  'I judge my day by how well I followed my rules, not by P&L.',
  'I am calm under pressure. My breathing stays slow.',
  'I notice fear and greed, and I let them pass without acting.',
  'I think in probabilities. Any trade can lose, and that is fine.',
  'I am getting better every single week.',
  'I review my trades honestly and learn from every one.',
  'I size my positions so no single trade can hurt me.',
  'I trade from abundance, not desperation.',
  'I am grateful for the market and the opportunities it gives me.',
  'I have a clear edge, and I trust it.',
  'I keep it simple. Fewer, better trades.',
  'I am the kind of trader who makes money in the long run.',
  'Every good decision I make reinforces my discipline.',
  'I am becoming a consistently profitable trader.',
  'I deserve the success my discipline creates.',
  'I treat trading as a business, with rules and records.',
  'When I am unsure, I stay out.',
  'I accept the risk before I enter, so I am at peace with any outcome.',
  'Green or red, I followed my plan and that is a good day.',
  'I trade at my best when I am rested, focused and calm.',
  'Money flows to me through patience and skill.',
];

export const STARTER_RULES = [
  'I risk no more than 1% of my account on any trade.',
  'Every trade has a stop loss before I enter.',
  'I only take setups from my written plan.',
  'If I hit my daily loss limit, I stop trading for the day.',
  'If I lose two trades in a row, I take a 15 minute break.',
  'I do not move my stop further away.',
  'No trading in the first 5 minutes after the open or right before big news.',
  'I log every trade, wins and losses.',
];

const EMOTIONS = ['Calm', 'Focused', 'Confident', 'Patient', 'FOMO', 'Fear', 'Greed', 'Revenge', 'Bored', 'Frustrated', 'Overconfident', 'Tired'];
const PROMPTS_AM = ['What would a calm, disciplined version of me do today?', 'What is the one setup I am waiting for today?', 'What will I do if my first trade is a loss?', 'How will I know when to stop today?'];
const PROMPTS_TILT = ['What is the next right action?', 'What did the market show me, without judging it?', 'What rule protects me right now?'];

const PRE = [
  { name: 'sleep', label: 'How rested am I?', type: 'choice', options: [[1, '😴 Rough'], [2, 'Low'], [3, 'OK'], [4, 'Good'], [5, '⚡ Great']] },
  { name: 'state', label: 'How do I feel right now?', type: 'multi', options: EMOTIONS },
  { name: 'fit', label: 'Am I fit to trade today?', type: 'choice', options: [['yes', '✅ Yes, full plan'], ['small', '🟡 Smaller size'], ['sit', '🛑 Sitting out']], hint: 'Tired, angry or chasing a loss from yesterday? Smaller size or sitting out is a professional call.' },
  { name: 'maxLoss', label: 'My max loss today', placeholder: '$200 or 2R', hint: 'When I hit it, I am done. No exceptions.' },
  { name: 'plan', label: 'Setups and levels I am watching', type: 'textarea', placeholder: 'ES above 5120 pullback to VWAP…' },
];
const POST = [
  { name: 'rules', label: 'Did I follow my rules?', type: 'choice', options: [['yes', '✅ All of them'], ['mostly', '🟡 Mostly'], ['no', '❌ No']] },
  { name: 'emotions', label: 'What did I feel while trading?', type: 'multi', options: EMOTIONS },
  { name: 'discipline', label: 'Discipline score', type: 'choice', options: [[1, '1'], [2, '2'], [3, '3'], [4, '4'], [5, '5']] },
  { name: 'best', label: 'Best decision today', type: 'textarea', placeholder: 'I passed on a setup that did not meet my rules…' },
  { name: 'lesson', label: 'One lesson for tomorrow', type: 'textarea' },
];

const num = v => { const n = parseFloat(String(v ?? '').replace(/[^0-9.+-]/g, '')); return Number.isFinite(n) ? n : null; };

function goalEditor(g) {
  modal(c => h('div', h('h2', 'Edit trader focus'),
    form([
      { name: 'identity', label: 'Who I am as a trader', type: 'textarea', rows: 3, hint: 'Your identity statement. It opens every ritual.' },
      { name: 'why', label: 'Why this matters to me', type: 'textarea', rows: 3, placeholder: 'Freedom, providing for…' },
      { name: 'vision', label: 'What it looks like when I am consistent', type: 'textarea', rows: 3, placeholder: 'Green months, calm days, done trading by 11…' },
      { name: 'markets', label: 'What I trade', placeholder: 'Futures, options, forex, crypto…' },
    ], g, { onSubmit: async d => { Object.assign(g, d); await saveGoal(g); c(); refresh(); } })), { wide: true });
}

function tradeEditor(t = {}) {
  const f = form([
    { name: 'date', label: 'Date', type: 'date', default: todayKey() },
    { name: 'symbol', label: 'Symbol', placeholder: 'ES, NQ, AAPL, EURUSD…' },
    { name: 'side', label: 'Direction', type: 'select', options: [{ value: 'long', label: 'Long' }, { value: 'short', label: 'Short' }], default: 'long' },
    { name: 'setup', label: 'Setup', placeholder: 'Opening range break, VWAP pullback…' },
    { name: 'r', label: 'Result in R', placeholder: '2, -1, 0.5', hint: 'R = profit or loss divided by what you risked. A full stop-out is -1.' },
    { name: 'pnl', label: 'Profit or loss ($, optional)', placeholder: '-120 or 340' },
    { name: 'plan', label: 'Followed my plan?', type: 'select', options: [{ value: 'yes', label: '✅ Yes' }, { value: 'no', label: '❌ No' }], default: 'yes' },
    { name: 'emotion', label: 'Main emotion', type: 'select', options: ['', ...EMOTIONS], default: '' },
    { name: 'note', label: 'Note', type: 'textarea', rows: 2 },
  ], { ...t, r: t.r ?? '', pnl: t.pnl ?? '' }, {
    submit: t.id ? 'Save' : 'Log trade',
    onSubmit: async d => {
      const rec = { ...t, kind: 'trade', goal: GOAL, ...d, r: num(d.r), pnl: num(d.pnl), symbol: d.symbol.toUpperCase() };
      await db.put(rec); if (!t.id) await logActivity('trade');
      close(); toast(rec.plan === 'yes' ? 'Logged. Process over outcome ✓' : 'Logged. Noticing it is how it changes.'); refresh();
    },
    extra: t.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { await db.del(t.id); close(); refresh(); } }, '🗑 Delete') : null,
  });
  for (const k of ['r', 'pnl']) f.querySelector('#f-' + k)?.setAttribute('inputmode', 'decimal');
  const close = modal(h('div', h('h2', t.id ? 'Edit trade' : 'Log a trade'), f), { wide: true });
}

function preTrade(rules) {
  if (!rules.length) return toast('Add your rules first');
  const ticks = new Set();
  modal(c => {
    const go = h('button.btn.primary', { disabled: true, onclick: async () => { await logActivity('pretrade'); c(); toast('Clear to trade. Execute, then let it go.'); } }, 'All clear: take the trade');
    const box = h('div', h('h2', '✅ Pre-trade checklist'), h('p.small', 'Tick each one honestly. If you cannot tick one, skip this trade.'),
      rules.map((r, i) => h('label.g-tick', h('input', { type: 'checkbox', onchange: e => { e.target.checked ? ticks.add(i) : ticks.delete(i); go.disabled = ticks.size !== rules.length; } }), h('span', r.text))),
      h('div.row.end', { style: { marginTop: '12px' } }, h('button.btn', { onclick: () => { c(); toast('Skipping is a winning trade too.'); } }, 'Skip this trade'), go));
    return box;
  }, { wide: true });
}

async function tiltReset(affs, rules) {
  const calm = affs.filter(a => /calm|loss|revenge|reset|stop|breath|fear|detached|accept|patient/i.test(a.text));
  const stage = openStage({ onClose: () => { stopSpeaking(); refresh(); } });
  const body = h('div', { style: { width: '100%', maxWidth: '720px' } });
  const controls = h('div.controls', h('button.btn', { onclick: () => stage.close() }, 'Close'));
  stage.el.append(h('div.top', h('b', '🛑 Tilt reset')), body, controls);
  const left = h('div.g-count', '2:00');
  body.append(h('div.breath'), left, h('div.big-text.serif', 'Hands off. Step back from the screen.'), h('p.sub', 'Breathe in as the circle grows, out as it shrinks. Nothing to do for two minutes.'));
  speak('Hands off. Step back from the screen. Breathe in slowly, and let it out even slower.');
  const ok = await countdown(stage, 120, s => { left.textContent = mmss(s); });
  if (!ok) return;
  const line = calm.length ? pick(calm).text : 'A loss is a cost of doing business, not a verdict on me.';
  const loss = rules.filter(r => /loss|limit|break|stop|row/i.test(r.text)).slice(0, 3);
  body.replaceChildren(h('div.big-text.serif', '“' + line + '”'),
    loss.length ? h('div.card', { style: { marginTop: '20px', textAlign: 'left' } }, h('div.small', 'Your rules say:'), loss.map(r => h('p', '• ' + r.text))) : null,
    h('p.serif', { style: { fontSize: '1.3rem', marginTop: '18px' } }, pick(PROMPTS_TILT)));
  speak(line);
  controls.replaceChildren(
    h('button.btn', { onclick: async () => { await logActivity('tilt'); toast('Done for today. That is discipline. 💪', 3500); stage.close(); } }, '🛑 Done for today'),
    h('button.btn.primary', { onclick: async () => { await logActivity('tilt'); toast('Back in. Small size, A+ setups only.', 3500); stage.close(); } }, 'Back in, by my rules'));
}

function stats(trades) {
  const rs = trades.filter(t => t.r != null);
  const sum = a => a.reduce((s, x) => s + x, 0);
  const grp = list => { const r = list.filter(t => t.r != null); return { n: list.length, win: r.length ? Math.round(r.filter(t => t.r > 0).length / r.length * 100) : null, avg: r.length ? sum(r.map(t => t.r)) / r.length : null, total: sum(r.map(t => t.r)) }; };
  return { all: grp(trades), plan: grp(trades.filter(t => t.plan === 'yes')), broke: grp(trades.filter(t => t.plan === 'no')), pnl: sum(trades.map(t => t.pnl || 0)), hasPnl: trades.some(t => t.pnl != null), adherence: trades.length ? Math.round(trades.filter(t => t.plan === 'yes').length / trades.length * 100) : null, rCount: rs.length };
}
const fmtR = v => v == null ? '–' : (v > 0 ? '+' : '') + (Math.round(v * 100) / 100) + 'R';

let tab = 'today';

export async function render(root) {
  const g = await loadGoal(GOAL, { identity: 'I am a calm, disciplined trader. I follow my plan, protect my capital and let my edge play out.', why: '', vision: '' }, TRADER_AFFIRMATIONS, AREA);
  const [allAffs, allRules, allTrades, ci] = await Promise.all([db.all('affirmation'), db.all('rule'), db.all('trade'), checkins(GOAL)]);
  const affs = allAffs.filter(a => a.goal === GOAL);
  const rules = allRules.filter(r => r.goal === GOAL).reverse();
  const trades = allTrades.filter(t => t.goal === GOAL).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.created - a.created);
  const pre = ci.get('pre'), post = ci.get('post');

  // Rule-following streak: consecutive reviewed sessions where all or most rules were followed (days off do not break it)
  const reviews = ci.all.filter(c => c.type === 'post').sort((a, b) => b.date.localeCompare(a.date));
  let streak = 0; for (const r of reviews) { if (r.rules === 'yes' || r.rules === 'mostly') streak++; else break; }

  const ritual = () => session({ title: '☀️ Pre-market ritual', intro: g.identity, affs, count: 6, list: rules.map(r => r.text), listTitle: 'My rules. Read each one slowly.', prompts: PROMPTS_AM, goal: GOAL, activity: 'traderRitual', doneText: 'Done. Trade your plan. Nothing else.' });

  const hero = h('div.hero.g-hero.g-trader',
    h('div.row.between', h('div', h('div.small', 'Trader focus'), h('h1', 'Disciplined trader')), h('span.streak', '🎯 ', `${streak} session${streak === 1 ? '' : 's'} on plan`)),
    h('p.aff.serif', '“' + g.identity + '”'),
    h('div.row',
      h('button.btn.primary', { onclick: ritual }, '☀️ Pre-market ritual'),
      h('button.btn', { onclick: () => preTrade(rules) }, '✅ Pre-trade check'),
      h('button.btn.g-stop', { onclick: () => tiltReset(affs, rules) }, '🛑 Tilt reset'),
      h('button.btn', { onclick: () => goalEditor(g) }, '✎ Edit')));

  const T = [['today', '📋 Today'], ['affirm', `💬 Affirmations (${affs.length})`], ['rules', `📜 Rules (${rules.length})`], ['journal', `📒 Trades (${trades.length})`], ['why', '🧭 Vision']];
  let body;
  if (tab === 'today') {
    const card = (title, sub, done, rec, fields, type) => h('div.card', h('div.row.between', h('h2', title), h('span.tag' + (done ? '.ok' : ''), done ? 'Done today' : 'Not yet')),
      h('p.small', sub),
      rec ? h('div.g-summary', type === 'pre'
        ? [rec.fit && h('p', h('b', 'Today: '), { yes: '✅ Full plan', small: '🟡 Smaller size', sit: '🛑 Sitting out' }[rec.fit]), rec.maxLoss && h('p', h('b', 'Max loss: '), rec.maxLoss), rec.plan && h('p.journal-entry', h('b', 'Watching: '), rec.plan), rec.state?.length ? h('p.small', rec.state.join(' · ')) : null]
        : [rec.rules && h('p', h('b', 'Rules: '), { yes: '✅ All', mostly: '🟡 Mostly', no: '❌ Broke them' }[rec.rules]), rec.discipline && h('p', h('b', 'Discipline: '), `${rec.discipline}/5`), rec.best && h('p.journal-entry', h('b', 'Best decision: '), rec.best), rec.lesson && h('p.journal-entry', h('b', 'Lesson: '), rec.lesson)]) : null,
      h('button.btn' + (done ? '' : '.primary'), { onclick: () => checkinModal({ title, goal: GOAL, type, fields, existing: rec }) }, done ? '✎ Edit' : '▶ Check in'));
    body = [h('div.grid.two',
      card('☀️ Pre-market check-in', 'Before the open: how you feel, your plan, your max loss.', !!pre, pre, PRE, 'pre'),
      card('🌙 Post-session review', 'After you stop: did you follow your rules? What did you learn?', !!post, post, POST, 'post')),
    h('div.card', dayStrip(14, k => { const p = ci.get('post', k); return !p ? (ci.get('pre', k) ? 'mid' : '') : p.rules === 'yes' ? 'ok' : p.rules === 'mostly' ? 'mid' : 'bad'; }, 'Last 14 days · green: rules followed · yellow: mostly or pre-market only · red: rules broken')),
    tip('Pre-commitment (writing your plan and loss limit before you are in a trade) and reviewing process rather than profit are two of the most consistent habits of disciplined traders. If-then plans like "if I lose two in a row, then I take a break" make the right action automatic under stress.',
      'The tilt reset uses a two-minute pause with slow breathing, which calms the stress response before you make another decision.')];
  } else if (tab === 'affirm') {
    body = affTab(GOAL, AREA, affs, TRADER_AFFIRMATIONS);
  } else if (tab === 'rules') {
    const edit = item => itemEditor({ kind: 'rule', goal: GOAL, title: 'New rule', label: 'Rule', placeholder: 'If I…, then I…', hint: 'Short and checkable. If-then rules work best.', item });
    const missing = STARTER_RULES.filter(t => !rules.some(r => r.text === t));
    body = [h('div.row', { style: { marginBottom: '12px' } },
      h('button.btn.primary', { onclick: () => preTrade(rules) }, '✅ Pre-trade checklist'),
      h('button.btn', { onclick: () => edit() }, '＋ Rule'),
      missing.length ? h('button.btn', { onclick: async () => { const base = Date.now(); for (const [i, text] of STARTER_RULES.entries()) if (missing.includes(text)) await db.put({ kind: 'rule', goal: GOAL, text, created: base + i }); refresh(); } }, rules.length ? '✨ Add missing starter rules' : '✨ Add starter rules') : null),
    rules.length ? h('div.card', rules.map((r, i) => h('div.list-item', { onclick: () => edit(r), style: { cursor: 'pointer' } }, h('b.g-num', i + 1), h('div.body', h('div.title', r.text)), h('span.icon-btn', '✎'))))
      : h('div.card', h('p.sub', 'Your rules are your edge in writing. Start with the starter set and make them yours.')),
    h('p.small', 'Your rules show in the pre-market ritual, the pre-trade checklist and the tilt reset.')];
  } else if (tab === 'journal') {
    const s = stats(trades);
    const stat = (v, l) => h('div.card.stat', h('b', String(v)), h('span', l));
    body = [h('div.row', { style: { marginBottom: '12px' } }, h('button.btn.primary', { onclick: () => tradeEditor() }, '＋ Log trade')),
      trades.length ? [h('div.grid.three.g-stats',
        stat(s.all.n, 'trades'), stat(s.all.win == null ? '–' : s.all.win + '%', 'win rate'), stat(fmtR(s.all.avg), 'average'),
        stat(fmtR(s.all.total), 'total'), stat(s.adherence + '%', 'followed plan'), s.hasPnl ? stat((s.pnl < 0 ? '-$' : '$') + Math.abs(Math.round(s.pnl)).toLocaleString(), 'P&L') : null),
      s.plan.n && s.broke.n ? h('div.card.gold', h('h2', 'Plan followed vs plan broken'),
        h('p', `When you followed your plan: ${s.plan.n} trade${s.plan.n === 1 ? '' : 's'}, ${s.plan.win ?? '–'}% wins, ${fmtR(s.plan.avg)} average.`),
        h('p', `When you broke it: ${s.broke.n} trade${s.broke.n === 1 ? '' : 's'}, ${s.broke.win ?? '–'}% wins, ${fmtR(s.broke.avg)} average.`),
        h('p.small', 'This is the number that changes behaviour. Keep logging honestly.')) : null,
      h('div.card', trades.map(t => h('div.list-item', { onclick: () => tradeEditor(t), style: { cursor: 'pointer' } },
        h('div.body', h('div.title', `${t.symbol || '—'} · ${t.side === 'short' ? 'Short' : 'Long'}${t.setup ? ' · ' + t.setup : ''}`),
          h('span.small', `${t.date ? fmtDate(t.date + 'T12:00') : ''}${t.emotion ? ' · ' + t.emotion : ''}${t.note ? ' · ' + t.note : ''}`)),
        h('div', { style: { textAlign: 'right' } }, h('b.g-r' + (t.r > 0 ? '.up' : t.r < 0 ? '.down' : ''), fmtR(t.r)), h('div', h('span.tag' + (t.plan === 'yes' ? '.ok' : '.g-bad'), t.plan === 'yes' ? 'On plan' : 'Off plan'))))))]
        : h('div.card', h('p.sub', 'Log each trade with its R result and whether you followed your plan. After a few weeks you will see, in your own numbers, what discipline is worth.'))];
  } else {
    const sec = (t, v, ph) => h('div.card', h('h2', t), v ? h('p.journal-entry', v) : h('p.sub', ph));
    body = [sec('Who I am as a trader', g.identity), sec('Why this matters to me', g.why, 'Write why consistent trading matters to you.'), sec('What it looks like when I am consistent', g.vision, 'Describe a normal week as the trader you are becoming.'),
      g.markets ? sec('What I trade', g.markets) : null,
      h('button.btn', { onclick: () => goalEditor(g) }, '✎ Edit'),
      h('p.small', { style: { marginTop: '14px' } }, 'This page supports your mindset and discipline. It is not financial advice.')];
  }

  root.append(hero, tabs(T, tab, id => { tab = id; refresh(); }), body);
}
