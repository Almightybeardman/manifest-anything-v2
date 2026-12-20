// Offline support: serve from cache first, refresh the cache in the background.
const VERSION = 'v1.9.4';
const CACHE = 'manifest-' + VERSION;
const TTS_CACHE = 'manifest-tts-v1'; // AI voice files: large and unchanging, so kept across app updates
const ASSETS = ['./', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/ui.js', 'js/data.js', 'js/stage.js', 'js/sync.js', 'js/audio-engine.js', 'js/tts.js', 'js/tts-worker.js', 'js/ai-offer.js',
  ...['today', 'affirm', 'audio', 'vision', 'focus', 'intentions', 'visualize', 'journal', 'habits', 'insights', 'research', 'settings'].map(v => `js/views/${v}.js`),
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'css/sleep.css', 'js/sleep-engine.js', 'js/views/sleep.js',
  'css/goals.css', 'js/views/goal-kit.js', 'js/views/trader.js', 'js/views/quit.js',
  'css/focus-extras.css', 'js/views/focus-extras.js',
  'js/music-engine.js', 'js/views/music.js', 'js/ios-audio.js', 'js/sound-test.js', 'js/playback.js',
  'js/journey-engine.js', 'js/views/expand.js', 'js/cloud-sessions.js'];

// cache: 'reload' skips the browser's own HTTP cache, so an update right after a deploy
// is not stored with the previous version's files
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== TTS_CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
// Adds the headers that let the AI voice use several CPU cores (cross-origin isolation).
function isolate(res) {
  if (!res || res.status === 0 || res.type === 'opaque') return res;
  const h = new Headers(res.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin'); h.set('Cross-Origin-Embedder-Policy', 'require-corp'); h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/tts/')) {
    e.respondWith(caches.open(TTS_CACHE).then(async cache => {
      const hit = await cache.match(e.request);
      if (hit) return isolate(hit);
      const res = await fetch(e.request);
      if (res.ok) cache.put(e.request, res.clone()).catch(() => { });
      return isolate(res);
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async cache => {
    const hit = await cache.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(res => { if (res.ok) cache.put(e.request, res.clone()); return res; }).catch(() => hit);
    return isolate(await (hit || net));
  }));
});

self.addEventListener('message', e => { if (e.data === 'version') e.source?.postMessage({ version: VERSION }); });
