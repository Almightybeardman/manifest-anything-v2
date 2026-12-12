// Fullscreen "stage" used by practice, guided sessions and the vision slideshow.
import { h } from './ui.js';

let wakeLock = null;
async function keepAwake() { try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { } }
function releaseAwake() { try { wakeLock?.release(); } catch { } wakeLock = null; }

export function openStage({ onClose } = {}) {
  const el = h('div.stage');
  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    stopSpeaking(); releaseAwake();
    document.removeEventListener('keydown', key);
    el.remove(); onClose?.();
  };
  const key = e => { if (e.key === 'Escape') close(); el.dispatchEvent(new CustomEvent('stagekey', { detail: e.key })); };
  document.addEventListener('keydown', key);
  el.append(h('button.modal-x.x', { onclick: close, 'aria-label': 'Close' }, '×'));
  document.body.append(el);
  keepAwake();
  return { el, close, get closed() { return closed; } };
}

// ---- Text to speech (device voices, works offline on iOS and Windows) ----
export const canSpeak = () => 'speechSynthesis' in window;
export function speak(text, { rate = 0.9, pitch = 1, voiceName } = {}) {
  if (!canSpeak()) return Promise.resolve();
  return new Promise(res => {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = rate; u.pitch = pitch;
    const v = speechSynthesis.getVoices().find(v => v.name === voiceName);
    if (v) u.voice = v;
    u.onend = u.onerror = () => res();
    speechSynthesis.speak(u);
  });
}
export function stopSpeaking() { try { speechSynthesis?.cancel(); } catch { } }
export function voices() { return canSpeak() ? speechSynthesis.getVoices().filter(v => v.lang.startsWith('en') || v.lang.startsWith(navigator.language.slice(0, 2))) : []; }
