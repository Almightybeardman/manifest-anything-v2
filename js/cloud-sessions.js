// Your own session recordings, kept in your private sync repository on GitHub so every
// device can get them without adding files by hand. The recordings never touch the app's
// public code. A computer uploads a whole folder once; other devices download a session
// the first time it is played and keep it.
// Uses the Git data API with the same token as sync. Each file is stored in 6 MB pieces under sessions/<path>/000, 001…
import { db, uid } from './db.js';
import { getSyncConfig } from './sync.js';
import { readTags } from './journey-engine.js';

const API = 'https://api.github.com';
export const CLOUD_DIR = 'sessions';
export const MAX_BYTES = 2000 * 1024 * 1024;
// Each recording is stored as pieces of this size: GitHub refuses very large requests sent from a browser.
export const CHUNK = 6 * 1024 * 1024;

async function api(cfg, path, opts = {}) {
  let res;
  try {
    res = await fetch(`${API}/repos/${cfg.repo}${path ? '/' + path : ''}`, { // no trailing slash: GitHub answers that without CORS headers and the browser blocks it
      method: opts.method || 'GET', cache: 'no-store', signal: opts.signal,
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: opts.raw ? 'application/vnd.github.raw' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body,
    });
  } catch (e) { if (e?.name === 'AbortError') throw e; const x = new Error(`Could not reach GitHub (${opts.method || 'GET'} ${path.split('/').slice(0, 2).join('/') || 'repository'}: ${e?.message || e}). Check your connection.`); x.network = true; throw x; }
  if (opts.allow404 && res.status === 404) return null;
  if (opts.allow422 && res.status === 422) return null;
  if (!res.ok) {
    const e = new Error(res.status === 401 ? 'GitHub rejected the sync token. Check it in Settings.' : res.status === 403 || res.status === 404 ? 'The sync token cannot write to your private repository. It needs Contents read and write access.' : `GitHub error ${res.status}`);
    e.status = res.status; throw e;
  }
  return opts.raw ? res : res.json();
}

export async function cloudConfig() {
  const cfg = await getSyncConfig();
  return cfg?.token && cfg?.repo ? cfg : null;
}

