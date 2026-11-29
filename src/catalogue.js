// Product catalogue helpers. Pure: the catalogue object is passed in
// (the browser fetches /api/catalogue, the server and tests read data/catalogue.json).
// Catalogue v2 (Joe's times, 29 Nov 2026): one product per deliverable, priced by how many.
// per 'piece': days is the time for one, times the count. per 'job': on or off (count 1).
import { toHalf } from './pricing.js';

let seq = 0;
const uid = p => `${p}-${Date.now().toString(36)}${(seq++).toString(36)}`;

export const findProduct = (cat, id) => cat.products.find(p => p.id === id);
export const isStep = p => p?.group === 'Every job';

/** The count a product can take: whole pieces, or 1 for a per-job item. */
export const clampCount = (p, n) => Math.max(0, Math.min(p?.per === 'job' ? 1 : 999, Math.floor(Number(n) || 0)));

/** "Tee graphic × 6", or the name alone for one piece or a per-job item. */
export const taskName = (p, count) => (p.per === 'piece' && count > 1 ? `${p.name} × ${count}` : p.name);

/** The product's task for that count: count × its days, in half days; the top of Joe's range if he gave one. */
export function productTasks(cat, id, count) {
  const p = findProduct(cat, id);
  const n = clampCount(p, count);
  if (!p || !n || !(p.days > 0)) return [];
  return [{ id: uid('t'), stage: p.stage, name: taskName(p, n), lowDays: toHalf(n * p.days),
    highDays: p.daysHigh ? toHalf(n * p.daysHigh) : null, product: id }];
}

// Switch a product on with a count (0 or null switches it off). Replaces that product's
// task and monthly figure with the catalogue's for that count. Edits Joe made to its days
// are reset by a count change, on purpose: the count is the template.
export function setProduct(quote, cat, id, count) {
  const p = findProduct(cat, id);
  if (!p) return quote;
  const n = clampCount(p, count);
  quote.tasks = (quote.tasks || []).filter(t => t.product !== id);
  quote.addons.passThrough = (quote.addons.passThrough || []).filter(x => x.product !== id);
  quote.products = (quote.products || []).filter(x => x.id !== id);
  if (n) {
    quote.tasks.push(...productTasks(cat, id, n));
    quote.products.push({ id, count: n, monthly: (p.monthly || 0) + n * (p.monthlyPer || 0) });
    const order = cat.products.map(x => x.id); // catalogue order, so quotes always read the same way
    quote.products.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  }
  ensureKickoff(quote, cat);
  return quote;
}

// One kick-off per job, added when the first product goes on: half a day, a full day with
// three or more kinds of deliverable (the "Every job" steps don't count). Joe can edit or remove it.
export function ensureKickoff(quote, cat) {
  const k = cat.kickoff;
  const kinds = quote.products.filter(x => !isStep(findProduct(cat, x.id))).length;
  if (!quote.tasks.some(t => t.kickoff) && quote.products.some(x => findProduct(cat, x.id)?.days > 0)) { // not for monthly-only support
    quote.tasks.unshift({ id: uid('k'), stage: k.stage, name: k.name, lowDays: k.days, highDays: null, kickoff: true });
  }
  const kt = quote.tasks.find(t => t.kickoff && !t.edited);
  if (kt) kt.lowDays = kinds >= 3 ? k.daysIfThreePlusProducts : k.days;
  return quote;
}

/** Label for a chosen product: "Tee graphic × 6". Old quotes (sizes) show the name. */
export const productLabel = (cat, id, count) => {
  const p = findProduct(cat, id);
  return p ? taskName(p, Number(count) || 1) : id;
};

const dayWords = d => (d < 1 ? `${+(d * 8).toFixed(1)} hr${d * 8 === 1 ? '' : 's'}` : `${+d.toFixed(2)} day${d === 1 ? '' : 's'}`);

// Short text version of the catalogue for the brief-reading prompt.
export function catalogueForPrompt(cat) {
  return cat.products.map(p => `- ${p.id} (${p.group}: ${p.name}; ${p.per === 'job' ? 'once per job' : 'per piece'}, `
    + `${p.days ? dayWords(p.days) : 'monthly only'}${p.daysHigh ? ` to ${dayWords(p.daysHigh)}` : ''}${p.hint ? `; ${p.hint}` : ''})`).join('\n');
}
