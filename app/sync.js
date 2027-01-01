// Keeps verses the same on every device connected to the same Google Sheet.
// Shared by the phone app and the website: mobile/lib/sync.js and app/sync.js
// must stay identical (a test checks this). The other half is sheet/Code.gs.
//
// Every device keeps its own full copy and works offline. Each change also goes
// on a "pending" list. A sync sends the pending changes and gets back whatever
// is new. If a verse was changed in two places, the later edit wins. Deleted
// verses leave a small marker in the sheet, so other devices delete them too.

const SEND_SIZE = 100;
const MESSAGES = {
  BAD_LINK: 'That is not the web app link. It starts with https://script.google.com/ and ends with /exec.',
  NO_CODE: 'Paste the private code from the “Connect” tab of your sheet.',
  BAD_CODE: 'The sheet did not accept the code. Copy it again from the “Connect” tab.',
  BUSY: 'The sheet is busy. It will try again soon.',
  SHEET_ERROR: 'The sheet had a problem. Your verses are still on this device.',
  BAD_ANSWER: 'The link did not answer correctly. In Apps Script, check that “Who has access” is set to “Anyone”.',
  OFFLINE: 'Could not reach the sheet. Check your internet, the link, and that “Who has access” is set to “Anyone”.',
};
class SyncError extends Error {
  constructor(code) { super(MESSAGES[code] || MESSAGES.SHEET_ERROR); this.code = code; }
}

// Accepts the link and code separately, or both together as "link#code".
function readConnection(link, code) {
  const [url, joined] = link.trim().split('#');
  if (!/^https:\/\/script\.google\.com\/\S+\/exec$/.test(url)) throw new SyncError('BAD_LINK');
  code = (joined || code).trim();
  if (!code) throw new SyncError('NO_CODE');
  return { url, code };
}

/*
 * `store` is the device's own storage:
 *   getState() / setState(patch)   connection and how far we have read
 *   pending(limit)                 [{ id, updated, verse or null if deleted }]
 *   clearPending(items)            only if not changed again since
 *   applyRemote(items)             newest wins; returns true if anything changed
 *   markAllPending()
 */
function createSync({ store, onStatus = () => {}, onChange = () => {}, fetch = (...a) => globalThis.fetch(...a) }) {
  let status = { state: 'off', message: '' };
  let connection = 0; // changes on connect and disconnect, so old work is dropped
  let running = null;
  let again = false;
  let timer = null;
  const report = (state, message = '') => { status = { state, message }; onStatus(status); };

  async function ask({ url, code }, body) {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 45000);
    let text;
    try {
      // text/plain, because Google scripts refuse the extra check browsers do for JSON.
      const res = await fetch(url, { method: 'POST', signal: abort.signal, headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ code, ...body }) });
      text = await res.text();
    } catch (e) { throw new SyncError('OFFLINE'); } finally { clearTimeout(timeout); }
    let data;
    try { data = JSON.parse(text); } catch (e) { throw new SyncError('BAD_ANSWER'); }
    if (data.error) throw new SyncError(data.error);
    if (!Array.isArray(data.items)) throw new SyncError('BAD_ANSWER');
    return data;
  }

  async function connect(link, code) {
    const target = readConnection(link, code || '');
    await ask(target, { since: Number.MAX_SAFE_INTEGER - 1, changes: [] }); // throws if the link or code is wrong
    connection++;
    await store.markAllPending();
    await store.setState({ connection: target, cursor: 0 });
    await run();
  }
  async function disconnect() {
    connection++;
    clearTimeout(timer);
    await store.setState({ connection: null, cursor: 0 });
    report('off');
  }
  // For pasting into another device.
  async function connectionText() {
    const c = (await store.getState()).connection;
    return c ? `${c.url}#${c.code}` : '';
  }

  async function once() {
    const mine = connection;
    const check = () => { if (mine !== connection) throw new SyncError('CANCELLED'); };
    const state = await store.getState();
    if (!state.connection) return;
    let cursor = state.cursor || 0;
    report('syncing');
    for (;;) {
      const changes = await store.pending(SEND_SIZE);
      const answer = await ask(state.connection, { since: cursor, changes });
      check();
      if (answer.items.length && await store.applyRemote(answer.items)) onChange();
      const tooLong = new Set(answer.tooLong);
      await store.clearPending(changes.filter(c => !tooLong.has(c.id)));
      check();
      cursor = answer.cursor;
      await store.setState({ cursor });
      if (tooLong.size) {
        const v = changes.find(c => tooLong.has(c.id)).verse;
        return report('error', `This verse is too long for the sheet: “${(v.ref || v.text).slice(0, 40)}”. Split it into smaller parts.`);
      }
      if (!answer.more && changes.length < SEND_SIZE) break;
    }
    if (connection === mine) report('idle');
  }

  // One sync at a time. A request during a sync starts another one after it.
  function run() {
    if (running) { again = true; return running; }
    running = (async () => {
      do {
        again = false;
        try { await once(); } catch (e) {
          if (e.code === 'CANCELLED') continue;
          if (e.code === 'OFFLINE') report('offline');
          else if (e.code === 'BAD_CODE') report('reconnect', MESSAGES.BAD_CODE);
          else report('error', e.code ? e.message : MESSAGES.SHEET_ERROR);
        }
      } while (again);
    })().finally(() => { running = null; });
    return running;
  }
  function soon() { clearTimeout(timer); timer = setTimeout(run, 1500); }

  return { run, soon, connect, disconnect, connectionText, status: () => status };
}

const SYNC_LABEL = { off: 'Sync', idle: 'Synced', syncing: 'Syncing…', offline: 'Offline', reconnect: 'Sync ⚠', error: 'Sync ⚠' };
const SYNC_TEXT = {
  idle: 'All verses are synced with your Google Sheet.',
  syncing: 'Syncing…',
  offline: 'Could not reach the sheet. Changes will sync when you are back online.',
};

const api = { createSync, SYNC_LABEL, SYNC_TEXT };
if (typeof module !== 'undefined') module.exports = api;
else self.VachanamSync = api;
