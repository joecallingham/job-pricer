// Briefs inbox: short written briefs dropped into Drive's Job Pricer/briefs/ by the meeting recorder,
// WhatsApp Business or Joe, listed in the Pricer as "new briefs to quote". The contract is in the README.
// A brief is Markdown with an optional header of `key: value` lines between --- lines:
//   ---
//   client: Brewed by Boon
//   project: Summer signage
//   source: meeting            (meeting | whatsapp | email | joe)
//   date: 2026-11-29
//   deadline: 14 Dec
//   ---
//   Two mesh banners, new café signs, coffee cart panels…
// Quoting one makes a draft quote (roughly priced with the quick quote's matching) and moves the
// file to briefs/quoted/ with the quote's id added to its header, so it's never quoted twice.
import { readFile, writeFile, readdir, mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { newQuote, compute } from './pricing.js';
import { setProduct } from './catalogue.js';
import { roughPick } from './rough.js';

export const BRIEF_NAME = /^[A-Za-z0-9][A-Za-z0-9 ._'&()-]{0,120}\.(md|txt)$/;
const FIELDS = ['client', 'project', 'source', 'date', 'deadline'];

/** { meta: { client, project, … }, body } from a brief's text. No header: the whole text is the body. */
export function readBrief(text) {
  const t = String(text || '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const m = t.match(/^---\n([\s\S]*?)\n---\n?/);
  const meta = {};
  if (m) for (const line of m[1].split('\n')) {
    const kv = line.match(/^\s*([a-zA-Z_]+)\s*:\s*(.*?)\s*$/);
    if (kv) meta[kv[1].toLowerCase()] = kv[2].replace(/^["']|["']$/g, '');
  }
  return { meta, body: (m ? t.slice(m[0].length) : t).trim() };
}

const header = meta => `---\n${Object.entries(meta).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n`;

/** The new briefs (not yet quoted), newest first. */
export async function listBriefs(dir) {
  let names = [];
  try { names = (await readdir(dir)).filter(n => BRIEF_NAME.test(n)); } catch { return []; }
  const out = [];
  for (const name of names) {
    try {
      const file = join(dir, name);
      const { meta, body } = readBrief(await readFile(file, 'utf8'));
      const s = await stat(file);
      out.push({ name, ...Object.fromEntries(FIELDS.map(k => [k, meta[k] || ''])),
        title: meta.project || meta.client || name.replace(/\.(md|txt)$/, ''), preview: body.slice(0, 220), added: s.mtime.toISOString() });
    } catch { /* unreadable or still syncing: skip */ }
  }
  return out.sort((a, b) => (b.date || b.added).localeCompare(a.date || a.added));
}

/** A draft quote from a brief, roughly priced; the brief moves to quoted/. Returns the quote. */
export async function quoteBrief(dir, name, cat) {
  if (!BRIEF_NAME.test(name)) throw Object.assign(new Error('Bad brief name'), { status: 400 });
  const file = join(dir, name);
  let text;
  try { text = await readFile(file, 'utf8'); } catch { throw Object.assign(new Error('That brief has gone (already quoted?)'), { status: 404 }); }
  const { meta, body } = readBrief(text);
  const q = newQuote();
  Object.assign(q, { client: meta.client || '', project: meta.project || '', deadline: meta.deadline || '', brief: body,
    source: { kind: meta.source || 'brief', file: name, date: meta.date || '' } });
  const pick = roughPick(body, cat);
  for (const p of pick.products) setProduct(q, cat, p.id, p.count);
  q.productReasons = Object.fromEntries(pick.products.map(p => [p.id, `Matched "${p.why}"`]));
  q.addons.rush = pick.rush;
  if (pick.rush) q.addons.rushReason = 'The brief sounds urgent';
  q.totals = compute(q);
  await mkdir(join(dir, 'quoted'), { recursive: true });
  await writeFile(file, header({ ...meta, quote: q.id }) + body + '\n');
  await rename(file, join(dir, 'quoted', name));
  return q;
}
