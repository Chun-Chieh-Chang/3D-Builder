/**
 * cavitySystems (ADR 0267): history-free discovery of enclosed cavities from the shape itself, so imported
 * bodies without a feature history (STEP) can show 空腔分布. A void reachable through openings on the outer
 * surface is discovered and measured; a void fully sealed in material with no opening is NOT (documented
 * limitation: without a mouth there is nothing to seed the search from).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { Kernel } from '@3db/kernel';
import { PlaneGcsSolver } from '@3db/sketch';
import { Regenerator, type RebuildResult } from '@3db/regen';
import { applyCommand, type CombineFeature, type Feature, type PartDoc } from '@3db/model';
import { build, circle, extrude, front, rectangle, sketch, statuses } from '../phase1/builders';

let kernel: Kernel;
let solver: PlaneGcsSolver;
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
});

const ok = (r: RebuildResult) => statuses(r).filter((s) => !s.endsWith('=ok'));
const combine = (id: string, op: CombineFeature['op'], main: string, ...tools: string[]): Feature => ({
  id,
  type: 'combine',
  name: id,
  suppressed: false,
  op,
  main: { kind: 'body', name: main },
  tools: tools.map((name) => ({ kind: 'body', name })),
});
const add = (doc: PartDoc, ...features: Feature[]) => features.reduce((d, feature) => applyCommand(d, { type: 'insertFeature', feature, index: d.features.length }), doc);

/** A box x0..x1 × 0..depth on the front plane, height high. */
const slab = (id: string, x0: number, width: number, depth: number, height: number): Feature[] => [
  sketch(`s${id}`, front, rectangle(`r${id}`, x0, 0, width, depth)),
  extrude(`e${id}`, `s${id}`, 'boss', { type: 'blind', depth: String(height) }),
];
/** A cylinder on the front plane at (x, y), radius r, depth deep, as its own body. */
const pin = (n: number, x: number, y: number, r: number, deep: number): Feature[] => [
  sketch(`s${n}`, front, circle(`c${n}`, x, y, r)),
  { ...extrude(`e${n}`, `s${n}`, 'boss', { type: 'blind', depth: String(deep) }), merge: false } as Feature,
];

