import { h, pick } from '../ui.js';
import { db, activityDays, streakFrom, todayKey } from '../db.js';
import { DEFAULT_RITUAL, QUOTES, areaOf } from '../data.js';
import { shouldOfferAi, offerAiVoice } from '../ai-offer.js';
import { refresh } from '../app.js';
import { phone, liveOrder } from './focus.js';

function dayIndex() { const d = new Date(); return Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 864e5); }

export async function render(root) {
  const [name, affs, intentions, days, habits, people, viz] = await Promise.all([
    db.kv.get('name', ''), db.all('affirmation'), db.all('intention'), activityDays(), db.all('habit'), db.all('person'), db.all('vision'),
  ]);
  const hr = new Date().getHours();
  const greet = hr < 5 ? 'Still up' : hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening';
  const counts = days[todayKey()] || {};
  const streak = streakFrom(days);
  const favs = affs.filter(a => a.fav);
  const pool = favs.length ? favs : affs;
  const aff = pool.length ? pool[dayIndex() % pool.length] : null;
  const active = intentions.filter(i => i.status !== 'done');
  const focus = active.find(i => i.focus) || active[0];

  const ritual = (title, items) => {
    const done = items.filter(i => counts[i.id]).length;
    return h('div.card', h('div.row.between', h('h2', title), h('span.tag' + (done === items.length ? '.ok' : ''), `${done}/${items.length}`)),
      items.map(i => h('a.ritual', { href: i.route },
        h('span.check' + (counts[i.id] ? '.done' : ''), '✓'),
        h('span.grow', i.label), h('span.small', `${i.mins} min`))));
  };

  const today = todayKey();
  const habitsDone = habits.filter(hb => hb.log?.[today]).length;

  const offerVoice = await shouldOfferAi({ ignoreDismissed: false }).catch(() => false);

  root.append(
    h('div.hero',
      h('div.row.between', h('div', h('div.small', new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })), h('h1', `${greet}${name ? ', ' + name : ''}`)),
        h('span.streak', '🔥 ', `${streak} day${streak === 1 ? '' : 's'}`)),
      aff ? h('p.aff.serif', '“' + aff.text + '”') : h('p.aff.serif', pick(QUOTES)),
      h('div.row', h('a.btn.primary', { href: '#/affirm/practice' }, '▶ Practise affirmations'), h('a.btn', { href: '#/audio' }, '🎧 Play audio'))),

    offerVoice ? h('div.card.glow', h('h2', '✨ Get a lifelike voice'), h('p.sub', 'This browser only has robotic computer voices. Switch on the app\'s built-in AI voice for affirmations and guided sessions. Free, one-time download.'),
      h('button.btn.primary', { onclick: async () => { await offerAiVoice(); refresh(); } }, 'Turn on lifelike voice')) : null,

    focus
      ? h('div.card.gold', h('div.small', 'Focus intention'), h('h2', `${areaOf(focus.area).icon} ${focus.title}`),
        focus.plan && h('p', h('b', 'Plan: '), focus.plan),
        focus.next && h('p', h('b', 'Next action: '), focus.next),
        h('div.row', h('a.btn.sm', { href: '#/intentions' }, 'Open intentions'), h('a.btn.sm', { href: '#/visualize' }, 'Visualise it')))
      : h('div.card.gold', h('h2', 'Start with one clear intention'), h('p.sub', 'Name what you want, why you want it, the obstacle inside you, and your if-then plan. Everything else in the app builds on it.'),
        h('a.btn.primary', { href: '#/intentions/new' }, '＋ Set my first intention')),

    ...people.map(p => {
      const texts = viz.filter(v => v.person === p.id && v.type === 'text' && v.from !== 'me');
      // Live: show the message that arrived most recently. Otherwise rotate one a day.
      const t = !texts.length ? null : p.live !== false ? liveOrder(texts).pop() : texts[dayIndex() % texts.length];
      return h('div.card.gold', h('div.row.between', h('h2', `💞 ${p.name}`), h('span.tag' + (counts.ritualAm && counts.ritualPm ? '.ok' : ''), `${(counts.ritualAm ? 1 : 0) + (counts.ritualPm ? 1 : 0)}/2 rituals`)),
        p.feel ? h('p.serif', '“' + p.feel + '”') : null,
        t ? h('div', { style: { margin: '10px 0' } }, phone(p, [t])) : null,
        h('div.row', h('a.btn.sm' + (counts.ritualAm ? '' : '.primary'), { href: `#/focus/${p.id}/am` }, (counts.ritualAm ? '✓ ' : '') + '☀️ Wake-up ritual'),
          h('a.btn.sm' + (counts.ritualPm || !counts.ritualAm ? '' : '.primary'), { href: `#/focus/${p.id}/pm` }, (counts.ritualPm ? '✓ ' : '') + '🌙 Bedtime ritual'),
          h('a.btn.sm', { href: `#/focus/${p.id}` }, 'Open')));
    }),

    h('div.grid.two', ritual(hr < 15 ? '☀️ Morning practice' : '☀️ Morning practice', DEFAULT_RITUAL.morning), ritual('🌙 Evening practice', DEFAULT_RITUAL.evening)),

    habits.length ? h('a.card', { href: '#/habits', style: { display: 'block', textDecoration: 'none', color: 'inherit' } },
      h('div.row.between', h('h2', '✅ Habits today'), h('span.tag', `${habitsDone}/${habits.length}`)),
      h('div.progress', h('i', { style: { width: (habits.length ? habitsDone / habits.length * 100 : 0) + '%' } }))) : null,

    h('div.tiles',
      [['#/vision', '🖼️', 'Vision board', 'See it daily'], ['#/visualize', '👁️', 'Visualise', 'Guided sessions'], ['#/journal', '📓', 'Journal', 'Gratitude & scripting'], ['#/habits', '✅', 'Habits', 'Aligned action'], ['#/insights', '📈', 'Insights', 'Your consistency'], ['#/research', '🔬', 'Research', 'What works & why']]
        .map(([href, ic, t, s]) => h('a.tile', { href }, h('div.ic', ic), h('b', t), h('span', s)))),
  );
}
