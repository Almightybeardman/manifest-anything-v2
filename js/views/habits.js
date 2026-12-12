import { h, modal, form, toast, confirmBox, pageHeader, empty, tip } from '../ui.js';
import { db, todayKey, logActivity } from '../db.js';
import { refresh } from '../app.js';

function editor(hb = {}) {
  modal(c => h('div', h('h2', hb.id ? 'Edit habit' : 'New habit'), form([
    { name: 'title', label: 'Habit', placeholder: 'Work on my business for 25 minutes', hint: 'An action that the person who already has what you want would do daily. Start tiny.' },
    { name: 'cue', label: 'Cue (when and where)', placeholder: 'After I pour my morning coffee, at my desk', hint: 'Tying a habit to a fixed cue is what makes it automatic.' },
  ], hb, { onSubmit: async d => { if (!d.title) return toast('Name the habit'); await db.put({ log: {}, ...hb, kind: 'habit', ...d }); c(); refresh(); } })));
}

function streak(log) { let n = 0; const d = new Date(); if (!log[todayKey(d)]) d.setDate(d.getDate() - 1); while (log[todayKey(d)]) { n++; d.setDate(d.getDate() - 1); } return n; }

export async function render(root) {
  const habits = (await db.all('habit')).reverse();
  const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() - (6 - i)); return d; });
  root.append(
    pageHeader('Habits', 'Aligned action. The part of manifesting that is fully in your hands.', h('button.btn.primary', { onclick: () => editor() }, '＋ New habit')),
    tip('In a study of 96 people, a new daily behaviour took a median of 66 days to become automatic, ranging from 18 to 254. Missing a single day did not hurt.', 'So tie each habit to a cue, expect it to take a couple of months, and never worry about one missed day. Just do not miss twice.'),
    habits.length ? habits.map(hb => {
      hb.log ||= {}; const total = Object.keys(hb.log).length;
      return h('div.card',
        h('div.row.between', h('div.grow', h('h2', hb.title), hb.cue && h('div.small', '⏰ ' + hb.cue)),
          h('span.tag.gold', `🔥 ${streak(hb.log)}`), h('span.tag', `${total} total`),
          h('button.icon-btn', { onclick: () => editor(hb) }, '✎'),
          h('button.icon-btn', { onclick: async () => { if (await confirmBox('Delete this habit and its history?')) { await db.del(hb.id); refresh(); } } }, '🗑')),
        h('div.progress', { style: { marginTop: '10px' }, title: 'Progress to 66 days' }, h('i', { style: { width: Math.min(100, total / 66 * 100) + '%' } })),
        h('div.week', days.map(d => { const k = todayKey(d); return h('button.day' + (hb.log[k] ? '.done' : '') + (k === todayKey() ? '.today' : ''), {
          'aria-label': d.toDateString(), onclick: async () => { if (hb.log[k]) delete hb.log[k]; else { hb.log[k] = 1; if (k === todayKey()) await logActivity('habit'); } await db.put(hb); refresh(); },
        }, h('span', d.toLocaleDateString(undefined, { weekday: 'narrow' }), h('br'), d.getDate())); })));
    }) : empty('✅', 'No habits yet', 'Pick one small daily action that moves your focus intention forward.', h('button.btn.primary', { onclick: () => editor() }, '＋ New habit')),
  );
}
