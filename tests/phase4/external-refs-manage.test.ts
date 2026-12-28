/**
 * ADR 0324 slice 4: locking, relinking and breaking an external reference, a file that is not found, and the version 104 of the format. The proof is the
 * rebuilt shape, measured by the kernel, not the document alone.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyCommand, DocHistory, externalUses, parsePart, SCHEMA_VERSION, serializePart, type PartDoc, type PlaneFrame, type Ref, type SketchFeature } from '@3db/model';
import { readPartFile, writePartFile } from '@3db/io';
import { externalLast, externalProblems, tryExternal, type RebuildResult } from '@3db/regen';
import { gatherSources } from '../../apps/web/src/state/sources';
import { build, extrude, face, front, rectangle, sketch, statuses } from '../phase1/builders';
import { BASE, baseDoc, converted, IDENTITY, kit, outlineCover, provider, savedAfter, shapeOf, XREF, xref, type Kit } from './external-refs-kit';

let k: Kit;
beforeAll(async () => {
  k = await kit();
});
afterAll(() => k.dispose());

const files = (doc: PartDoc) => provider({ [BASE]: doc });
const ok = (r: RebuildResult) => expect(r.features.filter((f) => f.status !== 'ok'), statuses(r).join('\n')).toEqual([]);
/** The same shape: measured, and corner by corner. */
const same = (a: RebuildResult, b: RebuildResult, within = 1e-7) => {
  const [p, q] = [shapeOf(k, a), shapeOf(k, b)];
  expect(q.faces).toBe(p.faces);
  expect(q.edges).toBe(p.edges);
  expect(Math.abs(q.volume - p.volume)).toBeLessThan(within * 1000);
  expect(Math.abs(q.area - p.area)).toBeLessThan(within * 1000);
  for (const v of p.points) expect(Math.min(...q.points.map((u) => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])))).toBeLessThan(within);
};
const warned = (r: RebuildResult) => r.features.filter((f) => f.warnings?.some((w) => w.includes(BASE))).map((f) => f.id);
const lines = (doc: PartDoc, id = 'o') => doc.features.find((f): f is SketchFeature => f.id === id)!;

/** Two sketches on two different faces of the other part (its end and its start), each drawn on its own. */
const twoPlanes = (x = xref()): PartDoc => ({
  ...build(sketch('s', { ...front }, rectangle('r', 0, 0, 60, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '10' })),
  ...(() => {
    const on = (name: string): Ref => ({ kind: 'face', name, external: XREF });
    let doc: PartDoc = { ...build(sketch('s', front, rectangle('r', 0, 0, 60, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '10' })), externalRefs: [x] };
    doc = applyCommand(doc, { type: 'insertFeature', index: 2, feature: sketch('p', on('e:cap:end'), rectangle('q', 5, 5, 6, 6)) });
    doc = applyCommand(doc, { type: 'insertFeature', index: 3, feature: extrude('pe', 'p', 'boss', { type: 'blind', depth: '20' }) });
    doc = applyCommand(doc, { type: 'insertFeature', index: 4, feature: sketch('u', on('e:cap:start'), rectangle('w', 20, 5, 6, 6)) });
    return applyCommand(doc, { type: 'insertFeature', index: 5, feature: extrude('ue', 'u', 'boss', { type: 'blind', depth: '15' }) });
  })(),
});

