/**
 * Keeps the verses from the വചനം app in this Google Sheet.
 *
 * The next line limits this script to THIS sheet only. It cannot open your
 * other files, your email or anything else.
 * @OnlyCurrentDoc
 */

const COLUMNS = ['Reference', 'Verse', 'Tags', 'Favourite', 'Deleted', 'Order', 'Data (do not change)'];

/**
 * Run this once. It makes the "Verses" tab, and a "Connect" tab with your private code.
 * Running it again is safe: it keeps your code and verses, and refreshes the colours.
 */
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('code')) props.setProperty('code', (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''));
  const sheet = verseSheet();
  styleSheet(sheet);
  const rows = [...readRows(sheet).values()];
  paintTags(sheet, rows, colorsOf(rows));
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const tab = book.getSheetByName('Connect') || book.insertSheet('Connect');
  tab.getRange(1, 1, 3, 1).setValues([
    ['Your private code (do not share it):'],
    ["'" + props.getProperty('code')],
    ['Type it in the app under Sync, with the web app link. Change verses in the app, not in this sheet.'],
  ]);
  tab.setColumnWidth(1, 620);
  tab.getRange(1, 1, 3, 1).setWrap(true).setFontSize(11);
  tab.getRange(2, 1).setFontFamily('Roboto Mono').setFontWeight('bold').setBackground('#dbe8e5');
}

/* ---------- How the sheet looks ---------- */
// [start of shared part]
const STARTER_TAGS = ['വിശ്വാസം', 'പ്രാർത്ഥന', 'സമാധാനം', 'സ്നേഹം', 'പ്രത്യാശ'];
// Each colour is: light background, light text, dark background, dark text.
const TAG_PALETTE = [
  ['#dceafb', '#1d4f91', '#1b3352', '#a9cdf8'], // blue
  ['#fbe0e8', '#97264f', '#4a2031', '#f8b3c9'], // rose
  ['#dff0d9', '#2f6122', '#223d1c', '#b2dca2'], // green
  ['#e9e2fa', '#57379b', '#35294f', '#cfbdf7'], // violet
  ['#fce5d3', '#8a4009', '#49290f', '#f7bf94'], // orange
  ['#d5eff5', '#0d5a6e', '#123b46', '#96dbeb'], // cyan
  ['#f7ecbf', '#6b5200', '#3f3508', '#ead47c'], // yellow
  ['#f7def3', '#86297a', '#451f40', '#f0b0e5'], // magenta
  ['#eaf0c6', '#4f5b0b', '#333a0c', '#d3dd8a'], // lime
  ['#eee3da', '#6a4630', '#3b2d24', '#dcc0ab'], // brown
  ['#fcdfdb', '#99281f', '#4c211d', '#fab3aa'], // red
  ['#e1e6ee', '#44546c', '#2b3543', '#bcc9dc'], // slate
];
// Returns a Map of tag -> colour. A tag's letters choose its colour; if that one is taken
// it gets the next free one, so the first 12 tags all look different. Older verses choose
// first, so adding a new tag does not change the colours of the others.
function tagColors(verses) {
  const colors = new Map();
  const oldestFirst = [...verses].sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1));
  let free = new Set();
  for (const tag of [...STARTER_TAGS, ...oldestFirst.flatMap(v => v.tags)]) {
    if (colors.has(tag)) continue;
    if (!free.size) free = new Set(TAG_PALETTE.keys());
    let n = 0;
    for (const letter of tag) n = (n * 31 + letter.codePointAt(0)) % 1000003;
    n %= TAG_PALETTE.length;
    while (!free.has(n)) n = (n + 1) % TAG_PALETTE.length;
    free.delete(n);
    colors.set(tag, TAG_PALETTE[n]);
  }
  return colors;
}
// [end of shared part]

