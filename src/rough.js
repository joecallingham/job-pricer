// A rough quote from a description, with no AI: the words are matched to the catalogue's
// deliverables (each lists its own `words`), and the numbers in front of them give the counts:
// "x3 mens tees, x3 womens tees, x2 hoodies" is 6 tees and 2 hoodies. Used by the quick quote in
// the MacBook notch (/quick). Good enough for a ballpark; the full Pricer does it properly.

const NUM_WORDS = { one: 1, two: 2, pair: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50 };

// Words that mean something else in these phrases, blanked out before matching:
// "our logo" is supplied, not designed; "sign off" is not signage; "on site" is not a website.
const MASK = [
  /\b(existing|current|their|our|my|your|supplied|client'?s?|with|using|from|per|follow(ing)?)\s+(the\s+)?(logos?|branding|brand guidelines|guidelines|identity|brand)\b/g,
  /\bon[- ]brand\b/g, /\bbranded\b/g,
  /\bsign(ed|ing)?[- ](off|offs|up|ups|in|ins|on|of)\b/g, /\bsign[- ]?posts?\b/g,
  /\bcap(s|ped)?\s+(at|of|on)\b/g, /\btee[- ]?(time|off)\b/g, /\b(golf|tennis)\s+tees?\b(?!\s*shirts?)/g,
  /\b(on|off)[- ]site\b/g, /\bsite\s+(visit|visits|survey|measure)\b(?=)/g,
  /\b(supplied|existing|their|our|stock|client'?s?)\s+(photos|images|footage|copy|content)\b/g,
  /\b(price|budget|quote|cost)s?\b[^.]{0,20}\bper\b/g,
];
// The site visit is its own step, so put that phrase back after masking.
const UNMASK = [[/\bsite[- ]visits?\b/g, 'site visit']];

const RUSH = /\b(asap|urgent(ly)?|rush|tomorrow|this week|end of (the )?week|in (a|two|2|three|3|four|4) days|next few days|by (monday|tuesday|wednesday|thursday|friday))\b/;
const PRINTED = new Set(['Signage and print', 'Merch', 'Packaging']);
// When both are named, the first already covers the second: "a pitch deck, 10 slides" is one deck.
const COVERS = { 'pitch-deck': ['slide'], 'deck-template': ['slide'], 'logo-animation': ['gif'], 'promo-film': ['ad-film'], 'case-study-film': ['ad-film', 'promo-film'] };

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NUMBER = `(?:x\\s*)?(\\d+|${Object.keys(NUM_WORDS).join('|')})\\b(?:\\s*x)?`;
// A number just before a phrase, with up to two words between: "3 social", "x3 mens", "two mesh".
// Or just after it: "board menus x4", "tees (3)".
const AFTER = /^\s*(?:x\s*(\d+)\b|\((\d+)\))/;
const BEFORE = new RegExp(`(?:^|[^a-z0-9])${NUMBER}\\s*(?:[a-z'&-]+\\s+){0,2}$`);

function prep(description) {
  let t = ` ${String(description || '').toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ')} `;
  for (const [re] of UNMASK) t = t.replace(re, m => m.replace(/[- ]/, '_'));
  for (const re of MASK) t = t.replace(re, m => ' '.repeat(m.length));
  return t.replace(/site_visit/g, 'site visit');
}

/** Deliverables and counts for a description: [{ id, count, why }] in catalogue order, and rush. */
export function roughPick(description, cat) {
  const text = prep(description);
  const claimed = new Array(text.length).fill(false);
  // Every phrase of every product, longest first: a longer phrase claims its words, so
  // "animated logo sting" can't also be counted as a logo.
  const phrases = cat.products.flatMap(p => (p.words || []).map(w => ({ id: p.id, w: w.toLowerCase().replace(/[’']/g, '') })))
    .sort((a, b) => b.w.length - a.w.length);
  const hits = {};
  for (const { id, w } of phrases) {
    const re = new RegExp(`(?<![a-z0-9])${esc(w)}(?![a-z0-9])`, 'g');
    for (const m of text.matchAll(re)) {
      const a = m.index, b = a + w.length;
      if (claimed.slice(a, b).some(Boolean)) continue;
      for (let i = a; i < b; i++) claimed[i] = true;
      const n = text.slice(Math.max(0, a - 40), a).match(BEFORE) || text.slice(b, b + 12).match(AFTER);
      (hits[id] ??= { words: [], counts: [] }).words.push(w);
      if (n) { const v = n[1] ?? n[2]; hits[id].counts.push(/^\d+$/.test(v) ? Number(v) : NUM_WORDS[v]); }
    }
  }
  const byId = Object.fromEntries(cat.products.map(p => [p.id, p]));
  // Anything printed needs print-ready files.
  if (Object.keys(hits).some(id => PRINTED.has(byId[id]?.group)) && byId['print-ready'] && !hits['print-ready']) {
    hits['print-ready'] = { words: ['printed work'], counts: [] };
  }
  for (const [big, smalls] of Object.entries(COVERS)) if (hits[big]) for (const s of smalls) delete hits[s];
  const order = cat.products.map(p => p.id);
  const products = Object.keys(hits).filter(id => byId[id]).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(id => {
    const p = byId[id], h = hits[id];
    const sum = h.counts.reduce((s, x) => s + x, 0);
    const count = p.per === 'job' ? 1 : Math.min(200, Math.max(1, sum));
    return { id, count, why: [...new Set(h.words)].slice(0, 2).join(', ') };
  });
  return { products, rush: RUSH.test(text) };
}
