/**
 * ADR 0334: a connector added to a part that exists, on faces that look every way. Measured with points in the frame of the face, whose origin and normal are
 * worked out here; the part below the face must not change, and the connector must follow the face.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { applyCommand, DocHistory, isShown, type PartDoc, type Ref } from '@3db/model';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import { Regenerator } from '@3db/regen';
import { insertLuer, LUER_IDS, luerPartDoc, luerTargetProblem, startLuer, type LuerId } from '@3db/library';
import { build, circle, extrude, front, rectangle, sketch, statuses } from '../phase1/builders';
import { Gauge, type P3 } from '../support/luerMeasure';

let kernel: Kernel;
let solver: PlaneGcsSolver;
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
});
const rebuild = (doc: PartDoc) => new Regenerator(kernel, solver).rebuild(doc);
const bad = (r: ReturnType<typeof rebuild>) => statuses(r).filter((s) => !s.endsWith('=ok'));

/** a 40 × 30 × 20 block with its corner on the origin, and a Ø3 hole through it along z at (12, 11) */
const block = (width = 40): PartDoc =>
  build(sketch('s', front, rectangle('r', 0, 0, width, 30)), extrude('e1', 's', 'boss', { type: 'blind', depth: '20' }), sketch('s2', front, circle('h', 12, 11, 1.5)), extrude('c1', 's2', 'cut', { type: 'throughAll', reverse: true }));

/** the planar faces of a body with the fingerprint a picked one has */
function planes(doc: PartDoc): { ref: Ref; n: P3; c: P3 }[] {
  const body = rebuild(doc).body!;
  return body.topology.faces.flatMap((f, i) => (f.geometry?.type === 'plane' ? [{ ref: { kind: 'face' as const, name: body.names.faces[i]!, fingerprint: { type: 'plane', size: f.area, center: f.center as P3, dir: f.normal as P3 } }, n: f.normal as P3, c: f.center as P3 }] : []));
}
const insert = (doc: PartDoc, id: LuerId, target: Parameters<typeof insertLuer>[2]) => insertLuer(doc, id, target).reduce(applyCommand, doc);

describe('beginning a part without a body from a connector (ADR 0337)', () => {
  it.each(LUER_IDS)('%s: what the part has already stays, the body is that of a new part, and one undo takes it back', (id) => {
    let doc = build(sketch('s', front, rectangle('r', 0, 0, 7, 5)));
    doc = applyCommand(doc, { type: 'addVariable', variable: { id: 'var_luer_d', name: 'luer_d', expr: '99' } });
    doc = applyCommand(doc, { type: 'setProperty', name: 'Standard', value: 'mine' });
    const history = new DocHistory(doc);
    history.applyBatch(startLuer(doc, id), 'luer');
    const r = rebuild(history.doc);
    expect(bad(r)).toEqual([]);
    expect(r.bodies).toHaveLength(1);
    const alone = rebuild(luerPartDoc(id));
    expect(alone.bodies).toHaveLength(1);
    const volume = kernel.massProps(alone.body!.shape).volume;
    expect(volume).toBeGreaterThan(50);
    expect(kernel.massProps(r.body!.shape).volume).toBeCloseTo(volume, 6);
    expect(history.doc.features[0]).toEqual(doc.features[0]);
    expect(history.doc.variables[0]).toEqual(doc.variables[0]);
    expect(history.doc.properties).toEqual({ ...doc.properties, Standard: 'mine' });
    history.undo();
    expect(history.doc).toEqual(doc);
  });

  it('goes where the rollback bar is, and names the standard in a part that does not say', () => {
    const doc = { ...build(sketch('s', front, rectangle('r', 0, 0, 7, 5)), extrude('e1', 's', 'boss', { type: 'blind', depth: '2' })), rollbackIndex: 1 };
    const made = startLuer(doc, 'B.3').reduce(applyCommand, doc);
    expect(made.features[0]!.id).toBe('s');
    expect(made.features.at(-1)!.id).toBe('e1');
    expect(made.properties['Standard']).toBe('ISO 80369-7:2021 B.3');
  });
});

