import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findVerses, splitTags } from '../lib/search.js';
import { makeBackup, planRestore, readBackup } from '../lib/backupFile.js';

const { STARTER_TAGS, TAG_PALETTE, tagColors } = (await import('../lib/tagColors.js')).default;
const v = (id, text, extra = {}) => ({ id, text, ref: '', tags: [], fav: false, created: 1, updated: 1, ...extra });
const list = [v('a', 'യഹോവ എന്റെ ഇടയനാകുന്നു', { ref: 'സങ്കീർത്തനങ്ങൾ 23:1', fav: true }), v('b', 'ദൈവം ലോകത്തെ സ്നേഹിച്ചു', { ref: 'യോഹന്നാൻ 3:16', tags: ['സ്നേഹം'] })];
const ids = (...a) => findVerses(list, ...a).map(x => x.id).join();

test('search finds words, references, and both letter forms', () => {
  assert.equal(ids(''), 'a,b');
  assert.equal(ids('ഇടയ'), 'a');
  assert.equal(ids('3:16'), 'b');
  assert.equal(ids('യോഹന്നാന്\u200D'), 'b');
  assert.equal(ids('എൻറെ'), 'a');
  assert.equal(ids('zzz'), '');
  assert.equal(ids('', { type: 'fav' }), 'a');
  assert.equal(ids('', { type: 'tag', tag: 'സ്നേഹം' }), 'b');
});
test('tags are trimmed and not repeated', () => assert.deepEqual(splitTags(' a, #b ,a,, '), ['a', 'b']));
test('backup restores exactly', () => assert.deepEqual(readBackup(makeBackup(list)), list));
test('wrong or damaged files are refused', () => {
  for (const bad of ['hello', '{}', 'null', '{"app":"vachanam","verses":[{"id":"x"}]}']) assert.throws(() => readBackup(bad));
});
test('restore never duplicates, and the newest edit wins', () => {
  assert.equal(planRestore(list, list).save.length, 0);
  const p = planRestore(list, [v('a', 'newer', { updated: 5 }), v('b', 'older', { updated: 0 }), v('c', 'new')]);
  assert.deepEqual([p.added, p.updated, p.save.map(x => x.id).join()], [1, 1, 'a,c']);
});
test('the website and the phone app use the same sync code', () => {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.equal(read('../lib/sync.js'), read('../../app/sync.js'), 'sync.js differs between mobile/lib and app');
});
test('the website, the phone app and the sheet give tags the same colours', () => {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const mine = read('../lib/tagColors.js');
  assert.equal(mine, read('../../app/tagColors.js'), 'tagColors.js differs between mobile/lib and app');
  const shared = mine.slice(mine.indexOf('// [start'), mine.indexOf('// [end'));
  assert.ok(shared.length > 1000 && read('../../sheet/Code.gs').includes(shared), 'sheet/Code.gs has different tag colours');
});
test('the first 12 tags all differ, and a new tag does not change the others', () => {
  const tagged = Array.from({ length: 30 }, (_, i) => v('t' + i, '', { created: i, tags: ['tag' + i] }));
  const first = tagColors(tagged.slice(0, 7));
  assert.equal(first.size, 12); // with the 5 starter tags
  assert.equal(new Set(first.values()).size, 12);
  const all = tagColors([...tagged].reverse());
  for (const [tag, color] of first) assert.equal(all.get(tag), color);
  assert.ok([...STARTER_TAGS, 'tag29'].every(t => all.get(t)));
});
test('tag text is easy to read on every tag background', () => {
  const light = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((sum, x, i) => sum + x * [0.2126, 0.7152, 0.0722][i], 0);
  const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  // In the sheet any tag's text can be on another tag's background, so check every pair.
  for (const a of TAG_PALETTE) for (const b of TAG_PALETTE) for (const i of [0, 2]) assert.ok(contrast(a[i], b[i + 1]) >= 4.5, `${a[i]} ${b[i + 1]}`);
});
test('the reference at the end of a pasted verse is found', async () => {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  assert.equal(read('../lib/reference.js'), read('../../app/reference.js'), 'reference.js differs between mobile/lib and app');
  const { splitReference } = (await import('../lib/reference.js')).default;
  const verse = 'അങ്ങ്‌ ജ്‌ഞാനത്തെയും നല്‍കിയില്ലെങ്കില്‍, അങ്ങയുടെ ഹിതം ആരറിയും!';
  for (const [pasted, ref] of [
    [`${verse}\nജ്‌ഞാനം 9 : 17`, 'ജ്‌ഞാനം 9:17'], [`${verse}\r\n\r\nജ്‌ഞാനം 9 : 17 \n`, 'ജ്‌ഞാനം 9:17'],
    [`${verse} ജ്‌ഞാനം 9 : 17`, 'ജ്‌ഞാനം 9:17'], [`${verse}\n– ജ്‌ഞാനം 9:17`, 'ജ്‌ഞാനം 9:17'],
    [`${verse} (യോഹന്നാന്‍ 3 : 16)`, 'യോഹന്നാന്‍ 3:16'], [`${verse}\n1 കോറിന്തോസ്‌ 13 : 4 - 7`, '1 കോറിന്തോസ്‌ 13:4-7'],
    [`${verse} 1 കോറിന്തോസ്‌ 13 : 4`, '1 കോറിന്തോസ്‌ 13:4'], [`${verse}\nഅപ്പ. പ്രവര്‍ത്തനങ്ങള്‍ 2 : 4, 6`, 'അപ്പ. പ്രവര്‍ത്തനങ്ങള്‍ 2:4, 6'],
  ]) assert.deepEqual(splitReference(pasted), { text: verse, ref }, pasted);
  for (const none of ['', verse, 'ജ്‌ഞാനം 9 : 17', `${verse}\nആമേൻ`, `ജ്‌ഞാനം 9 : 17\n${verse}`]) assert.equal(splitReference(none), null, none);
  const long = 'വചനം. '.repeat(8000), began = Date.now();
  splitReference(long); assert.ok(Date.now() - began < 500, 'too slow');
});
