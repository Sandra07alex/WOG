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
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);`);
  return db;
})());

export async function loadVerses() {
  const rows = await (await open()).getAllAsync('SELECT * FROM verses ORDER BY created DESC');
  return rows.map(r => ({ ...r, fav: !!r.fav, tags: JSON.parse(r.tags) }));
}

export async function saveVerses(list) {
  const db = await open();
  await db.withTransactionAsync(async () => {
    for (const v of list) {
      await db.runAsync(
        'INSERT OR REPLACE INTO verses (id, text, ref, tags, fav, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [v.id, v.text, v.ref, JSON.stringify(v.tags), v.fav ? 1 : 0, v.created, v.updated]);
    }
  });
}

export async function deleteVerse(id) {
  await (await open()).runAsync('DELETE FROM verses WHERE id = ?', [id]);
}

export async function getMeta() {
  const rows = await (await open()).getAllAsync('SELECT key, value FROM meta');
  return Object.fromEntries(rows.map(r => [r.key, JSON.parse(r.value)]));
}

export async function setMeta(key, value) {
  await (await open()).runAsync('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, JSON.stringify(value)]);
}
