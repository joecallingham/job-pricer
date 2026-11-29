// Job Pricer UI. All maths lives in /src/pricing.js; this file only edits the
// quote object and draws it.
import { compute, newQuote, emptyAddons, quoteText, rowLabel, highDays, toHalf, RULES, money, range, dayText } from '/src/pricing.js';
import { setProduct, ensureKickoff, productLabel } from '/src/catalogue.js';

const dayWords = d => (d < 1 ? `${+(d * 8).toFixed(1)} hr${d * 8 === 1 ? '' : 's'}` : `${+d.toFixed(2)} day${d === 1 ? '' : 's'}`);
import { invoiceLines, KIND_TITLE, longDate } from '/src/invoice.js';

const $ = id => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : String(k));
  return n;
};

const VIEWS = ['brief', 'tasks', 'quote', 'invoice', 'saved'];
let q = newQuote();
let claudeOn = false;
let cat = { groups: [], products: [], kickoff: {} };   // filled from /api/catalogue at start
let dirty = false;

/* ---------- frame ---------- */
const island = $('island'), msg = $('islandMsg'); let sayT;
function say(text, hold = false) {
  msg.textContent = text; $('srSay').textContent = text; island.classList.add('say'); clearTimeout(sayT);
  if (!hold) sayT = setTimeout(() => island.classList.remove('say'), 2200);
}
const arrow = $('arrowBtn');
arrow.addEventListener('click', () => (arrow.classList.contains('up') ? scrollTo({ top: 0, behavior: 'smooth' }) : document.querySelector('.view:not([hidden])').scrollIntoView({ behavior: 'smooth' })));
addEventListener('scroll', () => { const up = scrollY > innerHeight * 0.5; arrow.classList.toggle('up', up); arrow.setAttribute('aria-label', up ? 'Back to the top' : 'Jump to the content'); }, { passive: true });

function show(view) {
  for (const b of $('tabs').children) {
    if (b.dataset.view === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== `view-${view}`;
  if (view === 'quote') drawQuote();
  if (view === 'saved') drawSaved();
  if (view === 'tasks') drawTasks();
  if (view === 'invoice') openInvoice();
  history.replaceState(null, '', `#${view}`);
  scrollTo({ top: 0 });
}
$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) show(b.dataset.view); });

/* ---------- toggles (kit) ---------- */
function toggle(options, value, onPick, label, tint = 'var(--lav)') {
  const track = el('div', { class: 'track', role: 'group', 'aria-label': label });
  const set = v => {
    const i = Math.max(0, options.findIndex(o => o.value === v));
    track.style.setProperty('--n', options.length); track.style.setProperty('--i', i);
    [...track.children].forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
  };
  for (const o of options) track.append(el('button', { type: 'button', onclick: () => { set(o.value); onPick(o.value); } }, o.label));
  set(value);
  const t = el('div', { class: 'tog' }, track); t.style.setProperty('--tog', tint);
  return t;
}
const onOff = (value, onPick, label) => toggle([{ label: 'Off', value: false }, { label: 'On', value: true }], value, onPick, label);

function stepper(value, onChange, label, { step = 0.5, min = 0, max = 60, fmt = v => v } = {}) {
  const out = el('output', { 'aria-live': 'polite' }, fmt(value));
  let v = value;
  const go = d => { v = Math.min(max, Math.max(min, Math.round((v + d) / step) * step)); out.textContent = fmt(v); onChange(v); };
  return el('span', { class: 'step', role: 'group', 'aria-label': label },
    el('button', { type: 'button', 'aria-label': `Less ${label}`, onclick: () => go(-step) }, '−'), out,
    el('button', { type: 'button', 'aria-label': `More ${label}`, onclick: () => go(step) }, '+'));
}

