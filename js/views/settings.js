import { h, toast, confirmBox, pageHeader, fmtDate } from '../ui.js';
import { db } from '../db.js';
import { getSyncConfig, setSyncConfig, syncNow, testSync, syncState } from '../sync.js';
import { refresh } from '../app.js';
import { AI_VOICES, MODEL_MB, aiSupported, aiHeavyDevice, aiDownloaded, aiLoaded, loadAi, getAiPrefs, setAiPrefs, getAiOn, setAiOn, prepare, clipCount, clearClips } from '../tts.js';
import { soundTestCard } from '../sound-test.js';
import { onVoicesChanged, canSpeak, rankedVoices, voiceQuality, getVoicePrefs, setVoicePrefs, speak, stopSpeaking } from '../stage.js';

const toDataUrl = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

async function exportBackup() {
  const out = { app: 'manifest-anything', version: 1, exported: new Date().toISOString(), name: await db.kv.get('name', ''), records: await db.all(), blobs: {} };
  for (const k of await db.blob.keys()) out.blobs[k] = await toDataUrl(await db.blob.get(k));
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })), download: `manifest-backup-${new Date().toISOString().slice(0, 10)}.json` });
  document.body.append(a); a.click(); a.remove();
}
async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'manifest-anything') throw new Error('Not a Manifest Anything backup');
    for (const r of data.records) { const cur = await db.get(r.id); if (!cur || (r.updated || 0) > (cur.updated || 0)) await db.putRaw(r); }
    for (const [k, url] of Object.entries(data.blobs || {})) await db.blob.put(k, await (await fetch(url)).blob());
    if (data.name && !(await db.kv.get('name'))) await db.kv.set('name', data.name);
    db.dirty++; toast('Backup restored'); refresh();
  } catch (e) { toast('Import failed: ' + e.message); }
}

