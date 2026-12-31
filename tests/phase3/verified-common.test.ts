/**
 * ADR 0333: the interference check does not take the boolean's word. Two solids whose faces nearly lie on each other (a press fit, a taper) and are turned
 * by what a mate leaves over make OCCT's common come back empty, or as the whole pin, with no error. The solids here are revolved, so what they share is
 * known from a formula.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { InterferenceComponent, Pose, Vec3 } from '@3db/model';
import { Kernel, type ShapeId } from '@3db/kernel';
import { CHECK_DEPTH, CHECK_SHIFTS, findClearance, findInterference } from '@3db/regen';

let kernel: Kernel;
const shapes: Record<string, ShapeId> = {};
const FRONT: Parameters<Kernel['revolve']>[0] = { origin: [0, 0, 0], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] };
type P = [number, number];
const revolved = (...pts: P[]) =>
  kernel.revolve(FRONT, [{ outer: pts.map((a, i) => ({ kind: 'line' as const, a, b: pts[(i + 1) % pts.length]!, source: `l${i}` })), holes: [] }], { origin: [0, 0, 0], dir: [0, 1, 0] }, 2 * Math.PI).shape;

/** Ø10.04 in Ø10 over 10 mm. */
const PRESS = Math.PI * (5.02 ** 2 - 5 ** 2) * 10;
/** A 6 % taper pressed 0.067 mm (radius) in over 7.5 mm: the ring between two cones a constant 0.067 apart; r = 2.213 − 0.03 y outside. */
const TAPER = Math.PI * 0.067 * (2 * (2.213 - 0.03 * 3.75) - 0.067) * 7.5;

beforeAll(async () => {
  kernel = await Kernel.load();
  shapes.pin = revolved([0, 0], [5.02, 0], [5.02, 10], [0, 10]);
  shapes.ring = revolved([5, 0], [9, 0], [9, 10], [5, 10]);
  shapes.cone = revolved([0, 0], [2.213, 0], [1.988, 7.5], [0, 7.5]);
  shapes.socket = revolved([2.146, 0], [4, 0], [4, 7.5], [1.921, 7.5]);
  shapes.blind = revolved([2.146, 0], [4, 0], [4, 9], [0, 9], [0, 7.5], [1.921, 7.5]);
  // the same size as the holes: they touch all round and share nothing
  shapes.snug = revolved([0, 0], [5, 0], [5, 10], [0, 10]);
  shapes.snugCone = revolved([0, 0], [2.146, 0], [1.921, 7.5], [0, 7.5]);
  shapes.loose = revolved([0, 0], [4.99, 0], [4.99, 10], [0, 10]);
  shapes.bead = revolved([0, 4], [1, 4], [1, 5], [0, 5]);
});

