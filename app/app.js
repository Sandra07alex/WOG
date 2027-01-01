'use strict';
const $ = id => document.getElementById(id);
const REMIND_AFTER = 10;

let verses = [];
let filter = { type: 'all' };
let editing = null;
let colors = tagColors([]);

/* ---------- Storage ---------- */
// People already have verses saved here. Only ever ADD stores; never remove any.
const dbReady = new Promise((resolve, reject) => {
  const req = indexedDB.open('vachanam', 2);
  req.onupgradeneeded = () => {
    for (const name of ['verses', 'pending', 'deleted']) {
      if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, { keyPath: 'id' });
    }
  };
  req.onblocked = () => {
    $('empty').hidden = false;
    $('empty').textContent = 'The app was updated. Close its other tabs and windows to continue.';
  };
  req.onsuccess = () => {
    req.result.onversionchange = () => { req.result.close(); location.reload(); };
    resolve(req.result);
  };
  req.onerror = () => reject(req.error);
});

const ask = req => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
// Runs `job` as one all-or-nothing step. Resolves only once everything is safely written.
async function write(job) {
  const db = await dbReady;
  const tx = db.transaction(['verses', 'pending', 'deleted'], 'readwrite');
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Not saved'));
  });
  done.catch(() => {});
  let value;
  try {
    value = await job({ verses: tx.objectStore('verses'), pending: tx.objectStore('pending'), deleted: tx.objectStore('deleted') });
  } catch (e) { try { tx.abort(); } catch {} throw e; }
  await done;
  return value;
}

const put = (s, v) => { s.verses.put(v); s.deleted.delete(v.id); };
const markDeleted = (s, id, updated) => { s.verses.delete(id); s.deleted.put({ id, updated }); };
// The newest thing this device knows about a verse: { id, updated, verse or null if deleted }
async function current(s, id) {
  const verse = await ask(s.verses.get(id));
  if (verse) return { id, updated: verse.updated, verse };
  const gone = await ask(s.deleted.get(id));
  return gone ? { id, updated: gone.updated, verse: null } : null;
}

// Saves an edit made on this device. It always counts as newer than what was here.
const saveVerse = v => write(async s => {
  const old = await current(s, v.id);
  put(s, { ...v, updated: Math.max(Date.now(), (old?.updated || 0) + 1) });
  s.pending.put({ id: v.id });
});
const deleteVerse = id => write(async s => {
  const old = await current(s, id);
  markDeleted(s, id, Math.max(Date.now(), (old?.updated || 0) + 1));
  s.pending.put({ id });
});
const restoreVerses = list => write(async s => {
  for (const v of list) {
    const old = await current(s, v.id);
    // Bringing back a deleted verse is a new decision, so it must beat the deletion.
    put(s, old && !old.verse ? { ...v, updated: Math.max(Date.now(), old.updated + 1) } : v);
    s.pending.put({ id: v.id });
  }
});

// Used by sync.js
const syncStore = {
  getState: async () => JSON.parse(localStorage.getItem('sync') || '{}'),
  setState: async patch => localStorage.setItem('sync', JSON.stringify({ ...JSON.parse(localStorage.getItem('sync') || '{}'), ...patch })),
  pending: limit => write(async s => {
    const items = [];
    for (const { id } of await ask(s.pending.getAll(null, limit))) {
      const item = await current(s, id);
      if (item) items.push(item); else s.pending.delete(id);
    }
    return items;
  }),
  clearPending: items => write(async s => {
    for (const { id, updated } of items) if ((await current(s, id))?.updated === updated) s.pending.delete(id);
  }),
  applyRemote: items => write(async s => {
    let changed = false;
    for (const r of items) {
      const mine = await current(s, r.id);
      if (mine && mine.updated > r.updated) { s.pending.put({ id: r.id }); continue; }
      if (!mine || r.updated > mine.updated || !r.verse !== !mine.verse) {
        if (r.verse) put(s, r.verse); else markDeleted(s, r.id, r.updated);
        if (r.verse || mine?.verse) changed = true;
      }
      s.pending.delete(r.id);
    }
    return changed;
  }),
  markAllPending: () => write(async s => {
    for (const store of [s.verses, s.deleted]) for (const id of await ask(store.getAllKeys())) s.pending.put({ id });
  }),
};

