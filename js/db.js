// Tiny IndexedDB wrapper. All app data stays on this device.
const DB_NAME = 'manifest-anything';
const DB_VERSION = 1;
let dbp;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('records')) {
        const s = db.createObjectStore('records', { keyPath: 'id' });
        s.createIndex('kind', 'kind');
      }
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(store, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r instanceof IDBRequest ? r.result : r);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

function reqP(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const db = {
  dirty: 0,
  async all(kind) {
    const d = await open();
    const s = d.transaction('records').objectStore('records');
    const rows = await reqP(kind ? s.index('kind').getAll(kind) : s.getAll());
    return rows.sort((a, b) => (b.created || 0) - (a.created || 0));
  },
  async get(id) {
    const d = await open();
    return reqP(d.transaction('records').objectStore('records').get(id));
  },
  async put(rec) {
    const now = Date.now();
    rec.id ||= uid();
    rec.created ||= now;
    rec.updated = now;
    db.dirty++;
    await tx('records', 'readwrite', s => s.put(rec));
    return rec;
  },
  async putRaw(rec) { await tx('records', 'readwrite', s => s.put(rec)); },
  async del(id) {
    await tx('records', 'readwrite', s => s.delete(id));
    const t = await db.kv.get('tombstones', {}); t[id] = Date.now(); await db.kv.set('tombstones', t); db.dirty++;
  },
  async delRaw(id) { await tx('records', 'readwrite', s => s.delete(id)); },
  kv: {
    async get(k, dflt) {
      const d = await open();
      const v = await reqP(d.transaction('kv').objectStore('kv').get(k));
      return v === undefined ? dflt : v;
    },
    async set(k, v) { await tx('kv', 'readwrite', s => s.put(v, k)); },
    async keys() { const d = await open(); return reqP(d.transaction('kv').objectStore('kv').getAllKeys()); },
  },
  blob: {
    async get(k) { const d = await open(); return reqP(d.transaction('blobs').objectStore('blobs').get(k)); },
    async put(k, b) { await tx('blobs', 'readwrite', s => s.put(b, k)); },
    async del(k) {
      await tx('blobs', 'readwrite', s => s.delete(k));
      const t = await db.kv.get('blobTombstones', {}); t[k] = Date.now(); await db.kv.set('blobTombstones', t);
    },
    async delRaw(k) { await tx('blobs', 'readwrite', s => s.delete(k)); },
    async keys() { const d = await open(); return reqP(d.transaction('blobs').objectStore('blobs').getAllKeys()); },
  },
  async clearAll() {
    for (const st of ['records', 'blobs', 'kv']) await tx(st, 'readwrite', s => s.clear());
  },
};

// ---- Daily activity log (drives streaks and insights) ----
export const todayKey = (d = new Date()) => {
  const z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
};

export async function logActivity(type, n = 1) {
  const key = 'day-' + todayKey();
  const rec = (await db.get(key)) || { id: key, kind: 'day', date: todayKey(), counts: {} };
  rec.counts[type] = (rec.counts[type] || 0) + n;
  await db.put(rec);
  return rec;
}

export async function activityDays() {
  const days = await db.all('day');
  const map = {};
  for (const d of days) map[d.date] = d.counts;
  return map;
}

export function streakFrom(map) {
  let streak = 0;
  const d = new Date();
  if (!map[todayKey(d)]) d.setDate(d.getDate() - 1); // today not done yet doesn't break streak
  while (map[todayKey(d)]) { streak++; d.setDate(d.getDate() - 1); }
  return streak;
}

// Ask the browser to keep our data (important on iOS so it is not evicted)
export async function requestPersist() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch { }
  return false;
}