// ---- reading the folder ----
const AUDIO = /\.(mp3|m4a|aac|wav|ogg|flac|opus)$/i;
const TONES = /\s*[-(]?\s*tones[ _-]?only\s*\)?/i;
export const isTonesOnly = path => TONES.test(path.split('/').pop()) || /^tones[ _-]?only\//i.test(path);
// "Tones only/Wave 1/W1-01 X (15 min) tones only.mp3" -> "Wave 1/W1-01 X (15 min).mp3"
const mainPathOf = path => path.replace(/^tones[ _-]?only\//i, '').replace(/^(.*\/)?([^/]*)$/, (m, dir, f) => (dir || '') + f.replace(TONES, '')).toLowerCase();

function describe(path) {
  const parts = path.split('/'), file = parts.pop().replace(/\.[a-z0-9]{2,4}$/i, '').replace(TONES, '');
  const folder = parts.filter(p => !/^tones[ _-]?only$/i.test(p)).pop() || '';
  // "W1-01 Name", "M3 Name", "07 Name" or "07. Name": the number is the order in its group
  const CODE = /^(?:[A-Z]{1,3}\d{0,2}[-_.](\d{1,3})|[A-Z]{1,3}(\d{1,3})|(\d{1,3})\.?)[\s_]+/i;
  const code = file.match(CODE);
  const track = code ? parseInt(code[1] || code[2] || code[3]) || 0 : 0;
  const title = file.replace(CODE, '').replace(/\s*\(\d+\s*min\)\s*$/i, '').replace(/_+/g, ' ').trim() || file;
  return { title, track, folder };
}

// Turns the files of a picked folder into sessions: each with its main recording and,
// when there is one, a matching "tones only" version.
export function planFolder(files) {
  const items = files.filter(f => AUDIO.test(f.name)).map(f => {
    const rel = (f.webkitRelativePath || f.name).split('/').slice(f.webkitRelativePath ? 1 : 0).join('/');
    return { file: f, path: rel, tones: isTonesOnly(rel) };
  });
  const byMain = new Map();
  for (const it of items.filter(i => !i.tones)) byMain.set(mainPathOf(it.path), { main: it, tones: null });
  const orphans = [];
  for (const it of items.filter(i => i.tones)) { const s = byMain.get(mainPathOf(it.path)); if (s && !s.tones) s.tones = it; else orphans.push(it); }
  for (const it of orphans) byMain.set(it.path.toLowerCase(), { main: it, tones: null }); // a tones-only file with no voiced match is a session of its own
  const sessions = [...byMain.values()].map(s => ({ ...s, ...describe(s.main.path) }));
  sessions.sort((a, b) => a.main.path.localeCompare(b.main.path, undefined, { numeric: true }));
  const all = sessions.flatMap(s => [s.main, s.tones].filter(Boolean));
  return { sessions, files: all, bytes: all.reduce((n, i) => n + i.file.size, 0), tooBig: all.filter(i => i.file.size > MAX_BYTES) };
}

// ---- the repository ----
async function head(cfg, signal) {
  const repo = await api(cfg, '', { signal });
  const branch = repo.default_branch || 'main';
  const ref = await api(cfg, `git/ref/heads/${encodeURIComponent(branch)}`, { signal });
  const commit = await api(cfg, `git/commits/${ref.object.sha}`, { signal });
  return { branch, sha: ref.object.sha, tree: commit.tree.sha };
}

// path (inside sessions/) -> git blob sha, for what is already uploaded
export async function remoteFiles(cfg, signal) {
  const h = await head(cfg, signal);
  const top = await api(cfg, `git/trees/${h.tree}`, { signal });
  const dir = top.tree.find(e => e.path === CLOUD_DIR && e.type === 'tree');
  const out = new Map();
  if (!dir) return out;
  const t = await api(cfg, `git/trees/${dir.sha}?recursive=1`, { signal });
  for (const e of t.tree) if (e.type === 'blob') out.set(e.path, e.sha);
  return out;
}

// The id git gives a piece: sha1 of "blob <size>\0" + bytes. Lets us skip what is already uploaded.
async function gitSha(blob) {
  const body = new Uint8Array(await blob.arrayBuffer()), hdr = new TextEncoder().encode(`blob ${body.length}\0`);
  const all = new Uint8Array(hdr.length + body.length); all.set(hdr); all.set(body, hdr.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', all))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const pieces = file => { const out = []; for (let i = 0; i < Math.max(1, file.size); i += CHUNK) out.push(file.slice(i, i + CHUNK)); return out; };
const partPath = (path, i) => `${path}/${String(i).padStart(3, '0')}`;
export async function pieceShas(file) { const out = []; for (const p of pieces(file)) out.push(await gitSha(p)); return out; }

const b64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function retry(fn, signal, tries = 4) {
  for (let i = 0; ; i++) {
    try { return await fn(); }
    catch (e) { if (e?.name === 'AbortError' || signal?.aborted || i >= tries - 1 || !(e.network || e.status >= 500 || e.status === 429)) throw e; await wait(3000 * (i + 1)); }
  }
}

// Sends the pieces that are not there yet, then one small commit for the file, so an interrupted upload keeps what it finished.
async function uploadOne(cfg, file, path, shas, remote, signal, onPiece) {
  const parts = pieces(file);
  for (let i = 0; i < parts.length; i++) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    if (remote.get(partPath(path, i)) !== shas[i]) {
      const content = await b64(parts[i]);
      const r = await retry(() => api(cfg, 'git/blobs', { method: 'POST', signal, body: JSON.stringify({ content, encoding: 'base64' }) }), signal);
      if (r.sha !== shas[i]) throw new Error('GitHub stored a piece differently than sent. Try again.');
    }
    onPiece(i + 1, parts.length);
  }
  const entries = shas.map((sha, i) => ({ path: `${CLOUD_DIR}/${partPath(path, i)}`, mode: '100644', type: 'blob', sha }));
  for (let attempt = 0; attempt < 5; attempt++) {
    const h = await retry(() => head(cfg, signal), signal);
    const tree = await retry(() => api(cfg, 'git/trees', { method: 'POST', signal, body: JSON.stringify({ base_tree: h.tree, tree: entries }) }), signal);
    const commit = await retry(() => api(cfg, 'git/commits', { method: 'POST', signal, body: JSON.stringify({ message: 'add session ' + path.split('/').pop(), tree: tree.sha, parents: [h.sha] }) }), signal);
    const ok = await retry(() => api(cfg, `git/refs/heads/${encodeURIComponent(h.branch)}`, { method: 'PATCH', signal, allow422: true, body: JSON.stringify({ sha: commit.sha, force: false }) }), signal);
    if (ok) return;
    await wait(1500); // the other device synced at the same moment: try again on top of it
  }
  throw new Error('GitHub kept changing while uploading. Try again in a minute.');
}

const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

// Uploads what is missing and makes (or updates) one session record per recording.
export async function uploadFolder(plan, { includeTones = true, say = () => { }, signal, onSaved = () => { } } = {}) {
  const cfg = await cloudConfig();
  if (!cfg) throw new Error('Set up sync in Settings first: the recordings go to the same private repository.');
  say('Checking what is already uploaded…');
  const remote = await remoteFiles(cfg, signal);
  const recs = await db.all('hcsession');
  const files = plan.files.filter(i => includeTones || !i.tones);
  const total = files.reduce((n, i) => n + i.file.size, 0);
  let doneBytes = 0, uploaded = 0, skipped = 0;
  const shas = new Map();
  for (const it of files) {
    if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
    const pct = () => total ? Math.round(doneBytes / total * 100) : 100;
    const mb = Math.round(it.file.size / 1048576);
    if (it.file.size > MAX_BYTES) { say(`Skipping ${it.file.name}: too big`); doneBytes += it.file.size; continue; }
    say(`${pct()}% · checking ${it.file.name}`);
    const sha = await pieceShas(it.file);
    if (sha.every((x, i) => remote.get(partPath(it.path, i)) === x)) skipped++;
    else {
      const n = uploaded + skipped + 1;
      await uploadOne(cfg, it.file, it.path, sha, remote, signal, (k, of) => say(`${total ? Math.round((doneBytes + it.file.size * k / of) / total * 100) : 100}% · uploading ${it.file.name} (${mb} MB) · file ${n} of ${files.length}`));
      uploaded++;
    }
    shas.set(it, sha); doneBytes += it.file.size;
    // write the session as soon as its main file is up, so the other device sees it
    const s = plan.sessions.find(x => x.main === it || x.tones === it);
    if (s && shas.has(s.main) && (!s.tones || !includeTones || shas.has(s.tones) || s.tones.file.size > MAX_BYTES)) { await saveSession(s, shas, includeTones, recs); onSaved(); }
  }
  say('');
  return { uploaded, skipped, sessions: plan.sessions.length };
}

async function saveSession(s, shas, includeTones, recs) {
  const tags = /\.mp3$/i.test(s.main.file.name) ? await readTags(s.main.file) : {};
  const title = tags.title || s.title, album = tags.album || s.folder || 'My sessions', track = tags.track || s.track || 0;
  const cloud = { path: s.main.path, parts: shas.get(s.main), size: s.main.file.size };
  const tones = includeTones && s.tones && shas.has(s.tones) ? { path: s.tones.path, parts: shas.get(s.tones), size: s.tones.file.size } : null;
  // The same session added by hand earlier, or uploaded before, is updated rather than doubled.
  let rec = recs.find(r => r.cloud?.path === cloud.path) || recs.find(r => !r.cloud && norm(r.title) === norm(title));
  const base = rec || { kind: 'hcsession', fileKey: 'hcfile-' + uid(), done: 0 };
  const next = { ...base, title: rec?.title || title, album: rec?.album || album, track: rec?.track || track, sort: s.main.path, cloud, size: cloud.size, secs: base.secs || 0 };
  if (tones) next.tones = { ...tones, fileKey: base.tones?.fileKey || 'hcfile-' + uid() };
  if (!next.secs) next.secs = estimateSecs(s.title, s.main.file);
  const saved = await db.put(next);
  if (!rec) recs.push(saved); else Object.assign(rec, saved);
}
// "(25 min)" in the name, or a guess from an MP3's size; corrected when it is first played
function estimateSecs(name, file) {
  const m = (file.name || name).match(/\((\d+)\s*min\)/i);
  return m ? +m[1] * 60 : 0;
}

// ---- getting a recording onto this device ----
export async function download(part, key, onProgress = () => { }, signal) {
  const cfg = await cloudConfig();
  if (!cfg) throw new Error('Set up sync in Settings on this device first. The recordings come from the same private repository.');
  const shas = part.parts || [part.sha], total = part.size || 0, chunks = [];
  let got = 0;
  for (const sha of shas) {
    const res = await retry(() => api(cfg, `git/blobs/${sha}`, { raw: true, signal }), signal);
    if (res.body?.getReader) {
      const reader = res.body.getReader();
      for (; ;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onProgress(got, total); }
    } else { const b = await res.arrayBuffer(); chunks.push(b); got += b.byteLength; onProgress(got, total); }
  }
  const blob = new Blob(chunks, { type: /\.m4a$/i.test(part.path) ? 'audio/mp4' : /\.wav$/i.test(part.path) ? 'audio/wav' : 'audio/mpeg' });
  await db.blob.put(key, blob);
  return blob;
}
