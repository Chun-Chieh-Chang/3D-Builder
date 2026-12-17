import { beforeAll, describe, expect, it } from 'vitest';
import { parsePart, type PartDoc } from '@3db/model';
import { Regenerator, type RebuildResult } from '@3db/regen';
import { Kernel } from '@3db/kernel';
import { PlaneGcsSolver } from '@3db/sketch';
import { statuses } from '../phase1/builders';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DOC_PATH = resolve(process.cwd(), 'tests/fixtures/t-connector/doc.json');

let kernel: Kernel;
let solver: PlaneGcsSolver;

beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
});

const rebuild = (doc: PartDoc) =>
  new Regenerator(kernel, solver, new Map()).rebuild(doc);

const failures = (r: RebuildResult) => statuses(r).filter((s) => !s.endsWith('=ok'));

describe('t-connector rebuild (ISO 80369-7 Luer)', () => {
  it('rebuilds the fixture document without failures', () => {
    const doc = parsePart(readFileSync(DOC_PATH, 'utf8'));
    const result = rebuild(doc);
    const fail = failures(result);
    const detail = JSON.stringify(
      result.features.map((f) => ({ id: f.id, status: f.status, message: f.message, sketch: f.sketch })),
    );
    try {
      expect(fail).toEqual([]);
    } catch (e) {
      throw new Error(String(e) + '\nFEATURES: ' + detail);
    }
    expect(result.bodies.length).toBeGreaterThan(0);
  });
});