const HOME: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const pair = (a: string, b: string, pose: Pose, mirrored = false): InterferenceComponent[] => [
  { id: 'a', parts: [{ part: a, mirrored, pose }] },
  { id: 'b', parts: [{ part: b, mirrored: false, pose: HOME }] },
];
const shapeOf = (key: string) => shapes[key] ?? null;
const total = (k: Kernel, components: InterferenceComponent[], verify = true) => {
  const r = findInterference(k, components, shapeOf, undefined, undefined, { verify });
  for (const o of r.overlaps) kernel.release(o.shape);
  return { volume: r.overlaps.reduce((s, o) => s + o.volume, 0), overlaps: r.overlaps.length, failed: r.failed };
};
/** Seeded, so that a failure can be run again. */
const random = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
const tilted = (rnd: () => number, by: number, off = 0, turn = 0): Pose => {
  const half = rnd() * turn;
  return { position: [rnd() * off, rnd() * off, rnd() * off], rotation: [rnd() * by, Math.sin(half), rnd() * by, Math.cos(half)] };
};
/** The kernel with some of its answers replaced. */
const lying = (over: Partial<Pick<Kernel, 'common' | 'classify'>>): Kernel =>
  new Proxy(kernel, {
    get: (target, name) => {
      const v = (over as Record<string | symbol, unknown>)[name] ?? Reflect.get(target, name, target);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  });
const EMPTY = { volume: 0, center: null, shape: null };

describe('an overlap the boolean misses (ADR 0333)', () => {
  it.each([
    ['pin', 'ring', PRESS],
    ['cone', 'socket', TAPER],
    ['cone', 'blind', TAPER],
  ] as const)('%s in %s, tilted by 1e-7: the boolean alone is wrong for some, the check for none', (a, b, want) => {
    const before = kernel.liveShapes;
    const rnd = random(9);
    let alone = 0;
    for (let i = 0; i < 15; i++) {
      const parts = pair(a, b, tilted(rnd, 1e-7));
      if (Math.abs(total(kernel, parts, false).volume - want) > 0.02 * want) alone++;
      const r = total(kernel, parts);
      expect(r.failed, `pose ${i}`).toEqual([]);
      expect(Math.abs(r.volume - want) / want, `pose ${i}: ${r.volume} for ${want}`).toBeLessThan(0.005);
    }
    expect(alone).toBeGreaterThan(0); // else this shows nothing
    expect(kernel.liveShapes).toBe(before);
  });

  it('with the noise of a mate (1e-9 mm) at any turn, and mirrored', () => {
    const rnd = random(3);
    for (let i = 0; i < 12; i++) {
      const pose = tilted(rnd, 5e-12, 1e-9, Math.PI);
      for (const mirrored of [false, true]) {
        const r = total(kernel, pair('cone', 'socket', pose, mirrored && i % 2 === 0));
        expect(r.failed).toEqual([]);
        expect(Math.abs(r.volume - TAPER) / TAPER).toBeLessThan(0.005);
      }
    }
  });

  it('a tilt of 1e-5 is found every time; its volume may be a few percent short (a known limit)', () => {
    const rnd = random(9);
    for (let i = 0; i < 15; i++) {
      const r = total(kernel, pair('pin', 'ring', tilted(rnd, 1e-5)));
      expect(r.failed).toEqual([]);
      expect(Math.abs(r.volume - PRESS) / PRESS).toBeLessThan(0.05);
    }
  });

  it('the clearance check calls it interference, not touching', () => {
    const rnd = random(9);
    let alone = 0;
    for (let i = 0; i < 8; i++) {
      const parts = pair('cone', 'blind', tilted(rnd, 1e-7));
      if (total(kernel, parts, false).overlaps === 0) alone++;
      const r = findClearance(kernel, parts, shapeOf, 0.1);
      expect(r.failed).toEqual([]);
      expect(r.rows.map((x) => x.interferes)).toEqual([true]);
    }
    expect(alone).toBeGreaterThan(0);
  });
});

describe('nothing is made up (ADR 0333)', () => {
  it.each([
    ['snug', 'ring'],
    ['snugCone', 'socket'],
    ['snugCone', 'blind'],
    ['loose', 'ring'],
  ])('%s in %s: touching or free, no interference and no "not known"', (a, b) => {
    const before = kernel.liveShapes;
    const rnd = random(5);
    for (let i = 0; i < 15; i++) {
      const r = total(kernel, pair(a, b, i === 0 ? HOME : tilted(rnd, 1e-7, 1e-9, i % 2 ? Math.PI : 0)));
      expect(r).toEqual({ volume: 0, overlaps: 0, failed: [] });
    }
    expect(kernel.liveShapes).toBe(before);
  });

  it('solids that only touch, over a large face: when the first answer is refused, the shift of the next one is not taken for an overlap', () => {
    // two discs of radius 5 face to face; the first answer is a whole disc, so the shifted ones are asked: 1e-5 mm of 78.5 mm² is near the least volume, and at 1e-4 over it
    const before = kernel.liveShapes;
    const discs = pair('snug', 'snug', { position: [0, 10, 0], rotation: [0, 0, 0, 1] });
    for (const wrong of [1, 2, 3, 4, 5]) {
      let asked = 0;
      const first = lying({
        common: (a, b, least) => (asked++ < wrong ? { volume: Math.PI * 250, center: [0, 15, 0] as Vec3, shape: kernel.transformed(a, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]) } : kernel.common(a, b, least)),
      });
      expect(total(first, discs), `${wrong} wrong`).toEqual({ volume: 0, overlaps: 0, failed: [] });
      expect(asked).toBeGreaterThan(wrong);
    }
    expect(kernel.liveShapes).toBe(before);
  });

  it('a solid all inside another is an overlap, though no face of one is near the other', () => {
    const r = total(kernel, pair('bead', 'snug', HOME));
    expect(r.overlaps).toBe(1);
    expect(r.volume).toBeCloseTo(Math.PI, 6);
  });
});

