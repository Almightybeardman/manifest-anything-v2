// Sync between devices through a private GitHub repository that only you can read.
// Records merge by "last edit wins"; deletions are remembered so they do not come back.
import { db } from './db.js';

const API = 'https://api.github.com';
let busy = false, onChange = null;
export const syncState = { last: 0, error: '', running: false };

export const getSyncConfig = () => db.kv.get('sync', null);
export const setSyncConfig = c => db.kv.set('sync', c);

async function gh(cfg, path, opts = {}) {
  const res = await fetch(`${API}/repos/${cfg.repo}/contents/${path}`, {
    ...opts, cache: 'no-store',
    headers: { Authorization: `Bearer ${cfg.token}`, Accept: opts.raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
  });
  if (res.status === 404 && opts.allow404) return null;
  if (!res.ok) {
    const msg = res.status === 401 ? 'GitHub rejected the token. Check that it was pasted fully and has not expired.' : res.status === 403 || res.status === 404 ? 'The token cannot reach that repository. Check the repository name and that the token has Contents read and write access to it.' : `GitHub error ${res.status}`;
    const e = new Error(msg); e.status = res.status; throw e;
  }
  return res;
}

const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
const utf8b64 = s => b64(new Blob([s]));

function mergeDay(a, b) {
  const counts = { ...a.counts };
  for (const [k, v] of Object.entries(b.counts || {})) counts[k] = Math.max(counts[k] || 0, v);
  return { ...a, counts, updated: Math.max(a.updated || 0, b.updated || 0) };
}

const canon = o => JSON.stringify(o, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(x => [x, v[x]])) : v);

export async function testSync(cfg) {
  let res;
  try { res = await fetch(`${API}/repos/${cfg.repo}`, { headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json' }, cache: 'no-store' }); }
  catch { throw new Error('Could not reach GitHub. Check your connection.'); }
  if (res.status === 401) throw new Error('GitHub rejected the token. Check that it was pasted fully and has not expired.');
  if (!res.ok) throw new Error('The token cannot see that repository. Check the name and the token\'s repository access.');
  return true;
}

export async function syncNow({ quiet = false } = {}) {
  const cfg = await getSyncConfig();
  if (!cfg?.token || !cfg?.repo || busy) return false;
  busy = true; syncState.running = true; syncState.error = '';
  const dirtyAtStart = db.dirty;
  try {
    // 1. Fetch remote state
    const metaRes = await gh(cfg, 'data.json', { allow404: true });
    let sha, remote = { records: {}, tombstones: {}, blobTombstones: {}, name: '' };
    if (metaRes) {
      sha = (await metaRes.json()).sha;
      const raw = await gh(cfg, 'data.json', { raw: true });
      remote = { ...remote, ...(await raw.json()) };
    }
    // 2. Merge records
    const local = Object.fromEntries((await db.all()).map(r => [r.id, r]));
    const tomb = { ...(await db.kv.get('tombstones', {})) };
    for (const [id, ts] of Object.entries(remote.tombstones || {})) tomb[id] = Math.max(tomb[id] || 0, ts);
    const merged = {}; let changedLocal = false;
    for (const id of new Set([...Object.keys(local), ...Object.keys(remote.records)])) {
      const l = local[id], r = remote.records[id];
      let win = !l ? r : !r ? l : (l.kind === 'day' ? mergeDay(l, r) : ((r.updated || 0) > (l.updated || 0) ? r : l));
      if (tomb[id] && tomb[id] >= (win.updated || 0)) { if (l) { await db.delRaw(id); changedLocal = true; } continue; }
      merged[id] = win;
      if (!l || canon(l) !== canon(win)) { await db.putRaw(win); changedLocal = true; }
    }
    await db.kv.set('tombstones', tomb);
    const name = await db.kv.get('name', '');
    if (!name && remote.name) { await db.kv.set('name', remote.name); changedLocal = true; }

    // 3. Blobs (images and recordings)
    const btomb = { ...(await db.kv.get('blobTombstones', {})), ...(remote.blobTombstones || {}) };
    await db.kv.set('blobTombstones', btomb);
    const needed = new Map(); // key -> mime
    for (const r of Object.values(merged)) if (r.blobKey) needed.set(r.blobKey, r.kind === 'vision' ? 'image/jpeg' : (r.mime || 'audio/mp4'));
    const listRes = await gh(cfg, 'blobs', { allow404: true });
    const remoteBlobs = listRes ? Object.fromEntries((await listRes.json()).map(f => [f.name, f.sha])) : {};
    const localKeys = new Set(await db.blob.keys());
    for (const k of localKeys) if (btomb[k]) { await db.blob.delRaw(k); localKeys.delete(k); }
    for (const [k, fsha] of Object.entries(remoteBlobs)) if (btomb[k]) { await gh(cfg, 'blobs/' + k, { method: 'DELETE', body: JSON.stringify({ message: 'remove ' + k, sha: fsha }) }).catch(() => { }); delete remoteBlobs[k]; }
    for (const [k, mime] of needed) {
      if (!localKeys.has(k) && remoteBlobs[k]) {
        const res = await gh(cfg, 'blobs/' + k, { raw: true });
        await db.blob.put(k, new Blob([await res.arrayBuffer()], { type: mime })); changedLocal = true;
      } else if (localKeys.has(k) && !remoteBlobs[k]) {
        const blob = await db.blob.get(k);
        await gh(cfg, 'blobs/' + k, { method: 'PUT', body: JSON.stringify({ message: 'add ' + k, content: await b64(blob) }) });
      }
    }

    // 4. Push merged state if it differs from what is there
    const out = { version: 1, records: merged, tombstones: tomb, blobTombstones: btomb, name: name || remote.name || '' };
    const same = metaRes && canon(out.records) === canon(remote.records) && canon(tomb) === canon(remote.tombstones || {}) && canon(btomb) === canon(remote.blobTombstones || {}) && out.name === remote.name;
    if (!same) {
      await gh(cfg, 'data.json', { method: 'PUT', body: JSON.stringify({ message: 'sync ' + new Date().toISOString(), content: await utf8b64(JSON.stringify(out)), sha }) });
    }
    if (db.dirty === dirtyAtStart) db.dirty = 0;
    syncState.last = Date.now(); await db.kv.set('syncLast', syncState.last);
    if (changedLocal && onChange && !document.querySelector('.modal-back, .stage')) onChange();
    return true;
  } catch (e) {
    // 409/422 = the other device pushed at the same moment; the next run will merge cleanly.
    syncState.error = e.status === 409 || e.status === 422 ? '' : (e.message || String(e));
    if (!quiet) throw e;
    return false;
  } finally { busy = false; syncState.running = false; }
}

export async function initSync(rerender) {
  onChange = rerender;
  syncState.last = await db.kv.get('syncLast', 0);
  const run = () => syncNow({ quiet: true });
  run();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' || db.dirty) run(); });
  setInterval(() => { if (db.dirty && document.visibilityState === 'visible') run(); }, 45000);
}
