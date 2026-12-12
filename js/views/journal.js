import { h, modal, toast, confirmBox, pageHeader, empty, tip, fmtDate, pick } from '../ui.js';
import { db, logActivity } from '../db.js';
import { GRATITUDE_PROMPTS, SCRIPT_PROMPTS, BPS_PROMPT } from '../data.js';
import { refresh } from '../app.js';

const TYPES = {
  gratitude: { label: 'Gratitude', icon: '🙏', log: 'gratitude', why: 'People who wrote down a few things they were grateful for reported higher well-being and more optimism than those who listed hassles (Emmons & McCullough, 2003). Be specific and say why each one matters. Two or three times a week works as well as daily.' },
  script: { label: 'Scripting', icon: '✍️', log: 'script', why: 'Writing about your goals as already achieved clarifies what you actually want, and writing goals down is linked to higher follow-through. Always end with one action you will take today so the good feeling fuels effort.' },
  bps: { label: 'Best possible self', icon: '✨', log: 'script', why: 'Writing for a few minutes about your best possible future self reliably raises optimism and positive mood across dozens of experiments.' },
  repeat: { label: '3-6-9 writing', icon: '🔁', log: 'script', why: 'Repetition writing (3-6-9 or 55x5) is a traditional manifestation ritual with no direct research behind the numbers. What it does do is keep your attention on one clear intention, and handwriting or typing a goal repeatedly makes it more memorable.' },
  win: { label: 'Evidence & wins', icon: '🏆', log: 'win', why: 'Logging progress, coincidences and small wins trains you to notice what is working. Seeing your own track record is the strongest source of self-belief, and noticing progress is one of the most reliable motivators.' },
};
let tab = 'gratitude';

function repeatEditor(c, affs) {
  let phrase = affs[0]?.text || '', target = 3, lines = [];
  const out = h('div.small'), box = h('input', { type: 'text', placeholder: 'Type it and press Enter', autocomplete: 'off' });
  const list = h('ol.small');
  const upd = () => { out.textContent = `${lines.length} of ${target}`; };
  const phraseIn = h('textarea', { rows: 2 }, phrase);
  phraseIn.addEventListener('input', () => { phrase = phraseIn.value.trim(); });
  box.addEventListener('keydown', async e => {
    if (e.key !== 'Enter') return; e.preventDefault();
    const v = box.value.trim(); if (!v) return;
    lines.push(v); list.append(h('li', v)); box.value = ''; upd();
    if (lines.length >= target) {
      await db.put({ kind: 'journal', type: 'repeat', text: lines.join('\n') });
      await logActivity('script'); c(); toast('Written and saved ✨'); refresh();
    }
  });
  upd();
  return h('div', h('h2', '🔁 3-6-9 writing'),
    h('label.field', h('span.lbl', 'Your statement'), h('span.hint', 'Traditionally 3 times in the morning, 6 in the afternoon, 9 at night.'), phraseIn),
    h('div.chips', [3, 6, 9, 55].map(n => h('button.chip' + (n === 3 ? '.on' : ''), { type: 'button', onclick: e => { target = n; e.target.parentNode.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); e.target.classList.add('on'); upd(); } }, n + '×'))),
    box, out, list);
}

async function editor(type, entry) {
  const T = TYPES[type];
  if (type === 'repeat' && !entry) { const affs = (await db.all('affirmation')).filter(a => a.fav); return modal(c => repeatEditor(c, affs), { wide: true }); }
  const prompt = type === 'gratitude' ? pick(GRATITUDE_PROMPTS) : type === 'script' ? pick(SCRIPT_PROMPTS) : type === 'bps' ? BPS_PROMPT : 'What happened that shows things are moving? A result, a sign, an opportunity, a kept promise.';
  modal(c => {
    let body;
    if (type === 'gratitude' && !entry) {
      const ins = [0, 1, 2].map(i => h('textarea', { rows: 2, placeholder: i === 0 ? 'I am grateful for… because…' : 'And…' }));
      body = { el: h('div.stack', ins), val: () => ins.map(t => t.value.trim()).filter(Boolean).map((t, i) => `${i + 1}. ${t}`).join('\n') };
    } else {
      const ta = h('textarea', { rows: type === 'win' ? 4 : 10, placeholder: type === 'win' ? 'Today I noticed…' : 'Write in the present tense, as if it is already real…' }, entry?.text || '');
      body = { el: ta, val: () => ta.value.trim() };
    }
    const action = (type === 'script' || type === 'bps') ? h('input', { type: 'text', placeholder: 'One action I will take today toward this', value: entry?.action || '' }) : null;
    return h('div', h('h2', `${T.icon} ${T.label}`), h('p.sub', '💡 ' + prompt), body.el,
      action && h('label.field', { style: { marginTop: '12px' } }, h('span.lbl', 'Then act'), action),
      h('div.row.end', { style: { marginTop: '14px' } }, h('button.btn.primary', {
        onclick: async () => {
          const text = body.val(); if (!text) return toast('Write something first');
          await db.put({ ...(entry || {}), kind: 'journal', type, text, action: action?.value.trim() || undefined });
          if (!entry) await logActivity(T.log);
          c(); toast('Saved'); if (location.hash !== '#/journal') location.hash = '#/journal'; else refresh();
        },
      }, 'Save')));
  }, { wide: true });
}

export async function render(root, params) {
  if (TYPES[params[0]]) { tab = params[0]; setTimeout(() => editor(tab), 0); }
  const all = (await db.all('journal'));
  const entries = all.filter(e => e.type === tab);
  const T = TYPES[tab];
  root.append(
    pageHeader('Journal', `${all.length} entries`, h('button.btn.primary', { onclick: () => editor(tab) }, `＋ ${T.label}`)),
    h('div.chips', Object.entries(TYPES).map(([id, t]) => h('button.chip' + (tab === id ? '.on' : ''), { onclick: () => { tab = id; if (location.hash !== '#/journal') location.hash = '#/journal'; else refresh(); } }, `${t.icon} ${t.label}`))),
    tip(T.why),
    entries.length ? entries.map(e => h('div.card',
      h('div.row.between', h('span.small', fmtDate(e.created, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })),
        h('div', e.type !== 'repeat' ? h('button.icon-btn', { onclick: () => editor(e.type, e) }, '✎') : null,
          h('button.icon-btn', { onclick: async () => { if (await confirmBox('Delete this entry?')) { await db.del(e.id); refresh(); } } }, '🗑'))),
      h('div.journal-entry', e.text), e.action && h('p', h('b', 'Action: '), e.action)))
      : empty(T.icon, `No ${T.label.toLowerCase()} entries yet`, 'Two minutes is enough to start.', h('button.btn.primary', { onclick: () => editor(tab) }, `＋ Write now`)),
  );
}
