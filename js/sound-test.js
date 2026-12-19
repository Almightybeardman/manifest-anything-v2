// "Sound test" card: tries each way the app makes sound and shows what happened,
// so a problem on a phone can be pinned down from one screenshot.
import { h } from './ui.js';
import { isIOS, isStandalone, setPlaybackSession } from './ios-audio.js';

function toneWav(secs = 1.2, hz = 440, rate = 22050) {
  const n = Math.round(secs * rate), dv = new DataView(new ArrayBuffer(44 + n * 2));
  const str = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
  dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) { const env = Math.min(1, i / 800, (n - i) / 800); dv.setInt16(44 + i * 2, Math.sin(2 * Math.PI * hz * i / rate) * 0.5 * env * 32767, true); }
  return new Blob([dv.buffer], { type: 'audio/wav' });
}

export function soundTestCard() {
  const log = h('pre.small', { style: { whiteSpace: 'pre-wrap', margin: '10px 0 0', fontSize: '12px' } });
  const say = m => { log.textContent += m + '\n'; };
  const ios = (navigator.userAgent.match(/OS (\d+)_(\d+)/) || []).slice(1).join('.');
  const info = () => `Device: ${isIOS ? 'iPhone/iPad iOS ' + (ios || '?') : navigator.userAgent.split(') ')[0].split('(')[1] || 'other'} · ${isStandalone() ? 'Home Screen app' : 'browser tab'} · audio session: ${navigator.audioSession ? navigator.audioSession.type : 'n/a'}`;

  const music = () => { // the same path as Audio studio, Music and the AI voice
    setPlaybackSession();
    const a = new Audio(); a.setAttribute('playsinline', ''); const url = URL.createObjectURL(toneWav());
    a.src = url; const t0 = Date.now();
    a.onended = () => say(`1 Beep: finished after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    a.play().then(() => say('1 Beep: playing (you should hear a 1 second beep)')).catch(e => say('1 Beep: BLOCKED ' + e.name + ' ' + e.message));
  };
  const voice = () => { // the iPhone built-in read-aloud voice
    if (!('speechSynthesis' in window)) return say('2 Voice: this browser has no read-aloud');
    const voices = speechSynthesis.getVoices();
    try { speechSynthesis.cancel(); } catch { }
    const u = new SpeechSynthesisUtterance('This is your device voice.'); u.lang = navigator.language || 'en-US';
    let started = false; const t0 = Date.now();
    u.onstart = () => { started = true; say('2 Voice: started speaking'); };
    u.onend = () => say(`2 Voice: finished after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    u.onerror = e => say('2 Voice: ERROR ' + (e.error || 'unknown'));
    speechSynthesis.speak(u);
    say(`2 Voice: asked to speak (${voices.length} voices on device)`);
    setTimeout(() => { if (!started) say('2 Voice: NEVER STARTED after 4 s'); }, 4000);
  };
  const ai = async () => { // the app's own AI voice, played like music
    const { getAiOn, aiDownloaded, getClip, playClip } = await import('./tts.js');
    if (!(await getAiOn()) || !(await aiDownloaded())) return say('3 AI voice: not turned on yet (Settings > AI voice)');
    say('3 AI voice: preparing a line…');
    try { const t0 = Date.now(); const clip = await getClip('This is your AI voice.'); say(`3 AI voice: ready in ${((Date.now() - t0) / 1000).toFixed(1)} s, playing`); await playClip(clip); say('3 AI voice: finished'); }
    catch (e) { say('3 AI voice: FAILED ' + (e.message || e)); }
  };
  say(info());
  navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.version) say('App version: ' + e.data.version); });
  navigator.serviceWorker?.controller?.postMessage('version');
  return h('div.card', h('h2', '🔈 Sound test'),
    h('p.small', 'Tap each button and listen. Then take a screenshot of this box and send it to me, so we can see exactly which kind of sound your device blocks.'),
    h('div.row', { style: { flexWrap: 'wrap', gap: '8px' } },
      h('button.btn', { onclick: music }, '1 · Beep'),
      h('button.btn', { onclick: voice }, '2 · Device voice'),
      h('button.btn', { onclick: ai }, '3 · AI voice')),
    log);
}