function styleSheet(sheet) {
  [190, 560, 220, 80, 80].forEach((width, i) => sheet.setColumnWidth(i + 1, width));
  sheet.getRange(1, 1, 1, COLUMNS.length).setBackground('#0f4c4a').setFontColor('#ffffff').setFontWeight('bold').setFontSize(11).setVerticalAlignment('middle');
  sheet.setRowHeight(1, 36);
  const rows = Math.max(sheet.getMaxRows() - 1, 1);
  sheet.getRange(2, 1, rows, 5).setVerticalAlignment('top').setWrap(true).setFontSize(11);
  sheet.getRange(2, 1, rows, 1).setFontWeight('bold').setFontColor('#0f4c4a');
  sheet.getRange(2, 2, rows, 1).setFontSize(13);
  sheet.getRange(1, 4, rows + 1, 2).setHorizontalAlignment('center');
  sheet.getRange(2, 4, rows, 1).setFontColor('#a86400').setFontSize(14);
  sheet.getRange(2, 5, rows, 1).setFontColor('#536562');
  sheet.hideColumns(6, 2); // the app needs these two, people do not
}

const colorsOf = rows => tagColors(rows.map(k => k.item.verse).filter(Boolean));

/** Writes each tag in its own colour. The cell takes the light colour of the first tag. */
function paintTags(sheet, rows, colors) {
  const sorted = [...rows].sort((a, b) => a.row - b.row);
  for (let i = 0; i < sorted.length;) {
    // Rows next to each other are painted together, which is much faster.
    let end = i + 1;
    while (end < sorted.length && sorted[end].row === sorted[end - 1].row + 1) end++;
    const tags = sorted.slice(i, end).map(k => (k.item.verse ? k.item.verse.tags : []));
    sheet.getRange(sorted[i].row, 3, tags.length, 1)
      .setRichTextValues(tags.map(list => [coloredTags(list, colors)]))
      .setBackgrounds(tags.map(list => [list.length ? colors.get(list[0])[0] : null]));
    i = end;
  }
}

function coloredTags(tags, colors) {
  const cell = SpreadsheetApp.newRichTextValue().setText(tags.join(', '));
  let at = 0;
  for (const tag of tags) {
    if (tag) cell.setTextStyle(at, at + tag.length, SpreadsheetApp.newTextStyle().setForegroundColor(colors.get(tag)[1]).setBold(true).build());
    at += tag.length + 2;
  }
  return cell.build();
}

/* ---------- Syncing ---------- */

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

/** Every verse in the sheet: id -> { item, order, row } */
function readRows(sheet) {
  const count = sheet.getLastRow() - 1;
  const known = new Map();
  (count > 0 ? sheet.getRange(2, 6, count, 2).getValues() : []).forEach((cells, i) => {
    try {
      const item = JSON.parse(cells[1]);
      known.set(item.id, { item, order: Number(cells[0]) || 0, row: i + 2 });
    } catch (err) { /* a row someone changed by hand: leave it alone */ }
  });
  return known;
}

function sync(request, props) {
  const sheet = verseSheet();
  const count = sheet.getLastRow() - 1;
  const known = readRows(sheet);
  const colorsBefore = colorsOf([...known.values()]);
  let order = Number(props.getProperty('order')) || 0;
  for (const k of known.values()) order = Math.max(order, k.order);

  // Save what this device changed. The later edit of a verse always wins.
  const added = [], newer = [], tooLong = [], changed = new Set();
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
    changed.add(item.id);
    known.set(item.id, { item, order, row: have ? have.row : 1 + Math.max(count, 0) + added.length });
  }
  if (added.length) sheet.getRange(2 + Math.max(count, 0), 1, added.length, COLUMNS.length).setValues(added);
  SpreadsheetApp.flush();
  props.setProperty('order', String(order));

  // The verses are saved by now, so a problem with colours must not stop the sync.
  if (changed.size) {
    try {
      const colors = colorsOf([...known.values()]);
      const moved = [...colors].some(([tag, color]) => colorsBefore.has(tag) && colorsBefore.get(tag) !== color);
      paintTags(sheet, [...known.values()].filter(k => moved || changed.has(k.item.id)), colors);
      SpreadsheetApp.flush();
    } catch (err) { console.error(err); }
  }

  // Send back what this device has not seen yet.
  const since = request.since > order ? 0 : request.since || 0;
  const unseen = [...known.values()].filter(k => k.order > since).sort((a, b) => a.order - b.order);
  const page = unseen.slice(0, 500);
  const more = unseen.length > page.length;
  return { items: newer.concat(page.map(k => k.item)), cursor: more ? page[page.length - 1].order : order, more, tooLong };
}
