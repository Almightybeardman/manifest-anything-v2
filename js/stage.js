// Fullscreen "stage" used by practice, guided sessions and the vision slideshow.
import { h, toast } from './ui.js';
import { db } from './db.js';
import { getAiOn, getClip, playClip, stopClip } from './tts.js';
import { isIOS } from './ios-audio.js';
import { getPlayback } from './playback.js';

export const canSpeak = () => 'speechSynthesis' in window;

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

// ---- Text to speech ----
// Uses the voices built into the device. Quality varies a lot between voices, so we rank
// them and default to the most natural one available (neural "Natural" voices in Edge,
// Premium/Enhanced voices on iPhone), and let the person override it in Settings.
const NOVELTY = /albert|bad news|bahh|bells|boing|bubbles|cellos|jester|organ|superstar|trinoids|whisper|wobble|zarvox|good news|grandma|grandpa|eddy|flo\b|reed|rocko|sandy|shelley|fred|junior|kathy|ralph/i;
const WARM = /\b(ava|zoe|evan|nathan|joelle|noelle|samantha|allison|susan|tom|aria|jenny|emma|andrew|brian|sonia|libby|michelle|karen|daniel|moira|serena)\b/i;

export function voiceQuality(v) {
  const n = v.name;
  if (/natural|neural/i.test(n)) return 'Natural';
  if (/premium/i.test(n)) return 'Premium';
  if (/enhanced/i.test(n)) return 'Enhanced';
  if (/siri/i.test(n)) return 'Siri';
  if (/^google/i.test(n)) return 'Good';
  return NOVELTY.test(n) ? 'Novelty' : 'Basic';
}
function score(v) {
  const q = { Natural: 100, Premium: 90, Siri: 80, Enhanced: 70, Good: 45, Basic: 10, Novelty: -100 }[voiceQuality(v)];
  const lang = v.lang.replace('_', '-'), mine = navigator.language || 'en-US';
  return q + (lang === mine ? 25 : lang.slice(0, 2) === mine.slice(0, 2) ? 12 : -200) + (WARM.test(v.name) ? 8 : 0) + (/multilingual/i.test(v.name) ? -3 : 0) + (/compact/i.test(v.name) ? -20 : 0);
}

let voicesPromise;
const voiceListeners = new Set();
// Edge adds its online "Natural" voices a moment after the local ones, so keep listening
// and tell any open screen when the list grows.
export function onVoicesChanged(fn) { voiceListeners.add(fn); return () => voiceListeners.delete(fn); }
if (canSpeak()) {
  speechSynthesis.getVoices(); // warms up the list early
  speechSynthesis.addEventListener?.('voiceschanged', () => voiceListeners.forEach(fn => { try { fn(); } catch { } }));
}
export function loadVoices() {
  if (!canSpeak()) return Promise.resolve([]);
  voicesPromise ||= new Promise(res => {
    const got = () => speechSynthesis.getVoices();
    if (got().length) return res(got());
    speechSynthesis.addEventListener?.('voiceschanged', () => res(got()), { once: true });
    setTimeout(() => res(got()), 1500); // some browsers never fire the event
  });
  return voicesPromise.then(() => speechSynthesis.getVoices());
}
// Voices in the person's language, best first
export async function rankedVoices() {
  const all = await loadVoices();
  return all.filter(v => score(v) > -150 && voiceQuality(v) !== 'Novelty').sort((a, b) => score(b) - score(a));
}

const DEFAULT_VOICE = { name: '', rate: 0.9, pitch: 1 };
let voicePrefs = null;
export async function getVoicePrefs() { voicePrefs ||= { ...DEFAULT_VOICE, ...(await db.kv.get('voicePrefs', {})) }; return voicePrefs; }
export async function setVoicePrefs(p) { voicePrefs = { ...DEFAULT_VOICE, ...p }; await db.kv.set('voicePrefs', voicePrefs); }

