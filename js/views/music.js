// Music: original manifestation tracks composed on the device (js/music-engine.js),
// played on repeat for as long as you like, with your affirmations on top if you want.
import { h, toast, pageHeader, tip, shuffle } from '../ui.js';
import { db } from '../db.js';
import { SOLFEGGIO, BEDS, VOICE_LEVELS, DEFAULT_CONFIG } from '../audio-engine.js';
import { TRACKS } from '../music-engine.js';
import { playTrack, stop, unlock, isPlaying, nowPlaying, statusText, onPlayer, sessionChips, speakItems, affirmationGroups } from './audio.js';

const DEFAULTS = { group: 'none', level: 'soft', tone: 0, bed: 'none', volume: 0.8 };

export async function render(root) {
  const cfg = { ...DEFAULTS, ...(await db.kv.get('musicConfig', {})) };
  const save = () => db.kv.set('musicConfig', cfg);
  const groups = await affirmationGroups();
  if (cfg.group !== 'none' && !groups.some(g => g.id === cfg.group)) cfg.group = 'none';

  const status = h('p.small', { 'aria-live': 'polite' });
  const stopBtn = h('button.btn', { onclick: () => stop() }, '■ Stop');
  const buttons = new Map();
  let busy = '';
  const paint = msg => {
    const playing = nowPlaying();
    stopBtn.style.display = isPlaying() ? '' : 'none';
    for (const [id, b] of buttons) { const t = TRACKS.find(x => x.id === id); b.textContent = busy === id ? 'Building…' : isPlaying() && playing.startsWith(t.name) ? '■ Playing' : '▶ Play'; b.disabled = !!busy; }
    if (msg) status.textContent = msg; else if (isPlaying()) status.textContent = statusText(); else if (!busy) status.textContent = 'Pick a track. Each one is composed on your device the first time you play it, which takes a few seconds.';
  };
  const off = onPlayer(paint);

  const play = async t => {
    if (isPlaying() && nowPlaying().startsWith(t.name)) return stop();
    if (isPlaying()) stop();
    unlock(); // inside the tap, so iPhone allows the sound to start once it is built
    busy = t.id; paint();
    try {
      const g = groups.find(x => x.id === cfg.group);
      const items = g ? await speakItems(shuffle(g.list), m => { status.textContent = m; }, cfg.level === 'subliminal' ? 160 : 60) : [];
      if (g && !items.length) toast('No spoken lines were ready, so this plays as music only', 3500);
      const mix = { ...DEFAULT_CONFIG, music: t.id, musicVol: cfg.volume, tone: cfg.tone, toneVol: 0.18, beat: 0, bed: cfg.bed, bedVol: 0.3, voiceLevel: cfg.level, gap: cfg.level === 'subliminal' ? 1.5 : 4, minSecs: 240 };
      const lvl = VOICE_LEVELS.find(v => v[0] === cfg.level)?.[1];
      await playTrack(mix, items, { key: JSON.stringify(['music', mix, g?.id, items.length]), title: t.name + (items.length ? ` · ${lvl} affirmations` : ''), say: m => { status.textContent = m; } });
    } catch (e) { console.error(e); status.textContent = 'Could not play: ' + (e?.message || e); }
    busy = ''; paint();
  };

  const chips = (items, key, after) => {
    const wrap = h('div.chips');
    const draw = () => wrap.replaceChildren(...items.map(([v, l]) => h('button.chip' + (cfg[key] === v ? '.on' : ''), { type: 'button', onclick: () => { cfg[key] = v; save(); draw(); after?.(); } }, l)));
    draw(); return wrap;
  };
  const levelBox = h('div');
  const drawLevel = () => levelBox.replaceChildren(...(cfg.group === 'none' ? [] : [h('p.small', 'Voice level'), chips(VOICE_LEVELS.map(([v, l]) => [v, l]), 'level')]));
  drawLevel();

  root.append(
    pageHeader('Music', 'Original manifestation music, made on your device. Loop it for an hour, two, or all day.'),
    h('div.card.glow', { style: { textAlign: 'center' } }, status, h('div.row', { style: { justifyContent: 'center' } }, stopBtn),
      h('p.small', { style: { margin: '8px 0 0' } }, 'How long to play'), sessionChips(),
      h('p.small', 'Keeps playing while you use the rest of the app and with your iPhone locked.')),
    h('div.layer', h('label', '💬 Affirmations over the music'),
      chips([['none', 'Music only'], ...groups.filter(g => g.id !== 'all' || groups.length === 1).map(g => [g.id, `${g.label} (${g.list.length})`])], 'group', drawLevel), levelBox),
    h('div.layer', h('label', '🌧 Extra layers'),
      h('p.small', 'Background sound'), chips(BEDS.map(([v, l]) => [v, l]), 'bed'),
      h('div.row', { style: { marginTop: '6px', alignItems: 'center' } }, h('span.small', 'Tone'), h('select', { 'aria-label': 'Tone', onchange: e => { cfg.tone = +e.target.value; save(); } }, [{ hz: 0, name: 'No tone' }, ...SOLFEGGIO].map(s => h('option', { value: s.hz, selected: cfg.tone === s.hz }, s.hz ? `${s.hz} Hz · ${s.name}` : s.name)))),
      h('label.field', { style: { margin: '8px 0 0' } }, h('span.small', 'Music volume'), h('input', { type: 'range', min: 0.1, max: 1, step: 0.01, value: cfg.volume, oninput: e => { cfg.volume = +e.target.value; save(); } }))),
    h('div.grid.two', TRACKS.map(t => {
      const b = h('button.btn.primary', { onclick: () => play(t) }, '▶ Play'); buttons.set(t.id, b);
      return h('div.card', h('div.row.between', h('h2', `${t.icon} ${t.name}`), b), h('p.small', t.mood),
        h('button.btn.sm', { onclick: async () => { const c = { ...DEFAULT_CONFIG, ...(await db.kv.get('audioConfig', {})), music: t.id }; await db.kv.set('audioConfig', c); toast(`${t.name} is now the music in your Audio studio`); } }, '🎧 Use in Audio studio'));
    })),
    tip('All of this music is original: every note is written by a small composer in the app and every sound is synthesised on your device, so there is nothing copyrighted in it. Tracks are tuned to A = 432 Hz.',
      'Each track is a loop a few minutes long that rises and settles, so it can repeat for hours without a jump. Settings apply the next time you press play.'),
  );
  paint();
  return off;
}