describe('a file that is not found (A4)', () => {
  it('keeps the outline, and says which file and that it is not the latest', async () => {
    const doc = outlineCover(k, baseDoc());
    expect(lines(doc).entities.filter((e) => e.type === 'arc')).toHaveLength(4);
    const r = k.regen(files(baseDoc())).rebuild(doc);
    ok(r);
    const written = await readPartFile(await writePartFile(savedAfter(doc, r)));
    const regen = k.regen(provider({}));
    const lost = regen.rebuild(written.doc);
    ok(lost);
    same(r, lost);
    expect(warned(lost)).toEqual(['o']);
    expect(warned(r)).toEqual([]);
    const problems = externalProblems(regen, written.doc);
    expect([...problems.keys()]).toEqual([XREF]);
    expect(problems.get(XREF)).toContain(BASE);
  });

  it('keeps a plane of its own for each feature that lies on the other part', () => {
    const doc = twoPlanes();
    const r = k.regen(files(baseDoc())).rebuild(doc);
    ok(r);
    expect(r.frames.get('p')!.origin[2]).toBeCloseTo(12, 9);
    expect(r.frames.get('u')!.origin[2]).toBeCloseTo(0, 9);
    const saved = savedAfter(doc, r);
    expect(Object.keys(saved.externalRefs![0]!.lastPlanes!)).toHaveLength(2);
    const lost = k.regen(provider({})).rebuild(saved);
    ok(lost);
    same(r, lost);
    expect(warned(lost)).toEqual(['p', 'u']);
  });

  it('without last lines it is an error that says so, not a wrong shape', () => {
    const lost = k.regen(provider({})).rebuild(outlineCover(k, baseDoc()));
    const o = lost.features.find((f) => f.id === 'o')!;
    expect(o.status).toBe('error');
    expect(o.message).toContain(BASE);
  });

  it('a part with no body is told apart from a missing file', () => {
    const doc = outlineCover(k, baseDoc());
    const saved = savedAfter(doc, k.regen(files(baseDoc())).rebuild(doc));
    const regen = k.regen(files(build(sketch('s', front))));
    const r = regen.rebuild(saved);
    ok(r);
    expect(warned(r)).toEqual(['o']);
    expect(externalProblems(regen, saved).get(XREF)).toMatch(/沒有實體/);
  });
});

describe('locking (A2)', () => {
  it('keeps every line while locked, and follows again when unlocked; both can be undone', () => {
    const doc = outlineCover(k, baseDoc());
    const before = k.regen(files(baseDoc())).rebuild(doc);
    const history = new DocHistory(doc);
    history.execute({ type: 'setExternalRefLock', id: XREF, locked: true, last: externalLast(before).get(XREF)! });
    const wider = files(baseDoc({ w: 50 }));
    const regen = k.regen(wider);
    const locked = regen.rebuild(history.doc);
    ok(locked);
    same(before, locked);
    expect(warned(locked)).toEqual([]);
    expect(externalProblems(regen, history.doc).size).toBe(0); // a locked one is not read, so nothing is missing
    history.execute({ type: 'setExternalRefLock', id: XREF, locked: false });
    const free = k.regen(wider).rebuild(history.doc);
    ok(free);
    expect(shapeOf(k, free).volume - shapeOf(k, before).volume).toBeCloseTo(10 * 30 * 10, 6);
    history.undo();
    expect(history.doc.externalRefs![0]!.locked).toBe(true);
    history.undo();
    expect(history.doc).toEqual(doc);
  });

  it('is refused while a line it uses was never seen, and a locked part gives no new lines', () => {
    const doc = outlineCover(k, baseDoc());
    expect(() => applyCommand(doc, { type: 'setExternalRefLock', id: XREF, locked: true })).toThrow(/o/);
    const last = externalLast(k.regen(files(baseDoc())).rebuild(doc)).get(XREF)!;
    const locked = applyCommand(doc, { type: 'setExternalRefLock', id: XREF, locked: true, last });
    expect(() => applyCommand(locked, { type: 'addExternalRef', ref: xref() })).toThrow(new RegExp(BASE));
    expect(() => applyCommand(doc, { type: 'setExternalRefLock', id: 'nope', locked: true })).toThrow();
  });

  it('a save after the other part changed does not touch what a lock keeps', () => {
    const doc = outlineCover(k, baseDoc());
    const last = externalLast(k.regen(files(baseDoc())).rebuild(doc)).get(XREF)!;
    const locked = applyCommand(doc, { type: 'setExternalRefLock', id: XREF, locked: true, last });
    const later = k.regen(files(baseDoc({ w: 50 }))).rebuild(locked);
    expect(savedAfter(locked, later).externalRefs).toEqual(locked.externalRefs);
  });
});

