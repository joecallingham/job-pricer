// "Price the brief" through the Claude CLI, with a stand-in CLI so no sign-in or credit is used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readCliResult, cliArgs, parseBrief } from '../src/parse.mjs';

const answer = {
  summary: 'Merch for a gym', client: 'Rebuild', project: 'Merch', deadline: '',
  deliverables: ['8 garment graphics'], products: [{ id: 'nope', count: 2, reason: 'off-catalogue, dropped' }, { id: 'tee', count: 6, reason: 'x3 mens, x3 womens' }],
  extraTasks: [{ stage: 'design', name: 'Extra graphic', lowDays: 1.2 }],
  assumptions: [], exclusions: [],
  addons: { rush: false, rushReason: '', outOfHoursDays: 0, usagePct: 0, usageReason: '', sourceFiles: false, extraFormats: 0, passThrough: [] },
};

test('signed out says how to sign in', () => {
  const out = JSON.stringify({ type: 'result', is_error: true, result: 'Not logged in · Please run /login' });
  assert.throws(() => readCliResult(0, out), e => e.status === 401 && /Sign in once from Avg Notch/.test(e.message));
});

test('structured output is used, and cleaned like the API answer', () => {
  const r = readCliResult(0, JSON.stringify({ type: 'result', is_error: false, result: '', structured_output: answer, modelUsage: { 'claude-opus-5-5': {} } }));
  assert.equal(r.model, 'claude-opus-5-5');
  assert.equal(r.data.client, 'Rebuild');
});

test('a JSON answer in the text (fenced) is read too', () => {
  const r = readCliResult(0, JSON.stringify({ type: 'result', is_error: false, result: '```json\n' + JSON.stringify(answer) + '\n```' }));
  assert.equal(r.data.project, 'Merch');
});

test('the CLI runs with no tools, no user settings, no MCP and nothing saved', () => {
  const a = cliArgs();
  assert.equal(a[a.indexOf('--tools') + 1], '');
  assert.equal(a[a.indexOf('--setting-sources') + 1], 'project');
  for (const f of ['-p', '--strict-mcp-config', '--no-session-persistence', '--json-schema', '--system-prompt']) assert.ok(a.includes(f), f);
});

test('parseBrief end to end through a stand-in CLI', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'fakeclaude-'));
  const bin = join(dir, 'claude');
  writeFileSync(bin, `#!/bin/sh\ncat > /dev/null\n[ -n "$ANTHROPIC_API_KEY" ] && { echo '{"is_error":true,"result":"key leaked"}'; exit 0; }\necho '${JSON.stringify({ type: 'result', is_error: false, structured_output: answer })}'\n`);
  chmodSync(bin, 0o755);
  process.env.CLAUDE_BIN = bin;
  process.env.ANTHROPIC_API_KEY = 'x'; // set, but via: 'cli' must not pass it on
  try {
    const r = await parseBrief('X3 tees, x2 hoodies for Rebuild', { via: 'cli' });
    assert.equal(r.via, 'cli');
    assert.deepEqual(r.products, [{ id: 'tee', count: 6, reason: 'x3 mens, x3 womens' }]); // unknown product id dropped
    assert.equal(r.extraTasks[0].lowDays, 1); // 1.2 rounds to the nearest half day
  } finally { delete process.env.CLAUDE_BIN; delete process.env.ANTHROPIC_API_KEY; }
});
