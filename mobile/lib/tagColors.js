// Gives every tag its own colour, the same one on every device and in the sheet.
// mobile/lib/tagColors.js and app/tagColors.js must stay identical, and sheet/Code.gs
// has its own copy of the part between the two marks (a test checks both).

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

const tagApi = { STARTER_TAGS, TAG_PALETTE, tagColors };
if (typeof module !== 'undefined') module.exports = tagApi;
