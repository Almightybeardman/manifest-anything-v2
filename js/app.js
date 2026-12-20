import { h, $, append } from './ui.js';
import { db, requestPersist } from './db.js';
import { STARTER_AFFIRMATIONS } from './data.js';
import { initSync } from './sync.js';
import './ios-audio.js'; // primes sound on every tap (iPhone)

const ROUTES = [
  { id: 'today', label: 'Today', icon: '🌙', mob: true },
  { id: 'affirm', label: 'Affirm', icon: '💬', mob: true },
  { id: 'audio', label: 'Audio', icon: '🎧', mob: true },
  { id: 'sleep', label: 'Sleep', icon: '😴', mob: true },
  { id: 'music', label: 'Music', icon: '🎶' },
  { id: 'expand', label: 'Higher mind', icon: '🌀' },
  { id: 'vision', label: 'Vision', icon: '🖼️', mob: true },
  { id: 'focus', label: 'Love focus', icon: '💞' },
  { id: 'trader', label: 'Trader focus', icon: '🎯' },
  { id: 'quit', label: 'Quit nicotine', icon: '🚭' },
  { id: 'intentions', label: 'Intentions', icon: '🧭' },
  { id: 'visualize', label: 'Visualise', icon: '👁️' },
  { id: 'journal', label: 'Journal', icon: '📓' },
  { id: 'habits', label: 'Habits', icon: '✅' },
  { id: 'insights', label: 'Insights', icon: '📈' },
  { id: 'research', label: 'Research', icon: '🔬' },
  { id: 'settings', label: 'Settings', icon: '⚙️' },
  { id: 'more', label: 'More', icon: '☰', mobOnly: true },
];
const MORE = ['music', 'expand', 'focus', 'trader', 'quit', 'intentions', 'visualize', 'journal', 'habits', 'insights', 'research', 'settings'];

const loaders = {
  today: () => import('./views/today.js'),
  affirm: () => import('./views/affirm.js'),
  audio: () => import('./views/audio.js'),
  sleep: () => import('./views/sleep.js'),
  music: () => import('./views/music.js'),
  expand: () => import('./views/expand.js'),
  vision: () => import('./views/vision.js'),
  focus: () => import('./views/focus.js'),
  trader: () => import('./views/trader.js'),
  quit: () => import('./views/quit.js'),
  intentions: () => import('./views/intentions.js'),
  visualize: () => import('./views/visualize.js'),
  journal: () => import('./views/journal.js'),
  habits: () => import('./views/habits.js'),
  insights: () => import('./views/insights.js'),
  research: () => import('./views/research.js'),
  settings: () => import('./views/settings.js'),
};

function renderNav(active) {
  const nav = $('#nav');
  nav.replaceChildren(
    h('div.brand', h('img', { src: 'icons/icon-192.png', alt: '' }), 'Manifest Anything'),
    ...ROUTES.map(r => h('a', {
      href: '#/' + r.id,
      class: (r.mobOnly ? 'mob' : r.mob ? '' : 'desk') + ((active === r.id || (r.id === 'more' && MORE.includes(active))) ? ' on' : ''),
    }, h('span.ic', r.icon), h('span', r.label))));
}

function moreView(root) {
  root.append(h('header.page-head', h('h1', 'More')),
    h('div.tiles', ROUTES.filter(r => MORE.includes(r.id)).map(r => h('a.tile', { href: '#/' + r.id }, h('div.ic', r.icon), h('b', r.label)))));
}

let cleanup = null, routeSeq = 0;
export async function route() {
  const [id = 'today', ...params] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const view = $('#view');
  const seq = ++routeSeq;
  try { cleanup?.(); } catch { } cleanup = null;
  renderNav(id);
  const root = h('div');
  root.append = (...kids) => append(root, kids); // lets views pass arrays, null and strings
  if (id === 'more') moreView(root);
  else {
    const load = loaders[id] || loaders.today;
    try {
      const mod = await load();
      cleanup = (await mod.render(root, params)) || null;
    } catch (e) {
      console.error(e);
      root.append(h('div.card', h('h2', 'Something went wrong'), h('p.sub', String(e?.message || e))));
    }
  }
  if (seq !== routeSeq) return; // a newer navigation won the race
  view.replaceChildren(root);
  window.scrollTo(0, 0);
}
export const refresh = route;

async function seed() {
  if (await db.kv.get('seeded')) return;
  // Fixed ids and timestamps so two devices that both seed do not create duplicates when they sync
  let i = 0;
  for (const [area, text] of STARTER_AFFIRMATIONS) { await db.putRaw({ id: 'seed-' + i, kind: 'affirmation', area, text, fav: false, created: 1000 - i, updated: 1 }); i++; }
  await db.kv.set('seeded', true);
}

window.addEventListener('hashchange', route);
(async () => {
  await seed();
  requestPersist();
  await route();
  initSync(route);
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js').catch(() => { });
    // When a new version takes over, reload once so the update shows straight away
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController && !reloaded && !document.querySelector('.modal-back, .stage') && !window.manifestAudioPlaying?.() && !window.manifestSleepPlaying?.() && !window.manifestHcPlaying?.()) { reloaded = true; location.reload(); } });
  }
})();
