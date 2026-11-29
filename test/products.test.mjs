// Deliverables priced by count (catalogue v2, Joe's times of 29 Nov), per-product rows, day rate, monthly, agreed price.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compute, newQuote, quoteText } from '../src/pricing.js';
import { setProduct, productTasks, catalogueForPrompt, productLabel } from '../src/catalogue.js';

const cat = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
const sumRows = (c, k) => c.rows.reduce((s, r) => s + r[k], 0);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≠ ${b}`);

test('catalogue is well formed', () => {
  const ids = new Set();
  assert.equal(cat.version, 2);
  for (const p of cat.products) {
    assert.ok(!ids.has(p.id), `duplicate ${p.id}`); ids.add(p.id);
    assert.ok(cat.groups.includes(p.group), `${p.id} group`);
    assert.ok(['discovery', 'concept', 'design', 'artwork'].includes(p.stage), `${p.id} stage`);
    assert.ok(['piece', 'job'].includes(p.per), `${p.id} per`);
    assert.ok(p.days > 0 || p.monthlyPer > 0, `${p.id} has days or a monthly figure`);
    if (p.daysHigh) assert.ok(p.daysHigh > p.days, `${p.id} range`);
    assert.ok(Array.isArray(p.words), `${p.id} words`);
  }
  assert.match(catalogueForPrompt(cat), /- tee \(Merch: Tee graphic; per piece, 2 hrs/);
});

test('a count multiplies the time for one piece, in half days', () => {
  assert.deepEqual(productTasks(cat, 'tee', 6).map(t => [t.name, t.lowDays, t.highDays]), [['Tee graphic × 6', 1.5, null]]);
  assert.deepEqual(productTasks(cat, 'tee', 1).map(t => [t.name, t.lowDays]), [['Tee graphic', 0.5]]); // 2 hrs is the half-day minimum
  assert.deepEqual(productTasks(cat, 'pitch-deck', 2).map(t => [t.lowDays, t.highDays]), [[2, 10]]); // Joe's 1–5 days each
  assert.equal(productTasks(cat, 'logo-suite', 5)[0].lowDays, 2, 'per-job items count once');
  assert.deepEqual(productTasks(cat, 'tee', 0), []);
});

test('changing the count replaces the task; 0 removes the product', () => {
  const q = newQuote();
  setProduct(q, cat, 'poster', 2);
  setProduct(q, cat, 'poster', 4);
  assert.deepEqual(q.tasks.filter(t => t.product === 'poster').map(t => t.lowDays), [4]);
  assert.equal(q.products[0].count, 4);
  setProduct(q, cat, 'poster', 0);
  assert.equal(q.tasks.filter(t => t.product).length, 0);
  assert.equal(q.products.length, 0);
});

test('kick-off: half a day, a day with three or more kinds of deliverable; steps don\'t count', () => {
  const q = newQuote();
  for (const id of ['tee', 'hoodie', 'print-ready', 'exports']) setProduct(q, cat, id, 1);
  assert.equal(q.tasks.filter(t => t.kickoff).length, 1);
  assert.equal(q.tasks.find(t => t.kickoff).lowDays, 0.5);
  setProduct(q, cat, 'tote', 2);
  assert.equal(q.tasks.find(t => t.kickoff).lowDays, 1);
});

test('merch job, hand-worked: 6 tees, 2 hoodies, print-ready files', () => {
  // Low: kick-off 0.5 (discovery), tees 6 × 2 hrs = 1.5 (design), hoodies 2 × 2 hrs = 0.5 (design), print-ready 1 (artwork).
  //   Task days 3.5; design 2 → amends 0.5; PM (3.5 + 0.5) × 10% = 0.4. 4.4 days × £350 = £1,540 → £1,550.
  // High: each task × 1.3 rounded up to the half day: 1, 2, 1, 1.5 = 5.5; design 3 → amends 0.75; PM 0.625.
  //   6.875 days × £350 = £2,406.25, + 10% contingency = £2,646.88 → £2,650.
  const q = newQuote();
  setProduct(q, cat, 'tee', 6); setProduct(q, cat, 'hoodie', 2); setProduct(q, cat, 'print-ready', 1);
  const c = compute(q);
  close(c.raw.low, 1540); close(c.raw.high, 2646.875);
  assert.equal(c.low, 1550); assert.equal(c.high, 2650);
  close(sumRows(c, 'low'), c.raw.low); close(sumRows(c, 'high'), c.raw.high);
});

test('an agreed price replaces the total; the worked-out range stays', () => {
  const q = newQuote();
  setProduct(q, cat, 'tee', 6); setProduct(q, cat, 'hoodie', 2); setProduct(q, cat, 'print-ready', 1);
  q.agreedPrice = 700;
  const c = compute(q);
  assert.equal(c.low, 700); assert.equal(c.high, 700); assert.equal(c.agreed, 700);
  assert.deepEqual(c.worked, { low: 1550, high: 2650 });
  const t = quoteText(q, undefined, { tee: 'Tee graphic × 6' });
  assert.match(t, /Agreed price £700/);
  assert.match(t, /- Tee graphic × 6\n/); // no per-row prices under an agreed price
  q.agreedPrice = '';
  assert.equal(compute(q).agreed, null);
});

test('rows plus extras and uplifts add up exactly to the total', () => {
  const q = newQuote();
  setProduct(q, cat, 'logo-suite', 1); setProduct(q, cat, 'banner', 3); setProduct(q, cat, 'website-build', 1);
  q.tasks.push({ id: 'x', stage: 'design', name: 'Custom bit', lowDays: 1 });
  Object.assign(q.addons, { rush: true, usagePct: 30, sourceFiles: true, outOfHoursDays: 1, extraFormats: 2 });
  q.addons.passThrough.push({ item: 'Printing', cost: 120 });
  const c = compute(q);
  close(sumRows(c, 'low'), c.raw.low); close(sumRows(c, 'high'), c.raw.high);
  assert.equal(c.rows.filter(r => r.kind === 'product').length, 3);
});

test('day rate is editable per quote and scales everything', () => {
  const q = newQuote();
  setProduct(q, cat, 'poster', 2);
  const at350 = compute(q).raw.low;
  q.dayRate = 400; close(compute(q).raw.low, at350 * 400 / 350);
  q.dayRate = 0; close(compute(q).raw.low, at350);
});

test('monthly support is monthly only: £325 a day a month, no kick-off', () => {
  const q = newQuote();
  setProduct(q, cat, 'retainer', 4);
  const c = compute(q);
  assert.equal(c.monthly, 1300);
  assert.equal(q.tasks.length, 0);
});

test('labels and the text quote', () => {
  assert.equal(productLabel(cat, 'tee', 6), 'Tee graphic × 6');
  assert.equal(productLabel(cat, 'logo-suite', 1), 'Logo suite');
  const q = newQuote();
  setProduct(q, cat, 'poster', 3);
  assert.match(quoteText(q, undefined, { poster: productLabel(cat, 'poster', 3) }), /- Poster × 3: £/);
});

test('quotes from before 29 Nov (sizes) still price', () => {
  const q = newQuote();
  q.products = [{ id: 'old-thing', size: 'm', monthly: 0 }];
  q.tasks = [{ id: 'a', stage: 'design', name: 'Old task', lowDays: 2, product: 'old-thing' }];
  assert.equal(compute(q).rows.filter(r => r.kind === 'product').length, 1);
});