describe('breaking', () => {
  it('leaves the same shape, fully defined and with nothing redundant, that follows nothing; undo joins it again', async () => {
    const doc = outlineCover(k, baseDoc());
    const before = k.regen(files(baseDoc())).rebuild(doc);
    const history = new DocHistory(doc);
    history.execute({ type: 'breakExternalRef', id: XREF, last: externalLast(before).get(XREF)! });
    expect(history.doc.externalRefs).toBeUndefined();
    expect(externalUses(history.doc, XREF)).toEqual([]);
    expect(serializePart(history.doc)).not.toContain('"external"');
    const reopened = (await readPartFile(await writePartFile(history.doc))).doc;
    const after = k.regen(provider({})).rebuild(reopened);
    ok(after);
    same(before, after);
    const solved = after.sketches.get('o')!.solved;
    expect(solved.status).toBe('fully');
    expect(solved.redundant).toEqual([]);
    expect(solved.conflicting).toEqual([]);
    history.undo();
    expect(history.doc).toEqual(doc);
    ok(k.regen(files(baseDoc({ w: 50 }))).rebuild(history.doc));
  });

  it('a fixed line can be let go afterwards: the relations are ordinary ones', () => {
    const doc = outlineCover(k, baseDoc());
    const last = externalLast(k.regen(files(baseDoc())).rebuild(doc)).get(XREF)!;
    const broken = applyCommand(doc, { type: 'breakExternalRef', id: XREF, last });
    const added = lines(broken).constraints;
    expect(added.length).toBeGreaterThan(0);
    const free = applyCommand(broken, { type: 'removeSketchItems', featureId: 'o', ids: added.map((c) => c.id) });
    const r = k.regen().rebuild(free);
    ok(r);
    expect(r.sketches.get('o')!.solved.status).toBe('under');
  });

  it('planes on the other part become fixed planes before the features on them', () => {
    const doc = twoPlanes();
    const before = k.regen(files(baseDoc())).rebuild(doc);
    const broken = applyCommand(doc, { type: 'breakExternalRef', id: XREF, last: externalLast(before).get(XREF)! });
    const planes = broken.features.filter((f) => f.type === 'refPlane');
    expect(planes).toHaveLength(2);
    expect(new Set(broken.features.map((f) => f.name)).size).toBe(broken.features.length);
    for (const [s, at] of [['p', 12], ['u', 0]] as const) {
      const i = broken.features.findIndex((f) => f.id === s);
      const plane = broken.features[i - 1]!;
      expect(plane).toMatchObject({ type: 'refPlane', def: { mode: 'fixed' } });
      expect(((plane as { def: { frame: PlaneFrame } }).def.frame).origin[2]).toBeCloseTo(at, 9);
      expect((broken.features[i] as SketchFeature).plane).toEqual({ kind: 'datum', name: plane.id });
    }
    const after = k.regen().rebuild(parsePart(serializePart(broken)));
    ok(after);
    same(before, after);
  });

  it('is refused, with the sketch named, while a line was never seen', () => {
    expect(() => applyCommand(outlineCover(k, baseDoc()), { type: 'breakExternalRef', id: XREF })).toThrow(/o/);
  });

  it('an unused reference can be taken away', () => {
    const doc: PartDoc = { ...build(sketch('s', front, rectangle('r', 0, 0, 10, 10))), externalRefs: [xref()] };
    expect(applyCommand(doc, { type: 'breakExternalRef', id: XREF }).externalRefs).toBeUndefined();
  });

  it('works behind the rollback bar and keeps it where it was', () => {
    const doc = twoPlanes();
    const last = externalLast(k.regen(files(baseDoc())).rebuild(doc)).get(XREF)!;
    const rolled: PartDoc = { ...doc, rollbackIndex: 4 };
    const broken = applyCommand(rolled, { type: 'breakExternalRef', id: XREF, last });
    expect(broken.features[broken.rollbackIndex! - 1]!.id).toBe('pe');
  });
});