describe('when an answer does not fit the solids (ADR 0333)', () => {
  const at: Pose = { position: [0, 1, 0], rotation: [0, 0, 0, 1] };
  const parts = () => pair('snug', 'snug', at);
  const right = Math.PI * 25 * 9;

  it('always empty: said to be not known, never "no interference"', () => {
    const before = kernel.liveShapes;
    let asked = 0;
    const r = total(lying({ common: () => (asked++, EMPTY) }), parts());
    expect(asked).toBe(CHECK_SHIFTS.length);
    expect(r.overlaps).toBe(0);
    expect(r.failed.map((f) => [f.a, f.b])).toEqual([['a', 'b']]);
    expect(kernel.liveShapes).toBe(before);
  });

  it('empty the first time: asked again with one solid moved, and right', () => {
    let asked = 0;
    const r = total(lying({ common: (a, b, least) => (asked++ === 0 ? EMPTY : kernel.common(a, b, least)) }), parts());
    expect(asked).toBe(2);
    expect(r.failed).toEqual([]);
    expect(r.volume).toBeCloseTo(right, 2);
  });

  it('one of the solids whole, instead of what they share: refused, and released', () => {
    const before = kernel.liveShapes;
    const whole = (a: ShapeId) => ({ volume: Math.PI * 250, center: [0, 5, 0] as Vec3, shape: kernel.transformed(a, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]) });
    const r = total(lying({ common: (a) => whole(a) }), parts());
    expect(r.overlaps).toBe(0);
    expect(r.failed).toHaveLength(1);
    expect(kernel.liveShapes).toBe(before);
  });

  it('a piece of what they share, the rest left out: refused, and right the next time', () => {
    const before = kernel.liveShapes;
    let asked = 0;
    const piece = lying({
      common: (a, b, least) => {
        const all = kernel.common(a, b, least);
        if (asked++ > 0) return all;
        const moved = kernel.transformed(all.shape!, [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 0]);
        const some = kernel.common(all.shape!, moved, least);
        kernel.release(moved);
        kernel.release(all.shape!);
        return some;
      },
    });
    const r = total(piece, parts());
    expect(asked).toBe(2);
    expect(r.failed).toEqual([]);
    expect(r.volume).toBeCloseTo(right, 2);
    expect(kernel.liveShapes).toBe(before);
  });

  it('the right shape with a wrong volume: asked again; if it stays so, the overlap is still told, not dropped', () => {
    const before = kernel.liveShapes;
    let asked = 0;
    const half = (always: boolean) =>
      lying({
        common: (a, b, least) => {
          const c = kernel.common(a, b, least);
          return asked++ === 0 || always ? { ...c, volume: c.volume / 2 } : c;
        },
      });
    expect(total(half(false), parts()).volume).toBeCloseTo(right, 2);
    expect(asked).toBe(2);
    asked = 0;
    const r = total(half(true), parts());
    expect(asked).toBe(CHECK_SHIFTS.length);
    expect([r.overlaps, r.failed.length]).toEqual([1, 0]);
    expect(kernel.liveShapes).toBe(before);
  });

  it('a point wrongly said to be inside (it happens near a bent cord) does not make solids with room between them overlap', () => {
    // the pin is 0.01 mm free of the hole all round; every third point is said to be in both
    const classify: Kernel['classify'] = (id, points, tol) => kernel.classify(id, points, tol).map((w, i) => (i % 3 === 0 ? 'in' : w));
    expect(total(lying({ classify }), pair('loose', 'ring', HOME))).toEqual({ volume: 0, overlaps: 0, failed: [] });
  });

  it('every shift goes some way along each axis (one across a taper only cures nothing), and stays far under the depth of the points', () => {
    for (const s of CHECK_SHIFTS.slice(1)) {
      expect(Math.min(...s.map(Math.abs))).toBeGreaterThan(1e-6);
      expect(Math.hypot(...s)).toBeLessThan(CHECK_DEPTH / 20);
    }
  });
});
