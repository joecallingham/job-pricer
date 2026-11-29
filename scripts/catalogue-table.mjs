// Prints the catalogue as a review table: each deliverable priced on its own, for one piece
// (or once, for a per-job item): its days plus its share of amends, PM and contingency.
// No kick-off and no job minimum. Usage: node scripts/catalogue-table.mjs [out.md]
import { readFileSync, writeFileSync } from 'node:fs';
import { compute, newQuote, RULES } from '../src/pricing.js';
import { setProduct } from '../src/catalogue.js';
const cat = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
const rules = { ...RULES, minJob: 0 };
const dw = d => (d < 1 ? `${+(d * 8).toFixed(1)} hrs` : `${+d.toFixed(2)} d`);
const out = ['# Job Pricer catalogue', '', `${cat.status}. Each row is one piece (or the whole item, for per-job ones) on its own: Joe's time plus its share of amends, project management and contingency, rounded to £50. A job adds one kick-off and the £200 minimum.`, ''];
for (const g of cat.groups) {
  out.push(`## ${g}`, '', '| Deliverable | Per | Joe\'s time | £ for one | Monthly £ |', '|---|---|---|---|---|');
  for (const p of cat.products.filter(p => p.group === g)) {
    const q = newQuote();
    setProduct(q, cat, p.id, 1);
    q.tasks = q.tasks.filter(t => !t.kickoff);
    const c = q.tasks.length ? compute(q, rules) : null;
    const time = p.days ? `${dw(p.days)}${p.daysHigh ? `–${dw(p.daysHigh)}` : ''}` : '–';
    out.push(`| ${p.name}${p.draft ? ' (draft)' : ''} | ${p.per} | ${time} | ${c ? `${c.low.toLocaleString('en-GB')}–${c.high.toLocaleString('en-GB')}` : '–'} | ${p.monthly || p.monthlyPer ? (p.monthly || `${p.monthlyPer} a day`) : '–'} |`);
  }
  out.push('');
}
const file = process.argv[2];
if (file) writeFileSync(file, out.join('\n')); else console.log(out.join('\n'));