describe('relinking', () => {
  const other = 'other.3dbx';
  const move = (doc: PartDoc): PartDoc => applyCommand(doc, { type: 'relinkExternalRef', id: XREF, path: other });

  it('tells beforehand that all are found, and then follows the new file', () => {
    const doc = outlineCover(k, baseDoc());
    const now = k.regen(files(baseDoc())).rebuild(doc);
    const sources = provider({ [other]: baseDoc({ w: 50 }) });
    const uses = externalUses(doc, XREF).length;
    expect(uses).toBe(9);
    const trial = tryExternal(k.regen(sources), move(doc), XREF, now.frames);
    expect(trial).toEqual({ total: uses, lost: [], guessed: 0, failed: [] });
    const r = k.regen(sources).rebuild(move(doc));
    ok(r);
    expect(shapeOf(k, r).volume - shapeOf(k, now).volume).toBeCloseTo(10 * 30 * 10, 6);
  });

  it('counts exactly those that are lost, and the rebuild marks their sketch', () => {
    const doc = outlineCover(k, baseDoc());
    const now = k.regen(files(baseDoc())).rebuild(doc);
    const sources = provider({ [other]: baseDoc({ hole: false }) });
    const trial = tryExternal(k.regen(sources), move(doc), XREF, now.frames);
    const hole = lines(doc).entities.find((e) => e.type === 'circle')!;
    expect(trial.refused).toBeUndefined();
    expect(trial.total).toBe(9);
    expect(trial.lost.map((l) => l.entityId)).toEqual([hole.id]);
    expect(trial.failed.map((f) => f.featureId)).toContain('o');
    const r = k.regen(sources).rebuild(move(doc));
    const o = r.features.find((f) => f.id === 'o')!;
    expect(o.status).toBe('error');
    expect(o.unresolved?.map((u) => u.ref.external)).toEqual([XREF]);
  });

  it('a lost one can be assigned again, on the same other part only', () => {
    const doc = move(outlineCover(k, baseDoc()));
    const hole = lines(doc).entities.find((e) => e.type === 'circle')! as { ref: Ref };
    const to: Ref = { kind: 'edge', name: 'another' };
    expect(() => applyCommand(doc, { type: 'replaceRef', featureId: 'o', from: hole.ref, to })).toThrow();
    const next = applyCommand(doc, { type: 'replaceRef', featureId: 'o', from: hole.ref, to: { ...to, external: XREF } });
    expect((lines(next).entities.find((e) => e.type === 'circle') as { ref: Ref }).ref).toMatchObject({ name: 'another', external: XREF });
  });

  it('says why a file cannot be used at all: missing, or no body', () => {
    const doc = outlineCover(k, baseDoc());
    const at = move(doc);
    const why = (files2: Record<string, PartDoc>) => tryExternal(k.regen(provider(files2)), at, XREF, new Map()).refused;
    expect(why({})).toContain(other);
    expect(why({ [other]: build(sketch('s', front)) })).toMatch(/沒有實體/);
    // a file that refers to itself has no body either (the page refuses one that refers back to this part before it asks: externalRefCycle)
    const loop = { get: (p: string): never | undefined => (p === other ? ({ key: '/project/other.3dbx', doc: at, blobs: new Map(), sources: loop } as never) : undefined) };
    expect(tryExternal(k.regen(loop), at, XREF, new Map()).refused).toContain(other);
  });

  it('starts to follow again when it was locked, takes the place given, and can be undone', () => {
    const doc = outlineCover(k, baseDoc());
    const last = externalLast(k.regen(files(baseDoc())).rebuild(doc)).get(XREF)!;
    const history = new DocHistory(applyCommand(doc, { type: 'setExternalRefLock', id: XREF, locked: true, last }));
    const before = history.doc;
    history.execute({ type: 'relinkExternalRef', id: XREF, path: other, pose: { position: [7, 0, 0], rotation: IDENTITY.rotation }, owner: { assembly: 'a.3dba', component: 'c1', otherComponent: 'c2' } });
    expect(history.doc.externalRefs![0]).toMatchObject({ path: other, owner: { otherComponent: 'c2' } });
    expect(history.doc.externalRefs![0]!.locked).toBeUndefined();
    const r = k.regen(provider({ [other]: baseDoc() })).rebuild(history.doc);
    ok(r);
    expect(Math.min(...shapeOf(k, r).points.map((p) => p[0]))).toBeCloseTo(7, 9);
    history.undo();
    expect(history.doc).toEqual(before);
    for (const path of ['', 'C:/x.3dbx', '../x.step', 'x.txt']) expect(() => applyCommand(doc, { type: 'relinkExternalRef', id: XREF, path }), path).toThrow();
    expect(() => applyCommand(doc, { type: 'relinkExternalRef', id: XREF, path: other, pose: { position: [NaN, 0, 0], rotation: [0, 0, 0, 1] } })).toThrow();
  });
});