function reminderIcs(morning, evening) {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d+/g, '');
  const ev = (time, title, desc, id) => { const [hh, mm] = time.split(':'); const d = new Date(); const z = n => String(n).padStart(2, '0'); const dt = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}T${hh}${mm}00`;
    return ['BEGIN:VEVENT', `UID:${id}@manifest-anything`, `DTSTAMP:${stamp}`, `DTSTART:${dt}`, 'DURATION:PT10M', 'RRULE:FREQ=DAILY', `SUMMARY:${title}`, `DESCRIPTION:${desc}`, 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'TRIGGER:PT0M', 'END:VALARM', 'END:VEVENT']; };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Manifest Anything//EN', ...ev(morning, '☀️ Morning manifestation practice', 'Affirmations\\, visualisation\\, vision board. Open Manifest Anything.', 'morning'), ...ev(evening, '🌙 Evening manifestation practice', 'Gratitude\\, scripting\\, log a win. Open Manifest Anything.', 'evening'), 'END:VCALENDAR'];
  const a = h('a', { href: URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' })), download: 'manifest-reminders.ics' });
  document.body.append(a); a.click(); a.remove();
}

export async function render(root) {
  const name = await db.kv.get('name', '');
  const sync = (await getSyncConfig()) || { repo: '', token: '' };
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const repoIn = h('input', { type: 'text', placeholder: 'yourname/manifest-anything-data', value: sync.repo, autocapitalize: 'off', autocomplete: 'off', spellcheck: false });
  const tokIn = h('input', { type: 'text', placeholder: 'github_pat_…', value: sync.token, autocapitalize: 'off', autocomplete: 'off', spellcheck: false, style: { WebkitTextSecurity: 'disc' } });
  const syncMsg = h('p.small', sync.token ? (syncState.error ? '⚠️ ' + syncState.error : syncState.last ? '✓ Last synced ' + new Date(syncState.last).toLocaleString() : 'Not synced yet') : 'Sync is off. Your data lives only on this device.');
  const mIn = h('input', { type: 'time', value: '07:30' }), eIn = h('input', { type: 'time', value: '21:00' });
  const filePick = h('input', { type: 'file', accept: 'application/json,.json', style: { display: 'none' }, onchange: e => e.target.files[0] && importBackup(e.target.files[0]) });

  // --- AI voice ---
  let aiCard = null;
  if (aiSupported()) {
    const ai = await getAiPrefs(); const have = await aiDownloaded(); const on = await getAiOn(); const clips = await clipCount();
    const countEl = h('span', `${clips} saved clip${clips === 1 ? '' : 's'}. `);
    const msg = h('p.small'); const bar = h('i', { style: { width: '0%' } }); const barWrap = h('div.progress', { style: { display: 'none', margin: '10px 0' } }, bar);
    const progress = (frac, text) => { barWrap.style.display = ''; bar.style.width = Math.round(frac * 100) + '%'; msg.textContent = text; };
    const start = async () => {
      await loadAi(p => progress(p.loaded / p.total, p.stage === 'starting' ? 'Starting the voice engine…' : `Downloading voice… ${Math.round(p.loaded / 1048576)} of ${MODEL_MB} MB`));
      barWrap.style.display = 'none';
    };
    const sample = 'I am becoming the person who makes this happen. I trust the process, and I do my part every day.';
    const run = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { msg.textContent = '⚠️ ' + (e.message || e); barWrap.style.display = 'none'; } btn.disabled = false; };
    aiCard = h('div.card.glow', h('h2', '✨ AI voice'),
      h('p.small', 'A lifelike neural voice that runs inside the app. It is free, needs no account, and works offline after a one-time download. Each line is generated once (a few seconds), then saved so it plays instantly and syncs to your other devices.'),
      !have ? h('div',
        aiHeavyDevice ? h('p.small', '📱 The voice model is heavy for a phone. The easiest route is to set it up on your PC and let sync bring the finished clips here. You can still try it on this device.') : null,
        h('button.btn.primary', { onclick: e => run(e.target, async () => { await start(); await setAiOn(true); toast('AI voice ready'); refresh(); }) }, `⬇ Download AI voice (${MODEL_MB} MB)`),
        clips ? h('p.small', { style: { marginTop: '8px' } }, `${clips} synced clips from another device are available here.`) : null)
        : h('div',
          h('label.row', { style: { marginBottom: '12px' } }, h('input', { type: 'checkbox', checked: on, onchange: async e => { await setAiOn(e.target.checked); toast(e.target.checked ? 'AI voice on' : 'Using the device voice'); } }), h('span', 'Use the AI voice for affirmations and guided sessions')),
          h('label.field', h('span.lbl', 'Voice'), h('select', { onchange: async e => { await setAiPrefs({ voice: e.target.value }); } }, AI_VOICES.map(v => h('option', { value: v.id, selected: v.id === ai.voice }, `${v.name} · ${v.desc}`)))),
          h('label.field', h('span.lbl', 'Speed'), h('select', { onchange: async e => { await setAiPrefs({ speed: +e.target.value }); } }, [[0.8, 'Slow and calm'], [0.9, 'Relaxed'], [0.95, 'Natural'], [1.05, 'Brisk']].map(([v, l]) => h('option', { value: v, selected: v === ai.speed }, l)))),
          h('div.row',
            h('button.btn.primary', { onclick: e => run(e.target, async () => { stopSpeaking(); if (!aiLoaded()) await start(); msg.textContent = 'Generating preview…'; await setAiOn(true); await speak(sample); msg.textContent = ''; }) }, '▶ Preview'),
            h('button.btn', { onclick: e => run(e.target, async () => {
              if (!aiLoaded()) await start();
              const affs = await db.all('affirmation');
              const made = await prepare(affs.map(a => a.text), (n, total) => progress(n / total, `Preparing your affirmations… ${n} of ${total}`)).done;
              barWrap.style.display = 'none'; countEl.textContent = `${await clipCount()} saved clips. `; msg.textContent = `✓ All ${affs.length} affirmations are ready${made ? ` (${made} new clips)` : ''}.`;
            }) }, '⚡ Prepare all affirmations')),
          h('p.small', { style: { marginTop: '10px' } }, countEl, clips ? h('a', { href: '#', onclick: async e => { e.preventDefault(); if (await confirmBox('Delete all saved AI voice clips? They will be regenerated when needed.', 'Delete clips')) { await clearClips(); refresh(); } } }, 'Clear clips') : null)),
      barWrap, msg);
  }

  // --- Voice ---
  let voiceCard = null;
  if (canSpeak()) {
    const prefs = { ...(await getVoicePrefs()) };
    const list = await rankedVoices();
    const best = list[0];
    const hasNatural = best && ['Natural', 'Premium', 'Siri', 'Enhanced'].includes(voiceQuality(best));
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isEdge = /Edg\//.test(navigator.userAgent), isWin = /Windows/.test(navigator.userAgent);
    const browser = isEdge ? 'Microsoft Edge' : /OPR\//.test(navigator.userAgent) ? 'Opera' : /Firefox\//.test(navigator.userAgent) ? 'Firefox' : /Chrome\//.test(navigator.userAgent) ? 'Google Chrome' : ios ? 'Safari (iPhone)' : 'this browser';
    const using = list.find(v => v.name === prefs.name) || best;
    const count = list.length;
    const save = () => setVoicePrefs(prefs);
    const preview = async () => { stopSpeaking(); const was = await getAiOn(); await setAiOn(false); await speak('I am becoming the person who makes this happen. I trust the process, and I do my part every day.'); await setAiOn(was); };
    const rateOut = h('b', prefs.rate.toFixed(2) + '×'), pitchOut = h('b', prefs.pitch.toFixed(2));
    voiceCard = h('div.card', h('h2', '🗣 Device voice'),
      h('p.small', 'The fallback when the AI voice is off or a line has no clip yet. Voices come from this device, so each device has its own setting.'),
      h('label.field', h('span.lbl', 'Voice'),
        h('select', { onchange: async e => { prefs.name = e.target.value; await save(); preview(); } },
          h('option', { value: '', selected: !prefs.name }, best ? `Best available (${best.name})` : 'Device default'),
          list.map(v => h('option', { value: v.name, selected: prefs.name === v.name }, `${v.name} · ${voiceQuality(v)}`)))),
      h('label.field', h('span.lbl', 'Speed ', rateOut), h('input', { type: 'range', min: 0.6, max: 1.3, step: 0.05, value: prefs.rate, oninput: e => { prefs.rate = +e.target.value; rateOut.textContent = prefs.rate.toFixed(2) + '×'; save(); } })),
      h('label.field', h('span.lbl', 'Pitch ', pitchOut), h('input', { type: 'range', min: 0.7, max: 1.3, step: 0.05, value: prefs.pitch, oninput: e => { prefs.pitch = +e.target.value; pitchOut.textContent = prefs.pitch.toFixed(2); save(); } })),
      h('div.row', h('button.btn.primary', { onclick: preview }, '▶ Preview'), h('button.btn', { onclick: stopSpeaking }, 'Stop')),
      h('p.small', { style: { marginTop: '10px' } }, `Running in ${browser} · ${count} voice${count === 1 ? '' : 's'} found · using ${using ? `${using.name} (${voiceQuality(using)})` : 'the device default'}`),
      hasNatural ? h('p.small', `✓ This device has a natural-sounding voice (${best.name}).`)
        : h('div.card.gold', { style: { margin: '12px 0 0' } }, h('b', aiCard ? '⚠️ This browser only has robotic voices. Use the AI voice above for lifelike speech.' : '⚠️ No natural voice is available here, so speech will sound robotic'),
          ios ? h('p', 'Open the iPhone Settings app → Accessibility → Read & Speak (called Spoken Content on older iOS) → Voices → English. Pick a voice such as Ava, Zoe or Evan and download its Premium or Enhanced version. Then fully close and reopen this app and it will be chosen automatically.')
            : isEdge ? h('p', 'Microsoft\'s "Natural" voices load over the internet. Check your connection, then close and reopen the app. They will appear in the list above.')
              : isWin ? h('div', h('p', `${browser} only offers Windows' older voices. Microsoft Edge includes free neural voices (Ava, Andrew, Aria, Jenny, marked "Natural") that sound close to a real person. Open the app in Edge, then install it from there.`),
                h('a.btn.primary.sm', { href: 'microsoft-edge:' + location.origin + location.pathname }, 'Open in Microsoft Edge'))
                : h('p', 'Try a different browser on this device, or install a higher-quality voice in the system settings.')));
    const off = onVoicesChanged(() => { off(); if (location.hash.includes('settings')) refresh(); });
    setTimeout(off, 15000);
  }

  root.append(filePick,
    pageHeader('Settings'),
    soundTestCard(),
    h('div.card', h('h2', 'Your name'), h('input', { type: 'text', value: name, placeholder: 'Used in your greeting', onchange: async e => { await db.kv.set('name', e.target.value.trim()); db.dirty++; toast('Saved'); } })),

    aiCard, voiceCard,

    h('div.card', h('h2', '🔄 Sync between devices'),
      h('p.small', 'Keeps your iPhone and PC in step through a private GitHub repository that only you can open. Enter the same two values on every device.'),
      h('label.field', h('span.lbl', 'Data repository'), repoIn),
      h('label.field', h('span.lbl', 'Access token'), h('span.hint', 'A fine-grained token limited to that one repository, with Contents set to Read and write.'), tokIn),
      h('div.row',
        h('button.btn.primary', { onclick: async e => {
          const cfg = { repo: repoIn.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/$/, ''), token: tokIn.value.trim() };
          if (!cfg.repo.includes('/') || !cfg.token) return toast('Enter both the repository and the token');
          e.target.disabled = true; syncMsg.textContent = 'Connecting…';
          try { await testSync(cfg); await setSyncConfig(cfg); await syncNow(); toast('Synced ✓'); refresh(); }
          catch (err) { syncMsg.textContent = '⚠️ ' + err.message; e.target.disabled = false; }
        } }, sync.token ? 'Save & sync now' : 'Turn on sync'),
        sync.token ? h('button.btn', { onclick: async () => { await setSyncConfig(null); toast('Sync turned off on this device'); refresh(); } }, 'Turn off') : null),
      syncMsg),

    h('div.card', h('h2', '⏰ Daily reminders'),
      h('p.small', 'Adds two repeating events with alerts to your calendar. It works on iPhone and Windows and does not need the app open.'),
      h('div.row', h('label.grow', h('span.small', 'Morning'), mIn), h('label.grow', h('span.small', 'Evening'), eIn)),
      h('button.btn', { style: { marginTop: '10px' }, onclick: () => reminderIcs(mIn.value || '07:30', eIn.value || '21:00') }, '📅 Add to calendar')),

    h('div.card', h('h2', '📲 Install'),
      standalone ? h('p', '✓ Installed and running as an app.') : h('div', h('p', h('b', 'iPhone: '), 'open this page in Safari, tap Share, then "Add to Home Screen".'), h('p', h('b', 'Windows: '), 'open this page in Edge or Chrome, then click the install icon in the address bar (or menu → Apps → Install).')),
      h('p.small', 'Once installed it works offline.')),

    h('div.card', h('h2', '💾 Backup'),
      h('p.small', `Everything is stored on this device${est?.usage ? ` (${(est.usage / 1048576).toFixed(1)} MB used)` : ''}${persisted ? ', protected from automatic clean-up' : ''}. A backup file includes your images and recordings.`),
      h('div.row', h('button.btn', { onclick: exportBackup }, '⬇ Export backup'), h('button.btn', { onclick: () => filePick.click() }, '⬆ Import backup'))),

    h('div.card', h('h2', 'Danger zone'),
      h('button.btn.danger', { onclick: async () => { if (await confirmBox('Erase everything on this device? Synced data in your repository is not touched.', 'Erase')) { await db.clearAll(); location.hash = '#/today'; location.reload(); } } }, 'Erase all data on this device')),
    (() => { const el = h('p.small', { style: { textAlign: 'center' } }, 'Manifest Anything'); (self.caches ? caches.keys() : Promise.resolve([])).then(ks => { const v = ks.filter(k => /^manifest-v\d/.test(k)).map(k => k.slice(9)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).pop(); if (v) el.textContent = 'Manifest Anything · ' + v; }).catch(() => { }); return el; })(),
  );
}
