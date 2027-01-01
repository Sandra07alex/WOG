/**
 * Keeps the verses from the വചനം app in this Google Sheet.
 *
 * The next line limits this script to THIS sheet only. It cannot open your
 * other files, your email or anything else.
 * @OnlyCurrentDoc
 */

const COLUMNS = ['Reference', 'Verse', 'Tags', 'Favourite', 'Deleted', 'Order', 'Data (do not change)'];

/** Run this once. It makes the "Verses" tab, and a "Connect" tab with your private code. */
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('code')) props.setProperty('code', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  verseSheet();
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const tab = book.getSheetByName('Connect') || book.insertSheet('Connect');
  tab.getRange(1, 1, 3, 1).setValues([
    ['Your private code (do not share it):'],
    ["'" + props.getProperty('code')],
    ['Type it in the app under Sync, with the web app link. Change verses in the app, not in this sheet.'],
  ]);
}

function verseSheet() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName('Verses');
  if (!sheet) {
    sheet = book.insertSheet('Verses');
    sheet.getRange(1, 1, 1, COLUMNS.length).setValues([COLUMNS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/** The app calls this. Without the right code it does nothing. */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    const request = JSON.parse(e.postData.contents);
    const props = PropertiesService.getScriptProperties();
    const code = props.getProperty('code');
    if (!code || request.code !== code) return reply({ error: 'BAD_CODE' });
    if (!lock.tryLock(20000)) return reply({ error: 'BUSY' }); // one device at a time
    return reply(sync(request, props));
  } catch (err) {
    console.error(err);
    return reply({ error: 'SHEET_ERROR' });
  } finally {
    lock.releaseLock();
  }
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

// The ' makes the sheet treat it as plain text, so "3:16" does not become a time.
const plain = s => "'" + s;

function toRow(item, order) {
  const v = item.verse || { ref: '', text: '', tags: [], fav: false };
  return [plain(v.ref), plain(v.text), plain(v.tags.join(', ')), v.fav ? '★' : '', item.verse ? '' : 'deleted', order, JSON.stringify(item)];
}

function sync(request, props) {
  const sheet = verseSheet();
  const count = sheet.getLastRow() - 1;
  const known = new Map();
  let order = Number(props.getProperty('order')) || 0;
  (count > 0 ? sheet.getRange(2, 6, count, 2).getValues() : []).forEach((cells, i) => {
    try {
      const item = JSON.parse(cells[1]);
      known.set(item.id, { item, order: Number(cells[0]) || 0, row: i + 2 });
      order = Math.max(order, Number(cells[0]) || 0);
    } catch (err) { /* a row someone changed by hand: leave it alone */ }
  });

  // Save what this device changed. The later edit of a verse always wins.
  const added = [], newer = [], tooLong = [];
  for (const item of request.changes || []) {
    const have = known.get(item.id);
    if (have && have.item.updated >= item.updated) {
      if (have.item.updated > item.updated) newer.push(have.item);
      continue;
    }
    if (JSON.stringify(item).length > 45000) { tooLong.push(item.id); continue; } // a cell holds 50,000 letters
    order++;
    if (have) sheet.getRange(have.row, 1, 1, COLUMNS.length).setValues([toRow(item, order)]);
    else added.push(toRow(item, order));
    known.set(item.id, { item, order, row: have ? have.row : 1 + Math.max(count, 0) + added.length });
  }
  if (added.length) sheet.getRange(2 + Math.max(count, 0), 1, added.length, COLUMNS.length).setValues(added);
  SpreadsheetApp.flush();
  props.setProperty('order', String(order));

  // Send back what this device has not seen yet.
  const since = request.since > order ? 0 : request.since || 0;
  const unseen = [...known.values()].filter(k => k.order > since).sort((a, b) => a.order - b.order);
  const page = unseen.slice(0, 500);
  const more = unseen.length > page.length;
  return { items: newer.concat(page.map(k => k.item)), cursor: more ? page[page.length - 1].order : order, more, tooLong };
}
