/**
 * ADR 0324 slice 2: the assembly update loop for external part references. The proof is that a
 * normal change settles, a self-contradicting combination is caught after 5 passes and every part
 * document and pose is rolled back, and only the owning assembly updates relative poses.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createEmptyAssembly,
  SCHEMA_VERSION,
  type AssemblyDoc,
  type ExternalPartRef,
  type PartDoc,
  type Pose,
  type Ref,
} from '@3db/model';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import {
  externalRefsWithLastGeometry,
  Regenerator,
  solveAssembly,
  updateExternalParts,
  type MatePart,
  type RebuildResult,
  type SourcePart,
  type SourceProvider,
} from '@3db/regen';
import { build, circle, extrude, face, front, rectangle, sketch } from '../phase1/builders';

const ASM = 'asm.3dba';
const BASE = 'base.3dbx';
const COVER = 'cover.3dbx';
const HOLE = '{e:cap:end|x:side:h.k}';
const RIGHT_EDGE = '{e:cap:end|e:side:s.rl1}';
const XREF = 'x1';
const IDENTITY: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const START: Pose = { position: [0, 0, 12], rotation: [0, 0, 0, 1] };
/** A as seen from B when B sits at START (A at the origin, so A sits 12 below B's own frame). */
const INITIAL_REL: Pose = { position: [0, 0, -12], rotation: [0, 0, 0, 1] };

let kernel: Kernel;
let solver: PlaneGcsSolver;
const kept: Regenerator[] = [];
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
});
afterAll(() => kept.forEach((r) => r.dispose()));

const regen = (sources?: SourceProvider) => {
  const r = new Regenerator(kernel, solver, new Map(), sources);
  kept.push(r);
  return r;
};
const file = (doc: PartDoc, key = '/project/' + BASE): SourcePart => ({ key, doc, blobs: new Map() });
const provider = (doc: PartDoc): SourceProvider => ({ get: (p) => (p === BASE ? file(doc) : undefined) });

/** The referenced plate: 40 × 30 × `depth` with a hole of radius 4 at (hx, 15). */
const baseDoc = (hx: number, depth = 12): PartDoc => build(
  sketch('s', front, rectangle('r', 0, 0, 40, 30)),
  extrude('e', 's', 'boss', { type: 'blind', depth: String(depth) }),
  sketch('h', face('e:cap:end'), circle('k', hx, 15, 4)),
  extrude('x', 'h', 'cut', { type: 'throughAll' } as never),
);

/** A cover whose hole follows the other part's hole edge. */
const coverHole = (xref: ExternalPartRef): PartDoc => ({
  ...build(
    sketch('s', front, rectangle('r', 0, 0, 60, 30)),
    extrude('e', 's', 'boss', { type: 'blind', depth: '10' }),
    sketch('h', face('e:cap:end'), {
      entities: [
        { id: 'k:c', type: 'point', x: 20, y: 15 },
        { id: 'k', type: 'circle', center: 'k:c', radius: 4, ref: { kind: 'edge', name: HOLE, external: XREF } },
      ],
      constraints: [],
    }),
    extrude('x', 'h', 'cut', { type: 'throughAll' } as never),
  ),
  schemaVersion: SCHEMA_VERSION,
  externalRefs: [xref],
});

/** A cover whose right outline line follows the other part's right edge: with the 3 mm distance mate on the
 * same face, each rebuild re-projects the edge one way and the solver moves the cover back the other way. */
const coverOutline = (xref: ExternalPartRef): PartDoc => {
  const rect = rectangle('r', 40, 0, 20, 30);
  return {
    ...build(
      sketch('s', front, {
        entities: rect.entities.map((e) => (e.id === 'rl1' ? { ...e, ref: { kind: 'edge', name: RIGHT_EDGE, external: XREF } } : e)),
        // rl1's ends are held by the projection; rv1, rd and rw would each be redundant with those holds
        constraints: rect.constraints.filter((c) => !['rx', 'ry', 'rv1', 'rd', 'rw'].includes(c.id)),
      }),
      extrude('e', 's', 'boss', { type: 'blind', depth: '10' }),
    ),
    schemaVersion: SCHEMA_VERSION,
    externalRefs: [xref],
  };
};

const xref = (extra: Partial<ExternalPartRef> = {}): ExternalPartRef => ({
  id: XREF,
  path: BASE,
  pose: INITIAL_REL,
  owner: { assembly: ASM, component: 'B', otherComponent: 'A' },
  ...extra,
});