/* ---------- change + autosave ---------- */
let saveT;
function changed() {
  dirty = true; q.updatedAt = new Date().toISOString();
  drawTotals();
  clearTimeout(saveT); saveT = setTimeout(save, 900);
}
async function save(loud = false) {
  if (!q.tasks.length && !q.brief.trim()) return;
  q.totals = (({ low, high, days }) => ({ low, high, days }))(compute(q));
  try {
    const r = await fetch(`/api/quotes/${q.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(q) });
    if (!r.ok) throw new Error((await r.json()).error);
    dirty = false; say('Saved');
    try { localStorage.setItem('pricer:last', q.id); } catch {}
  } catch (e) { say(`Not saved: ${e.message}`); }
  if (loud) say('Saved');
}

/* ---------- brief ---------- */
for (const f of ['client', 'project', 'deadline']) $(f).addEventListener('input', e => { q[f] = e.target.value; changed(); });
$('brief').addEventListener('input', e => { q.brief = e.target.value; changed(); });

$('blankBtn').addEventListener('click', () => show('tasks'));

$('parseBtn').addEventListener('click', async () => {
  if (!q.brief.trim()) { say('Paste a brief first'); $('brief').focus(); return; }
  if ((q.tasks.length || q.products.length) && !confirm('Replace the current products and tasks with fresh ones from the brief?')) return;
  const btn = $('parseBtn'); btn.disabled = true; $('glow').classList.add('on'); say('Reading the brief', true);
  try {
    const r = await fetch('/api/parse', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ brief: q.brief }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    Object.assign(q, {
      summary: d.summary, deliverables: d.deliverables, assumptions: d.assumptions, exclusions: d.exclusions,
      addons: { ...emptyAddons(), ...d.addons }, products: [], tasks: [],
      productReasons: Object.fromEntries(d.products.map(p => [p.id, p.reason])),
      client: q.client || d.client, project: q.project || d.project, deadline: q.deadline || d.deadline,
    });
    for (const p of d.products) setProduct(q, cat, p.id, p.count);
    q.tasks.push(...d.extraTasks.map(t => ({ ...t, id: `t${nextId++}` })));
    fillBrief(); changed(); show('tasks'); say('Priced');
  } catch (e) { say(e.message || 'That failed'); }
  finally { btn.disabled = !claudeOn; $('glow').classList.remove('on'); }
});

function fillBrief() { for (const f of ['client', 'project', 'deadline', 'brief']) $(f).value = q[f] || ''; }

/* ---------- job: products and tasks ---------- */
let nextId = 1000;
const ON_OPTS = [{ label: 'Off', value: 0 }, { label: 'On', value: 1 }];
const names = () => Object.fromEntries((q.products || []).map(p => [p.id, productLabel(cat, p.id, p.count)]));
const openGroups = new Set();
const owned = t => t.product && q.products.some(p => p.id === t.product);

function taskRow(t) {
  return el('div', { class: 'task' },
    el('input', { class: 'name', value: t.name, placeholder: 'Task', 'aria-label': 'Task name', oninput: e => { t.name = e.target.value; changed(); } }),
    stepper(toHalf(t.lowDays), v => { t.lowDays = v; t.highDays = null; if (t.kickoff) t.edited = true; drawHigh(t); changed(); }, 'days', { step: 0.5, min: 0.5, fmt: v => v.toFixed(1) }),
    el('span', { class: 'hi', 'data-hi': t.id }, `to ${highDays(t).toFixed(1)}`),
    el('button', { type: 'button', class: 'x', 'aria-label': `Remove ${t.name || 'task'}`, onclick: () => { q.tasks = q.tasks.filter(x => x !== t); drawTasks(); changed(); } }, '×'));
}
function addTask(product) {
  q.tasks.push({ id: `t${nextId++}`, stage: 'design', name: '', lowDays: 1, highDays: null, ...(product ? { product } : {}) });
  drawTasks(); changed();
  const box = product ? document.querySelector(`[data-prod-box="${product}"]`) : $('stages');
  const inputs = box.querySelectorAll('input.name'); inputs[inputs.length - 1]?.focus();
}

function drawTasks() {
  $('dayRate').value = q.dayRate || RULES.dayRate;
  $('agreedPrice').value = q.agreedPrice || '';
  const box = $('products'); box.replaceChildren();
  // One fold per group of deliverables; a group with something chosen starts open.
  for (const g of cat.groups) {
    const ps = cat.products.filter(p => p.group === g);
    const chosen = ps.filter(p => q.products.some(x => x.id === p.id));
    const fold = el('details', { class: 'group', ...(chosen.length || openGroups.has(g) ? { open: true } : {}) },
      el('summary', {}, el('span', { class: 'pill' }, g), chosen.length ? el('span', { class: 'count' }, `${chosen.length} chosen`) : null),
      ps.map(p => {
        const sel = q.products.find(x => x.id === p.id);
        const time = p.days ? `${dayWords(p.days)}${p.daysHigh ? `–${dayWords(p.daysHigh)}` : ''} ${p.per === 'job' ? 'per job' : 'each'}` : 'Monthly';
        const blurb = [time, p.hint].filter(Boolean).join(' · ');
        const reason = sel && q.productReasons?.[p.id];
        const pick = v => { setProduct(q, cat, p.id, v); openGroups.add(g); drawTasks(); changed(); };
        return el('div', { class: `prod${sel ? ' on' : ''}`, 'data-prod-box': p.id },
          el('div', { class: 'prod-head' },
            el('span', { class: 'n' }, p.name, el('small', {}, blurb), reason ? el('small', { class: 'why' }, reason) : null),
            p.per === 'job' ? toggle(ON_OPTS, sel ? 1 : 0, pick, p.name, '#fff')
              : stepper(sel?.count || 0, pick, `${p.name}, how many`, { step: 1, min: 0, max: 200, fmt: v => String(v) }),
            el('span', { class: 'v', 'data-prod': p.id })),
          sel ? el('div', { class: 'prod-body' },
            q.tasks.filter(t => t.product === p.id).map(taskRow),
            el('div', { class: 'prod-foot' },
              el('button', { type: 'button', class: 'btn add', onclick: () => addTask(p.id) }, 'Add task'),
              p.monthly || p.monthlyPer ? el('label', { class: 'monthly' }, el('span', {}, 'Monthly £'),
                el('input', { type: 'number', min: 0, step: 5, inputmode: 'numeric', value: sel.monthly || '', placeholder: '0', 'aria-label': `${p.name}, monthly £`,
                  oninput: e => { sel.monthly = Math.max(0, Number(e.target.value) || 0); changed(); } })) : null)) : null);
      }));
    fold.addEventListener('toggle', () => { if (fold.open) openGroups.add(g); else openGroups.delete(g); });
    box.append(fold);
  }
  const other = q.tasks.filter(t => !owned(t));
  $('stages').replaceChildren(el('div', { class: 'stage' },
    el('div', { class: 'head' }, el('span', { class: 'pill' }, 'Kick-off and other work'), el('span', { class: 'm', 'data-other': '' })),
    other.map(taskRow),
    el('button', { type: 'button', class: 'btn add', onclick: () => addTask(null) }, 'Add task')));
  drawAddons();
  for (const f of ['deliverables', 'assumptions', 'exclusions']) $(f).value = q[f].join('\n');
  drawPass();
  drawTotals();
}
const drawHigh = t => { const n = document.querySelector(`[data-hi="${t.id}"]`); if (n) n.textContent = `to ${highDays(t).toFixed(1)}`; };

$('agreedPrice').addEventListener('input', e => {
  const v = Number(e.target.value);
  q.agreedPrice = v > 0 ? Math.round(v) : null;
  changed();
});
$('dayRate').addEventListener('input', e => {
  const v = Number(e.target.value);
  q.dayRate = v >= 50 ? v : RULES.dayRate;
  changed();
});

for (const f of ['deliverables', 'assumptions', 'exclusions']) {
  $(f).addEventListener('input', e => { q[f] = e.target.value.split('\n').map(s => s.trim()).filter(Boolean); changed(); });
}

function drawAddons() {
  const a = q.addons;
  const opt = (label, control, reason) => el('div', { class: 'opt' }, el('span', {}, label), control, reason ? el('p', { class: 'reason' }, reason) : null);
  $('uplifts').replaceChildren(
    opt('Rush', onOff(a.rush, v => { a.rush = v; changed(); }, 'Rush'), a.rushReason),
    opt('Advertising usage', toggle(RULES.usagePcts.map(p => ({ label: p ? `${p}` : 'Off', value: p })), a.usagePct, v => { a.usagePct = v; changed(); }, 'Usage percent'), a.usageReason),
    opt('Source files', onOff(a.sourceFiles, v => { a.sourceFiles = v; changed(); }, 'Source files')),
  );
  const price = el('input', { class: 'price', type: 'number', min: 0, step: 50, 'aria-label': 'Price per extra round', value: a.extraRoundPrice ?? '', oninput: e => { a.extraRoundPrice = e.target.value === '' ? null : Number(e.target.value); changed(); } });
  price.placeholder = String(compute(q).extraRoundPrice);
  $('extras').replaceChildren(
    opt('Weekend or evening days', stepper(a.outOfHoursDays, v => { a.outOfHoursDays = v; changed(); }, 'out of hours days', { step: 0.5 })),
    opt('Extra major rounds', el('span', { class: 'btns' }, price, stepper(a.extraMajorRounds, v => { a.extraMajorRounds = v; changed(); }, 'extra rounds', { step: 1, max: 10 }))),
    opt(`Extra tweaks, per ${RULES.minorBatchSize}`, stepper(a.extraMinorBatches, v => { a.extraMinorBatches = v; changed(); }, 'tweak batches', { step: 1, max: 50 })),
    opt('Extra formats', stepper(a.extraFormats, v => { a.extraFormats = v; changed(); }, 'extra formats', { step: 1, max: 100 })),
  );
}

function drawPass() {
  const list = $('passList'); list.replaceChildren();
  q.addons.passThrough.forEach((p, i) => list.append(el('div', { class: 'pass' },
    el('input', { value: p.item, placeholder: 'Stock, fonts, print', 'aria-label': 'Cost item', oninput: e => { p.item = e.target.value; changed(); } }),
    el('input', { type: 'number', min: 0, step: 1, value: p.cost || '', placeholder: '£', 'aria-label': 'Cost in pounds', oninput: e => { p.cost = Number(e.target.value) || 0; changed(); } }),
    el('button', { type: 'button', class: 'x', 'aria-label': 'Remove cost', onclick: () => { q.addons.passThrough.splice(i, 1); drawPass(); changed(); } }, '×'))));
}
$('addPass').addEventListener('click', () => {
  q.addons.passThrough.push({ item: '', cost: 0 }); drawPass();
  $('passList').querySelector('.pass:last-child input')?.focus();
});

/* ---------- totals (hero on the Job view) ---------- */
function heroLines(c) {
  const max = Math.max(c.days.high, 1);
  const line = (label, value, frac) => el('div', { class: 'line' }, el('div', { class: 'lv' }, el('span', {}, label), el('span', {}, value)), el('span', { class: 'bar' }, el('b', { style: `width:${Math.max(2, frac * 100)}%` })));
  return [
    line('Low', dayText(c.days.low), c.days.low / max),
    line('High', dayText(c.days.high), 1),
    c.monthly ? el('div', { class: 'lv' }, el('span', {}, 'Monthly'), el('span', {}, `${money(c.monthly)} a month`)) : null,
  ].filter(Boolean);
}
const rowValue = r => (r.low === 0 && r.high === 0 && r.monthly ? `${money(r.monthly)} a month` : range(r.low, r.high));
function drawTotals() {
  const c = compute(q);
  if ($('view-tasks').hidden) return;
  $('heroLines').replaceChildren(...heroLines(c));
  $('heroFig').replaceChildren(rangeFig(c));
  for (const n of document.querySelectorAll('[data-prod]')) {
    const r = c.rows.find(x => x.kind === 'product' && x.id === n.dataset.prod);
    n.textContent = r ? rowValue(r) : '';
  }
  const o = c.rows.find(x => x.kind === 'other'), on = document.querySelector('[data-other]');
  if (on) on.textContent = o ? range(o.low, o.high) : '';
}
const rangeFig = c => (c.agreed != null
  ? el('div', {}, money(c.agreed), el('small', {}, `Agreed price · worked out at ${money(c.worked.low)}–${money(c.worked.high).slice(1)}`))
  : el('div', {}, c.low === c.high ? money(c.low) : `${money(c.low)}–${money(c.high).slice(1)}`, el('small', {}, 'Rounded to £50')));
const daysRange = d => (Math.abs(d[0] - d[1]) < 1e-9 ? dayText(d[0]) : `${+d[0].toFixed(1)}–${dayText(+d[1].toFixed(1))}`);

/* ---------- quote ---------- */
const STATUS = [{ label: 'Draft', value: 'draft' }, { label: 'Sent', value: 'sent' }, { label: 'Agreed', value: 'agreed' }];
function drawQuote() {
  const c = compute(q);
  $('qTitle').textContent = q.project || 'Quote';
  $('statusTog').replaceChildren(toggle(STATUS, q.status, v => { q.status = v; changed(); }, 'Status', 'var(--mint)'));
  const lines = [];
  if (q.client) lines.push(el('p', {}, q.client));
  if (q.summary) lines.push(el('p', {}, q.summary));
  lines.push(...heroLines(c));
  $('qLines').replaceChildren(...lines);
  $('qFig').replaceChildren(rangeFig(c));

  const nm = names();
  const meta = r => [r.days && (r.days[1] > 0) ? daysRange(r.days) : '', r.kind === 'pass' ? 'At cost + 10%' : '', r.monthly && (r.low || r.high) ? `+ ${money(r.monthly)} a month` : ''].filter(Boolean).join(' · ');
  $('qRows').replaceChildren(...c.rows.map(r => el('div', { class: 'row' },
    el('span', { class: 'n' }, rowLabel(r, nm), r.reason ? el('small', {}, r.reason) : null),
    el('span', { class: 'm' }, meta(r)),
    el('span', { class: 'v' }, rowValue(r)))),
    el('div', { class: 'row total' }, el('span', { class: 'n' }, 'Total'), el('span', { class: 'm' }, 'Rounded to £50'), el('span', { class: 'v' }, range(c.low, c.high))),
    c.monthly ? el('div', { class: 'row total' }, el('span', { class: 'n' }, 'Monthly'), el('span', { class: 'm' }, 'Billed separately'), el('span', { class: 'v' }, `${money(c.monthly)} a month`)) : null);

  $('qIncluded').replaceChildren(el('ul', { class: 'plain' },
    q.deliverables.map(d => el('li', {}, d)),
    el('li', {}, `${RULES.majorRoundsIncluded} major amend rounds`),
    el('li', {}, `${RULES.minorTweaksIncluded} minor tweaks`),
    q.assumptions.map(d => el('li', {}, d))));
  $('qExcluded').replaceChildren(el('ul', { class: 'plain' },
    q.exclusions.length ? q.exclusions.map(d => el('li', {}, d)) : el('li', {}, 'Nothing listed'),
    el('li', {}, `Extra major rounds £${RULES.extraRoundMin}–${RULES.extraRoundMax}`),
    el('li', {}, `Extra tweaks £${RULES.minorBatchPrice} per ${RULES.minorBatchSize}`)));
}

$('copyBtn').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(quoteText(q, undefined, names())); say('Copied'); }
  catch { say('Copy blocked by the browser'); }
});
$('saveBtn').addEventListener('click', () => save(true));

/* ---------- invoice ---------- */
// The invoice is priced from each task's actualDays (stored on the quote) and is
// frozen by the server when the PDF is made. Monthly figures are billed separately.
let invoices = [];
let invKind = 'full', depPct = 50;
const KIND_OPTS = [{ label: 'Full', value: 'full' }, { label: 'Deposit', value: 'deposit' }, { label: 'Final', value: 'final' }];
const quoteDeposits = () => invoices.filter(i => i.quoteId === q.id && i.kind === 'deposit').sort((a, b) => a.number - b.number);
const actualOf = t => (t.actualDays != null ? toHalf(t.actualDays) : toHalf(t.lowDays));

async function openInvoice() {
  try { invoices = await (await fetch('/api/invoices')).json(); } catch { invoices = []; }
  // A quote with a deposit already invoiced opens on Final; otherwise Final would just be Full.
  invKind = quoteDeposits().length ? (invKind === 'deposit' ? 'deposit' : 'final') : (invKind === 'final' ? 'full' : invKind);
  $('clientAddress').value = q.clientAddress || '';
  $('poRef').value = q.poRef || '';
  drawInvoice(); drawInvoiceList(); loadSettings();
}

function drawInvoice() {
  $('iTitle').textContent = q.project || 'Invoice';
  $('kindTog').replaceChildren(toggle(KIND_OPTS, invKind, v => { invKind = v; drawInvoice(); }, 'Invoice type', 'var(--pist)'));
  const box = $('actuals');
  if (!q.tasks.length) {
    box.replaceChildren(el('p', { class: 'empty' }, 'Open a quote from Saved, or build one in Job'));
  } else if (invKind === 'deposit') {
    box.replaceChildren(el('div', { class: 'opt' }, el('span', {}, 'Deposit, % of the quoted low total'),
      stepper(depPct, v => { depPct = v; drawInvoiceFigures(); }, 'deposit percent', { step: 5, min: 5, max: 100, fmt: v => `${v}%` })));
  } else {
    const nm = names();
    const groups = [...q.products.map(p => ({ id: p.id, label: nm[p.id] })), { id: '', label: 'Kick-off and other work' }];
    box.replaceChildren(el('div', { class: 'stage' }, el('div', { class: 'head' }, el('span', { class: 'pill' }, 'Days actually worked')),
      groups.flatMap(g => {
        const ts = q.tasks.filter(t => (g.id ? t.product === g.id : !owned(t)));
        if (!ts.length) return [];
        return [el('p', { class: 'grp' }, g.label), ...ts.map(t => el('div', { class: 'task' },
          el('span', { class: 'name' }, t.name || 'Task'),
          stepper(actualOf(t), v => { t.actualDays = v; changed(); drawInvoiceFigures(); }, `days on ${t.name || 'task'}`, { step: 0.5, min: 0.5, fmt: v => v.toFixed(1) }),
          el('span', { class: 'was' }, `quoted ${toHalf(t.lowDays).toFixed(1)}`)))];
      })));
  }
  drawInvoiceFigures();
}

function previewInvoice() {
  return invoiceLines(q, names(), { kind: invKind, depositPct: depPct, deposits: quoteDeposits() });
}
function drawInvoiceFigures() {
  const inv = previewInvoice();
  const c = compute(q);
  $('iFig').replaceChildren(el('div', {}, money(inv.total), el('small', {}, KIND_TITLE[invKind])));
  const lv = (a, b) => el('div', { class: 'line' }, el('div', { class: 'lv' }, el('span', {}, a), el('span', {}, b)));
  $('iLines').replaceChildren(...[
    lv('Quoted', range(c.low, c.high)),
    invKind !== 'deposit' ? lv('Worked', dayText(+inv.days.toFixed(1))) : null,
    quoteDeposits().length ? lv('Deposits', quoteDeposits().map(d => d.id).join(', ')) : null,
    c.monthly ? lv('Monthly', 'Billed separately') : null,
  ].filter(Boolean));
  $('iRows').replaceChildren(
    ...inv.lines.map(l => el('div', { class: 'row' }, el('span', { class: 'n' }, l.label, l.detail ? el('small', {}, l.detail) : null), el('span', { class: 'v' }, money(l.amount)))),
    ...(inv.less.length ? [el('div', { class: 'row' }, el('span', { class: 'n' }, 'Subtotal'), el('span', { class: 'v' }, money(inv.subtotal))),
      ...inv.less.map(l => el('div', { class: 'row' }, el('span', { class: 'n' }, l.label), el('span', { class: 'v' }, `−${money(l.amount)}`)))] : []),
    el('div', { class: 'row total' }, el('span', { class: 'n' }, 'Total due'), el('span', { class: 'v' }, money(inv.total))));
}

$('clientAddress').addEventListener('input', e => { q.clientAddress = e.target.value; changed(); });
$('poRef').addEventListener('input', e => { q.poRef = e.target.value; changed(); });

$('issueBtn').addEventListener('click', async () => {
  if (!q.tasks.length) { say('No quote open'); return; }
  const inv = previewInvoice();
  if (!confirm(`Make ${KIND_TITLE[invKind].toLowerCase()} for ${money(inv.total)}? It takes the next invoice number and can't be edited after.`)) return;
  const btn = $('issueBtn'); btn.disabled = true; say('Making the PDF', true);
  try {
    await save();
    const r = await fetch('/api/invoices', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ quoteId: q.id, kind: invKind, depositPct: depPct }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    say(`${d.id} made`);
    if (invKind === 'deposit') invKind = 'final';
    await openInvoice();
    location.href = `/api/invoices/${d.id}/pdf`;
  } catch (e) { say(e.message || 'That failed'); if (/details/i.test(e.message)) $('settingsBox').open = true; }
  finally { btn.disabled = false; }
});

function drawInvoiceList() {
  const today = new Date().toLocaleDateString('en-CA');
  $('invRows').replaceChildren(...(invoices.length ? [el('span', { class: 'pill' }, 'Invoices'), ...invoices.map(i => {
    const overdue = i.status !== 'paid' && i.dueAt < today;
    const label = i.status === 'paid' ? 'Paid' : overdue ? 'Overdue' : 'Unpaid';
    return el('div', { class: 'row inv-row' },
      el('span', { class: 'n' }, `${i.id} · ${[i.project, i.client].filter(Boolean).join(', ') || 'Untitled'}`, el('small', {}, `${KIND_TITLE[i.kind]}, ${i.status === 'paid' ? 'paid' : `due ${longDate(i.dueAt)}`}`)),
      el('button', { type: 'button', class: `chip ${overdue ? 'overdue' : i.status}`, 'aria-label': `${label}. Mark ${i.status === 'paid' ? 'unpaid' : 'paid'}`,
        onclick: async () => { await fetch(`/api/invoices/${i.id}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: i.status === 'paid' ? 'unpaid' : 'paid' }) }); await openInvoice(); } }, label),
      el('span', { class: 'v' }, money(i.total)),
      el('a', { class: 'btn', href: `/api/invoices/${i.id}/pdf` }, 'PDF'));
  })] : []));
}

const SETTING_NAMES = ['name', 'tradingName', 'address', 'email', 'termsDays', 'accountName', 'sortCode', 'accountNumber', 'nextNumber'];
async function loadSettings() {
  try {
    const s = await (await fetch('/api/settings')).json();
    const form = $('settingsForm');
    for (const k of SETTING_NAMES) { const f = form.querySelector(`[name="${k}"]`); if (f && document.activeElement !== f) f.value = s[k] ?? ''; }
    if (!s.name) $('settingsBox').open = true;
  } catch {}
}
$('settingsSave').addEventListener('click', async () => {
  const form = $('settingsForm');
  const s = Object.fromEntries(SETTING_NAMES.map(k => [k, form.querySelector(`[name="${k}"]`).value]));
  try {
    const r = await fetch('/api/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(s) });
    if (!r.ok) throw new Error();
    say('Details saved'); loadSettings();
  } catch { say('Details not saved'); }
});

/* ---------- saved ---------- */
async function drawSaved() {
  const box = $('savedRows');
  try {
    const items = await (await fetch('/api/quotes')).json();
    box.replaceChildren(...(items.length ? items.map(it => el('div', {
      class: 'row', role: 'button', tabindex: 0,
      onclick: () => load(it.id), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); load(it.id); } },
    },
    el('span', { class: 'n' }, [it.project || 'Untitled', it.client].filter(Boolean).join(', ')),
    el('span', { class: `chip ${it.status}` }, STATUS.find(s => s.value === it.status)?.label || 'Draft'),
    el('span', { class: 'v' }, it.low != null ? range(it.low, it.high) : '—'))) : [el('p', { class: 'empty' }, 'No saved quotes')]));
  } catch { box.replaceChildren(el('p', { class: 'empty' }, 'Could not load quotes')); }
}
/* ---------- briefs inbox ---------- */
async function drawBriefs() {
  let list = [];
  try { list = await (await fetch('/api/briefs')).json(); } catch { /* no inbox: hide it */ }
  $('briefsBox').hidden = !list.length;
  $('briefsList').replaceChildren(...list.map(b => el('li', {},
    el('span', { class: 't' }, [b.client, b.project].filter(Boolean).join(' · ') || b.title,
      el('small', {}, [b.source, b.date || b.added.slice(0, 10), b.deadline && `due ${b.deadline}`].filter(Boolean).join(' · ')),
      el('small', {}, b.preview)),
    el('button', { type: 'button', class: 'btn', onclick: async e => {
      e.target.disabled = true;
      try {
        const r = await fetch(`/api/briefs/${encodeURIComponent(b.name)}/quote`, { method: 'POST' });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        await load(d.id); drawBriefs(); show('tasks'); say('Draft quote made from the brief');
      } catch (err) { say(err.message || 'That failed'); e.target.disabled = false; }
    } }, 'Quote it'))));
}

async function load(id) {
  if (dirty) await save();
  try {
    const r = await fetch(`/api/quotes/${id}`); if (!r.ok) throw new Error();
    q = { ...newQuote(), ...(await r.json()) }; q.addons = { ...emptyAddons(), ...q.addons };
    dirty = false; fillBrief(); show('quote');
    try { localStorage.setItem('pricer:last', q.id); } catch {}
  } catch { say('Could not open that quote'); }
}
$('newBtn').addEventListener('click', async () => { if (dirty) await save(); q = newQuote(); dirty = false; fillBrief(); show('brief');
  try { localStorage.removeItem('pricer:last'); } catch {} });
addEventListener('beforeunload', e => { if (dirty) { save(); e.preventDefault(); } });

/* ---------- start ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
(async () => {
  try { const s = await (await fetch('/api/status')).json(); claudeOn = s.claude; } catch { claudeOn = false; }
  try { cat = await (await fetch('/api/catalogue')).json(); } catch { say('Could not load the products'); }
  drawBriefs();
  const p = $('parseBtn');
  p.disabled = !claudeOn;
  if (!claudeOn) { p.title = 'Needs the Claude desktop app on this Mac, signed in'; p.classList.remove('primary'); $('blankBtn').classList.add('primary'); }
  // Reopen the quote you were last on (per device; the quote itself lives on the server).
  // ?quote=<id> opens that quote (the notch's quick quote sends you here), else the last one.
  let last = new URLSearchParams(location.search).get('quote');
  if (last) { try { localStorage.setItem('pricer:last', last); } catch {} history.replaceState(null, '', `/${location.hash}`); }
  else { try { last = localStorage.getItem('pricer:last'); } catch {} }
  if (last) {
    try { const r = await fetch(`/api/quotes/${last}`); if (r.ok) { q = { ...newQuote(), ...(await r.json()) }; q.addons = { ...emptyAddons(), ...q.addons }; fillBrief(); } } catch {}
  }
  const v = location.hash.slice(1);
  show(VIEWS.includes(v) ? v : 'brief');
})();
addEventListener('hashchange', () => { const v = location.hash.slice(1); if (VIEWS.includes(v) && $(`view-${v}`).hidden) show(v); });
