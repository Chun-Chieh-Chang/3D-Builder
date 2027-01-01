import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import { Regenerator } from '@3db/regen';
import { LUER_CONNECTORS, type LuerId } from '@3db/library';
import { statuses } from '../phase1/builders';
import { Gauge, luerDoc } from './luerMeasure';

/** mulberry32 */
const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
/** `A` from 1: at exactly 0 the top of a lug and the face of the hub are one plane, and the round of the mouth has to be picked again (ADR 0334).
 * What a size with one limit, or none the standard gives, is drawn from. */
const OPEN: Record<string, [number, number]> = { f: [0.8, 2.9], c: [2.1, 2.6], n: [0.7, 1], t: [3, 3.2], a: [25, 35], A: [1, 30], N: [0.9, 1.2], Q: [0, 0.3], e: [7.5, 12], r: [0.05, 0.5], R: [0.05, 0.5] };

/** How high the crest of a lug is: N at the hub (B.6 measures it at Ø6.73), less what the two flanks take. */
const crest = (id: LuerId, c: Record<string, number>): number => {
  const tan = (d: number) => Math.tan((d * Math.PI) / 180);
  const atHub = c.N! + (id === 'B.6' ? ((6.73 - c.J!) / 2) * tan(c.S!) : 0);
  return atHub - ((c.H! - c.J!) / 2) * (tan(c.S!) + tan(c.A!));
};

/** Declares the tests; what it returns fills up with the sizes that were rebuilt and measured, for the file to count. */
export function luerFuzz(ids: LuerId[], each: number): string[] {
  const done: string[] = [];
  describe('connectors at random sizes', () => {
    let kernel: Kernel;
    let solver: PlaneGcsSolver;
    beforeAll(async () => {
      kernel = await Kernel.load();
      solver = await PlaneGcsSolver.create();
    });
    afterAll(() => {
      const heap = (kernel.oc as unknown as { wasmMemory: { buffer: ArrayBuffer } }).wasmMemory.buffer.byteLength;
      expect(heap).toBeGreaterThan(0);
      console.log(`${ids.join(' ')}: heap ${(heap / 2 ** 20).toFixed(1)} MiB at the end`);
    });
    it.each(ids)(`%s: ${each} times`, (id) => {
      const next = random(ids.indexOf(id) * 1000 + 80369);
      const { shape, sizes } = LUER_CONNECTORS[id];
      for (let i = 0; i < each; i++) {
        const change: Record<string, number> = {};
        // drawn again while the crest of a lug is too thin for its two rounds of 0.1 to 0.2: that is no lug, and the round rightly fails
        do {
          for (const [key, s] of Object.entries(sizes)) {
            const [min, max] = [Math.max(s.min ?? -Infinity, OPEN[key]?.[0] ?? -Infinity), Math.min(s.max ?? Infinity, OPEN[key]?.[1] ?? Infinity)];
            // the first two are the ends of every range
            change[key] = +(min + (max - min) * (i === 0 ? 0 : i === 1 ? 1 : next())).toFixed(4);
          }
        } while (shape === 'femaleLugs' && crest(id, change) < 0.4 && i > 1);
        const say = `${id} #${i} ${JSON.stringify(change)}`;
        const before = kernel.liveShapes;
        const regen = new Regenerator(kernel, solver);
        const r = regen.rebuild(luerDoc(id, change));
        expect(statuses(r).filter((s) => !s.endsWith('=ok')), say).toEqual([]);
        expect(r.bodies, say).toHaveLength(1);
        expect(kernel.isValid(r.body!.shape), say).toBe(true);
        const g = new Gauge(kernel, r.body!.shape);
        const top = change.e!;
        const male = shape === 'maleSlip' || shape === 'maleLock';
        // 45° misses the lugs; 0.75 from the free end is clear of the round at the edge
        if (male) expect(g.diameter(top - 0.75, 1.48, 3, 45), say).toBeCloseTo(change.d!, 4);
        else expect(g.diameter(top - 0.75, 1, 2.6, 45), say).toBeCloseTo(change.D!, 4);
        // not `extent`, which puts the small rounds of the lugs up to 0.012 mm above the face: points, mesh and vertices all say nothing is there
        expect(g.height(male ? 1.47 : 2.7, top - 1, top + 1, 45), say).toBeCloseTo(top, 4);
        regen.dispose();
        expect(kernel.liveShapes, say).toBe(before);
        done.push(say);
      }
    }, 300_000);
  });
  return done;
}
