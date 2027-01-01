'use strict';
const $ = id => document.getElementById(id);
const REMIND_AFTER = 10;
const STARTER_TAGS = ['വിശ്വാസം', 'പ്രാർത്ഥന', 'സമാധാനം', 'സ്നേഹം', 'പ്രത്യാശ'];

let verses = [];
let filter = { type: 'all' };
let editing = null;

/* ---------- Storage ---------- */
const dbReady = new Promise((resolve, reject) => {
  const req = indexedDB.open('vachanam', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('verses', { keyPath: 'id' });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

// Resolves only once the whole transaction is safely written.
async function write(action) {
  const db = await dbReady;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('verses', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
    action(tx.objectStore('verses'));
  });
}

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

function render() {
  const tags = allTags();
  if (filter.type === 'tag' && !tags.includes(filter.tag)) filter = { type: 'all' };

  const chip = (label, f) => {
    const b = button(label, () => { filter = f; render(); });
    b.setAttribute('aria-pressed', filter.type === f.type && filter.tag === f.tag);
    return b;
  };
  $('filters').replaceChildren(chip('All', { type: 'all' }), chip('★ Favourites', { type: 'fav' }),
    ...tags.map(t => chip(t, { type: 'tag', tag: t })));
  $('filters').hidden = !verses.length;

  const shown = visible();
  $('list').replaceChildren(...shown.map(card));
  $('count').textContent = !verses.length ? '' :
    shown.length === verses.length ? `${verses.length} ${verses.length === 1 ? 'verse' : 'verses'}` :
    `${shown.length} of ${verses.length} verses`;
  $('empty').hidden = shown.length > 0;
  $('empty').textContent = !verses.length
    ? 'No verses yet. Copy a verse, then tap “Add verse” and paste it. If you have a backup file, tap “Backup” to restore it.'
    : filter.type === 'fav' && !$('search').value ? 'No favourites yet. Tap “☆ Favourite” on a verse to keep it here.'
    : 'No verses match. Try a shorter word, or choose “All”.';

  $('reminder').hidden = unsaved() < REMIND_AFTER;
  $('reminderText').textContent = `${unsaved()} changes are not backed up yet.`;
}

function card(v) {
  const a = el('article');
  a.append(el('p', 'verse ml', v.text));
  if (v.ref) a.append(el('p', 'ref ml', v.ref));
  if (v.tags.length) a.append(el('p', 'tags ml', v.tags.join(', ')));
  const actions = el('div', 'actions');
  const star = button(v.fav ? '★ Favourite' : '☆ Favourite', () => toggleFav(v), 'star');
  star.setAttribute('aria-pressed', v.fav);
  actions.append(star, button('Copy', () => copy(v)), button('WhatsApp', () => whatsapp(v)),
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
async function commit(action, changes, message) {
  try {
    await write(action);
  } catch (e) {
    console.error(e);
    toast('Could not save. Your phone storage may be full.');
    return false;
  }
  addChanges(changes);
  await load();
  if (message) toast(message);
  return true;
}
const toggleFav = v => commit(s => s.put({ ...v, fav: !v.fav, updated: Date.now() }), 1);
function remove(v) {
  if (confirm(`Delete this verse?\n\n${v.ref || v.text.slice(0, 80)}`)) commit(s => s.delete(v.id), 1, 'Verse deleted');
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
    const b = button(t, () => {
      $('tags').value = (on ? current.filter(x => x !== t) : [...current, t]).join(', ');
      saveDraft();
      renderSuggestions();
    }, 'ml');
    b.setAttribute('aria-pressed', on);
    return b;
  }));
}
function saveDraft() {
  if (!editing) localStorage.setItem('draft', JSON.stringify({ text: $('text').value, ref: $('ref').value, tags: $('tags').value }));
}
$('form').oninput = saveDraft;
$('tags').addEventListener('input', renderSuggestions);
$('form').onsubmit = async e => {
  e.preventDefault();
  const text = $('text').value.trim();
  if (!text) { $('formError').textContent = 'Paste or type the verse first.'; $('text').focus(); return; }
  const now = Date.now();
  const v = { id: crypto.randomUUID(), created: now, fav: false, ...editing,
    text, ref: $('ref').value.trim(), tags: splitTags($('tags').value), updated: now };
  if (await commit(s => s.put(v), 1, 'Verse saved')) {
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
  if (await commit(s => changed.forEach(v => s.put(v)), 0, `Restored: ${added} added, ${changed.length - added} updated`)) $('backup').close();
};

/* ---------- Start ---------- */
load().catch(e => {
  console.error(e);
  $('empty').hidden = false;
  $('empty').textContent = 'This browser is blocking storage, so verses cannot be saved. Open the app in a normal window, not a private one.';
  $('add').hidden = true;
});
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