describe('adding a connector to a part', () => {
  it('stands on each of the six faces, square to it, and leaves the part below alone', () => {
    const doc = block();
    const before = new Gauge(kernel, rebuild(doc).body!.shape);
    const all = planes(doc);
    expect(all).toHaveLength(6);
    const middle = all.reduce((sum, f) => sum + f.c[2], 0) / 6;
    for (const { ref, n, c } of all) {
      const r = rebuild(insert(doc, 'B.1', { face: ref }));
      expect(bad(r)).toEqual([]);
      expect(r.bodies).toHaveLength(1);
      expect(kernel.isValid(r.body!.shape)).toBe(true);
      const g = new Gauge(kernel, r.body!.shape);
      // two directions in the face
      const u: P3 = Math.abs(n[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
      const w: P3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const at = (h: number, a: number, b: number): P3 => [0, 1, 2].map((i) => c[i]! + n[i]! * h + u[i]! * a + w[i]! * b) as P3;
      for (const [a, b] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
        // 9 mm long, Ø4.0025 at 0.75 from the tip, a Ø2 bore
        const wall = g.between(at(8.25, a * 1.5, b * 1.5), at(8.25, a * 3, b * 3));
        expect(Math.hypot(...wall.map((x, i) => x - at(8.25, 0, 0)[i]!))).toBeCloseTo(4.0025 / 2, 4);
        expect(g.inside(at(8.95, a * 1.3, b * 1.3))).toBe(true);
        expect(g.inside(at(9.01, a * 1.3, b * 1.3))).toBe(false);
        expect(g.inside(at(3, a * 0.9, b * 0.9))).toBe(false);
      }
      // every point of the block that is not on one of its surfaces
      for (let i = 0; i < 60; i++) {
        const q: P3 = [0.5 + ((i * 7) % 39), 0.5 + ((i * 11) % 29), middle + ((i % 9) - 4) * 2.1];
        expect(g.inside(q)).toBe(before.inside(q));
      }
    }
  });

  it.each(LUER_IDS)('%s goes on a face, centred on a hole, with its bore opening into it', (id) => {
    const doc = block();
    const body = rebuild(doc).body!;
    const face = planes(doc).find((p) => p.n[2] > 0.9)!;
    const edge = body.topology.edges.findIndex((e) => e.geometry?.type === 'circle' && Math.abs(e.mid[2] - face.c[2]) < 1e-6);
    const facts = body.topology.edges[edge]!;
    const at: Ref = { kind: 'edge', name: body.names.edges[edge]!, fingerprint: { type: 'circle', size: 3 * Math.PI, center: [12, 11, face.c[2]] } };
    expect(facts.geometry?.type).toBe('circle');
    const r = rebuild(insert(doc, id, { face: face.ref, at, bore: 1 }));
    expect(bad(r)).toEqual([]);
    expect(r.bodies).toHaveLength(1);
    expect(kernel.isValid(r.body!.shape)).toBe(true);
    for (const s of r.sketches.values()) expect(s.solved.dof).toBe(0);
    const g = new Gauge(kernel, r.body!.shape);
    for (let z = face.c[2] - 19.9; z < face.c[2] + 12; z += 0.37) expect(g.inside([12, 11, z])).toBe(false);
    expect(kernel.extent(r.body!.shape).max[2]).toBeCloseTo(face.c[2] + { 'C.2': 10.5, 'C.5': 10.5, 'B.1': 9, 'B.2': 9, 'B.3': 9, 'B.5': 9, 'B.6': 9 }[id as string]! || face.c[2] + 7.5, 4);
  }, 60_000);

  it.each(['B.1', 'B.6'] as LuerId[])('%s: the bore goes as deep into a solid face as asked, and not at all for 0', (id) => {
    const doc = block();
    const { ref, c } = planes(doc).find((p) => p.n[0] > 0.9)!;
    for (const bore of [0, 4]) {
      const r = rebuild(insert(doc, id, { face: ref, bore }));
      expect(bad(r)).toEqual([]);
      const g = new Gauge(kernel, r.body!.shape);
      // on the axis, from 1 mm above the face down into the block
      const floor = g.between([c[0] + 1, c[1], c[2]], [c[0] - 6, c[1], c[2]]);
      expect(c[0] - floor[0]).toBeCloseTo(bore, 4);
    }
  });

  it('stands square on a slanted face', () => {
    const wedge = build(sketch('s', front, { entities: [{ id: 'a', type: 'point', x: 0, y: 0 }, { id: 'b', type: 'point', x: 30, y: 0 }, { id: 'c', type: 'point', x: 0, y: 40 }, { id: 'ab', type: 'line', p1: 'a', p2: 'b' }, { id: 'bc', type: 'line', p1: 'b', p2: 'c' }, { id: 'ca', type: 'line', p1: 'c', p2: 'a' }], constraints: [{ id: 'k1', type: 'coincident', a: 'a', b: '@origin' }, { id: 'k2', type: 'horizontal', a: 'ab' }, { id: 'k3', type: 'vertical', a: 'ca' }, { id: 'k4', type: 'distance', a: 'ab', value: '30' }, { id: 'k5', type: 'distance', a: 'ca', value: '40' }] }), extrude('e1', 's', 'boss', { type: 'blind', depth: '20' }));
    const slant = planes(wedge).find((p) => Math.abs(p.n[0] - 0.8) < 1e-6)!;
    const r = rebuild(insert(wedge, 'B.6', { face: slant.ref }));
    expect(bad(r)).toEqual([]);
    const g = new Gauge(kernel, r.body!.shape);
    const on = (h: number, z: number): P3 => [slant.c[0] + 0.8 * h, slant.c[1] + 0.6 * h, slant.c[2] + z];
    expect(g.inside(on(8.95, 2.7))).toBe(true);
    expect(g.inside(on(9.02, 2.7))).toBe(false);
    expect(g.inside(on(8, 1.5))).toBe(false);
  });

  it('follows the face when the part changes', () => {
    const doc = block();
    const right = planes(doc).find((p) => p.n[0] > 0.9)!;
    const made = insert(doc, 'B.2', { face: right.ref });
    const wider = applyCommand(made, { type: 'setDimension', featureId: 's', constraintId: 'rw', value: '55' });
    const r = rebuild(wider);
    expect(bad(r)).toEqual([]);
    expect(kernel.extent(r.body!.shape).max[0]).toBeCloseTo(64, 4);
  });

  it('a second one has names of its own, and one undo takes all of it back', () => {
    const doc = block();
    const [top, right] = [planes(doc).find((p) => p.n[1] > 0.9)!, planes(doc).find((p) => p.n[0] > 0.9)!];
    const history = new DocHistory(doc);
    history.applyBatch(insertLuer(history.doc, 'B.6', { face: top.ref }), 'one');
    const one = history.doc;
    history.applyBatch(insertLuer(history.doc, 'B.6', { face: right.ref }), 'two');
    const r = rebuild(history.doc);
    expect(bad(r)).toEqual([]);
    expect(r.bodies).toHaveLength(1);
    // the points, axes and planes that only place it are not drawn
    const placing = history.doc.features.filter((f) => f.type.startsWith('ref'));
    expect(placing.length).toBeGreaterThan(6);
    for (const f of placing) expect(isShown(history.doc, f.id), f.name).toBe(false);
    expect(new Set(history.doc.features.map((f) => f.name)).size).toBe(history.doc.features.length);
    history.undo();
    expect(history.doc).toEqual(one);
    history.undo();
    expect(history.doc).toEqual(doc);
  });

  it('refuses what it cannot stand on, and says why', () => {
    const face = planes(block())[0]!.ref;
    expect(luerTargetProblem({ face })).toBeNull();
    expect(luerTargetProblem({ face: { ...face, fingerprint: { ...face.fingerprint!, type: 'cylinder' } } })).toMatch(/平面/);
    expect(luerTargetProblem({ face: { kind: 'face', name: face.name } })).toMatch(/平面/);
    const vertex = (center: P3): Ref => ({ kind: 'vertex', name: 'v', fingerprint: { type: 'point', size: 0, center } });
    const { center, dir } = face.fingerprint!;
    expect(luerTargetProblem({ face, at: vertex(center) })).toBeNull();
    expect(luerTargetProblem({ face, at: vertex(center.map((x, i) => x + dir![i]! * 0.01) as P3) })).toMatch(/不在/);
    expect(luerTargetProblem({ face, at: { kind: 'edge', name: 'x', fingerprint: { type: 'line', size: 1, center } } })).toMatch(/圓邊/);
    for (const bore of [-1, NaN, Infinity]) expect(luerTargetProblem({ face, bore })).toMatch(/孔深/);
  });
});
