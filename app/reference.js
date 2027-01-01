// Finds the reference at the end of a pasted verse, such as "ജ്ഞാനം 9 : 17".
// mobile/lib/reference.js and app/reference.js must stay identical (a test checks this).

// An optional number, a book name of up to four words, then chapter : verse, maybe with a range.
const BOOK_WORD = '[^\\s\\d:.,;!?…"“”‘’\'()\\[\\]–—-]+';
const REFERENCE = `((?:[1-4]\\.?\\s*)?${BOOK_WORD}\\.?(?: +${BOOK_WORD}){0,3}) *(\\d{1,3}) *[:.] *(\\d{1,3}(?: *[-–—,] *\\d{1,3})*)`;
const END = '[)\\]]?\\.?$';
const ON_LAST_LINE = new RegExp(`^([\\s\\S]*\\S)\\s*\\n\\s*[-–—(\\[]* *${REFERENCE}${END}`);
const ON_SAME_LINE = new RegExp(`^([\\s\\S]*?(?:[.!?…"”’)]|\\s[-–—(\\[]))\\s*[-–—(\\[]* *${REFERENCE}${END}`);

// Returns { text, ref } with the reference taken out of the text, or null if there is none.
function splitReference(pasted) {
  const all = pasted.replace(/\u00A0/g, ' ').trim();
  const found = all.match(ON_LAST_LINE) || all.match(ON_SAME_LINE);
  if (!found) return null;
  const text = found[1].replace(/\s+[-–—(\[]+$/, '').trim();
  if (!text) return null;
  const verses = found[4].replace(/ *([-–—]) */g, '$1').replace(/ *, */g, ', ');
  return { text, ref: `${found[2].replace(/\s+/g, ' ')} ${found[3]}:${verses}` };
}

if (typeof module !== 'undefined') module.exports = { splitReference };
