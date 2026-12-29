/**
 * B3.1 (ADR 0137) on a whole part: a rebuild is a pure function of the document. The part is made up, with the shape that showed the defect on a
 * customer's part (whose file is gone, and its test with it): the inner arcs of a cut lie on the cylinder of the revolve, so the wall the cut makes
 * continues a face of the body, and the fillet at the foot of the lugs refers to that wall by the revolve's name. When the solver's last digits or the
 * name of that wall changed from one rebuild to the next, the fillet lost its edges. `solve-determinism` and `same-surface` test the parts of the cure
 * by themselves; here sketch, revolve, cut, naming and fillet run as the app runs them: from a fresh solver. Without `fresh` this test fails and
 * those two do not. It does not stand in for them: here OCCT merges the wall into the cylinder, so it passes without `inheritBodySurface`, and with
 * every rebuild on a fresh solver it passes without `canon`.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { Kernel } from '@3db/kernel';
import type { PartDoc, SketchFeature } from '@3db/model';
import { PlaneGcsSolver } from '@3db/sketch';
import { Regenerator, type RebuildResult } from '@3db/regen';
import { build, edge, extrude, fillet, front, revolve, sketch, statuses, type SketchParts } from '../phase1/builders';

const R = 3.125; // of the cylinder of the revolve, and of the inner arcs of the cut
const R_FLANGE = 5.35;
const STEP = 2.6; // where the flange starts, on a cone 28° up
const TOP = 5.7;
const HALF = 1.15; // half the width of a lug

/** The half section, drawn roughly as a hand draws it: the solver has a way to go, which is where the last digits come apart. */
const section = (): SketchParts => {
  const P: [number, number][] = [[0.2, -0.1], [3.4, 0.3], [2.8, 2.7], [4.9, 3.5], [5.6, 5.1], [0.3, 5.4], [-0.2, 6.6]];
  return {
    entities: [
      ...P.map(([x, y], i) => ({ id: `p${i}`, type: 'point' as const, x, y })),
      ...([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0]] as const).map(([a, b], i) => ({ id: `l${i}`, type: 'line' as const, p1: `p${a}`, p2: `p${b}` })),
      { id: 'ax', type: 'line', p1: 'p0', p2: 'p6', construction: true },
    ],
    constraints: [
      { id: 'o', type: 'coincident', a: 'p0', b: '@origin' },
      { id: 'h0', type: 'horizontal', a: 'l0' },
      { id: 'v1', type: 'vertical', a: 'l1' },
      { id: 'v3', type: 'vertical', a: 'l3' },
      { id: 'h4', type: 'horizontal', a: 'l4' },
      { id: 'v5', type: 'vertical', a: 'l5' },
      { id: 'vax', type: 'vertical', a: 'ax' },
      { id: 'an2', type: 'angle', a: 'l1', b: 'l2', value: '298' },
      { id: 'd0', type: 'distance', a: 'l0', value: String(R) },
      { id: 'd1', type: 'distance', a: 'l1', value: String(STEP) },
      { id: 'dx3', type: 'distanceX', a: '@origin', b: 'p3', value: String(R_FLANGE) },
      { id: 'dy5', type: 'distanceY', a: '@origin', b: 'p5', value: String(TOP) },
      { id: 'dax', type: 'distanceY', a: '@origin', b: 'p6', value: '7' },
    ],
  };
};

/** What is cut away on one side (`s`) of the lugs: between the cylinder and well outside the flange, down to a lug's side at each end. */
const side = (k: string, s: 1 | -1, half: number): SketchParts => {
  const P = { o: [0.1, -0.1], a: [3.2 * s, 1.0 * s], b: [6.9 * s, 1.4 * s], c: [-7.1 * s, 0.9 * s], d: [-2.7 * s, 1.3 * s] } as const;
  return {
    entities: [
      ...Object.entries(P).map(([id, [x, y]]) => ({ id: k + id, type: 'point' as const, x, y })),
      { id: `${k}in`, type: 'arc', center: `${k}o`, start: `${k}a`, end: `${k}d` },
      { id: `${k}out`, type: 'arc', center: `${k}o`, start: `${k}b`, end: `${k}c` },
      { id: `${k}l1`, type: 'line', p1: `${k}a`, p2: `${k}b` },
      { id: `${k}l2`, type: 'line', p1: `${k}c`, p2: `${k}d` },
    ],
    constraints: [
      { id: `${k}co`, type: 'coincident', a: `${k}o`, b: '@origin' },
      { id: `${k}ri`, type: 'radius', circle: `${k}in`, value: String(R) },
      { id: `${k}ro`, type: 'radius', circle: `${k}out`, value: '7.4' },
      { id: `${k}h1`, type: 'horizontal', a: `${k}l1` },
      { id: `${k}h2`, type: 'horizontal', a: `${k}l2` },
      { id: `${k}y1`, type: 'distanceY', a: '@origin', b: `${k}a`, value: String(half) },
      { id: `${k}y2`, type: 'distanceY', a: '@origin', b: `${k}d`, value: String(half) },
    ],
  };
};

