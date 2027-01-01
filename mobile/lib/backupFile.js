// Same file format as the web app, so backups open in either one.
export const makeBackup = (verses, now = new Date()) =>
  JSON.stringify({ app: 'vachanam', version: 1, exported: now.toISOString(), verses }, null, 1);

export function backupName(now = new Date()) {
  const two = n => String(n).padStart(2, '0');
  return `vachanam-backup-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.txt`;
}

// Throws if the file is not one of our backups.
export function readBackup(text) {
  const data = JSON.parse(text.replace(/^\uFEFF/, ''));
  if (data?.app !== 'vachanam' || !Array.isArray(data.verses)) throw new Error('Not a backup file');
  return data.verses.map(v => {
    if (typeof v?.id !== 'string' || !v.id || typeof v.text !== 'string') throw new Error('Damaged backup file');
    return {
      id: v.id, text: v.text, ref: String(v.ref || ''), fav: !!v.fav,
      tags: Array.isArray(v.tags) ? v.tags.map(String) : [],
      created: Number(v.created) || Date.now(), updated: Number(v.updated) || 0,
    };
  });
}

// Never deletes. If a verse is on both sides, the one edited last wins.
export function planRestore(mine, incoming) {
  const have = new Map(mine.map(v => [v.id, v]));
  const save = incoming.filter(v => !have.has(v.id) || v.updated > have.get(v.id).updated);
  const added = save.filter(v => !have.has(v.id)).length;
  return { save, added, updated: save.length - added };
}
