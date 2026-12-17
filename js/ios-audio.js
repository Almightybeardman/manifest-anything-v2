// iPhone sound helpers. Safari on iOS, and above all a web app opened from the
// Home Screen, only lets sound start from inside a tap. The app often has to wait
// (building a track, loading a voice) before it can play, so every tap "primes"
// the speakers here, synchronously, before the app's own handlers run:
//  - the audio session is set to playback, so sound plays with the ring switch on silent
//  - read-aloud (speechSynthesis) is woken with a silent utterance
//  - any live tone (AudioContext) that iOS suspended is resumed
// It also provides a short real silent WAV. The old one had zero samples, which iOS
// refuses to play, so the element was never unlocked and later play() calls failed.

function silentWav(secs = 0.25, rate = 8000) {
  const n = Math.round(secs * rate), dv = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, n * 2, true);
  let s = ''; const b = new Uint8Array(dv.buffer); for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return 'data:audio/wav;base64,' + btoa(s);
}
export const SILENT = silentWav();

export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => !!(window.navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches);

// A fresh <audio> element, started inside the current tap so iOS allows it to play later.
// A new element each time avoids an iOS 26 Home Screen bug where a reused element
// reports it is playing but stays silent after the app was in the background.
export function blessedAudio(loop = false) {
  const a = new Audio(); a.setAttribute('playsinline', ''); a.preload = 'auto'; a.loop = loop;
  a.src = SILENT; a.play().catch(() => { });
  return a;
}

export function setPlaybackSession() {
  try { if (navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch { }
}

const contexts = new Set();
// Live Web Audio contexts to wake on the next tap (iOS suspends or "interrupts" them).
export function trackContext(ctx) {
  contexts.add(ctx);
  ctx.addEventListener?.('statechange', () => { if (ctx.state === 'closed') contexts.delete(ctx); });
  return ctx;
}

let speechPrimed = false;
function primeSpeech() {
  if (speechPrimed || !isIOS || !('speechSynthesis' in window)) return;
  try {
    if (speechSynthesis.speaking || speechSynthesis.pending) { speechPrimed = true; return; }
    const u = new SpeechSynthesisUtterance(' '); u.volume = 0; u.rate = 2;
    speechSynthesis.speak(u); speechPrimed = true;
  } catch { }
}

function prime() {
  setPlaybackSession();
  primeSpeech();
  try { if (speechSynthesis?.paused) speechSynthesis.resume(); } catch { }
  for (const c of contexts) { if (c.state !== 'running' && c.state !== 'closed') c.resume?.().catch(() => { }); }
}
for (const ev of ['touchend', 'pointerdown', 'click', 'keydown']) window.addEventListener(ev, prime, { capture: true, passive: true });
// After the app comes back from the background iOS may need priming again
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') speechPrimed = false; });
