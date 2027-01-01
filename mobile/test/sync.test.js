// Two pretend phones with the app's real storage code, and the real sheet script on a pretend sheet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import vm from 'node:vm';

const fake = `import { DatabaseSync } from 'node:sqlite';
export async function openDatabaseAsync() {
  const d = new DatabaseSync(':memory:'); const wait = () => new Promise(r => setImmediate(r));
  return { execAsync: async q => d.exec(q),
    runAsync: async (q, p = []) => { await wait(); return d.prepare(q).run(...p); },
    getAllAsync: async (q, p = []) => { await wait(); return d.prepare(q).all(...p).map(r => ({ ...r })); },
    withTransactionAsync: async f => { d.exec('BEGIN'); try { await f(); d.exec('COMMIT'); } catch (e) { d.exec('ROLLBACK'); throw e; } } };
}`;
registerHooks({ resolve: (s, c, next) => s === 'expo-sqlite'
  ? { url: 'data:text/javascript,' + encodeURIComponent(fake), shortCircuit: true } : next(s, c) });
const { createSync } = (await import('../lib/sync.js')).default;

// Stands in for sheet formatting: any set...() can be called on it, one after another.
const looks = extra => new Proxy(extra, { get: (o, k) => o[k] ?? (/^set/.test(k) ? () => looks(extra) : undefined) });
const richText = () => { const made = { text: '', parts: [] }; const b = {
  setText(t) { made.text = t; return b; },
  setTextStyle(from, to, color) { assert.ok(from < to && to <= made.text.length); made.parts.push([made.text.slice(from, to), color]); return b; },
  build: () => made }; return b; };
const textStyle = () => { let color; const b = { setForegroundColor(x) { color = x; return b; }, setBold: () => b, build: () => color }; return b; };

