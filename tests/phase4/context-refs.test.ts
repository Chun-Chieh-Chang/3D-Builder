/**
 * ADR 0324 slice 3b: creating references to another part while editing a part in its assembly.
 * Pure decisions (path, owner, cycles, undo) and the projection of an external element through
 * `convertEdges` / `faceEdges` / `referenceEntities`. The real interface is tested in
 * tests/e2e/manual-asm-context-parts.js and tests/e2e/manual-asm-context-refs.js.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyCommand,
  createEmptyPart,
  DocHistory,
  IdAllocator,
  poseMatrix,
  SCHEMA_VERSION,
  type ExternalPartRef,
  type PartDoc,
  type PlaneFrame,
  type Pose,
  type Ref,
} from '@3db/model';
import { edgeFingerprint, vertexFingerprint } from '@3db/naming';
import { Kernel } from '@3db/kernel';
import { PlaneGcsSolver, referenceEntities, type ModelItem } from '@3db/sketch';
import { convertEdges, faceEdges, poseFrame, inversePose, projectEdge, Regenerator, type ReferenceScope, type SourcePart } from '@3db/regen';
import { externalRefCycle, externalRefOf } from '../../apps/web/src/state/contextRefs';
import type { ContextPart } from '../../apps/web/src/state/contextParts';
import { build, circle, extrude, face, front, rectangle, sketch, statuses } from '../phase1/builders';

const FRONT: PlaneFrame = { origin: [0, 0, 0], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] };
const IDENTITY: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const HOLE = '{e:cap:end|x:side:h.k}';
const XREF = 'xref1';
const BASE = 'base.3dbx';

let kernel: Kernel;
let solver: PlaneGcsSolver;
const kept: Regenerator[] = [];
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
});
afterAll(() => kept.forEach((r) => r.dispose()));

const regen = (sources?: Record<string, SourcePart>) => {
  const r = new Regenerator(kernel, solver, new Map(), sources ? { get: (p) => sources[p] } : undefined);
  kept.push(r);
  return r;
};
const file = (key: string, doc: PartDoc): SourcePart => ({ key, doc, blobs: new Map() });

const baseDoc = (hx: number): PartDoc => build(
  sketch('s', front, rectangle('r', 0, 0, 40, 30)),
  extrude('e', 's', 'boss', { type: 'blind', depth: '12' }),
  sketch('h', face('e:cap:end'), circle('k', hx, 15, 4)),
  extrude('x', 'h', 'cut', { type: 'throughAll' } as never),
);

const part = (more: Partial<ContextPart> = {}): ContextPart => ({
  id: 'pin1', component: 'pin1', path: [], key: 'k-pin', file: 'parts/pin.3dbx', pose: IDENTITY, problem: null, ...more,
});
const xref = (more: Partial<ExternalPartRef> = {}): ExternalPartRef => ({ id: XREF, path: BASE, pose: IDENTITY, ...more });
const owner = { assembly: 'asm.3dba', component: 'plate', otherComponent: 'pin1' };

describe('creating an external reference (ADR 0324 slice 3b)', () => {
  it('finds the relative path, pose and owner, and reuses one entry per other part', () => {
    const take = (() => { let n = 0; return (p: string) => `${p}${++n}`; })();
    const first = externalRefOf({ part: part({ file: 'sub/pin.3dbx', pose: { position: [3, 4, 5], rotation: [0, 0, 0, 1] } }), ownPath: 'parts/plate.3dbx', owner, existing: [], takeId: take });
    expect(first).toEqual({ isNew: true, ref: { id: 'xref1', path: '../sub/pin.3dbx', pose: { position: [3, 4, 5], rotation: [0, 0, 0, 1] }, owner } });
    if (!('ref' in first)) throw new Error('expected a reference');
    const second = externalRefOf({ part: part({ file: 'sub/pin.3dbx', pose: { position: [9, 4, 5], rotation: [0, 0, 0, 1] } }), ownPath: 'parts/plate.3dbx', owner, existing: [first.ref], takeId: take });
    expect(second).toEqual({ isNew: false, ref: { ...first.ref, pose: { position: [9, 4, 5], rotation: [0, 0, 0, 1] } } });
    // a different assembly or component does not silently steal the reference
    const other = externalRefOf({ part: part({ file: 'sub/pin.3dbx' }), ownPath: 'parts/plate.3dbx', owner: { ...owner, otherComponent: 'pin2' }, existing: [first.ref], takeId: take });
    expect('ref' in other && other.ref.id).toBe('xref2');
  });

  it('refuses absolute paths, non-.3dbx files and missing files', () => {
    const take = (p: string) => `${p}1`;
    for (const p of [part({ file: undefined }), part({ file: '/pin.3dbx' }), part({ file: 'C:/pin.3dbx' }), part({ file: 'pin.STEP' })]) {
      expect(externalRefOf({ part: p, ownPath: 'plate.3dbx', owner, existing: [], takeId: take })).toEqual({ error: 'path' });
    }
  });

  it('the addExternalRef command validates, updates poses and undoes as one step', () => {
    const doc: PartDoc = { ...createEmptyPart(), schemaVersion: SCHEMA_VERSION };
    const history = new DocHistory(doc);
    expect(history.execute({ type: 'addExternalRef', ref: xref({ path: BASE, pose: { position: [1, 2, 3], rotation: IDENTITY.rotation }, owner }) })).toBeUndefined();
    expect(history.doc.externalRefs).toEqual([xref({ path: BASE, pose: { position: [1, 2, 3], rotation: IDENTITY.rotation }, owner })]);
    expect(history.doc.idCounters.xref).toBe(1);
    history.execute({ type: 'addExternalRef', ref: xref({ path: BASE, pose: { position: [7, 2, 3], rotation: IDENTITY.rotation }, owner }) });
    expect(history.doc.externalRefs).toHaveLength(1);
    expect(history.doc.externalRefs![0]!.pose.position).toEqual([7, 2, 3]);
    history.execute({ type: 'addExternalRef', ref: xref({ id: 'xref2', path: 'other.3dbx', pose: IDENTITY }) });
    expect(history.doc.externalRefs).toHaveLength(2);
    // bad path, non-finite pose and changing an id's file are refused without changing the document
    const before = history.doc;
    expect(() => applyCommand(before, { type: 'addExternalRef', ref: xref({ id: 'xref3', path: 'pin.STEP' }) })).toThrow();
    expect(() => applyCommand(before, { type: 'addExternalRef', ref: xref({ pose: { position: [NaN, 0, 0], rotation: IDENTITY.rotation } }) })).toThrow();
    expect(() => applyCommand(before, { type: 'addExternalRef', ref: xref({ path: 'other.3dbx' }) })).toThrow();
    history.undo();
    expect(history.doc.externalRefs).toHaveLength(1);
    expect(history.doc.externalRefs![0]!.id).toBe(XREF);
    history.undo();
    history.undo();
    expect(history.doc.externalRefs).toBeUndefined();
  });

  it('rejects a direct or indirect cycle back to the part being edited', async () => {
    const docs: Record<string, PartDoc> = {
      'parts/a.3dbx': { ...createEmptyPart(), externalRefs: [xref({ path: 'b.3dbx' })] },
      'parts/b.3dbx': { ...createEmptyPart(), externalRefs: [xref({ path: 'sub/c.3dbx' })] },
      'parts/sub/c.3dbx': { ...createEmptyPart(), externalRefs: [xref({ path: '../a.3dbx' })] },
      'parts/ok.3dbx': { ...createEmptyPart(), externalRefs: [xref({ path: 'nested/d.3dbx' })] },
      'parts/nested/d.3dbx': createEmptyPart(),
      // a derived-body master also forms a cycle back to the part being edited
      'parts/derived.3dbx': { ...createEmptyPart(), features: [{ id: 'm', name: 'master', type: 'derivedBody', source: 'a.3dbx', body: 'e', suppressed: false }] },
    };
    const read = async (path: string) => docs[path] ?? null;
    expect(await externalRefCycle('parts/a.3dbx', 'parts/ok.3dbx', read)).toBe(false);
    expect(await externalRefCycle('parts/a.3dbx', 'parts/b.3dbx', read)).toBe(true);
    expect(await externalRefCycle('parts/a.3dbx', 'parts/sub/c.3dbx', read)).toBe(true);
    expect(await externalRefCycle('parts/a.3dbx', 'parts/derived.3dbx', read)).toBe(true);
    expect(await externalRefCycle('parts/a.3dbx', 'parts/a.3dbx', read)).toBe(true);
    expect(await externalRefCycle('parts/a.3dbx', 'parts/missing.3dbx', read)).toBe(false);
  });

  it('convertEdges and faceEdges project an external element and keep its part id', () => {
    const base = regen().rebuild(baseDoc(20));
    expect(statuses(base)).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
    const body = base.body!;
    const ext: ReferenceScope = { names: body.names, topology: body.topology, frame: FRONT };
    const scope: ReferenceScope = { names: { faces: [], edges: [], vertices: [] }, topology: { faces: [], edges: [], vertices: [] }, frame: FRONT, externals: new Map([[XREF, ext]]) };
    const holeName = body.names.edges.includes(HOLE) ? HOLE : body.names.edges.find((n) => n.includes('h.k'))!;
    const index = body.names.edges.indexOf(holeName);
    const ref: Ref = { kind: 'edge', name: holeName, fingerprint: edgeFingerprint(body.topology, index), external: XREF };
    const got = convertEdges(scope, [ref], 'convert');
    expect(got.errors).toEqual([]);
    expect(got.items).toHaveLength(1);
    expect(got.items[0]!.ref).toEqual(ref);
    expect(got.items[0]).toMatchObject({ projected: { kind: 'circle', c: [20, 15], r: 4 } });
    // the outline of a face of the other part marks each edge with that part's id
    const cap = body.names.faces.find((n) => n.includes('cap') && n.includes('end')) ?? body.names.faces[0]!;
    const outline = faceEdges(scope, { kind: 'face', name: cap, external: XREF });
    expect(outline.length).toBeGreaterThan(1);
    expect(outline.every((e) => e.external === XREF)).toBe(true);
    const all = convertEdges(scope, outline, 'convert');
    expect(all.errors).toEqual([]);
    expect(all.items.every((i) => i.ref.external === XREF)).toBe(true);
  });

  it('the same persistent names in two parts do not collide in the sketch', () => {
    const own = regen().rebuild(baseDoc(20)).body!;
    const other = regen().rebuild(baseDoc(25)).body!;
    const name = own.names.edges.find((n) => n.includes('h.k'))!;
    const i = own.names.edges.indexOf(name);
    const items: ModelItem[] = [
      { ref: { kind: 'edge', name, fingerprint: edgeFingerprint(own.topology, i) }, projected: { kind: 'circle', c: [20, 15], r: 4 } },
      { ref: { kind: 'edge', name, fingerprint: edgeFingerprint(other.topology, i), external: 'xref1' }, projected: { kind: 'circle', c: [25, 15], r: 4 } },
      { ref: { kind: 'edge', name, fingerprint: edgeFingerprint(other.topology, i), external: 'xref2' }, projected: { kind: 'circle', c: [30, 15], r: 4 } },
    ];
    const ids = new IdAllocator({}, []);
    const r = referenceEntities({ entities: [] }, ids, items);
    expect('error' in r).toBe(false);
    const added = 'edit' in r ? r.edit.add?.entities ?? [] : [];
    expect(added.filter((e) => e.type === 'circle')).toHaveLength(3);
    // adding the same external element twice is still refused
    const again = referenceEntities({ entities: added }, ids, items.slice(0, 2));
    expect('error' in again).toBe(true);
    // the same persistent name in a different part is not mistaken for one already in the sketch
    const thirdPart: ModelItem = { ...items[2]!, ref: { ...items[2]!.ref, external: 'xref3' }, projected: { kind: 'circle', c: [35, 15], r: 4 } };
    const otherPart = referenceEntities({ entities: added }, ids, [thirdPart]);
    expect('error' in otherPart).toBe(false);
    expect('edit' in otherPart && (otherPart.edit.add?.entities ?? []).filter((e) => e.type === 'circle')).toHaveLength(1);
  });

  it('Regenerator.externalBodyOf resolves the other part for the worker\'s external scope', () => {
    const doc = coverDoc();
    const r = regen({ [BASE]: file('/project/' + BASE, baseDoc(20)) });
    expect(statuses(r.rebuild(doc))).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
    const found = r.externalBodyOf(XREF);
    expect(found).toBeDefined();
    expect(found!.names.edges).toContain(HOLE);
    const ext: ReferenceScope = { names: found!.names, topology: found!.topology, frame: FRONT };
    const scope: ReferenceScope = { names: { faces: [], edges: [], vertices: [] }, topology: { faces: [], edges: [], vertices: [] }, frame: FRONT, externals: new Map([[XREF, ext]]) };
    const got = convertEdges(scope, [{ kind: 'edge', name: HOLE, external: XREF }], 'convert');
    expect(got.items[0]).toMatchObject({ projected: { kind: 'circle', c: [20, 15], r: 4 } });
    // locked external references have no live body
    const locked = regen({ [BASE]: file('/project/' + BASE, baseDoc(20)) });
    locked.rebuild({ ...doc, externalRefs: [xref({ locked: true })] });
    expect(locked.externalBodyOf(XREF)).toBeUndefined();
  });

  it('300 random relative poses: an external convert agrees with moving the other part and projecting', () => {
    const base = regen().rebuild(baseDoc(20)).body!;
    const name = base.names.edges.find((n) => n.includes('h.k'))!;
    const index = base.names.edges.indexOf(name);
    let seed = 421;
    const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
    let worst = 0;
    let refused = 0;
    for (let k = 0; k < 300; k++) {
      const q = [rnd(), rnd(), rnd(), rnd()];
      const n = Math.hypot(...q);
      const pose: Pose = { position: [rnd() * 100, rnd() * 100, rnd() * 100], rotation: q.map((c) => c / n) as Pose['rotation'] };
      const m = poseMatrix(pose);
      const rows = [m[0]!, m[4]!, m[8]!, m[12]!, m[1]!, m[5]!, m[9]!, m[13]!, m[2]!, m[6]!, m[10]!, m[14]!];
      const moved = kernel.transformed(base.shape, rows);
      let truth: ReturnType<typeof projectEdge> | 'refused';
      try { truth = projectEdge(kernel.topology(moved), index, FRONT); } catch { truth = 'refused'; }
      kernel.release(moved);
      const localFrame = poseFrame(FRONT, inversePose(pose));
      const scope: ReferenceScope = {
        names: base.names, topology: base.topology, frame: localFrame,
        externals: new Map([[XREF, { names: base.names, topology: base.topology, frame: localFrame }]]),
      };
      const got = convertEdges(scope, [{ kind: 'edge', name, external: XREF }], 'convert');
      if (truth === 'refused') {
        expect(got.errors.length).toBeGreaterThan(0);
        refused++;
        continue;
      }
      expect(got.errors).toEqual([]);
      if (truth.kind === 'circle' && got.items[0] && 'projected' in got.items[0] && got.items[0].projected.kind === 'circle') {
        const p = got.items[0].projected;
        worst = Math.max(worst, Math.abs(p.c[0] - truth.c[0]), Math.abs(p.c[1] - truth.c[1]), Math.abs(p.r - truth.r));
      }
    }
    expect(refused).toBeGreaterThan(0);
    expect(worst).toBeLessThan(1e-9);
  });

  it('a vertex of the other part converts to a point', () => {
    const base = regen().rebuild(baseDoc(20)).body!;
    const name = base.names.vertices[0]!;
    const index = base.names.vertices.indexOf(name);
    const scope: ReferenceScope = {
      names: base.names, topology: base.topology, frame: FRONT,
      externals: new Map([[XREF, { names: base.names, topology: base.topology, frame: FRONT }]]),
    };
    const got = convertEdges(scope, [{ kind: 'vertex', name, fingerprint: vertexFingerprint(base.topology, index), external: XREF }], 'convert');
    expect(got.errors).toEqual([]);
    expect(got.items[0]).toMatchObject({ ref: { name, external: XREF }, vertex: [0, 0] });
  });
});

const coverDoc = (): PartDoc => ({
  ...build(
    sketch('s', front, rectangle('r', 0, 0, 60, 30)),
    extrude('e', 's', 'boss', { type: 'blind', depth: '10' }),
    sketch('h', face('e:cap:end'), { entities: [{ id: 'k:c', type: 'point', x: 20, y: 15 }, { id: 'k', type: 'circle', center: 'k:c', radius: 4, ref: { kind: 'edge', name: HOLE, external: XREF } }], constraints: [] }),
    extrude('x', 'h', 'cut', { type: 'throughAll' } as never),
  ),
  schemaVersion: SCHEMA_VERSION,
  externalRefs: [xref()],
});