describe('cavitySystems (imported-body discovery, ADR 0267)', () => {
  it('discovers a through tunnel from the geometry alone and reports its volume, mesh and anchor', () => {
    const doc = add(build(...slab('a', 0, 20, 10, 10)), ...pin(2, 4, 5, 1.5, 12), combine('bore2', 'subtract', 'ea', 'e2'));
    const master = new Regenerator(kernel, solver);
    try {
      const r = master.rebuild(doc);
      expect(ok(r)).toEqual([]);
      expect(r.bodies).toHaveLength(1);
      const systems = kernel.cavitySystems(r.bodies[0]!.shape);
      expect(systems).toHaveLength(1);
      expect(systems[0]!.volume).toBeCloseTo(Math.PI * 1.5 ** 2 * 10, 5);
      expect(systems[0]!.mesh.indices.length / 3).toBeGreaterThan(0);
      const anchor = systems[0]!.anchor;
      expect(Math.hypot(anchor[0] - 4, anchor[1] - 5)).toBeLessThan(1.5);
      expect(anchor[2]).toBeGreaterThan(0);
      expect(anchor[2]).toBeLessThan(10);
    } finally {
      master.dispose();
    }
  });

  it('reports disjoint tunnels separately, largest volume first', () => {
    const doc = add(
      build(...slab('a', 0, 20, 10, 10)),
      ...pin(2, 4, 5, 1.5, 12),
      ...pin(3, 13, 5, 2.5, 12),
      combine('bore2', 'subtract', 'ea', 'e2'),
      combine('bore3', 'subtract', 'ea', 'e3'),
    );
    const master = new Regenerator(kernel, solver);
    try {
      const r = master.rebuild(doc);
      expect(ok(r)).toEqual([]);
      const systems = kernel.cavitySystems(r.bodies[0]!.shape);
      expect(systems).toHaveLength(2);
      expect(systems[0]!.volume).toBeCloseTo(Math.PI * 2.5 ** 2 * 10, 5);
      expect(systems[1]!.volume).toBeCloseTo(Math.PI * 1.5 ** 2 * 10, 5);
      expect(Math.hypot(systems[1]!.anchor[0] - 4, systems[1]!.anchor[1] - 5)).toBeLessThan(1.5);
      expect(Math.hypot(systems[0]!.anchor[0] - 13, systems[0]!.anchor[1] - 5)).toBeLessThan(2.5);
    } finally {
      master.dispose();
    }
  });

  it('does not list a void fully enclosed in material (documented limitation: no mouth to seed from)', () => {
    const doc = add(build(...slab('a', 0, 20, 10, 10)), ...pin(2, 4, 5, 1.5, 4));
    const master = new Regenerator(kernel, solver);
    try {
      const r = master.rebuild(doc);
      expect(ok(r)).toEqual([]);
      const body = r.bodies.find((b) => b.id === 'ea')!.shape;
      const tool = r.bodies.find((b) => b.id === 'e2')!.shape;
      const moved = kernel.transformed(tool, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 3]);
      try {
        const cut = kernel.boolean('cut', body, moved).shape;
        try {
          expect(kernel.cavitySystems(cut)).toEqual([]);
        } finally {
          kernel.release(cut);
        }
      } finally {
        kernel.release(moved);
      }
    } finally {
      master.dispose();
    }
  });

  it('releases every shape it makes: liveShapes is the same after repeated runs', () => {
    const doc = add(build(...slab('a', 0, 20, 10, 10)), ...pin(2, 4, 5, 1.5, 12), combine('bore2', 'subtract', 'ea', 'e2'));
    const master = new Regenerator(kernel, solver);
    try {
      const r = master.rebuild(doc);
      expect(ok(r)).toEqual([]);
      const shape = r.bodies[0]!.shape;
      kernel.cavitySystems(shape);
      const live = kernel.liveShapes;
      for (let i = 0; i < 5; i++) {
        expect(kernel.cavitySystems(shape)).toHaveLength(1);
        expect(kernel.liveShapes).toBe(live);
      }
    } finally {
      master.dispose();
    }
  });

  it('WASM Heap gate: ground truth exists and stays above 0; growth is printed, not asserted away (§3.1/§3.5)', () => {
    const getHeap = (): number => {
      const oc = (kernel as unknown as { oc?: { wasmMemory?: { buffer?: { byteLength?: number } } } }).oc;
      const size = oc?.wasmMemory?.buffer?.byteLength;
      if (!size) throw new Error('WASM Memory buffer not found');
      return size;
    };
    const doc = add(build(...slab('a', 0, 20, 10, 10)), ...pin(2, 4, 5, 1.5, 12), combine('bore2', 'subtract', 'ea', 'e2'));
    const master = new Regenerator(kernel, solver);
    try {
      const r = master.rebuild(doc);
      const shape = r.bodies[0]!.shape;
      expect(getHeap()).toBeGreaterThan(0);
      const initial = getHeap();
      for (let i = 0; i < 5; i++) kernel.cavitySystems(shape);
      const growthMiB = (getHeap() - initial) / (1024 * 1024);
      // eslint-disable-next-line no-console
      console.log(`[cavity-systems heap] growth over 5 analytic discoveries: ${growthMiB.toFixed(3)} MiB (analytic operands; not asserted to 0, §3.5)`);
    } finally {
      master.dispose();
    }
  });

  it('fuzz: 100 random blocks with a through tunnel discover exactly one void of the right volume, 0 crashes (§3.4)', () => {
    let seed = 0x2545f491;
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    for (let k = 0; k < 100; k++) {
      const width = 8 + rnd() * 24;
      const depth = 6 + rnd() * 12;
      const height = 4 + rnd() * 12;
      const radius = 0.6 + rnd() * 2.2;
      const cx = 1 + radius + rnd() * (width - 2 - 2 * radius);
      const cy = 1 + radius + rnd() * (depth - 2 - 2 * radius);
      const doc = add(
        build(...slab(`a${k}`, 0, width, depth, height)),
        ...pin(k + 10, cx, cy, radius, height + 2),
        combine(`bore${k}`, 'subtract', `ea${k}`, `e${k + 10}`),
      );
      const master = new Regenerator(kernel, solver);
      try {
        const r = master.rebuild(doc);
        expect(ok(r), `seed case ${k}`).toEqual([]);
        const systems = kernel.cavitySystems(r.bodies[0]!.shape);
        expect(systems, `seed case ${k}`).toHaveLength(1);
        const expected = Math.PI * radius * radius * height;
        expect(Math.abs(systems[0]!.volume - expected) / expected, `seed case ${k}`).toBeLessThan(1e-4);
        expect(Math.hypot(systems[0]!.anchor[0] - cx, systems[0]!.anchor[1] - cy), `seed case ${k}`).toBeLessThan(radius);
      } finally {
        master.dispose();
      }
    }
  }, 300_000);
});