const F = (component: string, name: string) => ({ component, ref: { kind: 'face', name } as Ref });
const co = (a: unknown, b: unknown, align = 'antiAligned') => ({ type: 'coincident', a, b, align });

/** A two-component assembly; `a` and `b` are the current part documents. */
const assembly = (mates: readonly object[], bAt: Pose = START): AssemblyDoc => ({
  ...createEmptyAssembly(),
  files: [{ id: 'fa', path: BASE }, { id: 'fb', path: COVER }],
  components: [
    { id: 'A', file: 'fa', instance: 1, fixed: true, placement: IDENTITY },
    { id: 'B', file: 'fb', instance: 1, fixed: false, placement: bAt },
  ],
  mates: mates.map((m, i) => ({ id: `m${i}`, name: `m${i}`, suppressed: false, ...m })),
} as never);

/** One rebuild/solve harness: the parts are rebuilt without touching disk, and mates solved on their real topology. */
const harness = (aDoc: PartDoc, bDoc: PartDoc, asm: AssemblyDoc, poses: ReadonlyMap<string, Pose>) => {
  const aRegen = regen();
  const bRegens: Regenerator[] = [];
  let currentB = bDoc;
  const aResult = aRegen.rebuild(aDoc);
  expect(aResult.features.every((f) => f.status === 'ok')).toBe(true);
  const matePart = (r: RebuildResult): MatePart => ({ topology: r.body!.topology, names: r.body!.names, frames: r.frames });
  const partsOf = (b: RebuildResult) => (id: string) => (id === 'A' ? matePart(aResult) : id === 'B' ? matePart(b) : null);
  const solve = (b: RebuildResult) => solveAssembly(asm, partsOf(b), { start: poses as ReadonlyMap<'A' | 'B', Pose> }).poses;

  let rebuildCalls = 0;
  const rebuild = async (_path: string, doc: PartDoc, overrides: ReadonlyMap<string, Pose>) => {
    rebuildCalls++;
    const g = regen(provider(aDoc));
    bRegens.push(g);
    const nextDoc: PartDoc = {
      ...doc,
      externalRefs: doc.externalRefs?.map((x) => (overrides.has(x.id) ? { ...x, pose: overrides.get(x.id)! } : x)),
    };
    const r = g.rebuild(nextDoc);
    if (r.features.some((f) => f.status === 'error')) return { error: r.features.find((f) => f.status === 'error')?.message ?? 'rebuild failed' };
    return { doc: { ...nextDoc, externalRefs: externalRefsWithLastGeometry(nextDoc, r) } };
  };
  const solveOn = async (b: PartDoc): Promise<Map<string, Pose>> => {
    const g = regen(provider(aDoc));
    bRegens.push(g);
    const r = g.rebuild(b);
    expect(r.features.every((f) => f.status === 'ok')).toBe(true);
    return solve(r);
  };
  const run = async (doc: PartDoc = bDoc, startPoses: ReadonlyMap<string, Pose> = poses) => {
    const r = await updateExternalParts({
      assembly: asm,
      assemblyKey: ASM,
      componentPaths: new Map([['A', BASE], ['B', COVER]]),
      poses: startPoses,
      parts: new Map([[BASE, aDoc], [COVER, doc]]),
      rebuild,
      solve: (parts) => solveOn(parts.get(COVER)!),
    });
    return { ...r, rebuildCalls: () => rebuildCalls, currentB: () => currentB };
  };
  return { run, rebuild, solveOn, currentB: (v: PartDoc) => (currentB = v) };
};

