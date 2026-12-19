// Playback controls for read-aloud affirmations: voice speed, the pause between
// affirmations, and an optional background tone. One "🎚 Sound" button opens a panel
// on the playing screen, every change applies right away, and the choices are kept
// for next time.
import { h } from './ui.js';
import { db } from './db.js';
import { SOLFEGGIO } from './audio-engine.js';
import { setPlaybackSession, trackContext } from './ios-audio.js';

const DEFAULTS = { speed: 1, gap: 4, tone: 0, toneVol: 0.35 };
let prefs = null;
const listeners = new Set();
export async function getPlayback() { prefs ||= { ...DEFAULTS, ...(await db.kv.get('playback', {})) }; return prefs; }
export const playbackNow = () => prefs || DEFAULTS; // for code that cannot wait
export async function setPlayback(p) {
  prefs = { ...(await getPlayback()), ...p };
  await db.kv.set('playback', prefs);
  listeners.forEach(fn => { try { fn(prefs); } catch { } });
}
export function onPlayback(fn) { listeners.add(fn); return () => listeners.delete(fn); }
getPlayback().catch(() => { });

// Seconds to wait after a line. With the voice off there is nothing to wait for,
// so we add time to read the line yourself.
export function pauseAfter(text, voiceOn) {
  const p = playbackNow();
  if (voiceOn) return Math.max(0.3, p.gap);
  const words = (text || '').split(/\s+/).filter(Boolean).length;
  return p.gap + Math.max(2, words * 0.4 / p.speed + 1.5);
}

// ---- background tone (live, so it changes the moment you pick another) ----
export function liveTone() {
  let ctx = null, g = null, oscs = [], hz = 0;
  const level = v => v * 0.22;
  function start(f, vol) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    setPlaybackSession();
    if (!ctx) { ctx = trackContext(new AC()); g = ctx.createGain(); g.gain.value = 0; g.connect(ctx.destination); }
    ctx.resume?.().catch(() => { });
    const t = ctx.currentTime;
    if (!oscs.length) {
      // the tone, a soft octave below and a hint above: easier to listen to than a bare sine
      oscs = [[1, 1], [0.5, 0.35], [2, 0.06]].map(([m, a]) => { const o = ctx.createOscillator(), og = ctx.createGain(); o.type = 'sine'; o.frequency.value = f * m; og.gain.value = a; o.connect(og).connect(g); o.start(); o._m = m; return o; });
      g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level(vol), t + 2.5);
    } else if (f !== hz) { // fade down, change, fade back up
      g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.6);
      oscs.forEach(o => o.frequency.setValueAtTime(f * o._m, t + 0.6));
      g.gain.linearRampToValueAtTime(level(vol), t + 1.8);
    }
    hz = f;
  }
  return {
    set(f, vol) { if (!f) return this.stop(); start(f, vol); },
    volume(vol) { if (!ctx || !oscs.length) return; const t = ctx.currentTime; g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(level(vol), t + 0.3); },
    resume() { if (ctx?.state === 'suspended') ctx.resume().catch(() => { }); },
    stop() {
      if (!ctx || !oscs.length) return;
      const t = ctx.currentTime, old = oscs; oscs = []; hz = 0;
      g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 1);
      setTimeout(() => old.forEach(o => { try { o.stop(); } catch { } }), 1100);
    },
    close() { this.stop(); const c = ctx; ctx = null; if (c) setTimeout(() => c.close().catch(() => { }), 1200); },
  };
}

// Adds the "🎚 Sound" button and panel to a stage. Returns { button, close }.
// opts.tone: false to leave out the background tone (screens that already play one).
export function playbackControls(stage, { tone: withTone = true, onGapChange } = {}) {
  const tone = withTone ? liveTone() : null;
  const p = playbackNow();
  if (tone && p.tone) tone.set(p.tone, p.toneVol);
  stage.el.addEventListener('pointerdown', () => tone?.resume());

  const out = (v, fmt) => h('b', fmt(v));
  const fmtSpeed = v => `${(+v).toFixed(2).replace(/0$/, '')}×`;
  const fmtGap = v => `${(+v).toFixed(1).replace(/\.0$/, '')} s`;
  const speedOut = out(p.speed, fmtSpeed), gapOut = out(p.gap, fmtGap), volOut = out(p.toneVol, v => Math.round(v * 100) + '%');
  const slider = (key, min, max, step, o, fmt, after) => h('input', {
    type: 'range', min, max, step, value: p[key], 'aria-label': key,
    oninput: e => { const v = +e.target.value; o.textContent = fmt(v); setPlayback({ [key]: v }); after?.(v); },
  });
  const toneChips = h('div.chips.pb-tones');
  const drawTones = () => {
    const cur = playbackNow().tone;
    toneChips.replaceChildren(...[{ hz: 0, name: 'Off' }, ...SOLFEGGIO].map(t => h('button.chip' + (cur === t.hz ? '.on' : ''), {
      title: t.name, onclick: async () => { await setPlayback({ tone: t.hz }); tone.set(t.hz, playbackNow().toneVol); drawTones(); volRow.style.display = t.hz ? '' : 'none'; },
    }, t.hz ? `${t.hz} Hz` : 'Off')));
  };
  const volRow = h('label.field', h('span.lbl', 'Tone volume: ', volOut), slider('toneVol', 0.05, 1, 0.05, volOut, v => Math.round(v * 100) + '%', v => tone.volume(v)));
  if (tone) { drawTones(); volRow.style.display = p.tone ? '' : 'none'; }

  const panel = h('div.pb-panel', { hidden: true, onpointerdown: e => e.stopPropagation() },
    h('div.pb-head', h('b', '🎚 Sound'), h('button.btn.sm', { onclick: () => toggle(false) }, 'Done')),
    h('label.field', h('span.lbl', 'Voice speed: ', speedOut), slider('speed', 0.5, 2, 0.05, speedOut, fmtSpeed),
      h('div.pb-scale', h('span', 'Slower'), h('span', 'Faster'))),
    h('label.field', h('span.lbl', 'Pause between affirmations: ', gapOut), slider('gap', 0, 20, 0.5, gapOut, fmtGap, v => onGapChange?.(v))),
    tone ? h('div.field', h('span.lbl', 'Background tone'), toneChips) : null,
    tone ? volRow : null,
    h('p.small', { style: { margin: '4px 0 0' } }, 'Changes apply from the next line and are saved for next time.'));
  stage.el.append(panel);
  const toggle = show => {
    panel.hidden = !(show ?? panel.hidden); button.classList.toggle('on', !panel.hidden);
    // sit just above the buttons, which can wrap to two rows on a phone
    const c = stage.el.querySelector('.controls');
    if (!panel.hidden && c) { const gap = stage.el.getBoundingClientRect().bottom - c.getBoundingClientRect().top + 10; panel.style.bottom = gap + 'px'; panel.style.maxHeight = `calc(100% - ${gap + 80}px)`; }
  };
  const button = h('button.btn', { onclick: () => toggle(), 'aria-label': 'Sound settings' }, '🎚 Sound');
  stage.el.addEventListener('stagekey', e => { if (e.detail === 'Escape') toggle(false); });
  return { button, close: () => tone?.close(), tone };
}
