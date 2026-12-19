// One-tap setup for the built-in AI voice, offered when the device only has robotic voices.
import { h, modal, toast } from './ui.js';
import { db } from './db.js';
import { AI_VOICES, MODEL_MB, aiSupported, aiHeavyDevice, aiDownloaded, loadAi, setAiOn, getAiPrefs, getAiOn } from './tts.js';
import { rankedVoices, voiceQuality, canSpeak } from './stage.js';

const GOOD = ['Natural', 'Premium', 'Siri', 'Enhanced'];
export async function deviceVoice() { const v = canSpeak() ? (await rankedVoices())[0] : null; return v ? { name: v.name, natural: GOOD.includes(voiceQuality(v)) } : null; }

// True when this device would otherwise read aloud with a robotic voice (or none at all)
export async function shouldOfferAi({ ignoreDismissed = false } = {}) {
  if (!aiSupported() || aiHeavyDevice) return false;
  if (await aiDownloaded()) return false;
  if (!ignoreDismissed && await db.kv.get('aiOfferDismissed')) return false;
  return !(await deviceVoice())?.natural;
}

let open = null;
// Shows the offer. Resolves true once the voice is downloaded and switched on.
export function offerAiVoice({ iphone = false } = {}) {
  open ||= new Promise(resolve => {
    let done = false, busy = false;
    modal(close => {
      const bar = h('i', { style: { width: '0%' } }), wrap = h('div.progress', { style: { display: 'none', margin: '12px 0' } }, bar), msg = h('p.small');
      const yes = h('button.btn.primary.big', { onclick: async () => {
        if (busy) return; busy = true; yes.disabled = true; no.style.display = 'none'; wrap.style.display = '';
        try {
          await loadAi(p => { bar.style.width = Math.round(p.loaded / p.total * 100) + '%'; msg.textContent = p.stage === 'starting' ? 'Starting the voice…' : `Downloading… ${Math.round(p.loaded / 1048576)} of ${MODEL_MB} MB`; });
          await setAiOn(true); done = true; close(); toast('Lifelike voice is on ✨'); resolve(true);
        } catch (e) { msg.textContent = '⚠️ ' + (e.message || e); busy = false; yes.disabled = false; no.style.display = ''; }
      } }, `⬇ Turn on lifelike voice`);
      const no = h('button.btn.ghost', { onclick: async () => { await db.kv.set('aiOfferDismissed', true); close(); } }, 'Not now');
      return h('div', h('h2', iphone ? '🔇 iPhone voice is not playing' : '✨ Get a lifelike voice'),
        h('p', iphone ? 'Your iPhone\'s built-in read-aloud voice is not playing in the Home Screen app. The app has its own AI voice that plays the same way your music does, so it works here.' : 'This browser only has the old robotic computer voices. The app has its own natural-sounding AI voice built in.'),
        h('p.small', iphone ? `Free, no account, works offline. It is a one-time ${MODEL_MB} MB download (use Wi-Fi), and on a phone each line takes a few seconds to prepare the first time. Lines you prepare on your PC also sync here.` : `Free, no account, works offline. It is a one-time ${MODEL_MB} MB download, and each line takes a few seconds to prepare the first time it is spoken.`),
        wrap, msg, h('div.row.end', { style: { marginTop: '12px' } }, no, yes));
    }, { onClose: () => { open = null; if (!done) resolve(false); } });
  });
  return open;
}

// Short description of the voice that will speak right now, for on-screen labels
export async function voiceLabel() {
  if (await getAiOn().catch(() => false)) { const p = await getAiPrefs(); return `AI voice · ${AI_VOICES.find(v => v.id === p.voice)?.name || p.voice}`; }
  const v = await deviceVoice();
  return v ? `${v.natural ? 'Device voice' : 'Basic device voice'} · ${v.name.replace(/ - .*$/, '')}` : 'No voice on this device';
}
