/**
 * ADR 0334: a male and a female connector of ISO 80369-7 put together: there is a way to turn them in which their threads are clear of each other when the
 * tapers meet, and pulled straight out from there the threads stop them. Points of the female one are looked up in the male one, without a boolean.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import { Regenerator, type RebuildResult } from '@3db/regen';
import { LUER_CONNECTORS, type LuerId } from '@3db/library';
import type { PartDoc } from '@3db/model';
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
  for (const id of ['C.1', 'C.3', 'C.4', 'C.6', 'B.3', 'B.5', 'B.6'] as LuerId[]) made.set(id, rebuild(luerDoc(id)));
}, 120_000);

const between = (value: number, min: number, max: number) => {
  expect(value).toBeGreaterThanOrEqual(min);
  expect(value).toBeLessThanOrEqual(max);
};

describe('put together', () => {
  /** Points on the lugs or the thread of the female connector (its mesh near the free end, outside Ø6.6), half a turn about x so that it faces the male one. */
  const points = new Map<LuerId, P3[]>();
  const outside = (female: LuerId): P3[] => {
    const known = points.get(female);
    if (known) return known;
    const mesh = kernel.mesh(made.get(female)!.body!.shape, { tolerance: 0.05, angular: 0.35 });
    const face = LUER_CONNECTORS[female].sizes.e!.value;
    const list: P3[] = [];
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const [x, y, z] = [mesh.positions[i]!, mesh.positions[i + 1]!, mesh.positions[i + 2]!];
      if (face - y < 3 && Math.hypot(x, z) > 3.45) list.push([x, face - y, -z]);
    }
    expect(list.length).toBeGreaterThan(20);
    points.set(female, list);
    return list;
  };
  /** Whether any of them is in the male connector when the female one's face is `depth` below its tip, turned by `angle`. */
  const clash = (male: LuerId, female: LuerId, depth: number, angle: number): boolean => {
    const tip = LUER_CONNECTORS[male].sizes.e!.value;
    const a = (angle * Math.PI) / 180;
    const g = gauge(male);
    return outside(female).some(([x, y, z]) => g.inside([x * Math.cos(a) + z * Math.sin(a), tip - depth + y, -x * Math.sin(a) + z * Math.cos(a)]));
  };
  // the tapers meet where their diameters are the same: (female mouth - male tip) / 0.06 below the face
  const seat = (male: LuerId, female: LuerId) => (LUER_CONNECTORS[female].sizes.D!.value - LUER_CONNECTORS[male].sizes.d!.value + 0.09) / 0.06;
  it.each([['C.4', 'C.1'], ['C.6', 'C.3'], ['B.3', 'B.6'], ['B.3', 'B.5']] as [LuerId, LuerId][])('%s and %s screw together and hold', (male, female) => {
    // a little short of the seat, so that only the threads can touch
    const depth = seat(male, female) - 0.1;
    between(depth, 4.5, 6);
    // two starts: half a turn is every position there is
    const clear = Array.from({ length: 18 }, (_, i) => i * 10).find((angle) => !clash(male, female, depth, angle));
    expect(clear).toBeDefined();
    // pulled straight out by up to a pitch the lugs have to pass a tooth
    expect([1.2, 0.8, 1.6, 0.4, 2, 2.4].some((d) => clash(male, female, depth - d, clear!))).toBe(true);
  });
});