async function load() {
  const db = await dbReady;
  verses = await new Promise((resolve, reject) => {
    const req = db.transaction('verses').objectStore('verses').getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  verses.sort((a, b) => b.created - a.created);
  render();
}

const unsaved = () => Number(localStorage.getItem('changes') || 0);
const addChanges = n => localStorage.setItem('changes', unsaved() + n);

/* ---------- Search ---------- */
// The same Malayalam letter can be typed in different ways (old and new chillu
// letters, hidden joiners). Make them all equal so search finds every form.
const CHILLU = { 'ണ': 'ൺ', 'ന': 'ൻ', 'ര': 'ർ', 'ല': 'ൽ', 'ള': 'ൾ' };
const normal = s => s.normalize('NFC').toLowerCase()
  .replace(/([ണനരലള])\u0D4D\u200D/g, (_, c) => CHILLU[c])
  .replace(/[\u200B-\u200D\uFEFF]/g, '')
  .replace(/ൻ\u0D4D?റ/g, 'ന്റ')
  .replace(/\s+/g, ' ').trim();

function visible() {
  const words = normal($('search').value).split(' ').filter(Boolean);
  return verses.filter(v => {
    if (filter.type === 'fav' && !v.fav) return false;
    if (filter.type === 'tag' && !v.tags.includes(filter.tag)) return false;
    const all = normal([v.text, v.ref, ...v.tags].join(' '));
    return words.every(w => all.includes(w));
  });
}

/* ---------- Screen ---------- */
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function button(text, onclick, cls) {
  const b = el('button', cls, text);
  b.type = 'button';
  b.onclick = onclick;
  return b;
}
const allTags = () => [...new Set(verses.flatMap(v => v.tags))].sort((a, b) => a.localeCompare(b, 'ml'));

// A tag in its own colour. style.css picks the light or the dark pair.
function tagButton(tag, on, onclick, count) {
  const b = button(tag, onclick, 'tag ml');
  (colors.get(tag) || TAG_PALETTE[TAG_PALETTE.length - 1]).forEach((color, i) => b.style.setProperty('--tag' + i, color));
  b.setAttribute('aria-pressed', on);
  if (count) b.append(el('span', 'n', count));
  return b;
}
const isTag = t => filter.type === 'tag' && filter.tag === t;
// Choosing the same tag again shows everything.
function chooseTag(t) {
  filter = isTag(t) ? { type: 'all' } : { type: 'tag', tag: t };
  render();
  $('filters').querySelector('[aria-pressed=true]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function render() {
  const tags = allTags();
  colors = tagColors(verses);
  if (filter.type === 'tag' && !tags.includes(filter.tag)) filter = { type: 'all' };

  const chip = (label, f) => {
    const b = button(label, () => { filter = f; render(); });
    b.setAttribute('aria-pressed', filter.type === f.type && filter.tag === f.tag);
    return b;
  };
  const scrolled = $('filters').scrollLeft;
  $('filters').replaceChildren(chip('All', { type: 'all' }), chip('★ Favourites', { type: 'fav' }),
    ...tags.map(t => tagButton(t, isTag(t), () => chooseTag(t), verses.filter(v => v.tags.includes(t)).length)));
  $('filters').hidden = !verses.length;
  $('filters').scrollLeft = scrolled;

  const shown = visible();
  $('list').replaceChildren(...shown.map(card));
  $('count').textContent = !verses.length ? '' :
    shown.length === verses.length ? `${verses.length} ${verses.length === 1 ? 'verse' : 'verses'}` :
    `${shown.length} of ${verses.length} verses`;
  $('empty').hidden = shown.length > 0;
  $('empty').textContent = !verses.length
    ? 'No verses yet. Copy a verse, then tap “Add verse” and paste it. If you have a backup file, tap “Backup” to restore it.'
    : filter.type === 'fav' && !$('search').value ? 'No favourites yet. Tap ☆ on a verse to keep it here.'
    : 'No verses match. Try a shorter word, or choose “All”.';

  $('reminder').hidden = unsaved() < REMIND_AFTER || ['idle', 'syncing'].includes(sync.status().state);
  $('reminderText').textContent = `${unsaved()} changes are not backed up yet.`;
}

function card(v) {
  const a = el('article');
  const top = el('div', 'top');
  const star = button(v.fav ? '★' : '☆', () => toggleFav(v), 'star');
  star.setAttribute('aria-pressed', v.fav);
  star.setAttribute('aria-label', 'Favourite');
  star.title = v.fav ? 'Remove from favourites' : 'Add to favourites';
  top.append(el('p', 'ref ml', v.ref), star);
  a.append(top, el('p', 'verse ml', v.text));
  if (v.tags.length) {
    const tags = el('div', 'tags');
    tags.append(...v.tags.map(t => tagButton(t, isTag(t), () => { chooseTag(t); scrollTo({ top: 0 }); })));
    a.append(tags);
  }
  const actions = el('div', 'actions');
  actions.append(button('Copy', () => copy(v)), button('WhatsApp', () => whatsapp(v)),
    button('Edit', () => openEditor(v)), button('Delete', () => remove(v), 'delete'));
  a.append(actions);
  return a;
}

let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  // Reopening it as a popover puts it in front of any open window.
  $('toast').hidePopover?.();
  $('toast').showPopover?.();
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

/* ---------- Verse actions ---------- */
async function commit(job, changes, message) {
  try {
    await job();
  } catch (e) {
    console.error(e);
    toast('Could not save. Your phone storage may be full.');
    return false;
  }
  addChanges(changes);
  sync.soon();
  await load();
  if (message) toast(message);
  return true;
}
const toggleFav = v => commit(() => saveVerse({ ...v, fav: !v.fav }), 1);
function remove(v) {
  if (confirm(`Delete this verse?\n\n${v.ref || v.text.slice(0, 80)}`)) commit(() => deleteVerse(v.id), 1, 'Verse deleted');
}
const asMessage = v => v.ref ? `${v.text}\n\n– ${v.ref}` : v.text;
async function copy(v) {
  try { await navigator.clipboard.writeText(asMessage(v)); toast('Verse copied'); }
  catch { toast('Could not copy. Press and hold the verse to copy it.'); }
}
const whatsapp = v => window.open('https://wa.me/?text=' + encodeURIComponent(asMessage(v)), '_blank', 'noopener');

/* ---------- Add and edit ---------- */
const splitTags = s => [...new Set(s.split(/[,،\n]/).map(t => t.trim().replace(/^#/, '')).filter(Boolean))];

function openEditor(v) {
  editing = v || null;
  // A new verse that was typed but not saved is kept as a draft.
  const draft = v ? { ...v, tags: v.tags.join(', ') } : JSON.parse(localStorage.getItem('draft') || '{}');
  $('editorTitle').textContent = v ? 'Edit verse' : 'Add verse';
  for (const k of ['text', 'ref', 'tags']) $(k).value = draft[k] || '';
  $('formError').textContent = '';
  renderSuggestions();
  $('editor').showModal();
  $('text').focus();
}
function renderSuggestions() {
  const current = splitTags($('tags').value);
  $('suggest').replaceChildren(...[...new Set([...allTags(), ...STARTER_TAGS])].slice(0, 15).map(t => {
    const on = current.includes(t);
    return tagButton(t, on, () => {
      $('tags').value = (on ? current.filter(x => x !== t) : [...current, t]).join(', ');
      saveDraft();
      renderSuggestions();
    });
  }));
}
function saveDraft() {
  if (!editing) localStorage.setItem('draft', JSON.stringify({ text: $('text').value, ref: $('ref').value, tags: $('tags').value }));
}
// Moves a reference at the end of the verse into its own box, unless that box is already filled.
function moveReference() {
  const found = !$('ref').value.trim() && splitReference($('text').value);
  if (found) { $('text').value = found.text; $('ref').value = found.ref; }
}
$('text').addEventListener('input', e => { if (e.inputType === 'insertFromPaste') moveReference(); });
$('form').oninput = saveDraft;
$('tags').addEventListener('input', renderSuggestions);
$('form').onsubmit = async e => {
  e.preventDefault();
  moveReference(); // for a verse that was typed, not pasted
  const text = $('text').value.trim();
  if (!text) { $('formError').textContent = 'Paste or type the verse first.'; $('text').focus(); return; }
  const v = { id: crypto.randomUUID(), created: Date.now(), fav: false, ...editing,
    text, ref: $('ref').value.trim(), tags: splitTags($('tags').value) };
  if (await commit(() => saveVerse(v), 1, 'Verse saved')) {
    if (!editing) localStorage.removeItem('draft');
    $('editor').close();
    navigator.storage?.persist?.(); // ask the browser not to clear our data
  } else {
    $('formError').textContent = 'Could not save. Your phone storage may be full.';
  }
};
$('cancel').onclick = () => $('editor').close();
$('add').onclick = () => openEditor();
$('search').oninput = render;

/* ---------- Backup and restore ---------- */
function backupFile() {
  const d = new Date();
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  const data = JSON.stringify({ app: 'vachanam', version: 1, exported: d.toISOString(), verses }, null, 1);
  // .txt because phones allow sharing text files to WhatsApp but not .json files.
  return new File([data], `vachanam-backup-${day}.txt`, { type: 'text/plain' });
}
function backedUp() {
  localStorage.setItem('changes', 0);
  localStorage.setItem('lastBackup', Date.now());
  showBackupInfo();
  render();
}
function showBackupInfo() {
  const last = Number(localStorage.getItem('lastBackup'));
  $('lastBackup').textContent = last ? `Last backup: ${new Date(last).toLocaleString()}` : 'You have not made a backup on this device yet.';
  $('download').disabled = $('send').disabled = !verses.length;
  $('send').hidden = !navigator.canShare?.({ files: [backupFile()] });
}
function openBackup() { showBackupInfo(); $('backup').showModal(); }
$('openBackup').onclick = $('reminderBtn').onclick = openBackup;
$('closeBackup').onclick = () => $('backup').close();

$('download').onclick = () => {
  const file = backupFile();
  const a = el('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  backedUp();
  toast('Backup file saved to Downloads');
};
$('send').onclick = async () => {
  try { await navigator.share({ files: [backupFile()] }); }
  catch (e) { if (e.name !== 'AbortError') toast('Could not send. Use “Save backup file” instead.'); return; }
  backedUp();
};

$('restore').onclick = () => $('file').click();
$('file').onchange = async () => {
  const file = $('file').files[0];
  $('file').value = '';
  if (!file) return;
  let incoming;
  try {
    const data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    if (data.app !== 'vachanam' || !Array.isArray(data.verses)) throw new Error('wrong file');
    incoming = data.verses.map(v => {
      if (typeof v.id !== 'string' || !v.id || typeof v.text !== 'string') throw new Error('bad verse');
      return { id: v.id, text: v.text, ref: String(v.ref || ''), fav: !!v.fav,
        tags: Array.isArray(v.tags) ? v.tags.map(String) : [],
        created: Number(v.created) || Date.now(), updated: Number(v.updated) || 0 };
    });
  } catch {
    toast('That is not a backup file from this app. Nothing was changed.');
    return;
  }
  // Same verse on both sides: keep whichever was edited last.
  const mine = new Map(verses.map(v => [v.id, v]));
  const changed = incoming.filter(v => !mine.has(v.id) || v.updated > mine.get(v.id).updated);
  const added = changed.filter(v => !mine.has(v.id)).length;
  if (!changed.length) { toast('All verses in that file are already here.'); return; }
  if (await commit(() => restoreVerses(changed), 0, `Restored: ${added} added, ${changed.length - added} updated`)) $('backup').close();
};

/* ---------- Sync ---------- */
const sync = VachanamSync.createSync({ store: syncStore, onStatus: showSync, onChange: () => load() });
function showSync(st) {
  const connected = !['off', 'reconnect'].includes(st.state);
  $('openSync').textContent = VachanamSync.SYNC_LABEL[st.state];
  $('connected').hidden = !connected;
  $('notConnected').hidden = connected;
  $('syncText').textContent = st.message || VachanamSync.SYNC_TEXT[st.state] || '';
  $('syncIntro').textContent = st.message || 'Connect your own Google Sheet to keep the same verses on your phone and computer. Verses already in this browser will be added to the sheet.';
  $('syncNow').disabled = st.state === 'syncing';
  render();
}
$('openSync').onclick = () => { $('syncError').textContent = ''; $('sync').showModal(); };
$('closeSync').onclick = () => $('sync').close();
$('notConnected').onsubmit = async e => {
  e.preventDefault();
  $('syncError').textContent = '';
  $('connect').disabled = true;
  $('connect').textContent = 'Connecting…';
  try {
    await sync.connect($('link').value, $('code').value);
    $('link').value = $('code').value = '';
  } catch (err) {
    console.error(err);
    $('syncError').textContent = err.code ? err.message : 'Something went wrong. Try again.';
  }
  $('connect').disabled = false;
  $('connect').textContent = 'Connect';
};
$('syncNow').onclick = () => sync.run();
$('copyConnection').onclick = async () => {
  try { await navigator.clipboard.writeText(await sync.connectionText()); toast('Copied. Paste it in the Link box on your other device, and keep it private.'); }
  catch { toast('Could not copy. Use the link and code from your sheet instead.'); }
};
$('disconnect').onclick = () => { if (confirm('Disconnect? Your verses stay in this browser and in the sheet, but they will stop syncing.')) sync.disconnect(); };
addEventListener('online', () => sync.run());
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync.run(); });
setInterval(() => { if (!document.hidden) sync.run(); }, 120000);

/* ---------- Start ---------- */
load().then(() => { showSync(sync.status()); sync.run(); }).catch(e => {
  console.error(e);
  $('empty').hidden = false;
  $('empty').textContent = 'This browser is blocking storage, so verses cannot be saved. Open the app in a normal window, not a private one.';
  $('add').hidden = true;
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
