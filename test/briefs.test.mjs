// Briefs inbox: list the new briefs, quote one into a draft, move it to quoted/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readBrief, listBriefs, quoteBrief } from '../src/briefs.mjs';

const cat = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
const BOON = '---\nclient: Brewed by Boon\nproject: Summer signage\nsource: meeting\ndate: 2026-11-29\ndeadline: 14 Dec\n---\nTwo mesh banners, café signs and coffee cart panels. ASAP.\n';

test('the header is optional', () => {
  assert.deepEqual(readBrief(BOON).meta.client, 'Brewed by Boon');
  assert.deepEqual(readBrief('Just a line of text'), { meta: {}, body: 'Just a line of text' });
});

test('list, then quote: a priced draft, and the brief moves to quoted/ with the quote id', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'briefs-'));
  writeFileSync(join(dir, '2026-11-29 Boon signage.md'), BOON);
  writeFileSync(join(dir, 'notes.pdf'), 'not a brief');
  const list = await listBriefs(dir);
  assert.equal(list.length, 1);
  assert.equal(list[0].project, 'Summer signage');
  assert.match(list[0].preview, /mesh banners/);
  const q = await quoteBrief(dir, list[0].name, cat);
  assert.equal(q.client, 'Brewed by Boon');
  assert.equal(q.deadline, '14 Dec');
  assert.equal(q.source.kind, 'meeting');
  assert.deepEqual(q.products.map(p => [p.id, p.count]), [['sign', 1], ['banner', 2], ['cart-panels', 1], ['print-ready', 1]]);
  assert.equal(q.addons.rush, true);
  assert.ok(q.totals.low > 0);
  assert.deepEqual(await listBriefs(dir), []);
  assert.ok(existsSync(join(dir, 'quoted', list[0].name)));
  assert.match(readFileSync(join(dir, 'quoted', list[0].name), 'utf8'), new RegExp(`quote: ${q.id}`));
  await assert.rejects(quoteBrief(dir, list[0].name, cat), e => e.status === 404);
  await assert.rejects(quoteBrief(dir, '../quotes/x.md', cat), e => e.status === 400);
  assert.deepEqual(readdirSync(dir).sort(), ['notes.pdf', 'quoted']);
});