let speakGen = 0, aiErrorShown = false;
// Speaks sentence by sentence with a short breath between, which sounds far less robotic
// than one long utterance (and avoids Chrome cutting off long passages).
// iPhone: the built-in voice often plays nothing in a Home Screen app. We notice when a
// line never starts, try once more without a chosen voice, then offer the AI voice,
// which plays through the same audio path as music (that path works on iPhone).
let deviceFails = 0, iosOfferShown = false;
export const deviceVoiceFailing = () => deviceFails >= 2;
function deviceVoiceFailed() {
  deviceFails++;
  if (deviceFails < 2 || iosOfferShown) return;
  iosOfferShown = true;
  import('./ai-offer.js').then(m => m.offerAiVoice({ iphone: true })).catch(e => console.warn(e));
}
// Never throws: a voice problem must not stop a session from moving on.
export async function speak(text, opts) { try { await speakLines(text, opts); } catch (e) { console.warn('speak failed', e); } }
async function speakLines(text, { slow = false } = {}) {
  if (!text) return;
  const gen = ++speakGen;
  const prefs = await getVoicePrefs();
  const pb = await getPlayback().catch(() => ({ speed: 1 }));
  const list = canSpeak() ? await rankedVoices() : [];
  const voice = list.find(v => v.name === prefs.name) || list[0];
  if (gen !== speakGen) return;
  // First time on a device with only robotic voices: offer the built-in AI voice
  try { const { shouldOfferAi, offerAiVoice } = await import('./ai-offer.js'); if (await shouldOfferAi()) await offerAiVoice(); } catch (e) { console.warn(e); }
  if (gen !== speakGen) return;
  const aiOn = await getAiOn().catch(() => false);
  const parts = text.replace(/[“”"]/g, '').match(/[^.!?…]+[.!?…]*\s*/g)?.map(x => x.trim()).filter(Boolean) || [text];
  for (const part of parts) {
    if (gen !== speakGen) return;
    let clip = null;
    if (aiOn) { try { clip = await getClip(part); } catch (e) { console.warn('AI voice unavailable, using device voice', e); if (!aiErrorShown) { aiErrorShown = true; toast('AI voice problem: ' + (e.message || e) + '. Using the device voice for now.', 6000); } } }
    if (gen !== speakGen) return;
    if (clip) await playClip(clip, pb.speed);
    else if (canSpeak()) await new Promise(async res => {
      let started = false, done = false;
      const finish = () => { if (done) return; done = true; if (isIOS && !started) deviceVoiceFailed(); else if (started) deviceFails = 0; res(); };
      if (isIOS) { // clear a queue that iPhone can leave stuck, and wake it if paused
        try { if (speechSynthesis.speaking || speechSynthesis.pending) { speechSynthesis.cancel(); await new Promise(r => setTimeout(r, 150)); } speechSynthesis.resume(); } catch { }
      }
      const u = new SpeechSynthesisUtterance(part);
      // after a failed line on iPhone, let the system pick its own voice
      try { if (voice && !(isIOS && deviceFails)) { u.voice = voice; u.lang = voice.lang; } else u.lang = navigator.language || 'en-US'; } catch { }
      u.onstart = () => { started = true; };
      u.rate = Math.min(10, prefs.rate * (slow ? 0.93 : 1) * (pb.speed || 1));
      u.pitch = prefs.pitch;
      u.onend = u.onerror = () => finish();
      // Safety net if the device never reports the end (iPhone often doesn't): a bit longer
      // than the line should take to say, so practice keeps moving to the next line.
      const words = part.split(/\s+/).length;
      setTimeout(finish, Math.max(2500, words * 430 / (u.rate || 1) + 1200));
      try { speechSynthesis.speak(u); } catch (e) { console.warn(e); finish(); }
    });
    if (gen !== speakGen) return;
    await new Promise(r => setTimeout(r, (slow ? 650 : 350) / (pb.speed || 1)));
  }
}
export function stopSpeaking() { speakGen++; stopClip(); try { speechSynthesis?.cancel(); } catch { } }
