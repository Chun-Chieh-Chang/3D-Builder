import { beforeAll, describe, expect, it } from 'vitest';
import { parsePart, type PartDoc } from '@3db/model';
import { Regenerator, type RebuildResult } from '@3db/regen';
import { Kernel } from '@3db/kernel';
import { PlaneGcsSolver } from '@3db/sketch';
import { statuses } from '../phase1/builders';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * T connector A01-210-111: female Luer lock lugs per ISO 80369-7:2021 Table B.6 (variant A) and the 0.2 fillet on the outer corner of the
 * x = 12.51 shoulder. Every number below is measured from the kernel mesh of the rebuilt body (AGENTS.md §2.1 item 4), not taken from the document.
 */
const DOC_PATH = resolve(process.cwd(), 'tests/fixtures/t-connector/doc.json');
const FACE_X = 28.51; // the connector face (hub face)

let kernel: Kernel;
let solver: PlaneGcsSolver;

beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
});

const rebuild = (doc: PartDoc) => new Regenerator(kernel, solver, new Map()).rebuild(doc);
const failures = (r: RebuildResult) => statuses(r).filter((s) => !s.endsWith('=ok'));
const rad = (v: number[]) => Math.hypot(v[1]!, v[2]!);

function load() {
  const result = rebuild(parsePart(readFileSync(DOC_PATH, 'utf8')));
  const body = result.bodies[0]!;
  const m = kernel.mesh(body.shape, { tolerance: 0.005 } as never) as { positions: Float32Array };
  const V: number[][] = [];
  for (let i = 0; i < m.positions.length; i += 3) V.push([m.positions[i]!, m.positions[i + 1]!, m.positions[i + 2]!]);
  return { result, body, V };
}

describe('t-connector rebuild (ISO 80369-7 Luer lugs, variant A)', () => {
  it('rebuilds every feature into one valid solid', () => {
    const { result, body } = load();
    expect(failures(result)).toEqual([]);
    expect(result.bodies.length).toBe(1);
    const check = kernel.check(body.shape);
    expect(check.valid).toBe(true);
    expect(check.solids).toBe(1);
    expect(check.freeEdges).toBe(0);
  });

  it('lugs: crest Ø7.73-7.83, two lugs on the branch axis, nothing outside their walls', () => {
    const { V } = load();
    const lug = V.filter((v) => v[0]! > 27.3 && v[0]! < 28.4);
    expect(lug.length).toBeGreaterThan(0);
    const maxR = Math.max(...lug.map(rad));
    expect(maxR * 2).toBeGreaterThanOrEqual(7.73);
    expect(maxR * 2).toBeLessThanOrEqual(7.83);
    const outer = lug.filter((v) => rad(v) > 3.3);
    expect(outer.length).toBeGreaterThan(0);
    expect(outer.every((v) => Math.abs(v[1]!) > Math.abs(v[2]!))).toBe(true); // lugs only at +/-y
    expect(Math.max(...outer.map((v) => v[1]!))).toBeGreaterThan(3.8);
    expect(Math.min(...outer.map((v) => v[1]!))).toBeLessThan(-3.8);
    // the body cylinder (r = 3.2) is all that remains outside the walls
    const beyond = lug.filter((v) => Math.abs(v[2]!) > 1.7);
    expect(beyond.length).toBeGreaterThan(0);
    expect(Math.max(...beyond.map(rad))).toBeLessThanOrEqual(3.2 + 1e-3);
  });

  it('lugs: Y >= 2.71 at the crest, X <= 3.5 on the D7.0 chord, Q <= 0.3, M >= 0.3, bearing angle 25-30 deg, N <= 1.3', () => {
    const { V } = load();
    const lug = V.filter((v) => v[0]! > 27.3 && v[0]! < 28.4);
    const crest = lug.filter((v) => rad(v) > 3.885);
    const Y = Math.max(...crest.map((v) => v[2]!)) - Math.min(...crest.map((v) => v[2]!));
    expect(Y).toBeGreaterThanOrEqual(2.71);
    // wall: the planar side faces between crest end and the body, on the +y lug, z > 0
    const wall = lug.filter((v) => v[1]! > 0 && v[2]! > 1.4 && v[2]! < 1.75 && rad(v) > 3.19 && v[0]! > 27.8 && v[0]! < 28.32);
    const rLow = wall.reduce((a, v) => (rad(v) < rad(a) ? v : a));
    const rHigh = wall.reduce((a, v) => (rad(v) > rad(a) ? v : a));
    const zAt = (r: number) => rLow[2]! + ((r - rad(rLow)) / (rad(rHigh) - rad(rLow))) * (rHigh[2]! - rLow[2]!);
    expect(rad(rHigh) - rad(rLow)).toBeGreaterThan(0.5);
    const X = 2 * zAt(3.5);
    expect(X).toBeGreaterThan(0);
    expect(X).toBeLessThanOrEqual(3.5);
    // axial profile
    const flatX = Math.max(...crest.map((v) => v[0]!));
    const crestX0 = Math.min(...crest.map((v) => v[0]!));
    expect(FACE_X - flatX).toBeLessThanOrEqual(0.3); // Q
    expect(flatX - crestX0).toBeGreaterThanOrEqual(0.3); // M
    const cone = lug.filter((v) => v[0]! > 27.45 && v[0]! < crestX0 - 0.05 && rad(v) > 3.21 && Math.abs(v[2]!) < 1.4);
    expect(cone.length).toBeGreaterThan(4);
    const ks = cone.map((v) => (crestX0 - v[0]!) / (3.89 - rad(v)));
    const k = ks.reduce((a, b) => a + b, 0) / ks.length;
    expect(Math.max(...ks) - Math.min(...ks)).toBeLessThan(0.01); // one cone, not a scatter
    const angle = (Math.atan(k) * 180) / Math.PI;
    expect(angle).toBeGreaterThanOrEqual(25);
    expect(angle).toBeLessThanOrEqual(30);
    const N = flatX - (crestX0 - (3.89 - 6.73 / 2) * k);
    expect(N).toBeLessThanOrEqual(1.3);
  });

  it('fillet-0.2 rounds the outer corner of the x = 12.51 shoulder with radius 0.2', () => {
    const { V } = load();
    const fv = V.filter((v) => v[0]! > 12.505 && v[0]! < 12.715 && rad(v) > 2.905 && rad(v) < 3.105);
    expect(fv.length).toBeGreaterThan(100);
    const dist = fv.map((v) => Math.hypot(v[0]! - 12.71, rad(v) - 2.9));
    expect(Math.min(...dist)).toBeGreaterThan(0.195);
    expect(Math.max(...dist)).toBeLessThan(0.205);
    // the sharp corner (12.51, 3.1) is gone
    expect(V.some((v) => Math.abs(v[0]! - 12.51) < 1e-3 && Math.abs(rad(v) - 3.1) < 1e-3)).toBe(false);
  });
});
