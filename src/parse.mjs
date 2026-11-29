// Brief → deliverables, how many of each, and extras. Server side only. Two ways to reach Claude, no account needed by default:
// Joe's signed-in Claude CLI (the desktop app's bundled one, like Avg Notch's inbox.py), or the API if a key is set.
import Anthropic from '@anthropic-ai/sdk';
import { readFileSync, accessSync, constants, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { STAGES, STAGE_IDS, RULES, toHalf } from './pricing.js';
import { catalogueForPrompt, findProduct, clampCount } from './catalogue.js';

const CATALOGUE = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
const PRODUCT_IDS = CATALOGUE.products.map(p => p.id);

export const MODEL = 'claude-opus-5-5';
const CLI_MODEL = 'opus';

const str = { type: 'string' };
const strs = { type: 'array', items: str };

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'client', 'project', 'deadline', 'deliverables', 'products', 'extraTasks', 'assumptions', 'exclusions', 'addons'],
  properties: {
    summary: str, client: str, project: str, deadline: str,
    deliverables: strs,
    products: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['id', 'count', 'reason'],
        properties: { id: { type: 'string', enum: PRODUCT_IDS }, count: { type: 'integer' }, reason: str },
      },
    },
    extraTasks: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['stage', 'name', 'lowDays'],
        properties: { stage: { type: 'string', enum: STAGE_IDS }, name: str, lowDays: { type: 'number' } },
      },
    },
    assumptions: strs,
    exclusions: strs,
    addons: {
      type: 'object', additionalProperties: false,
      required: ['rush', 'rushReason', 'outOfHoursDays', 'usagePct', 'usageReason', 'sourceFiles', 'extraFormats', 'passThrough'],
      properties: {
        rush: { type: 'boolean' }, rushReason: str,
        outOfHoursDays: { type: 'number' },
        usagePct: { type: 'integer', enum: RULES.usagePcts }, usageReason: str,
        sourceFiles: { type: 'boolean' },
        extraFormats: { type: 'integer' },
        passThrough: {
          type: 'array',
          items: { type: 'object', additionalProperties: false, required: ['item', 'cost'], properties: { item: str, cost: { type: 'number' } } },
        },
      },
    },
  },
};

const SYSTEM = `You price freelance design jobs for Joe Callingham (Average Joe studio), a UK designer and art director. You are given a brief, a client conversation or a list of demands. Return the job as structured data; Joe edits it before anything goes to the client.

Products
Joe prices by deliverable: each one below is either per piece (a time for one, multiplied by how many) or once per job. The times are Joe's own and don't include changes; the tool adds amends, project management, contingency and one kick-off per job, so never add those separately. The id comes first:
${catalogueForPrompt(CATALOGUE)}

- products: every deliverable the brief needs, with count = how many pieces (6 tees, 3 mesh banners, 10 slides) and a one-line reason pointing to the brief. Use 1 for once-per-job items. Count front and back prints, or each design, as separate pieces only when the brief says so. When the brief gives no number, use the smallest count that fits and say so in assumptions.
- The "Every job" items (research, moodboard, presenting, print-ready files, proofs, exports, site visit…) only when the brief needs them: print-ready files for anything printed, a site visit for signs or shopfronts that need measuring.
- extraTasks: only work that no deliverable covers. Stages: ${STAGES.map(s => `${s.id} (${s.name})`).join(', ')}. lowDays is the honest time if everything goes smoothly, in half days. Usually empty.
- Name extra tasks in a few plain words a client understands.

Deliverables, assumptions and exclusions
- deliverables: what the client receives, one line each.
- assumptions: anything implied but not stated (social crops, print-ready files, who supplies copy and photos, number of routes, file formats). Short lines.
- exclusions: what is not in the price (copywriting, photography, printing, media buying, web build) when the brief could be read to include it.

Add-ons: set only when the brief calls for them, with a one-line reason quoting or pointing to the brief.
- rush: true if the deadline leaves under 5 working days.
- outOfHoursDays: days the client needs worked at weekends or evenings; 0 otherwise.
- usagePct: advertising usage. 0 for no paid advertising use, 20 local, 30 regional, 40 national, 50 global or multi-market.
- sourceFiles: true if the client asks for working or source files (layered PSD, AI, Figma, open files).
- extraFormats: extra formats or sizes beyond the main set, only if the brief lists them as extras.
- passThrough: stock, fonts, printing, travel the job needs, with your best estimate of cost in pounds; empty if none.

Other fields: summary is one sentence of the job as you understand it. client and project are names from the brief, or "". deadline is the deadline as written, or "".

Be realistic, not generous: Joe tends to under-price. If the brief is too thin to price, still pick your best products and say what you assumed.`;

