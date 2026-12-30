/**
 * setFixed over the MCP tools holds a component where the mates have put it, as 「固定」 does in the app (2026-12-30). It used to hold it at the
 * placement from before it was mated, so its mates failed and the batch was refused.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { CadSession } from '../src/session';
import { callTool } from '../src/server';

interface Shown { id: string; pose: { position: number[]; rotation: number[] } }
let root: string;
let session: CadSession;
const data = (result: CallToolResult) => JSON.parse((result.content[0] as { text: string }).text);
const call = async (name: string, args = {}) => data(await callTool(session, name, args));
const apply = (commands: object[], more = {}) => call('assembly_apply_commands', { commands, ...more });

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), '3db-assembly-fix-'));
  for (const name of ['locating-plate.3dbx', 'diamond-pin.3dbx']) await writeFile(join(root, name), await readFile(new URL(`../../../tests/golden/${name}`, import.meta.url)));
});
afterAll(() => rm(root, { recursive: true, force: true }));
beforeEach(async () => {
  session?.dispose();
  session = await CadSession.create({ root, locale: 'en' });
});
afterAll(() => session?.dispose());

const face = (component: string, name: string) => ({ component, ref: { kind: 'face', name } });
const mate = (id: string, type: string, align: string, a: object, b: object, more = {}) => ({ type: 'insertMate', mate: { id, name: id, type, align, suppressed: false, a, b, ...more } });
const insert = (id: string, file: string, position: number[], fixed = false) => ({
  type: 'insertComponent', file: { id: file, path: `${file}.3dbx` }, component: { id, file, instance: 1, fixed, placement: { position, rotation: [0, 0, 0, 1] } },
});
/** A plate and a pin dropped well away from the hole the mates then seat it in; the pin can still turn. */
const jig = () => [
  insert('plate', 'locating-plate', [0, 0, 0], true),
  insert('pin', 'diamond-pin', [-30, 40, 12]),
  mate('axis', 'concentric', 'aligned', face('plate', 'cut1:side:sketch2.ci6'), face('pin', 'revolve1:side:sketch1.l3#1')),
  mate('seat', 'coincident', 'antiAligned', face('plate', 'extrude1:cap:end'), face('pin', 'revolve1:side:sketch1.l4')),
];
const FIX = { type: 'setFixed', componentIds: ['pin'], value: true };
const pin = (report: { components: Shown[] }) => report.components.find((c) => c.id === 'pin')!.pose;
const same = (a: Shown['pose'], b: Shown['pose']) => [...a.position, ...a.rotation].forEach((v, i) => expect(v).toBeCloseTo([...b.position, ...b.rotation][i]!, 6));

it('a seated pin is fixed where it is seated, in a batch of its own and in the batch that mates it', async () => {
  const seated = await apply(jig());
  expect(seated).toMatchObject({ valid: true, committed: true });
  expect(pin(seated).position[0]).toBeCloseTo(-40, 6);
  const trial = await apply([FIX], { dry_run: true });
  expect(trial).toMatchObject({ valid: true, committed: false });
  expect((await call('assembly_inspect')).components[1]).toMatchObject({ status: 'under' });
  const fixed = await apply([FIX]);
  expect(fixed, JSON.stringify(fixed)).toMatchObject({ valid: true, committed: true });
  expect(fixed.components[1]).toMatchObject({ id: 'pin', status: 'fixed' });
  same(pin(fixed), pin(seated));

  session.dispose();
  session = await CadSession.create({ root, locale: 'en' });
  const once = await apply([...jig(), FIX]);
  expect(once, JSON.stringify(once)).toMatchObject({ valid: true, committed: true });
  same(pin(once), pin(seated));
});

it('a component with no mates, one placed just before, and one let go keep their placement', async () => {
  const there = { position: [10, 20, 30], rotation: [0, 0, 0, 1] };
  const alone = await apply([insert('pin', 'diamond-pin', [1, 2, 3]), { type: 'setPlacements', placements: [{ componentId: 'pin', placement: there }] }, FIX]);
  expect(alone).toMatchObject({ valid: true, committed: true });
  expect(pin(alone)).toEqual(there);
  const loose = await apply([{ ...FIX, value: false }]);
  expect(loose).toMatchObject({ valid: true, committed: true });
  expect(pin(loose)).toEqual(there);
});

it('mates that do not hold before it refuse the batch and say so; the assembly is left as it was', async () => {
  const seated = await apply(jig());
  const against = mate('off', 'distance', 'antiAligned', face('plate', 'extrude1:cap:end'), face('pin', 'revolve1:side:sketch1.l4'), { value: '5' });
  const refused = await callTool(session, 'assembly_apply_commands', { commands: [against, FIX] });
  expect(refused.isError).toBe(true);
  expect(data(refused)).toMatchObject({ valid: false, committed: false });
  expect(data(refused).error).toMatch(/commands\[1\] \(setFixed\)/);
  expect(data(refused).mates.find((m: { id: string }) => m.id === 'off').status).toBe('conflict');
  const after = await call('assembly_inspect');
  expect(after.mates).toHaveLength(2);
  expect(after.components[1]).toMatchObject({ status: 'under' });
  same(pin(after), pin(seated));
});
