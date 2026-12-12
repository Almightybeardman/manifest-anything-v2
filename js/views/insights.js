import { h, pageHeader } from '../ui.js';
import { db, activityDays, streakFrom, todayKey } from '../db.js';

const LABELS = { affirm: ['💬', 'Affirmation sessions'], visualize: ['👁️', 'Visualisations'], audio: ['🎧', 'Audio sessions'], vision: ['🖼️', 'Vision board focus'], gratitude: ['🙏', 'Gratitude entries'], script: ['✍️', 'Scripting entries'], win: ['🏆', 'Wins logged'], habit: ['✅', 'Habit check-ins'], intention: ['🧭', 'Intentions set'] };

export async function render(root) {
  const days = await activityDays();
  const intentions = await db.all('intention');
  const keys = Object.keys(days);
  const totals = {}; for (const c of Object.values(days)) for (const [k, v] of Object.entries(c)) totals[k] = (totals[k] || 0) + v;
  let best = 0, run = 0, prev = null;
  for (const k of keys.sort()) { const d = new Date(k + 'T12:00'); run = prev && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
  const weeks = 18, cells = [];
  const start = new Date(); start.setDate(start.getDate() - (weeks * 7 - 1) - start.getDay() + 6 - 6);
  const d = new Date(); d.setDate(d.getDate() - d.getDay() - (weeks - 1) * 7);
  while (d <= new Date()) { const k = todayKey(d); const n = Object.values(days[k] || {}).reduce((a, b) => a + b, 0); cells.push(h('i' + (n ? '.l' + Math.min(4, Math.ceil(n / 2)) : ''), { title: `${k}: ${n} practice${n === 1 ? '' : 's'}` })); d.setDate(d.getDate() + 1); }
  const last7 = [...Array(7)].filter((_, i) => { const x = new Date(); x.setDate(x.getDate() - i); return days[todayKey(x)]; }).length;

  root.append(
    pageHeader('Insights', 'Consistency is the multiplier. Here is yours.'),
    h('div.grid.three',
      h('div.card.stat', h('b', streakFrom(days)), h('span', 'day streak')),
      h('div.card.stat', h('b', best), h('span', 'best streak')),
      h('div.card.stat', h('b', keys.length), h('span', 'days practised')),
      h('div.card.stat', h('b', `${last7}/7`), h('span', 'this week')),
      h('div.card.stat', h('b', intentions.filter(i => i.status === 'done').length), h('span', 'intentions manifested'))),
    h('div.card', h('h2', `Last ${weeks} weeks`), h('div.heat', cells)),
    h('div.card', h('h2', 'Practice totals'),
      Object.keys(totals).length ? Object.entries(LABELS).filter(([k]) => totals[k]).map(([k, [ic, label]]) => h('div.list-item', h('span', ic), h('div.body', label), h('b', totals[k])))
        : h('p.sub', 'Complete any practice and it will show up here.')),
  );
}