let client;
const getClient = () => (client ??= new Anthropic()); // reads ANTHROPIC_API_KEY

const hasApiKey = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

const runnable = p => { try { accessSync(p, constants.X_OK); return true; } catch { return false; } };

/** The Claude CLI: a claude on PATH-like spots first, else the newest one bundled with the desktop app. */
export function claudeBin() {
  if (process.env.CLAUDE_BIN) return runnable(process.env.CLAUDE_BIN) ? process.env.CLAUDE_BIN : null;
  const h = homedir();
  for (const c of [join(h, '.local/bin/claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude', join(h, '.claude/local/claude')]) if (runnable(c)) return c;
  const root = join(h, 'Library/Application Support/Claude/claude-code');
  const ver = v => v.split('.').map(Number);
  const newer = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
  let vers = [];
  try { vers = readdirSync(root).filter(v => /^\d+(\.\d+)*$/.test(v)).sort(newer).reverse(); } catch { return null; }
  for (const v of vers) {
    let hashes = [];
    try { hashes = readdirSync(join(root, v)); } catch { continue; }
    for (const hsh of hashes) { const b = join(root, v, hsh, 'claude.app/Contents/MacOS/claude'); if (runnable(b)) return b; }
  }
  return null;
}

/** How briefs are read: 'api' when a key is set, else 'cli' when the CLI is there, else null. */
export const parser = () => (hasApiKey() ? 'api' : claudeBin() ? 'cli' : null);
export const hasKey = () => parser() !== null; // kept for /api/status: "can Price the brief"

export class ParseError extends Error {
  constructor(message, status = 502) { super(message); this.status = status; }
}

const userMessage = brief => `Today is ${new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.\n\n${brief}`;

export async function parseBrief(brief, { via = parser() } = {}) {
  if (!brief || !brief.trim()) throw new ParseError('Paste a brief first', 400);
  if (!via) throw new ParseError('Claude isn\'t on this Mac. Install the Claude desktop app and sign in (Avg Notch has a Sign in button)', 503);
  const out = via === 'api' ? await viaApi(brief) : await viaCli(brief);
  return { ...clean(out.data), usage: out.usage, model: out.model, via };
}

async function viaApi(brief) {
  let res;
  try {
    res = await getClient().beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'high', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      // The date goes in the message, not the system prompt, so rush can be judged against the deadline.
      messages: [{ role: 'user', content: userMessage(brief) }],
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new ParseError('The API key was rejected', 401);
    if (err instanceof Anthropic.RateLimitError) throw new ParseError('Rate limited. Try again in a minute', 429);
    if (err instanceof Anthropic.APIConnectionError) throw new ParseError('Could not reach Claude', 502);
    if (err instanceof Anthropic.APIError && /credit balance/i.test(err.message)) throw new ParseError('The Anthropic account is out of credit. Top up in the Console', 402);
    if (err instanceof Anthropic.APIError) throw new ParseError(`Claude error ${err.status}: ${err.message}`, 502);
    throw err;
  }

  if (res.stop_reason === 'refusal') throw new ParseError('Claude declined this brief', 422);
  if (res.stop_reason === 'max_tokens') throw new ParseError('The answer was cut off. Try a shorter brief', 502);

  const text = res.content.filter(b => b.type === 'text').map(b => b.text).join('');
  return { data: readJson(text), usage: res.usage, model: res.model };
}

/** Args for the CLI: no tools, no hooks or user settings, no MCP, nothing saved. */
export const cliArgs = () => ['-p', '--model', CLI_MODEL, '--tools', '', '--setting-sources', 'project', '--strict-mcp-config',
  '--no-session-persistence', '--output-format', 'json', '--system-prompt', SYSTEM, '--json-schema', JSON.stringify(SCHEMA)];

async function viaCli(brief, { bin = claudeBin(), timeoutMs = 300_000 } = {}) {
  if (!bin) throw new ParseError('Claude CLI not found', 503);
  const cwd = mkdtempSync(join(tmpdir(), 'pricer-')); // an empty folder, so no project settings or CLAUDE.md are picked up
  try {
    const { code, stdout, stderr } = await run(bin, cliArgs(), userMessage(brief), cwd, timeoutMs);
    return readCliResult(code, stdout, stderr);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}

function run(bin, args, input, cwd, timeoutMs) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN; // the CLI uses Joe's sign-in, never a stray key
    const p = spawn(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { p.kill('SIGTERM'); reject(new ParseError('Claude took too long. Try again', 504)); }, timeoutMs);
    p.stdout.on('data', d => { stdout += d; });
    p.stderr.on('data', d => { stderr += d; });
    p.on('error', err => { clearTimeout(timer); reject(new ParseError(`Could not start Claude: ${err.message}`, 502)); });
    p.on('close', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    p.stdin.end(input);
  });
}