describe('points taken from another part', () => {
  /** Two corners of the other part, and the place one of its upright edges goes through the sketch plane, joined to a triangle. */
  const triangle = (): PartDoc => {
    const other = k.regen().rebuild(baseDoc({ r: 5 })).body!;
    const corner = (x: number, y: number) => {
      const i = other.topology.vertices.findIndex((v) => Math.hypot(v.point[0] - x, v.point[1] - y, v.point[2]) < 1e-9);
      expect(i).toBeGreaterThanOrEqual(0);
      return { kind: 'vertex' as const, name: other.names.vertices[i]!, external: XREF };
    };
    const upright = other.topology.edges.findIndex((e) => e.vertices.length === 2 && e.vertices.every((v) => Math.hypot(other.topology.vertices[v]!.point[0] - 35, other.topology.vertices[v]!.point[1] - 30) < 1e-9));
    expect(upright).toBeGreaterThanOrEqual(0);
    const pierce = { kind: 'edge' as const, name: other.names.edges[upright]!, external: XREF };
    const doc = build(
      sketch('o', front, {
        entities: [
          { id: 'v1', type: 'point', x: 4, y: 1, ref: corner(5, 0) },
          { id: 'v2', type: 'point', x: 34, y: 1, ref: corner(35, 0) },
          { id: 'v3', type: 'point', x: 34, y: 29, pierce },
          { id: 'q1', type: 'line', p1: 'v1', p2: 'v2' },
          { id: 'q2', type: 'line', p1: 'v2', p2: 'v3' },
          { id: 'q3', type: 'line', p1: 'v3', p2: 'v1' },
        ],
        constraints: [],
      }),
      extrude('b', 'o', 'boss', { type: 'blind', depth: '10' }),
    );
    // the other part reaches through the sketch plane, so that its upright edge crosses it
    return { ...doc, externalRefs: [xref({ pose: { position: [0, 0, -5], rotation: IDENTITY.rotation } })] };
  };

  it('stay when the file is missing, when it is locked and when it is broken', () => {
    const doc = triangle();
    const r = k.regen(files(baseDoc())).rebuild(doc);
    ok(r);
    expect(shapeOf(k, r).volume).toBeCloseTo((30 * 30 / 2) * 10, 6);
    const last = externalLast(r).get(XREF)!;
    expect(last.lastGeometry).toMatchObject({ 'o:v1': { kind: 'point' }, 'o:v2': { kind: 'point' }, 'o:v3': { kind: 'point' } });
    const lost = k.regen(provider({})).rebuild(savedAfter(doc, r));
    ok(lost);
    same(r, lost);
    const locked = k.regen(files(baseDoc({ h: 50 }))).rebuild(applyCommand(doc, { type: 'setExternalRefLock', id: XREF, locked: true, last }));
    ok(locked);
    same(r, locked);
    const broken = k.regen().rebuild(applyCommand(doc, { type: 'breakExternalRef', id: XREF, last }));
    ok(broken);
    same(r, broken);
    expect(broken.sketches.get('o')!.solved).toMatchObject({ status: 'fully', redundant: [] });
  });
});

