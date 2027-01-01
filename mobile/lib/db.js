import * as SQLite from 'expo-sqlite';

// Updates reach phones that already hold verses. Only ever ADD to these tables;
// never rename or drop anything, or saved verses could be lost.
let opening;
const open = () => (opening ??= (async () => {
  const db = await SQLite.openDatabaseAsync('vachanam.db');
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS verses (
      id TEXT PRIMARY KEY NOT NULL, text TEXT NOT NULL, ref TEXT NOT NULL,
      tags TEXT NOT NULL, fav INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY NOT NULL);
    CREATE TABLE IF NOT EXISTS deleted (id TEXT PRIMARY KEY NOT NULL, updated INTEGER NOT NULL);`);
  return db;
})());

// Writes run one after another. Saving a verse while a sync is writing would
// otherwise mix two transactions.
let queue = Promise.resolve();
function transaction(job) {
  const result = queue.then(async () => {
    const db = await open();
    let value;
    await db.withTransactionAsync(async () => { value = await job(db); });
    return value;
  });
  queue = result.catch(() => {});
  return result;
}

const toVerse = r => ({ ...r, fav: !!r.fav, tags: JSON.parse(r.tags) });
const put = async (db, v) => {
  await db.runAsync(
    'INSERT OR REPLACE INTO verses (id, text, ref, tags, fav, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [v.id, v.text, v.ref, JSON.stringify(v.tags), v.fav ? 1 : 0, v.created, v.updated]);
  await db.runAsync('DELETE FROM deleted WHERE id = ?', [v.id]);
};
const markDeleted = async (db, id, updated) => {
  await db.runAsync('DELETE FROM verses WHERE id = ?', [id]);
  await db.runAsync('INSERT OR REPLACE INTO deleted (id, updated) VALUES (?, ?)', [id, updated]);
};
const markPending = (db, id) => db.runAsync('INSERT OR IGNORE INTO pending (id) VALUES (?)', [id]);

// The newest thing this device knows about a verse: { id, updated, verse or null if deleted }
async function current(db, id) {
  const [row] = await db.getAllAsync('SELECT * FROM verses WHERE id = ?', [id]);
  if (row) return { id, updated: row.updated, verse: toVerse(row) };
  const [gone] = await db.getAllAsync('SELECT updated FROM deleted WHERE id = ?', [id]);
  return gone ? { id, updated: gone.updated, verse: null } : null;
}

export async function loadVerses() {
  const rows = await (await open()).getAllAsync('SELECT * FROM verses ORDER BY created DESC');
  return rows.map(toVerse);
}

// Saves an edit made on this device. It always counts as newer than what was here.
export const saveVerse = v => transaction(async db => {
  const old = await current(db, v.id);
  await put(db, { ...v, updated: Math.max(Date.now(), (old?.updated || 0) + 1) });
  await markPending(db, v.id);
});

export const deleteVerse = id => transaction(async db => {
  const old = await current(db, id);
  await markDeleted(db, id, Math.max(Date.now(), (old?.updated || 0) + 1));
  await markPending(db, id);
});

export const restoreVerses = list => transaction(async db => {
  for (const v of list) {
    const old = await current(db, v.id);
    // Bringing back a deleted verse is a new decision, so it must beat the deletion.
    await put(db, old && !old.verse ? { ...v, updated: Math.max(Date.now(), old.updated + 1) } : v);
    await markPending(db, v.id);
  }
});

export async function getMeta() {
  const rows = await (await open()).getAllAsync('SELECT key, value FROM meta');
  return Object.fromEntries(rows.map(r => [r.key, JSON.parse(r.value)]));
}
export const setMeta = (key, value) => transaction(db =>
  db.runAsync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]));

/* ---------- Used by sync.js ---------- */
export const syncStore = {
  async getState() { return (await getMeta()).sync || {}; },
  setState: patch => transaction(async db => {
    const [row] = await db.getAllAsync("SELECT value FROM meta WHERE key = 'sync'");
    const next = { ...(row ? JSON.parse(row.value) : {}), ...patch };
    await db.runAsync("INSERT OR REPLACE INTO meta (key, value) VALUES ('sync', ?)", [JSON.stringify(next)]);
  }),
  pending: limit => transaction(async db => {
    const items = [];
    for (const { id } of await db.getAllAsync('SELECT id FROM pending LIMIT ?', [limit])) {
      const item = await current(db, id);
      if (item) items.push(item);
      else await db.runAsync('DELETE FROM pending WHERE id = ?', [id]);
    }
    return items;
  }),
  clearPending: items => transaction(async db => {
    for (const { id, updated } of items) {
      if ((await current(db, id))?.updated === updated) await db.runAsync('DELETE FROM pending WHERE id = ?', [id]);
    }
  }),
  applyRemote: items => transaction(async db => {
    let changed = false;
    for (const r of items) {
      const mine = await current(db, r.id);
      if (mine && mine.updated > r.updated) { await markPending(db, r.id); continue; }
      if (!mine || r.updated > mine.updated || !r.verse !== !mine.verse) {
        if (r.verse) await put(db, r.verse); else await markDeleted(db, r.id, r.updated);
        if (r.verse || mine?.verse) changed = true;
      }
      await db.runAsync('DELETE FROM pending WHERE id = ?', [r.id]);
    }
    return changed;
  }),
  markAllPending: () => transaction(async db => {
    await db.runAsync('INSERT OR IGNORE INTO pending (id) SELECT id FROM verses');
    await db.runAsync('INSERT OR IGNORE INTO pending (id) SELECT id FROM deleted');
  }),
};
