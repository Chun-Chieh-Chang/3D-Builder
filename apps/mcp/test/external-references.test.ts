/** ADR 0324 slice 4 through the MCP session: a part that refers to another keeps its last lines when it is saved, so it still opens without that file; a lock and a break work there too. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { readPartFile, writePartFile } from '@3db/io';
import type { PartDoc } from '@3db/model';
import { build, circle, extrude, face, front, rectangle, sketch } from '../../../tests/phase1/builders';
import { CadSession } from '../src/session';

let root: string;
let session: CadSession;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), '3db-mcp-external-'));
  session = await CadSession.create({ root });
}, 120_000);
afterAll(async () => {
  session?.dispose();
  if (root) await rm(root, { recursive: true, force: true });
});

const base = build(
  sketch('s', front, rectangle('r', 0, 0, 40, 30)),
  extrude('e', 's', 'boss', { type: 'blind', depth: '12' }),
  sketch('h', face('e:cap:end'), circle('k', 20, 15, 4)),
  extrude('x', 'h', 'cut', { type: 'throughAll' } as never),
);
const cover: PartDoc = {
  ...build(
    sketch('h', front, {
      entities: [{ id: 'c', type: 'point', x: 0, y: 0 }, { id: 'k', type: 'circle', center: 'c', radius: 1, ref: { kind: 'edge', name: '{e:cap:end|x:side:h.k}', external: 'x1' } }],
      constraints: [],
    }),
    extrude('b', 'h', 'boss', { type: 'blind', depth: '10' }),
  ),
  externalRefs: [{ id: 'x1', path: 'base.3dbx', pose: { position: [0, 0, 0], rotation: [0, 0, 0, 1] } }],
};

it('saves the last lines, opens without the other file with a warning that names it, and breaks the reference', async () => {
  await writeFile(join(root, 'base.3dbx'), await writePartFile(base));
  await writeFile(join(root, 'cover.3dbx'), await writePartFile(cover));
  const volume = Math.PI * 16 * 10;
  const first = await session.open('cover.3dbx');
  expect(first.mass, JSON.stringify(first.features)).not.toBeNull();
  expect(first.mass!.volume).toBeCloseTo(volume, 2);
  await session.save('cover.3dbx');
  const saved = (await readPartFile(new Uint8Array(await readFile(join(root, 'cover.3dbx'))))).doc;
  expect(saved.externalRefs![0]!.lastGeometry).toEqual({ 'h:k': { kind: 'circle', c: [20, 15], r: 4 } });

  // a file outside the workspace is never read, and the part still opens with its last lines
  const outside = { ...saved, externalRefs: [{ ...saved.externalRefs![0]!, path: '../base.3dbx' }] };
  await writeFile(join(root, 'outside.3dbx'), await writePartFile(outside));
  const kept = await session.open('outside.3dbx');
  expect(kept.mass!.volume).toBeCloseTo(volume, 2);
  expect(JSON.stringify(kept.features)).toContain('../base.3dbx');

  await rm(join(root, 'base.3dbx'));
  const lost = await session.open('cover.3dbx');
  expect(lost.mass!.volume).toBeCloseTo(volume, 2);
  expect(JSON.stringify(lost)).toContain('base.3dbx');

  await session.apply([{ type: 'breakExternalRef', id: 'x1' }] as never);
  await session.save('cover.3dbx');
  const own = await session.open('cover.3dbx');
  expect(own.mass!.volume).toBeCloseTo(volume, 2);
  expect(JSON.stringify(own)).not.toContain('base.3dbx');
}, 60_000);