describe('external reference update loop (ADR 0324 slice 2)', () => {
  it('settles when a part follows a changed other part through its mates', async () => {
    // A grew from 12 to 20 and its hole moved from 20 to 25; B is mated to A's cap end, so it now
    // sits at z = 20, but B's stored relative pose is still the pre-change one (z = -12).
    const a = baseDoc(25, 20);
    const b = coverHole(xref({ lastGeometry: { 'h:k': { kind: 'circle', c: [20, 15], r: 4 } } }));
    const asm = assembly([co(F('A', 'e:cap:end'), F('B', 'e:cap:start')), co(F('A', 'e:side:s.rl0'), F('B', 'e:side:s.rl0'), 'aligned'), co(F('A', 'e:side:s.rl3'), F('B', 'e:side:s.rl3'), 'aligned')]);
    const h = harness(a, b, asm, new Map([['A', IDENTITY], ['B', { position: [0, 0, 20], rotation: [0, 0, 0, 1] }]]));
    const r = await h.run();
    expect(r.status).toBe('stable');
    expect(r.passes).toBeGreaterThanOrEqual(1);
    expect(r.passes).toBeLessThanOrEqual(5);
    expect(r.parts.get(COVER)?.externalRefs?.[0]?.lastGeometry).toEqual({ 'h:k': { kind: 'circle', c: [25, 15], r: 4 } });
    expect(r.message).toBeUndefined();
  });

  it('catches the self-contradicting combination and rolls back every document and pose', async () => {
    const a = baseDoc(20);
    const b = coverOutline(xref({ lastGeometry: { 's:rl1': { kind: 'line', a: [40, 0], b: [40, 30] } } }));
    const asm = assembly([
      co(F('A', 'e:cap:end'), F('B', 'e:cap:start')),
      co(F('A', 'e:side:s.rl0'), F('B', 'e:side:s.rl0'), 'aligned'),
      { type: 'distance', value: '3', a: F('A', 'e:side:s.rl1'), b: F('B', 'e:side:s.rl1'), align: 'antiAligned' },
    ]);
    const h = harness(a, b, asm, new Map([['A', IDENTITY], ['B', START]]));
    // the assembly as it stands now: B solved onto its mates (the loop starts from there, never from raw placements)
    const solved = await h.solveOn(b);
    const startPoses = new Map<string, Pose>(solved);
    const r = await h.run(b, startPoses);
    expect(r.status).toBe('unstable');
    expect(r.passes).toBe(0);
    expect(r.parts).toEqual(new Map([[BASE, a], [COVER, b]]));
    expect(r.poses).toEqual(startPoses);
    expect(r.partPaths).toContain(COVER);
    expect(r.mateNames.length).toBeGreaterThan(0);
    expect(r.message).toMatch(/還原/);
    expect(r.rebuildCalls()).toBe(5);
  });

  it('ignores references owned by another assembly', async () => {
    const a = baseDoc(25);
    const b = coverHole(xref({ owner: { assembly: 'other.3dba', component: 'B', otherComponent: 'A' } }));
    const asm = assembly([co(F('A', 'e:cap:end'), F('B', 'e:cap:start'))]);
    let called = 0;
    const r = await updateExternalParts({
      assembly: asm,
      assemblyKey: ASM,
      componentPaths: new Map([['A', BASE], ['B', COVER]]),
      poses: new Map([['A', IDENTITY], ['B', START]]),
      parts: new Map([[BASE, a], [COVER, b]]),
      rebuild: () => { called++; return { doc: b }; },
      solve: () => new Map([['A', IDENTITY], ['B', START]]),
    });
    expect(r.status).toBe('unchanged');
    expect(called).toBe(0);
  });

  it('does not place a reference by a component that no longer uses its file (relinked, slice 4)', async () => {
    const b = coverHole(xref({ path: 'other.3dbx', pose: { position: [5, 0, 0], rotation: [0, 0, 0, 1] } }));
    const asm = assembly([co(F('A', 'e:cap:end'), F('B', 'e:cap:start'))]);
    let called = 0;
    const run = (path: string) => updateExternalParts({
      assembly: asm,
      assemblyKey: ASM,
      componentPaths: new Map([['A', path], ['B', COVER]]),
      poses: new Map([['A', IDENTITY], ['B', START]]),
      parts: new Map([[path, baseDoc(25)], [COVER, b]]),
      rebuild: (_p, doc, over) => { called++; return { doc: { ...doc, externalRefs: doc.externalRefs!.map((x) => ({ ...x, pose: over.get(x.id) ?? x.pose })) } }; },
      solve: () => new Map([['A', IDENTITY], ['B', START]]),
    });
    expect((await run(BASE)).status).toBe('unchanged');
    expect(called).toBe(0);
    expect((await run('other.3dbx')).status).toBe('stable'); // the same, with the file it names: it is placed
  });

  it('does not follow a locked reference', async () => {
    const a = baseDoc(25);
    const b = coverHole(xref({ locked: true }));
    const asm = assembly([co(F('A', 'e:cap:end'), F('B', 'e:cap:start'))]);
    let called = 0;
    const r = await updateExternalParts({
      assembly: asm,
      assemblyKey: ASM,
      componentPaths: new Map([['A', BASE], ['B', COVER]]),
      poses: new Map([['A', IDENTITY], ['B', START]]),
      parts: new Map([[BASE, a], [COVER, b]]),
      rebuild: () => { called++; return { doc: b }; },
      solve: () => new Map([['A', IDENTITY], ['B', START]]),
    });
    expect(r.status).toBe('unchanged');
    expect(called).toBe(0);
  });
});