describe('what a trial and a lock must not miss', () => {
  it('a line that would become another kind of curve counts as lost', () => {
    const doc = outlineCover(k, baseDoc());
    const now = k.regen(files(baseDoc())).rebuild(doc);
    // the other part tilted: its arcs and its hole are ellipses in the sketch, its straight lines still lines
    const tilt = 0.3;
    const next = applyCommand(doc, { type: 'relinkExternalRef', id: XREF, path: 'other.3dbx', pose: { position: [0, 0, 0], rotation: [Math.sin(tilt / 2), 0, 0, Math.cos(tilt / 2)] } });
    const trial = tryExternal(k.regen(provider({ 'other.3dbx': baseDoc() })), next, XREF, now.frames);
    const curved = lines(doc).entities.filter((e) => e.type === 'arc' || e.type === 'circle').map((e) => e.id);
    expect(trial.lost.map((l) => l.entityId).sort()).toEqual(curved.sort());
  });

  it('a locked file is not read at all', async () => {
    const doc: PartDoc = { ...build(sketch('s', front)), externalRefs: [xref({ locked: true }), { ...xref(), id: 'x2', path: 'live.3dbx' }] };
    const asked: string[] = [];
    const dir = { getFileHandle: async (p: string) => (asked.push(p), Promise.reject(new Error('missing'))) } as unknown as FileSystemDirectoryHandle;
    await gatherSources(dir, 'cover.3dbx', doc);
    expect(asked).toEqual(['live.3dbx']);
  });

  it('two circles about one point keep each its own size when broken', () => {
    // the shared centre is held once, so each circle needs a relation for its size alone
    const circles = (r: number): PartDoc => ({
      ...build(sketch('o', front, {
        entities: [
          { id: 'c', type: 'point', x: 0, y: 0 },
          { id: 'in', type: 'circle', center: 'c', radius: r, ref: { kind: 'edge', name: '{e:cap:end|x:side:h.k}', external: XREF } },
          { id: 'out', type: 'circle', center: 'c', radius: r, ref: { kind: 'edge', name: '{e:cap:start|x:side:h.k}', external: XREF } },
        ],
        constraints: [],
      })),
      externalRefs: [xref()],
    });
    const doc = circles(4);
    const r = k.regen(files(baseDoc())).rebuild(doc);
    ok(r);
    const broken = applyCommand(doc, { type: 'breakExternalRef', id: XREF, last: externalLast(r).get(XREF)! });
    const after = k.regen().rebuild(broken);
    ok(after);
    expect(after.sketches.get('o')!.solved).toMatchObject({ status: 'fully', redundant: [], conflicting: [] });
  });

  it('replacing a reference to the other part leaves the edge of the same name on this part alone', () => {
    const name = 'e:same';
    const own = { id: 'l1', type: 'line' as const, p1: 'a', p2: 'b', ref: { kind: 'edge' as const, name } };
    const theirs = { id: 'l2', type: 'line' as const, p1: 'c', p2: 'd', ref: { kind: 'edge' as const, name, external: XREF } };
    const point = (id: string, x: number, y: number) => ({ id, type: 'point' as const, x, y });
    const doc: PartDoc = { ...build(sketch('o', front, { entities: [point('a', 0, 0), point('b', 1, 0), point('c', 0, 5), point('d', 1, 5), own, theirs], constraints: [] })), externalRefs: [xref()] };
    const next = lines(applyCommand(doc, { type: 'replaceRef', featureId: 'o', from: theirs.ref, to: { ...theirs.ref, name: 'e:other' } })).entities;
    expect(next.find((e) => e.id === 'l1')).toEqual(own);
    expect(next.find((e) => e.id === 'l2')).toMatchObject({ ref: { name: 'e:other', external: XREF } });
  });

  it('an arc fixed by hand off its circle is still reported', () => {
    const arc = (end: [number, number]) => k.regen().rebuild(build(sketch('s', front, {
      entities: [{ id: 'c', type: 'point', x: 0, y: 0 }, { id: 'a', type: 'point', x: 10, y: 0 }, { id: 'b', type: 'point', x: end[0], y: end[1] }, { id: 'r', type: 'arc', center: 'c', start: 'a', end: 'b' }],
      constraints: ['c', 'a', 'b'].map((p) => ({ id: `f${p}`, type: 'fix' as const, point: p })),
    }))).sketches.get('s')?.solved;
    expect(arc([0, 10])).toMatchObject({ status: 'fully', redundant: [], conflicting: [] });
    const off = arc([0, 11]);
    expect(!off || off.status === 'failed' || off.status === 'over' || off.conflicting.length > 0 || off.redundant.length > 0).toBe(true);
  });
});

describe('the file format (v104)', () => {
  it('a version 103 file with one plane keeps it; with two planes it is dropped rather than given to the wrong one', () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(104);
    const plane: PlaneFrame = { origin: [0, 0, 12], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] };
    const old = (doc: PartDoc) => parsePart(JSON.stringify({ ...JSON.parse(serializePart(doc)), schemaVersion: 103, externalRefs: [{ ...xref(), lastPlane: plane }] }));
    const two = twoPlanes();
    expect(old(two).externalRefs![0]).not.toHaveProperty('lastPlanes');
    expect(old(two).externalRefs![0]).not.toHaveProperty('lastPlane');
    const one: PartDoc = { ...two, features: two.features.slice(0, 4) };
    expect(old(one).externalRefs![0]!.lastPlanes).toEqual({ 'p:e:cap:end': plane });
  });

  it('a second outline in the same part and a mixed sketch are kept apart', () => {
    const doc = outlineCover(k, baseDoc());
    let more = applyCommand(doc, { type: 'insertFeature', index: 2, feature: sketch('o2', face('b:cap:end')) });
    more = converted(k, more, 'o2', baseDoc(), xref(), (refs) => refs.filter((r) => r.name.includes('h.k')));
    more = applyCommand(more, { type: 'insertFeature', index: 3, feature: extrude('b2', 'o2', 'boss', { type: 'blind', depth: '3' }) });
    const r = k.regen(files(baseDoc())).rebuild(more);
    ok(r);
    const broken = applyCommand(more, { type: 'breakExternalRef', id: XREF, last: externalLast(r).get(XREF)! });
    const after = k.regen().rebuild(broken);
    ok(after);
    same(r, after);
  });
});
