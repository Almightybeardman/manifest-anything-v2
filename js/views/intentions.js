import { h, modal, form, toast, confirmBox, pageHeader, empty, tip, fmtDate } from '../ui.js';
import { db, logActivity } from '../db.js';
import { AREAS, areaOf } from '../data.js';
import { refresh } from '../app.js';

const FIELDS = [
  { name: 'title', label: 'Wish', placeholder: 'What do you want to manifest?', hint: 'One specific wish that is challenging but possible for you. Write it as an outcome: "Earn $8k a month from my own business".' },
  { name: 'area', label: 'Area', type: 'select', options: AREAS.map(a => ({ value: a.id, label: `${a.icon} ${a.label}` })), default: 'growth' },
  { name: 'outcome', label: 'Outcome', type: 'textarea', rows: 3, placeholder: 'I would feel… I would be able to…', hint: 'The best thing about this coming true. How would you feel? Picture it as you write.' },
  { name: 'obstacle', label: 'Obstacle (inside you)', type: 'textarea', rows: 2, placeholder: 'I scroll my phone when I feel unsure…', hint: 'What in you most stands in the way? A habit, a feeling, a belief. Be honest, this is the step most people skip.' },
  { name: 'plan', label: 'If-then plan', type: 'textarea', rows: 2, placeholder: 'If I feel the urge to scroll, then I will work for just five minutes.', hint: 'If [obstacle happens], then I will [action]. Make the "then" something you can do in under a minute.' },
  { name: 'next', label: 'Next action', placeholder: 'The very next physical step', hint: 'Small enough to do today.' },
  { name: 'date', label: 'Target date (optional)', type: 'date' },
];

function editor(it = {}) {
  modal(c => h('div', h('h2', it.id ? 'Edit intention' : 'New intention'),
    h('p.small', 'This follows WOOP: Wish, Outcome, Obstacle, Plan.'),
    form(FIELDS, it, {
      onSubmit: async d => {
        if (!d.title) return toast('Name your wish first');
        await db.put({ status: 'active', ...it, kind: 'intention', ...d });
        await logActivity('intention');
        c(); toast('Intention set ✨'); if (location.hash.includes('new')) location.hash = '#/intentions'; else refresh();
      },
    })), { wide: true });
}

function card(it, all) {
  const a = areaOf(it.area);
  const done = it.status === 'done';
  const daysLeft = it.date ? Math.ceil((new Date(it.date + 'T23:59') - Date.now()) / 864e5) : null;
  const row = (label, v) => v ? h('p', h('b', label + ' '), v) : null;
  return h('div.card' + (it.focus && !done ? '.gold' : ''),
    h('div.row.between',
      h('div.row', h('span.tag', `${a.icon} ${a.label}`), it.focus && !done ? h('span.tag.gold', 'Focus') : null, done ? h('span.tag.ok', '✓ Manifested ' + (it.doneAt ? fmtDate(it.doneAt) : '')) : null,
        daysLeft != null && !done ? h('span.tag', daysLeft >= 0 ? `${daysLeft} days left` : 'past target date') : null),
      h('div', h('button.icon-btn', { title: 'Edit', onclick: () => editor(it) }, '✎'),
        h('button.icon-btn', { title: 'Delete', onclick: async () => { if (await confirmBox('Delete this intention?')) { await db.del(it.id); refresh(); } } }, '🗑'))),
    h('h2', { style: { margin: '8px 0' } }, it.title),
    row('Outcome:', it.outcome), row('Obstacle:', it.obstacle), row('Plan:', it.plan), row('Next action:', it.next),
    h('div.row', { style: { marginTop: '10px' } },
      !done && !it.focus ? h('button.btn.sm', { onclick: async () => { for (const o of all) if (o.focus) { o.focus = false; await db.put(o); } it.focus = true; await db.put(it); refresh(); } }, '🎯 Make focus') : null,
      !done ? h('a.btn.sm', { href: '#/visualize' }, '👁️ Visualise') : null,
      !done ? h('button.btn.sm.primary', { onclick: async () => { it.status = 'done'; it.doneAt = Date.now(); it.focus = false; await db.put(it); await db.put({ kind: 'journal', type: 'win', text: 'Manifested: ' + it.title }); toast('It happened. Logged to your evidence 🎉'); refresh(); } }, '✓ It happened') : h('button.btn.sm', { onclick: async () => { it.status = 'active'; await db.put(it); refresh(); } }, 'Reopen')));
}

export async function render(root, params) {
  const all = await db.all('intention');
  if (params[0] === 'new') setTimeout(() => editor(), 0);
  const active = all.filter(i => i.status !== 'done'), done = all.filter(i => i.status === 'done');
  root.append(
    pageHeader('Intentions', 'What you are calling in, and your plan to meet it halfway.', h('button.btn.primary', { onclick: () => editor() }, '＋ New intention')),
    tip('Purely fantasising about a wish can sap the energy to pursue it. Pairing the wish with its inner obstacle and an if-then plan (WOOP) reverses that, and improved goal attainment across a meta-analysis of 20+ controlled studies.',
      'Keep three or fewer active intentions and choose one as your focus. Specific, challenging goals outperform vague "do my best" ones.'),
    active.length ? active.sort((a, b) => (b.focus ? 1 : 0) - (a.focus ? 1 : 0)).map(i => card(i, all))
      : empty('🧭', 'No active intentions', 'Set one clear wish and the plan that makes it real.', h('button.btn.primary', { onclick: () => editor() }, '＋ New intention')),
    done.length ? h('div', h('h2', { style: { margin: '22px 0 10px' } }, '🏆 Manifested'), done.map(i => card(i, all))) : null,
  );
}