const LINK = 'https://script.google.com/macros/s/abc/exec';
function makeSheet() {
  const tabs = {}, props = {}, errors = [];
  const tab = name => tabs[name] ??= { cells: [], tags: {}, paints: 0, getMaxRows: () => 1000, setColumnWidth() {}, setRowHeight() {}, hideColumns() {}, getLastRow() { return this.cells.length; }, setFrozenRows() {},
    getRange(r, c, h, w) { const { cells, tags } = this, sheet = this; return looks({
      setRichTextValues(rows) { assert.deepEqual([rows.length, c, w], [h, 3, 1]); sheet.paints += h;
        rows.forEach(([v], i) => { tags[r + i] = v.parts; (cells[r - 1 + i] ??= [])[2] = v.text; }); return this; },
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => cells[r - 1 + i]?.[c - 1 + j] ?? '')),
      setValues: rows => { assert.equal(rows.length, h); rows.forEach((row, i) => { assert.equal(row.length, w);
        row.forEach((v, j) => { assert.ok(String(v).length <= 50000); assert.ok(!/^[=+]/.test(v), 'would become a formula');
          (cells[r - 1 + i] ??= [])[c - 1 + j] = typeof v === 'string' ? v.replace(/^'/, '') : v; }); }); } }); } };
  const book = { getSheetByName: n => tabs[n], insertSheet: tab };
  const g = vm.createContext({ console: { error(e) { errors.push(e); } }, SpreadsheetApp: { getActiveSpreadsheet: () => book, flush() {}, newRichTextValue: richText, newTextStyle: textStyle },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: { getUuid: () => crypto.randomUUID() },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: text => ({ text, setMimeType() { return this; } }) } });
  vm.runInContext(readFileSync(new URL('../../sheet/Code.gs', import.meta.url), 'utf8'), g);
  g.setup();
  return { tabs, errors, setup: () => g.setup(), code: props.code, online: true, async fetch(url, o) {
    if (!this.online) throw new TypeError('offline');
    await new Promise(r => setTimeout(r, 1));
    return { text: async () => g.doPost({ postData: { contents: o.body } }).text };
  } };
}
let n = 0;
async function device(sheet) {
  const db = await import(`../lib/db.js?${n++}`);
  const sync = createSync({ store: db.syncStore, fetch: (...a) => sheet.fetch(...a) });
  return { db, sync, connect: () => sync.connect(LINK, sheet.code),
    go: async () => { await sync.run(); assert.equal(sync.status().state, 'idle', sync.status().message); },
    add: (id, text) => db.saveVerse({ id, text, ref: '3:16', tags: ['സ്നേഹം'], fav: true, created: 5 }),
    list: async () => (await db.loadVerses()).sort((a, b) => a.id < b.id ? -1 : 1) };
}
const same = async (a, b) => assert.deepEqual(await a.list(), await b.list());
const texts = async d => (await d.list()).map(v => v.text);

test('a wrong link or code is refused, and nothing is sent', async () => {
  const sheet = makeSheet(), a = await device(sheet);
  await a.add('1', 'x');
  await assert.rejects(a.sync.connect('https://example.com/exec', 'x'), /not the web app link/);
  await assert.rejects(a.sync.connect(LINK, ''), /private code/);
  await assert.rejects(a.sync.connect(LINK, 'wrong'), /did not accept/);
  assert.equal(sheet.tabs.Verses.cells.length, 1);
});

test('devices merge, the later edit wins, deletes and restores sync', async () => {
  const sheet = makeSheet(), a = await device(sheet), b = await device(sheet);
  await a.add('1', 'ദൈവം സ്നേഹം ആകുന്നു'); await a.add('f', '=1+1'); await b.add('2', 'from b');
  await a.connect(); await b.sync.connect(await a.sync.connectionText(), ''); await a.go();
  await same(a, b); assert.equal((await a.list()).length, 3);
  assert.deepEqual(sheet.tabs.Verses.cells[1].slice(0, 4), ['3:16', 'ദൈവം സ്നേഹം ആകുന്നു', 'സ്നേഹം', '★']);

  await a.add('1', 'older'); await new Promise(r => setTimeout(r, 5)); await b.add('1', 'newer');
  await b.go(); await a.go(); await b.go();
  await same(a, b); assert.ok((await texts(a)).includes('newer'));

  await a.db.deleteVerse('2'); await a.go(); await b.go();
  await same(a, b); assert.ok(!(await texts(b)).includes('from b'));
  await b.db.restoreVerses([{ id: '2', text: 'from b', ref: '', tags: [], fav: false, created: 1, updated: 1 }]);
  await b.go(); await a.go(); await same(a, b); assert.ok((await texts(a)).includes('from b'));
});

test('an old copy of a verse cannot replace a newer one', async () => {
  const sheet = makeSheet(), a = await device(sheet), c = await device(sheet);
  await a.add('1', 'new'); await a.connect();
  await c.db.restoreVerses([{ id: '1', text: 'very old', ref: '', tags: [], fav: false, created: 1, updated: 2 }]);
  await c.connect(); await c.go(); await a.go();
  await same(a, c); assert.deepEqual(await texts(a), ['new']);
});

test('1200 verses sync, and saving during a sync is safe', async () => {
  const sheet = makeSheet(), a = await device(sheet), b = await device(sheet);
  await a.db.restoreVerses(Array.from({ length: 1200 }, (_, i) => ({ id: 'm' + i, text: 'v' + i, ref: '', tags: [], fav: false, created: i, updated: i + 1 })));
  await Promise.all([a.connect(), a.add('x', 'during'), a.add('y', 'during 2')]); await a.go();
  await b.connect(); await same(a, b); assert.equal((await b.list()).length, 1202);
});

test('offline changes wait, a too-long verse does not block others, disconnect keeps verses', async () => {
  const sheet = makeSheet(), a = await device(sheet), b = await device(sheet);
  await a.connect(); await b.connect();
  sheet.online = false; await a.add('1', 'offline'); await a.sync.run(); assert.equal(a.sync.status().state, 'offline');
  sheet.online = true; await a.go(); await b.go(); assert.deepEqual(await texts(b), ['offline']);
  await a.add('big', 'x'.repeat(60000)); await a.add('2', 'small'); await a.sync.run();
  assert.match(a.sync.status().message, /too long/); await b.go(); assert.deepEqual(await texts(b), ['offline', 'small']);
  await b.sync.disconnect(); await b.add('p', 'private'); await b.sync.run();
  assert.equal(b.sync.status().state, 'off'); assert.equal((await b.list()).length, 3);
  assert.ok(!JSON.stringify(sheet.tabs.Verses.cells).includes('private'));
});

test('tags in the sheet get the same colours as in the app', async () => {
  const { tagColors } = (await import('../lib/tagColors.js')).default;
  const sheet = makeSheet(), a = await device(sheet), tab = sheet.tabs.Verses;
  const add = (id, created, tags) => a.db.saveVerse({ id, text: id, ref: '', tags, fav: false, created });
  const check = async () => {
    await a.go(); assert.deepEqual(sheet.errors, []);
    const verses = await a.list(), colors = tagColors(verses);
    for (const v of verses) {
      const row = tab.cells.findIndex(c => c[1] === v.text) + 1;
      assert.deepEqual(tab.tags[row], v.tags.map(t => [t, colors.get(t)[1]]), v.id);
      assert.equal(tab.cells[row - 1][2], v.tags.join(', '));
    }
  };
  await add('one', 1, ['joy', 'സ്നേഹം']); await add('two', 2, []); await add('three', 3, ['hope', 'joy']);
  await a.connect(); await check();
  const before = tab.paints; await add('four', 4, ['new']); await check();
  assert.equal(tab.paints, before + 1); // only the new row
  for (let i = 0; i < 9; i++) await add('old' + i, -i, ['old' + i]); // older verses choose first, so others move
  await check();
  await a.db.deleteVerse('one'); await check();
  tab.tags = {}; const code = sheet.code; sheet.setup(); await check();
  assert.equal(sheet.tabs.Connect.cells[1][0], code);
});
