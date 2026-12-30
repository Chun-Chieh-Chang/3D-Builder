/** docs/mcp-agent-guide.md stays true: every tool it names exists, and its example, call by call, builds what it says. */
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { PLATE_WITH_HOLE } from '../src/examples';
import { CadSession } from '../src/session';
import { callTool, TOOLS } from '../src/server';

let root: string;
let session: CadSession;
let guide: string;
const text = (r: CallToolResult) => (r.content.find((c) => c.type === 'text') as { text: string }).text;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), '3db-agent-guide-'));
  session = await CadSession.create({ root, locale: 'zh-TW' });
  guide = await readFile(new URL('../../../docs/mcp-agent-guide.md', import.meta.url), 'utf8');
});
afterAll(async () => {
  session?.dispose();
  await rm(root, { recursive: true, force: true });
});

it('every tool it names exists', () => {
  const known = new Set(TOOLS.map((t) => t.name));
  const named = [...new Set([...guide.matchAll(/\b(?:(?:assembly|drawing|part|cad|render|query|export|live|session|command)_[a-z0-9_]+|apply_commands|undo)\b/g)].map((m) => m[0]))];
  expect(named.length).toBeGreaterThan(15);
  expect(named.filter((n) => !known.has(n))).toEqual([]);
});

it('the example runs as written', async () => {
  const steps = [...guide.replaceAll('\r\n', '\n').matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => JSON.parse(m[1]!) as { tool: string; arguments: Record<string, unknown> });
  expect(steps.length).toBeGreaterThan(10);
  const run = async (tool: string, args: Record<string, unknown>) => {
    const result = await callTool(session, tool, args);
    expect(result.isError, `${tool}: ${text(result)}`).toBeFalsy();
    return JSON.parse(text(result));
  };
  for (const { tool, arguments: args } of steps) {
    if (typeof args.commands === 'string') args.commands = PLATE_WITH_HOLE;
    const answer = await run(tool, args);
    if (tool === 'apply_commands') expect(answer.after.mass.volume).toBeCloseTo(23214.6, 1);
    if (tool === 'drawing_create') {
      expect(answer.drawing.checks).toMatchObject({ coverage: { complete: true }, clutter: { count: 0 }, text: { outOfRange: [] }, failed: [], outside: 0 });
      // a machine without a Chinese font (the Ubuntu runner) says so, as the guide tells
      const { glyphs } = answer.drawing.checks;
      if (glyphs.cjk) expect(glyphs.missing, glyphs.font ?? '').toEqual([]);
      else expect(glyphs.missing).not.toEqual([]);
    }
    if (tool === 'assembly_apply_commands') {
      const { dry_run: _trial, ...kept } = args;
      for (const report of [answer, await run(tool, kept)]) {
        expect(report.valid).toBe(true);
        expect(report.mates.map((m: { status: string }) => m.status)).toEqual(['ok', 'ok']);
        for (const v of report.components[1].pose.position) expect(v).toBeCloseTo(0, 6);
        expect(report.interference).toMatchObject({ status: 'clear' });
      }
    }
  }
  for (const file of ['plate.3dbx', 'plate.pdf', 'pin.3dbx', 'jig.3dba', 'jig.step']) expect(existsSync(join(root, file)), file).toBe(true);
}, 120_000);
