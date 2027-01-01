/**
 * ADR 0334: the threads of the connectors of ISO 80369-7, measured with points against the numbers of Annex B and C. On its own because a
 * thread costs about 10 MB of WASM heap each rebuild (AGENTS.md §3.5); the connectors put together are in `luer-mating.test.ts`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import { Regenerator, type RebuildResult } from '@3db/regen';
import { LUER_CONNECTORS, type LuerId } from '@3db/library';
import type { PartDoc } from '@3db/model';
import { Gauge, luerDoc } from '../support/luerMeasure';

let kernel: Kernel;
let solver: PlaneGcsSolver;
const made = new Map<LuerId, RebuildResult>();
const rebuild = (doc: PartDoc) => new Regenerator(kernel, solver).rebuild(doc);
const gauges = new Map<LuerId, Gauge>();
const gauge = (id: LuerId) => gauges.get(id) ?? gauges.set(id, new Gauge(kernel, made.get(id)!.body!.shape)).get(id)!;
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
  for (const id of ['C.4', 'C.6', 'B.3', 'B.5'] as LuerId[]) made.set(id, rebuild(luerDoc(id)));
}, 120_000);

const deg = (rad: number) => (rad * 180) / Math.PI;
const between = (value: number, min: number, max: number, slack = 2e-5) => {
  expect(value).toBeGreaterThanOrEqual(min - slack);
  expect(value).toBeLessThanOrEqual(max + slack);
};

describe('the internal double-start thread', () => {
  // c, h, j, n, t, angle on the bearing side, angle on the other side: [least, greatest]
  const table: [LuerId, ...[number, number][]][] = [
    ['C.4', [2.1, 2.15], [7.9, 7.95], [7, 7.005], [0.9, 1], [3.15, 3.2], [25, 27], [25, 30]],
    ['C.6', [2.1, 2.15], [7.975, 8.025], [7.195, 7.2], [0.9, 1], [3.15, 3.2], [28, 30], [25, 30]],
    ['B.3', [2.1, 99], [7.9, 8.1], [6.8, 7.2], [0, 1], [0, 3.2], [25, 30], [25, 90]],
  ];
  it.each(table)('%s: collar, diameters, tooth and pitch', (id, c, h, j, n, t, bearing, other) => {
    const g = gauge(id);
    const tip = LUER_CONNECTORS[id].sizes.e!.value;
    const R = LUER_CONNECTORS[id].sizes.h!.value / 2;
    const r = LUER_CONNECTORS[id].sizes.j!.value / 2;
    between(tip - g.height(4.6, tip - 3, tip), ...c);
    // in the section the figure shows the first tooth is complete and the next is one pitch on
    const tooth = (radius: number, angle = 0): [number, number] => {
      const mid = tip - 3.2 + 0.5 - (angle / 360) * 5; // right-hand: a turn clockwise seen from the tip goes down the thread
      return [g.height(radius, mid, mid + 0.95, angle), g.height(radius, mid, mid - 1.2, angle)];
    };
    const root = tooth(R - 1e-4);
    between(tip - root[1], ...t, 2e-4);
    between(root[0] - root[1], ...n, 4e-4);
    between(g.diameter((root[0] + root[1]) / 2, r - 0.3, r + 0.3), ...j);
    between(g.diameter(root[1] - 0.7, R - 0.3, R + 0.3), ...h);
    const [a, b] = [tooth(R - 0.05), tooth(r + 0.05)];
    const run = R - r - 0.1;
    between(deg(Math.atan((b[1] - a[1]) / run)), ...bearing, 0.01);
    between(deg(Math.atan((a[0] - b[0]) / run)), ...other, 0.01);
    expect(b[0] - b[1]).toBeGreaterThan(0.3);
    // 2.5 mm to the next tooth, the same tooth 180° round (two starts), and 1.25 mm lower a quarter turn on (5 mm lead, right-hand)
    const next = [g.height(R - 0.05, a[0] - 2.5 - 0.3, a[0] - 2.5 + 0.9), g.height(R - 0.05, a[1] - 2.5 + 0.3, a[1] - 2.5 - 0.9)];
    expect(next[0]).toBeCloseTo(a[0] - 2.5, 4);
    expect(next[1]).toBeCloseTo(a[1] - 2.5, 4);
    const half = [g.height(R - 0.05, a[0] - 0.3, a[0] + 0.1, 180), g.height(R - 0.05, a[1] + 0.3, a[1] - 0.9, 180)];
    expect(half[0]).toBeCloseTo(a[0], 4);
    expect(half[1]).toBeCloseTo(a[1], 4);
    const quarter = tooth(R - 0.05, 90);
    expect(quarter[0]).toBeCloseTo(a[0] - 1.25, 4);
    expect(quarter[1]).toBeCloseTo(a[1] - 1.25, 4);
  });
  it('the collar of the product is between Ø8.8 and Ø11.5', () => between(gauge('B.3').diameter(5, 4.5, 6), 8.8, 11.5));
});

describe('the external double-start thread of B.5', () => {
  it('is inside Table B.5, and starts within 0.3 of the face', () => {
    const g = gauge('B.5');
    const face = 9;
    between(g.diameter(face - 7.5, 2.5, 3.6), 5.515, 6.73);
    // a tooth that is whole: below the first, which the plane near the face cuts off
    const r = 6.73 / 2;
    const ys = Array.from({ length: 121 }, (_, i) => face - i * 0.05);
    const solid = ys.map((y) => g.inside([r + 1e-4, y, 0]));
    const runs: [number, number][] = [];
    solid.forEach((s, i) => { if (s && !solid[i - 1]) runs.push([ys[i]!, 0]); if (!s && solid[i - 1]) runs.at(-1)![1] = ys[i]!; });
    expect(runs.length).toBeGreaterThanOrEqual(2);
    const whole = runs.find(([top, low]) => top < face - 0.6 && low > face - 5.5)!;
    const mid = (whole[0] + whole[1]) / 2;
    const at = (radius: number) => [g.height(radius, mid, mid + 0.9), g.height(radius, mid, mid - 0.9)] as const;
    const n = at(r);
    between(n[0] - n[1], 0, 1.2);
    const [a, b] = [at(r + 0.05), at(r + 0.45)];
    between(deg(Math.atan((b[1] - a[1]) / 0.4)), 25, 30, 0.01);
    between(b[0] - b[1], 0.3, 9);
    between(g.diameter(mid, 3, 4.5), 7.73, 7.83);
    // all the way round, the first material of the thread is 0.2 below the face: inside the 0.3 allowed, and none of it above
    const any = (d: number) => Array.from({ length: 36 }, (_, i) => (i * Math.PI) / 18).some((a) => g.inside([3.8 * Math.cos(a), face - d, 3.8 * Math.sin(a)]));
    expect([0.05, 0.1, 0.19].map(any)).toEqual([false, false, false]);
    expect(any(0.3)).toBe(true);
  });
});
