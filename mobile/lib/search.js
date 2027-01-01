// The same Malayalam letter can be typed in different ways (old and new chillu
// letters, hidden joiners). Make them all equal so search finds every form.
const CHILLU = { 'ണ': 'ൺ', 'ന': 'ൻ', 'ര': 'ർ', 'ല': 'ൽ', 'ള': 'ൾ' };

export const normal = s => s.normalize('NFC').toLowerCase()
  .replace(/([ണനരലള])\u0D4D\u200D/g, (_, c) => CHILLU[c])
  .replace(/[\u200B-\u200D\uFEFF]/g, '')
  .replace(/ൻ\u0D4D?റ/g, 'ന്റ')
  .replace(/\s+/g, ' ').trim();

export function findVerses(verses, query, filter = { type: 'all' }) {
  const words = normal(query).split(' ').filter(Boolean);
  return verses.filter(v => {
    if (filter.type === 'fav' && !v.fav) return false;
    if (filter.type === 'tag' && !v.tags.includes(filter.tag)) return false;
    const all = normal([v.text, v.ref, ...v.tags].join(' '));
    return words.every(w => all.includes(w));
  });
}

export const splitTags = s =>
  [...new Set(s.split(/[,،\n]/).map(t => t.trim().replace(/^#/, '')).filter(Boolean))];