const FEET = ['ul1', 'ul2', 'wl1', 'wl2'].map((l) => `{cut:side:s2.${l}|rev:side:s1.l1}`);
const part = (rounded = true, half = HALF): PartDoc =>
  build(
    sketch('s1', front, section()),
    revolve('rev', 's1', 'ax'),
    sketch('s2', { kind: 'datum', name: 'plane:top' }, side('u', 1, half), side('w', -1, half)),
    extrude('cut', 's2', 'cut', { type: 'blind', depth: '9', reverse: true }),
    ...(rounded ? [fillet('feet', FEET.map((e) => edge(e)), '0.3')] : []),
  );

/** The volume without the fillet: the cylinder, and the two lugs ring by ring (Simpson), each ring as wide as the lug and from the cone to the top. */
const volumeByFormula = () => {
  const n = 2000;
  const h = (R_FLANGE - R) / n;
  const ring = (r: number) => 4 * r * Math.asin(HALF / r) * (TOP - STEP - (r - R) * Math.tan((28 * Math.PI) / 180));
  let sum = ring(R) + ring(R_FLANGE);
  for (let i = 1; i < n; i++) sum += (i % 2 ? 4 : 2) * ring(R + i * h);
  return Math.PI * R * R * TOP + (sum * h) / 3;
};

describe('a whole part rebuilds the same way every time (B3.1)', () => {
  let kernel: Kernel;
  let solver: PlaneGcsSolver;
  beforeAll(async () => {
    kernel = await Kernel.load();
    solver = await PlaneGcsSolver.create();
  });

  const rebuild = async (doc: PartDoc, regen: Regenerator) => {
    await solver.fresh();
    return regen.rebuild(doc);
  };
  /** What must come out the same, numbers to the bit: what each feature said, every name, the volume, every solved sketch. */
  const facts = (r: RebuildResult) =>
    JSON.stringify({
      features: r.features.map((f) => [f.id, f.status, f.message, f.warnings, f.unresolved]),
      names: r.body?.names,
      volume: r.body ? kernel.massProps(r.body.shape).volume.toPrecision(17) : null,
      sketches: [...r.sketches].map(([id, s]) => [id, [...s.solved.geometry].map(([e, g]) => [e, g])]),
    }, (_k, v) => (typeof v === 'number' ? (Object.is(v, -0) ? '-0' : v.toPrecision(17)) : v));

  it('is the part it says: fully defined, the wall of the cut under the name of the revolve, the volume of the formula, the feet rounded', async () => {
    const regen = new Regenerator(kernel, solver, new Map());
    const plain = await rebuild(part(false), regen);
    expect(statuses(plain)).toEqual(['s1=ok', 'rev=ok', 's2=ok', 'cut=ok']);
    for (const [, s] of plain.sketches) expect(s.solved).toMatchObject({ status: 'fully', dof: 0 });
    expect(plain.body!.names.faces.filter((n) => /^cut:side:s2\.[uw](in|out)/.test(n))).toEqual([]);
    for (const e of FEET) expect(plain.body!.names.edges).toContain(e);
    const volume = kernel.massProps(plain.body!.shape).volume;
    expect(Math.abs(volume - volumeByFormula())).toBeLessThan(1e-6);
    const rounded = await rebuild(part(), regen);
    expect(statuses(rounded)).toEqual(['s1=ok', 'rev=ok', 's2=ok', 'cut=ok', 'feet=ok']);
    expect(kernel.massProps(rounded.body!.shape).volume).toBeGreaterThan(volume); // material in four inner corners
  });

  it('the first rebuild after loading, later ones, and those after other work: one answer, names and numbers to the bit', async () => {
    const doc = part();
    const regen = new Regenerator(kernel, solver, new Map());
    const first = facts(await rebuild(doc, regen));
    for (let i = 0; i < 4; i++) expect(facts(await rebuild(doc, regen)), `rebuild ${i + 2}`).toBe(first);
    for (let i = 0; i < 3; i++) {
      // what happens between two rebuilds in the app: a sketch being edited is solved, another part is built
      for (const f of part(true, HALF + 0.1 * (i + 1)).features) if (f.type === 'sketch') solver.solve(f as SketchFeature);
      const other = facts(await rebuild(part(true, HALF + 0.1 * (i + 1)), regen));
      expect(other, 'another part gives another answer: the comparison can tell them apart').not.toBe(first);
      expect(facts(await rebuild(doc, regen)), `after other work ${i + 1}`).toBe(first);
    }
    // a program just started
    kernel = await Kernel.load();
    solver = await PlaneGcsSolver.create();
    expect(facts(await rebuild(doc, new Regenerator(kernel, solver, new Map()))), 'a new kernel and a new solver').toBe(first);
  });
});
