/**
 * ADR 0330: what a sketch is offered to snap to on another part of the assembly, on real shapes. The truth is the part moved by OCCT to where the assembly
 * has it, its corners and circle centers projected here by hand. The real interface: tests/e2e/manual-asm-sketch-snap.js.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { poseMatrix, type PartDoc, type PlaneFrame, type Pose } from '@3db/model';
import { Kernel } from '@3db/kernel';
import { PlaneGcsSolver } from '@3db/sketch';
import { followReferences, inversePose, otherPartSnapItems, poseFrame, Regenerator, type ReferenceScope, type SnapItem } from '@3db/regen';
import { externalIdsIn, samePose } from '../../apps/web/src/state/contextRefs';
import { build, circle, extrude, face, front, rectangle, sketch, statuses } from '../phase1/builders';

type P2 = [number, number];
const FRONT: PlaneFrame = { origin: [0, 0, 0], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] };
let kernel: Kernel;
let solver: PlaneGcsSolver;
let regen: Regenerator;
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
  regen = new Regenerator(kernel, solver, new Map());
});
afterAll(() => regen.dispose());

/** A block 40 × 30 × 12 with a hole of radius 4 through it at (20, 15). */
const block = (): PartDoc =>
  build(
    sketch('s', front, rectangle('r', 0, 0, 40, 30)),
    extrude('e', 's', 'boss', { type: 'blind', depth: '12' }),
    sketch('h', face('e:cap:end'), circle('k', 20, 15, 4)),
    extrude('x', 'h', 'cut', { type: 'throughAll' } as never),
  );
const bodyOf = (doc: PartDoc) => {
  const r = regen.rebuild(doc);
  expect(statuses(r).filter((s) => !s.endsWith('=ok'))).toEqual([]);
  return r.body!;
};
const corners = (items: SnapItem[]) => items.flatMap((i) => ('vertex' in i ? [i.vertex] : []));
const rounds = (items: SnapItem[]) => items.flatMap((i) => ('projected' in i && (i.projected.kind === 'circle' || i.projected.kind === 'arc') ? [i] : []));
const near = (a: P2, b: P2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-7;

describe('what another part offers a sketch (ADR 0330)', () => {
  it('its four corners once each and the center of its hole: no seam vertex, no circle twice', () => {
    const body = bodyOf(block());
    const items = otherPartSnapItems({ names: body.names, topology: body.topology, frame: FRONT });
    expect(corners(items)).toHaveLength(4);
    for (const at of [[0, 0], [40, 0], [40, 30], [0, 30]] as P2[]) expect(corners(items).some((c) => near(c, at)), String(at)).toBe(true);
    expect(rounds(items)).toHaveLength(1);
    expect(rounds(items)[0]!.projected).toMatchObject({ kind: 'circle', r: 4 });
    expect(near((rounds(items)[0]!.projected as { c: P2 }).c, [20, 15])).toBe(true);
    expect(items.every((i) => !!i.ref.fingerprint)).toBe(true);
  });

  it('of places that look the same, the one nearest the plane; seen from the side, corners and no center', () => {
    const body = bodyOf(block());
    const zs = body.topology.vertices.map((v) => v.point[2]);
    const [lo, hi] = [Math.min(...zs), Math.max(...zs)];
    expect(hi - lo).toBeCloseTo(12, 9);
    for (const [z, off] of [[hi + 5, 5], [lo - 7, 7]] as const) {
      const items = otherPartSnapItems({ names: body.names, topology: body.topology, frame: { ...FRONT, origin: [0, 0, z] } });
      for (const i of items) expect('off' in i && i.off).toBeCloseTo(off, 9);
    }
    const side: PlaneFrame = { origin: [0, 0, 0], xDir: [0, 1, 0], yDir: [0, 0, 1], normal: [1, 0, 0] };
    const seen = otherPartSnapItems({ names: body.names, topology: body.topology, frame: side });
    expect(corners(seen)).toHaveLength(4);
    expect(rounds(seen)).toHaveLength(0);
  });

  it('200 random places of the other part: every offer is where OCCT has it, and a sketch point made from it is followed there', () => {
    const body = bodyOf(block());
    let seed = 77;
    const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
    let [worst, centers, offers] = [0, 0, 0];
    for (let n = 0; n < 200; n++) {
      // one in four only turned about the normal of the sketch: the hole then stays parallel to it
      const q = n % 4 === 0 ? [0, 0, rnd(), rnd()] : [rnd(), rnd(), rnd(), rnd()];
      const len = Math.hypot(...q);
      const pose: Pose = { position: [rnd() * 100, rnd() * 100, rnd() * 100], rotation: q.map((c) => c / len) as Pose['rotation'] };
      const m = poseMatrix(pose);
      const moved = kernel.transformed(body.shape, [m[0]!, m[4]!, m[8]!, m[12]!, m[1]!, m[5]!, m[9]!, m[13]!, m[2]!, m[6]!, m[10]!, m[14]!]);
      const truth = kernel.topology(moved);
      kernel.release(moved);
      const scope: ReferenceScope = { names: body.names, topology: body.topology, frame: poseFrame(FRONT, inversePose(pose)) };
      const items = otherPartSnapItems(scope);
      offers += items.length;
      for (const i of items) {
        const at: P2 = 'vertex' in i ? i.vertex : (i as { projected: { c: P2 } }).projected.c;
        const real = 'vertex' in i ? truth.vertices[body.names.vertices.indexOf(i.ref.name)]!.point : (truth.edges[body.names.edges.indexOf(i.ref.name)]!.geometry as { center: number[] }).center;
        if (!('vertex' in i)) centers++;
        worst = Math.max(worst, Math.abs(at[0] - real[0]!), Math.abs(at[1] - real[1]!));
        if (!('vertex' in i)) continue;
        const drawn = { id: 's9', type: 'sketch' as const, name: 's9', suppressed: false, plane: front, entities: [{ id: 'p1', type: 'point' as const, x: 0, y: 0, ref: { ...i.ref, external: 'xref1' } }], constraints: [] };
        const p = followReferences(drawn, { ...scope, frame: FRONT, externals: new Map([['xref1', scope]]) }).entities[0]!;
        if (p.type !== 'point') throw new Error('not a point');
        worst = Math.max(worst, Math.abs(p.x - real[0]!), Math.abs(p.y - real[1]!));
      }
    }
    expect(offers).toBeGreaterThan(1000);
    expect(centers).toBeGreaterThanOrEqual(50);
    expect(worst).toBeLessThan(1e-9);
  });
});

describe('the references a sketch command needs (ADR 0330)', () => {
  it('finds each external reference once, wherever it is', () => {
    const at = (external?: string) => ({ kind: 'edge', name: 'a', ...(external ? { external } : {}) });
    expect(externalIdsIn({ type: 'addSketchItems', entities: [{ ref: at('xref2') }, { pierce: at('xref1') }, { ref: at('xref2') }, { ref: at() }, { p1: 'external' }], constraints: [] })).toEqual(['xref2', 'xref1']);
    expect(externalIdsIn({ type: 'addSketchItems', entities: [], constraints: [] })).toEqual([]);
  });

  it('tells a part that has moved from one that has not', () => {
    const a: Pose = { position: [1, 2, 3], rotation: [0, 0, 0, 1] };
    expect(samePose(a, { ...a })).toBe(true);
    expect(samePose(a, { ...a, position: [1, 2, 3.001] })).toBe(false);
    expect(samePose(a, { ...a, rotation: [0, 0, 1, 0] })).toBe(false);
  });
});
