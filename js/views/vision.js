import { h, modal, form, toast, confirmBox, pageHeader, empty, tip, resizeImage, blobUrl, shuffle } from '../ui.js';
import { db, uid, logActivity } from '../db.js';
import { AREAS, areaOf } from '../data.js';
import { openStage } from '../stage.js';
import { refresh } from '../app.js';
import { notif } from './focus.js';

async function addImages(files) {
  let n = 0;
  for (const f of files) {
    if (!f.type.startsWith('image/')) continue;
    try {
      const blob = await resizeImage(f);
      const key = 'img-' + uid();
      await db.blob.put(key, blob);
      await db.put({ kind: 'vision', type: 'image', blobKey: key, caption: '', area: 'growth' });
      n++;
    } catch { toast('Could not read ' + f.name); }
  }
  if (n) { toast(`Added ${n} image${n > 1 ? 's' : ''}`); refresh(); }
}

function edit(item, url) {
  modal(c => h('div', h('h2', item.id ? 'Edit' : 'Add a word or phrase'),
    url && h('img', { src: url, style: { width: '100%', borderRadius: '14px', marginBottom: '12px', maxHeight: '45vh', objectFit: 'contain' } }),
    form([
      { name: 'caption', label: item.type === 'word' ? 'Word or phrase' : 'Caption', placeholder: item.type === 'word' ? 'Debt free' : 'What this represents, and the action it reminds you of' },
      { name: 'area', label: 'Area', type: 'select', options: AREAS.map(a => ({ value: a.id, label: `${a.icon} ${a.label}` })), default: 'growth' },
    ], item, {
      onSubmit: async d => { if (item.type === 'word' && !d.caption) return toast('Type a word first'); await db.put({ ...item, kind: 'vision', ...d }); c(); refresh(); },
      extra: item.id ? h('button.btn.danger.sm', { type: 'button', onclick: async () => { if (await confirmBox('Remove from your board?')) { if (item.blobKey) await db.blob.del(item.blobKey); await db.del(item.id); c(); refresh(); } } }, '🗑 Remove') : null,
    })));
}

async function slideshow(items, urls) {
  const affs = (await db.all('affirmation')); const favs = affs.filter(a => a.fav); const lines = shuffle(favs.length ? favs : affs);
  const deck = shuffle(items); if (!deck.length) return;
  let i = 0, timer;
  const stage = openStage({ onClose: () => { clearInterval(timer); refresh(); } });
  const text = h('div.big-text.serif'), cap = h('div.top');
  stage.el.append(cap, text, h('div.controls', h('button.btn', { onclick: () => show(i - 1) }, '‹'), h('button.btn', { onclick: () => show(i + 1) }, '›')));
  function show(n) {
    i = (n + deck.length) % deck.length; const it = deck[i];
    stage.el.querySelector('img.slide')?.remove();
    if (it.type === 'image') stage.el.prepend(h('img.slide', { src: urls[it.id], alt: '' }));
    cap.replaceChildren(h('b', it.type === 'image' ? it.caption : ''), h('div.small', `${areaOf(it.area).icon} ${areaOf(it.area).label}`));
    const t = h('div', it.type === 'word' || it.type === 'text' ? it.caption : (lines.length ? '“' + lines[i % lines.length].text + '”' : '')); t.style.animation = 'rise .8s';
    text.replaceChildren(t);
  }
  show(0); timer = setInterval(() => show(i + 1), 8000);
  await logActivity('vision');
}

export async function render(root) {
  const items = (await db.all('vision')).filter(v => v.from !== 'me');
  const people = await db.all('person');
  const urls = {};
  for (const it of items) if (it.blobKey) { const b = await db.blob.get(it.blobKey); if (b) urls[it.id] = blobUrl(it.blobKey, b); }
  const picker = h('input', { type: 'file', accept: 'image/*', multiple: true, style: { display: 'none' }, onchange: e => addImages([...e.target.files]) });
  root.append(picker,
    pageHeader('Vision board', 'Pictures of the life you are building.',
      h('button.btn', { onclick: () => edit({ type: 'word' }) }, '＋ Word'),
      h('button.btn', { onclick: () => picker.click() }, '＋ Images'),
      items.length ? h('button.btn.primary', { onclick: () => slideshow(items, urls) }, '▶ Focus') : null),
    tip('A vision board keeps your goals in front of you, which helps you notice opportunities linked to them. On its own, though, picturing only the end result can reduce effort.',
      'Make it an action board: add a caption to each image naming what it stands for and the step it should remind you to take. Look at it for a minute each morning, then go do the step.'),
    items.length ? h('div.board', items.map(it => it.type === 'text'
      ? h('a.pin.msg', { href: '#/focus/' + (it.person || '') }, notif(it, people.find(x => x.id === it.person) || {}), h('div.small', { style: { marginTop: '6px' } }, '✨ Visualization'))
      : it.type === 'word'
      ? h('div.pin.word.serif', { onclick: () => edit(it) }, it.caption)
      : h('div.pin', { onclick: () => edit(it, urls[it.id]) }, urls[it.id] ? h('img', { src: urls[it.id], alt: it.caption || 'Vision image', loading: 'lazy' }) : h('div.small', { style: { padding: '30px 10px', textAlign: 'center' } }, 'Image syncing…'), it.caption && h('div.cap', it.caption))))
      : empty('🖼️', 'Your board is empty', 'Add photos from your camera roll or files, and words that name what you want.', h('button.btn.primary', { onclick: () => picker.click() }, '＋ Add images')),
  );
}
