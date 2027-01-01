/**
 * ADR 0334: the connectors of ISO 80369-7. The expected numbers are written here from the figures of Annex C and the tables of Annex B, not taken from the
 * generator; the solids are measured with points (`Gauge`). The threads, and the connectors put together, are in `luer-threads.test.ts`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import { Regenerator, type RebuildResult } from '@3db/regen';
import { LUER_CONNECTORS, LUER_IDS, type LuerId } from '@3db/library';
import type { PartDoc } from '@3db/model';
import { statuses } from '../phase1/builders';
import { Gauge, luerDoc, type P3 } from '../support/luerMeasure';

let kernel: Kernel;
let solver: PlaneGcsSolver;
const made = new Map<LuerId, RebuildResult>();
const rebuild = (doc: PartDoc) => new Regenerator(kernel, solver).rebuild(doc);
const gauges = new Map<LuerId, Gauge>();
const gauge = (id: LuerId) => gauges.get(id) ?? gauges.set(id, new Gauge(kernel, made.get(id)!.body!.shape)).get(id)!;
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
  for (const id of LUER_IDS) made.set(id, rebuild(luerDoc(id)));
}, 120_000);

const deg = (rad: number) => (rad * 180) / Math.PI;
const between = (value: number, min: number, max: number, slack = 2e-5) => {
  expect(value).toBeGreaterThanOrEqual(min - slack);
  expect(value).toBeLessThanOrEqual(max + slack);
};

describe('every connector', () => {
  it.each(LUER_IDS)('%s is one valid solid, its sketches fully defined', (id) => {
    const r = made.get(id)!;
    expect(statuses(r).filter((s) => !s.endsWith('=ok'))).toEqual([]);
    expect(r.bodies).toHaveLength(1);
    const shape = r.body!.shape;
    expect(kernel.isValid(shape)).toBe(true);
    expect(r.sketches.size).toBeGreaterThan(1);
    for (const s of r.sketches.values()) expect(s.solved.dof).toBe(0);
    const volume = kernel.massProps(shape).volume;
    expect(volume).toBeGreaterThan(100);
    const back = kernel.importStep(kernel.exportStep(shape, 'luer')).shape;
    expect(Math.abs(kernel.massProps(back).volume / volume - 1)).toBeLessThan(1e-5);
  });
  it.each(LUER_IDS)('%s has every nominal size inside its own limits', (id) => {
    for (const [key, s] of Object.entries(LUER_CONNECTORS[id].sizes)) {
      if (s.min !== undefined) expect(s.value, key).toBeGreaterThanOrEqual(s.min);
      if (s.max !== undefined) expect(s.value, key).toBeLessThanOrEqual(s.max);
    }
  });
});

describe('the 6 % taper', () => {
  const top = (id: LuerId) => LUER_CONNECTORS[id].sizes.e!.value;
  it.each(['C.2', 'C.4', 'C.6'] as LuerId[])('%s: Ø4.021 at 0.75 and Ø4.315 at 5.65 from the tip', (id) => {
    const g = gauge(id);
    between(g.diameter(top(id) - 0.75, 1.5, 3), 4.017, 4.022);
    between(g.diameter(top(id) - 5.65, 1.5, 3), 4.315, 4.32);
    expect(g.diameter(top(id) - 0.75, 1.5, 3, 77)).toBeCloseTo(4.021, 4);
  });
  it.each(['C.1', 'C.3', 'C.5'] as LuerId[])('%s: Ø4.247 at 0.75 and Ø3.97 at 5.367 from the face', (id) => {
    const g = gauge(id);
    between(g.diameter(top(id) - 0.75, 1, 2.6), 4.243, 4.248);
    between(g.diameter(top(id) - 5.367, 1, 2.6), 3.97, 3.975);
  });
  it.each(['B.1', 'B.3'] as LuerId[])('%s: inside Table B.1 at 0.75 and 7.5, for rigid and semi-rigid material', (id) => {
    const g = gauge(id);
    between(g.diameter(top(id) - 0.75, 1.5, 3), 3.97, 4.035);
    between(g.diameter(top(id) - 7.5, 1.5, 3), 4.375, 4.44);
    expect(g.diameter(5, 0.1, 1.8)).toBeLessThanOrEqual(2.9);
  });
  it.each(['B.2', 'B.5', 'B.6'] as LuerId[])('%s: inside Table B.2 at 0.75 and 7.5, for rigid and semi-rigid material', (id) => {
    const g = gauge(id);
    between(g.diameter(top(id) - 0.75, 1, 2.6), 4.225, 4.27);
    between(g.diameter(top(id) - 7.5, 1, 2.6), 3.82, 3.865);
  });
  it.each([['C.1', 7.5, Infinity], ['C.2', 10.5, Infinity], ['C.3', 7.5, Infinity], ['C.4', 7.49, 7.6], ['C.5', 10.5, Infinity], ['C.6', 7.49, 7.6], ['B.1', 7.5, 10.5], ['B.2', 7.5, 10.5], ['B.3', 7.5, 10.5], ['B.5', 7.5, 10.5], ['B.6', 7.5, 10.5]] as [LuerId, number, number][])(
    '%s is as long as it has to be',
    (id, min, max) => {
      const g = gauge(id);
      const male = ['maleSlip', 'maleLock'].includes(LUER_CONNECTORS[id].shape);
      const end = g.height(male ? 1.3 : 2.75, top(id) - 1, top(id) + 1);
      const floor = g.height(male ? 2.4 : 1.6, male ? top(id) - 0.5 : 2, -1);
      between(end - floor, min, max);
    },
  );
  it.each(LUER_IDS)('%s is rounded at the free end by no more than 0.5', (id) => {
    const g = gauge(id);
    const male = ['maleSlip', 'maleLock'].includes(LUER_CONNECTORS[id].shape);
    // on the free end the round begins where the flat face ends: for a taper of 6 % that is 1.03 to 0.97 of the radius from the sharp corner
    const sharp = male ? 1.988 : 2.146;
    const y = top(id) - 1e-5;
    const flat = g.diameter(y, male ? 1.2 : 1.9, male ? 2.4 : 2.9, 45) / 2;
    between(Math.abs(flat - sharp), 0.2, 0.53);
  });
});

describe('the lugs', () => {
  // hub J, lugs H, N, width, bearing angle, other angle; where N is measured
  const table: [LuerId, number, ...[number, number][]][] = [
    ['C.1', 6.73, [6.72, 6.73], [7.825, 7.83], [1.1, 1.2], [3.475, 3.5], [25, 27], [20, 30]],
    ['C.3', 6.25, [6.25, 6.26], [7.73, 7.735], [1.1, 1.2], [2.71, 2.735], [28, 30], [20, 30]],
    ['B.6', 6.73, [5.515, 6.73], [7.73, 7.83], [0, 1.2], [2.71, 3.5], [25, 30], [0, 90]],
  ];
  it.each(table)('%s: diameters, width, height and flanks', (id, atØ, J, H, N, X, bearing, other) => {
    const g = gauge(id);
    const face = LUER_CONNECTORS[id].sizes.e!.value;
    between(g.diameter(face - 0.6, 2.5, 3.6, 90), ...J);
    between(g.diameter(face - 5, 2.5, 3.6, 0), ...J);
    const size = g.diameter(face - 0.6, 3, 4.5);
    between(size, ...H);
    expect(g.diameter(face - 0.6, 3, 4.5, 180)).toBeCloseTo(size, 5);
    const low = (r: number) => g.height(r, face - 0.6, face - 1.9);
    const high = (r: number) => g.height(r, face - 0.6, face + 0.1);
    // the flank is straight between the hub and the round of the crest
    const r1 = atØ / 2 + 0.02;
    const r2 = r1 + 0.2;
    const slope = (low(r2) - low(r1)) / 0.2;
    between(deg(Math.atan(slope)), ...bearing, 0.01);
    between(deg(Math.atan((high(r1) - high(r2)) / 0.2)), ...other, 0.01);
    between(face - (low(r1) - 0.02 * slope), ...N, 1e-4);
    const wide = (x: number) => g.between([x, face - 0.6, 0], [x, face - 0.6, 3])[2] - g.between([x, face - 0.6, 0], [x, face - 0.6, -3])[2];
    between(wide(3.45), ...X);
    // no more than Ø6.73 elsewhere within 5.5 mm of the face
    for (const a of [60, 90, 120, 240, 270, 300]) for (const y of [0.3, 1, 3, 5.4]) expect(g.inside([3.366 * Math.cos((a * Math.PI) / 180), face - y, 3.366 * Math.sin((a * Math.PI) / 180)])).toBe(false);
  });
  it.each([['C.1', 25], ['C.3', 30]] as [LuerId, number][])('%s: the outer edges are rounded 0.15 to 0.20', (id, angle) => {
    const g = gauge(id);
    const { e, H, N, X, J } = LUER_CONNECTORS[id].sizes;
    const radius = (gap: number, corner: number) => gap / (1 / Math.sin(corner / 2) - 1); // from the sharp corner to the round along the bisector
    // crest and bearing flank, in the section through the axis: the corner is 90° + angle
    const a = (angle * Math.PI) / 180;
    const corner: P3 = [H!.value / 2, e!.value - N!.value + ((H!.value - J!.value) / 2) * Math.tan(a), 0];
    const half = (Math.PI / 2 + a) / 2;
    const p = g.between(corner, [corner[0] - 0.3 * Math.sin(half), corner[1] + 0.3 * Math.cos(half), 0]);
    between(radius(Math.hypot(p[0] - corner[0], p[1] - corner[1]), Math.PI / 2 + a), 0.15, 0.2, 1e-3);
    // crest and side, across the axis
    const z = X!.value / 2;
    const x = Math.sqrt((H!.value / 2) ** 2 - z * z);
    const tangent = Math.atan2(z, x); // the crest leans by this from the square to the side
    const open = Math.PI / 2 + tangent;
    const q = g.between([x, e!.value - 0.6, z], [x - 0.3 * Math.sin(open / 2 - 0) * Math.cos(0), e!.value - 0.6, z - 0.3 * Math.cos(open / 2)]);
    const gap = Math.hypot(q[0] - x, q[2] - z);
    between(radius(gap, open), 0.14, 0.21); // the crest is a cylinder, not a plane, so the corner is only nearly that of the tangent
  });
});

describe('a part begun from a connector', () => {
  it('follows its variables, and the base can be taken away', () => {
    const long = rebuild(luerDoc('B.6', { e: 10, b: 20, w: 15 }));
    expect(statuses(long).filter((s) => !s.endsWith('=ok'))).toEqual([]);
    const box = kernel.extent(long.body!.shape);
    expect([box.min[1], box.max[1], box.max[0]]).toEqual([expect.closeTo(-20, 5), expect.closeTo(10, 5), expect.closeTo(7.5, 5)]);
    const doc = luerDoc('B.3');
    const bare = rebuild({ ...doc, features: doc.features.map((f) => (f.id === 'luer_base' ? { ...f, suppressed: true } : f)) });
    expect(bare.bodies.length).toBeGreaterThan(0);
  });
});
