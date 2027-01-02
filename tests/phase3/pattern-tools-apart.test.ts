/**
 * ADR 0345: whether the instances of a pattern of cuts run into one another is told by their tools where those are apart, and by what the cuts took away, as
 * before, where they are not. The answer has to be the one the check of what was taken away gives, and the one the distances between the holes give.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { Feature, PartDoc } from '@3db/model';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import { Regenerator, type RebuildResult } from '@3db/regen';
import { build, circle, extrude, face, front, rectangle, sketch } from '../phase1/builders';

interface Inside {
  toolsApart(...a: unknown[]): boolean;
  commonWithTools(...a: unknown[]): unknown;
}
let kernel: Kernel;
let solver: PlaneGcsSolver;
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
});

/** The rebuild, with how often what the cuts took away was worked out; `old` decides by that alone, as before ADR 0345. */
function rebuild(doc: PartDoc, old = false): { r: RebuildResult; taken: number; volume: number } {
  const regen = new Regenerator(kernel, solver, new Map());
  const inside = regen as unknown as Inside;
  if (old) vi.spyOn(inside, 'toolsApart').mockReturnValue(false);
  const taken = vi.spyOn(inside, 'commonWithTools');
  const r = regen.rebuild(doc);
  const volume = r.bodies.reduce((v, b) => v + kernel.massProps(b.shape).volume, 0);
  regen.dispose();
  return { r, taken: taken.mock.calls.length, volume };
}
const pattern = (r: RebuildResult) => r.features.find((f) => f.id === 'pat1')!;

const right = { kind: 'datum', name: 'plane:right' } as const;
const linear = (seeds: string[], spacing: number, count: number): Feature => ({ id: 'pat1', type: 'pattern', name: 'pat1', suppressed: false, seeds, def: { mode: 'linear', dir1: { ref: right, spacing: String(spacing), count: String(count) } } }) as Feature;
/** A plate 60 × 20 × 5 with a hole of radius `r` at (x, y), cut 5 deep, and a second one if given; then the pattern along x. */
const plate = (holes: { x: number; y: number; r: number }[], spacing: number, count: number): PartDoc =>
  build(
    sketch('s1', front, rectangle('p', 0, 0, 60, 20)),
    extrude('e1', 's1', 'boss', { type: 'blind', depth: '5' }),
    ...holes.flatMap((h, i) => [sketch(`h${i}`, face('e1:cap:end'), circle(`k${i}`, h.x, h.y, h.r)), extrude(`c${i}`, `h${i}`, 'cut', { type: 'blind', depth: '5' })]),
    linear(holes.map((_, i) => `c${i}`), spacing, count),
  );

describe('whether the instances of a pattern of cuts run into one another (ADR 0345)', () => {
  it('tools whose boxes meet but which are apart settle it, and what the cuts took away is not worked out', () => {
    // the copy of the first hole is (3, 3.2) from the second one: 4.39 between centres of radius 2, while their boxes meet
    const doc = plate([{ x: 6, y: 6, r: 2 }, { x: 13, y: 9.2, r: 2 }], 10, 3);
    const common = vi.spyOn(kernel, 'common');
    const now = rebuild(doc);
    const compared = common.mock.calls.length;
    common.mockRestore();
    expect(compared).toBeGreaterThan(0);
    expect(pattern(now.r).status).toBe('ok');
    expect(now.taken).toBe(0);
    expect(rebuild(doc, true).taken).toBe(1);
    expect(now.volume).toBeCloseTo(60 * 20 * 5 - 6 * Math.PI * 4 * 5, 6);
  });

  it('tools that run into one another outside the body only are not an overlap: what was taken away decides', () => {
    // the hole lies half over the edge of the plate: radius 3 about y = -2.5, so two of them 5 apart meet at y = -2.5 ± 1.66, off the plate
    const doc = plate([{ x: 10, y: -2.5, r: 3 }], 5, 2);
    const now = rebuild(doc);
    expect(pattern(now.r).status).toBe('ok');
    expect(now.taken).toBe(1);
    expect(now.volume).toBeCloseTo(rebuild(doc, true).volume, 9);
  });

  it('instances that run into one another are still refused, naming the two', () => {
    const doc = plate([{ x: 10, y: 10, r: 3 }], 5, 3);
    const now = rebuild(doc);
    expect(pattern(now.r).status).toBe('error');
    expect(pattern(now.r).message).toBe(pattern(rebuild(doc, true).r).message);
  });

  it('leaves no shape behind, whichever way it was decided', () => {
    const live = kernel.liveShapes;
    for (const doc of [plate([{ x: 10, y: 10, r: 3 }], 5, 3), plate([{ x: 10, y: -2.5, r: 3 }], 5, 2), plate([{ x: 10, y: 10, r: 2 }], 9, 3)]) rebuild(doc);
    expect(kernel.liveShapes).toBe(live);
  });

  it('fuzz: 120 patterns of one or two holes, the same answer as what was taken away gives and as the distances give', () => {
    let seed = 344;
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const said = { quick: 0, apart: 0, overlap: 0 };
    for (let i = 0; i < 120; i++) {
      const r = 1 + 2 * random();
      const count = 2 + Math.floor(random() * 3);
      // about one diameter apart, often within a hundredth of a millimetre of touching
      const spacing = 2 * r * (i % 3 === 0 ? 1 + (random() - 0.5) * 0.01 : 0.6 + 1.2 * random());
      const holes = [{ x: 5, y: 5, r }, ...(i % 2 ? [{ x: 5 + spacing * random(), y: 5 + 2 * r + 0.2 + 3 * random(), r }] : [])];
      const doc = plate(holes, spacing, count);
      const now = rebuild(doc);
      const before = rebuild(doc, true);
      const where = `#${i} r ${r} spacing ${spacing} count ${count} holes ${holes.length}`;
      expect(pattern(now.r).status, where).toBe(pattern(before.r).status);
      expect(pattern(now.r).message, where).toBe(pattern(before.r).message);
      expect(now.r.body!.names, where).toEqual(before.r.body!.names);
      expect(now.volume, where).toBe(before.volume);
      let nearest = Infinity;
      for (let m = 1; m < count; m++) for (const a of holes) for (const b of holes) nearest = Math.min(nearest, Math.hypot(a.x + m * spacing - b.x, a.y - b.y));
      if (nearest < 2 * r * (1 - 1e-3)) expect(pattern(now.r).status, where).toBe('error');
      if (nearest > 2 * r * (1 + 1e-6)) expect(pattern(now.r).status, where).toBe('ok');
      if (pattern(now.r).status === 'ok') said.apart++;
      else said.overlap++;
      if (now.taken === 0) said.quick++;
    }
    expect(said.apart).toBeGreaterThan(20);
    expect(said.overlap).toBeGreaterThan(20);
    expect(said.quick).toBeGreaterThan(20);
  }, 120_000);
});