/** The CLI's --output-format json result → { data, usage, model }, or a ParseError a person can act on. */
export function readCliResult(code, stdout, stderr = '') {
  let r = null;
  try { r = JSON.parse(stdout); } catch { /* not JSON: fall through to the text checks */ }
  const said = `${r?.result ?? ''} ${stdout} ${stderr}`;
  if (/not logged in|\/login|please run .*login/i.test(said)) throw new ParseError('Claude is signed out. Sign in once from Avg Notch (or run `claude auth login`), then try again', 401);
  if (/usage limit|rate limit/i.test(said)) throw new ParseError('Claude\'s usage limit is reached. Try again later', 429);
  if (!r) throw new ParseError(code ? `Claude CLI failed (exit ${code})` : 'Claude returned something unreadable', 502);
  if (r.is_error) throw new ParseError(`Claude error: ${String(r.result || r.subtype || 'unknown').slice(0, 200)}`, 502);
  const data = r.structured_output && typeof r.structured_output === 'object' ? r.structured_output : readJson(String(r.result || ''));
  return { data, usage: r.usage, model: Object.keys(r.modelUsage || {})[0] || CLI_MODEL };
}

function readJson(text) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { /* try the outermost braces */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* fall through */ } }
  throw new ParseError('Claude returned something unreadable', 502);
}

// Never trust model output blindly: fix units and drop anything off-schema.
function clean(d) {
  const s = x => (typeof x === 'string' ? x.trim() : '');
  const list = x => (Array.isArray(x) ? x.map(s).filter(Boolean) : []);
  const a = d.addons || {};
  return {
    summary: s(d.summary), client: s(d.client), project: s(d.project), deadline: s(d.deadline),
    deliverables: list(d.deliverables),
    products: (Array.isArray(d.products) ? d.products : [])
      .filter((p, i, all) => PRODUCT_IDS.includes(p.id) && all.findIndex(x => x.id === p.id) === i)
      .map(p => ({ id: p.id, count: Math.max(1, clampCount(findProduct(CATALOGUE, p.id), p.count)), reason: s(p.reason) })),
    extraTasks: (Array.isArray(d.extraTasks) ? d.extraTasks : [])
      .filter(t => STAGE_IDS.includes(t.stage) && s(t.name))
      .map((t, i) => ({ id: `x${i + 1}`, stage: t.stage, name: s(t.name), lowDays: Math.min(60, toHalf(t.lowDays)), highDays: null })),
    assumptions: list(d.assumptions),
    exclusions: list(d.exclusions),
    addons: {
      rush: a.rush === true, rushReason: s(a.rushReason),
      outOfHoursDays: Math.max(0, toHalf(a.outOfHoursDays) * (Number(a.outOfHoursDays) > 0 ? 1 : 0)),
      usagePct: RULES.usagePcts.includes(a.usagePct) ? a.usagePct : 0, usageReason: s(a.usageReason),
      sourceFiles: a.sourceFiles === true,
      extraMajorRounds: 0, extraRoundPrice: null, extraMinorBatches: 0,
      extraFormats: Math.max(0, Math.floor(Number(a.extraFormats) || 0)),
      passThrough: (Array.isArray(a.passThrough) ? a.passThrough : [])
        .filter(p => s(p.item) && Number(p.cost) > 0).map(p => ({ item: s(p.item), cost: Math.round(Number(p.cost)) })),
    },
  };
}
