/**
 * ADR 0342: a flexible sub-assembly. Its components move in the assembly above as its own mates let them, its file stays as it is. The check is the same assembly taken
 * apart (`dissolveSubAssembly`): there every component and every mate is the assembly's own, so where the parts are must satisfy it as it stands.
 */
import { describe, expect, it } from 'vitest';
import {
  applyAssemblyCommand, axisAngle, composePose, createEmptyAssembly, dissolveSubAssembly, leavesOf, moveIntoSubAssembly, moveOutOfSubAssembly, parseAssembly, relativePose, serializeAssembly, withInnerStates,
  type AssemblyCommand, type AssemblyDoc, type Id, type Mate, type MateRef, type Pose, type SourceTree, type SubAssemblyNow, type Vec3,
} from '@3db/model';
import { motionComponentsOf } from '@3db/assembly';
import { stepStructure } from '@3db/io';
import { motionDriverValue, solveAssemblyTree, sourceFromTree, sweepAssemblyMotion, type AssemblyResult, type MatePart } from '@3db/regen';

const Q: Pose['rotation'] = [0, 0, 0, 1];
const at = (position: Vec3, rotation = Q): Pose => ({ position, rotation: [...rotation] });
/** Every part: an axis along z through its origin, besides its planes. */
const PART = {
  topology: { vertices: [], edges: [], faces: [{ surface: 'cylinder', center: [0, 0, 0], geometry: { type: 'cylinder', origin: [0, 0, 0], axis: [0, 0, 1], radius: 5, convex: true } }] },
  names: { faces: ['bore'], edges: [], vertices: [] },
  frames: new Map(),
} as unknown as MatePart;

type El = 'front' | 'top' | 'right' | 'origin' | 'bore';
const el = (to: string | null, name: El): MateRef => {
  const [component, ...path] = to === null ? [null] : to.split('/');
  return { component: component!, ...(path.length ? { path } : {}), ref: name === 'bore' ? { kind: 'face', name } : { kind: 'datum', name: name === 'origin' ? name : `plane:${name}` } } as MateRef;
};
const mate = (id: Id, type: Mate['type'], a: [string | null, El], b: [string | null, El], extra: Partial<Mate> = {}): Mate => ({ id, name: id, type, a: el(...a), b: el(...b), ...(type === 'coincident' || type === 'distance' || type === 'parallel' ? { align: 'aligned' as const } : {}), suppressed: false, ...extra });
type Row = [id: Id, file: string, pose: Pose, fixed?: boolean];
function assembly(rows: Row[], mates: Mate[], more: AssemblyCommand[] = []): AssemblyDoc {
  let doc = createEmptyAssembly();
  for (const [id, path, placement, fixed] of rows) {
    const there = doc.files.find((f) => f.path === path);
    const file = there?.id ?? `file${doc.files.length + 1}`;
    doc = applyAssemblyCommand(doc, { type: 'insertComponent', component: { id, file, instance: doc.components.filter((c) => c.file === file).length + 1, fixed: !!fixed, placement }, ...(there ? {} : { file: { id: file, path } }) });
  }
  return [{ type: 'insertMates' as const, mates }, ...more].reduce<AssemblyDoc>((d, c) => applyAssemblyCommand(d, c), doc);
}
type Files = Record<string, AssemblyDoc>;
const treesOf = (files: Files, doc: AssemblyDoc): Record<Id, SourceTree> =>
  withInnerStates(doc, Object.fromEntries(doc.components.map((c): [Id, SourceTree] => {
    const path = doc.files.find((f) => f.id === c.file)!.path;
    return [c.id, files[path] ? { kind: 'assembly', doc: files[path]!, path, children: treesOf(files, files[path]!) } : { kind: 'part', key: path, path }];
  })));
const solved = (files: Files, doc: AssemblyDoc, options = {}) => solveAssemblyTree(doc, treesOf(files, doc), () => PART, options);
const bad = (r: AssemblyResult) => [...r.mates].filter(([, m]) => m.status !== 'ok').map(([id, m]) => `${id} ${m.status}`);
/** Where each part is, by its id. */
const placesOf = (files: Files, doc: AssemblyDoc, r: AssemblyResult) => new Map(leavesOf(doc, treesOf(files, doc), (id) => r.poses.get(id) ?? null, r.inner).map((l) => [l.id, l]));
const where = (files: Files, doc: AssemblyDoc, r: AssemblyResult, id: string): Vec3 => placesOf(files, doc, r).get(id)!.pose.position;
const near = (a: readonly number[], b: readonly number[], digits = 6) => a.forEach((v, i) => expect(v, `${i}: ${a} vs ${b}`).toBeCloseTo(b[i]!, digits));

const CELL = 'cell.3dba';
/** A plate, a slider that goes along x on it, and an arm that turns about the slider's axis. */
const cell = (extra: Mate[] = []): AssemblyDoc =>
  assembly(
    [['plate', 'plate.3dbx', at([0, 0, 0]), true], ['slider', 'slider.3dbx', at([10, 0, 0])], ['arm', 'arm.3dbx', at([10, 0, 0])]],
    [
      mate('i1', 'coincident', ['plate', 'top'], ['slider', 'top']),
      mate('i2', 'coincident', ['plate', 'front'], ['slider', 'front']),
      mate('i3', 'concentric', ['slider', 'bore'], ['arm', 'bore'], { align: 'aligned' }),
      mate('i4', 'coincident', ['slider', 'front'], ['arm', 'front']),
      ...extra,
    ],
  );
/** The cell twice on a base: its plate held, its slider asked to be at a distance of the base. */
const pair = (distance: string, flexible: Id[], more: AssemblyCommand[] = []) =>
  assembly(
    [['base', 'base.3dbx', at([0, 0, 0]), true], ['a', CELL, at([3, 1, 2])], ['b', CELL, at([3, 60, 2])]],
    [
      ...(['a', 'b'] as const).flatMap((c, i) => [
        mate(`${c}1`, 'coincident', ['base', 'right'], [`${c}/plate`, 'right']),
        mate(`${c}2`, 'coincident', ['base', 'front'], [`${c}/plate`, 'front']),
        mate(`${c}3`, 'distance', ['base', 'top'], [`${c}/plate`, 'top'], { value: String(50 * i) }),
      ]),
      mate('pull', 'distance', ['base', 'right'], ['a/slider', 'right'], { value: distance }),
    ],
    [...(flexible.length ? [{ type: 'setFlexible' as const, componentIds: flexible, value: true }] : []), ...more],
  );

/** The assembly with `id` taken apart where its parts are now, and whether it stands as it is: every mate holds and nothing moves. */
function standsApart(files: Files, doc: AssemblyDoc, r: AssemblyResult, id: Id): void {
  const poses = doc.components.map((c) => ({ componentId: c.id, placement: r.poses.get(c.id)! }));
  const settled = applyAssemblyCommand(doc, { type: 'setPlacements', placements: poses });
  const sub = files[doc.files.find((f) => f.id === doc.components.find((c) => c.id === id)!.file)!.path]!;
  const list = (p: ReadonlyMap<Id, Pose> | undefined) => sub.components.flatMap((c) => (p?.get(c.id) ? [{ componentId: c.id, placement: p.get(c.id)! }] : []));
  const now: SubAssemblyNow = { sub, folder: '', subFolder: '', pose: r.poses.get(id)!, inner: list(r.inner?.get(id)?.poses), ...(r.rest?.get(id) ? { rest: list(r.rest.get(id)!.poses) } : {}) };
  const apart = dissolveSubAssembly(settled, id, now);
  expect(apart.dropped).toEqual([]);
  const flat = solved(files, apart.doc);
  expect(bad(flat)).toEqual([]);
  const were = placesOf(files, doc, r);
  const are = placesOf(files, apart.doc, flat);
  apart.components.forEach((c, i) => {
    const inner = sub.components[i]!.id;
    for (const [leaf, l] of are) {
      if (leaf !== c && !leaf.startsWith(`${c}/`)) continue;
      const was = were.get(`${id}/${inner}${leaf.slice(c.length)}`)!;
      near(l.pose.position, was.pose.position, 5);
    }
  });
}

describe('a flexible sub-assembly (ADR 0342)', () => {
  const files: Files = { [CELL]: cell() };

  it('rigid, a mate that asks its slider to move cannot hold; flexible, the slider goes, and the other use of the same file does not', () => {
    expect(bad(solved(files, pair('25', [])))).toEqual(['pull conflict']);
    const doc = pair('25', ['a']);
    const before = serializeAssembly(files[CELL]!);
    const r = solved(files, doc);
    expect(bad(r)).toEqual([]);
    near(where(files, doc, r, 'a/plate'), [0, 0, 0]);
    near(where(files, doc, r, 'a/slider'), [25, 0, 0]);
    near(where(files, doc, r, 'a/arm'), [25, 0, 0]); // carried by the slider, by a mate of the sub-assembly
    near(where(files, doc, r, 'b/slider'), [10, 50, 0]);
    expect(serializeAssembly(files[CELL]!)).toBe(before);
    standsApart(files, doc, r, 'a');
    // the sub-assembly itself is held; what is free is the arm's turn
    expect(r.components.get('a')).toMatchObject({ dof: 0 });
    expect(r.components.get('a/arm')).toMatchObject({ dof: 1 });
  });

  it('both uses flexible: each goes its own way', () => {
    const doc = applyAssemblyCommand(pair('25', ['a', 'b']), { type: 'insertMate', mate: mate('pull2', 'distance', ['base', 'right'], ['b/slider', 'right'], { value: '-0+7' }) });
    const r = solved(files, doc);
    expect(bad(r)).toEqual([]);
    near(where(files, doc, r, 'a/slider'), [25, 0, 0]);
    near(where(files, doc, r, 'b/slider'), [7, 50, 0]);
  });

  it('a part inside is dragged, and stays where it was left: saved, opened, solved again', () => {
    const doc = applyAssemblyCommand(pair('25', ['a']), { type: 'deleteMates', mateIds: ['pull'] });
    const r0 = solved(files, doc);
    near(where(files, doc, r0, 'a/slider'), [10, 0, 0]);
    const r = solved(files, doc, { start: r0.poses, goal: { body: 'a/slider', terms: [{ kind: 'pointAt', point: [0, 0, 0], target: [-32, 9, 4] }] } });
    near(where(files, doc, r, 'a/slider'), [-32, 0, 0], 4);
    expect(r.group).toContain('a/slider');
    const inner = ['slider', 'arm'].map((id) => ({ path: [id], placement: relativePose(r.poses.get('a')!, r.poses.get(`a/${id}`)!) }));
    const kept = parseAssembly(serializeAssembly(applyAssemblyCommand(doc, { type: 'setPlacements', placements: [{ componentId: 'a', placement: r.poses.get('a')!, inner }] })));
    near(where(files, kept, solved(files, kept), 'a/slider'), where(files, doc, r, 'a/slider'), 7);
    // rigid again: as its file has it
    const rigid = applyAssemblyCommand(kept, { type: 'setFlexible', componentIds: ['a'], value: false });
    near(where(files, rigid, solved(files, rigid), 'a/slider'), [10, 0, 0]);
    expect(rigid.components.find((c) => c.id === 'a')).not.toHaveProperty('flexible');
  });

  it('fixed in the assembly, its parts still move; with nothing fixed in its file its first part carries it', () => {
    const loose = { [CELL]: applyAssemblyCommand(cell(), { type: 'setFixed', componentIds: ['plate'], value: false }) };
    for (const use of [files, loose]) {
      const doc = applyAssemblyCommand(pair('25', ['a']), { type: 'setFixed', componentIds: ['a'], value: true, placements: [{ componentId: 'a', placement: at([0, 0, 0]) }] });
      const r = solved(use, doc);
      expect(bad(r)).toEqual([]);
      near(where(use, doc, r, 'a/slider'), [25, 0, 0]);
    }
  });

  it('turning it flexible moves nothing, whatever is locked or geared to its parts', () => {
    for (const type of ['lock', 'universal', 'gear'] as const) {
      const base = pair('10', []);
      const r0 = solved(files, base);
      const relative = relativePose(r0.poses.get('a')!, r0.poses.get('b')!);
      const b = type === 'lock' ? 'slider' : 'arm';
      const doc = applyAssemblyCommand(base, { type: 'insertMate', mate: mate('link', type, ['a/arm', 'bore'], [`b/${b}`, 'bore'], { relative, ...(type === 'gear' ? { ratio: ['20', '40'] as [string, string] } : {}) }) });
      for (const flexible of [[], ['a'], ['a', 'b']]) {
        const made = flexible.length ? applyAssemblyCommand(doc, { type: 'setFlexible', componentIds: flexible, value: true }) : doc;
        const r = solved(files, made);
        expect(bad(r), `${type} ${flexible}`).toEqual([]);
        for (const [id, l] of placesOf(files, made, r)) near(l.pose.position, placesOf(files, base, r0).get(id)!.pose.position);
      }
    }
  });

  it('a lock to a part inside holds after the part has moved, and when the sub-assembly is taken apart then', () => {
    const base = pair('25', ['a']);
    const r0 = solved(files, base);
    // the arm of a, as it stands now, locked to a block: counted from where the file has the arm
    const rest = r0.rest!.get('a')!.poses.get('arm')!;
    const asRigid = composePose(r0.poses.get('a/arm')!, relativePose(rest, at([0, 0, 0])));
    const block = at([40, 5, 6], axisAngle([0, 0, 1], 0.3));
    let doc = applyAssemblyCommand(base, { type: 'insertComponent', component: { id: 'block', file: 'fileX', instance: 1, fixed: false, placement: block }, file: { id: 'fileX', path: 'block.3dbx' } });
    doc = applyAssemblyCommand(doc, { type: 'insertMate', mate: mate('hold', 'lock', ['a/arm', 'origin'], ['block', 'origin'], { relative: relativePose(asRigid, block) }) });
    const r = solved(files, doc);
    expect(bad(r)).toEqual([]);
    // the arm is free to turn, and the block turns with it: what is kept is how the one stands to the other
    const seen = (x: AssemblyResult) => relativePose(x.poses.get('a/arm')!, x.poses.get('block')!);
    const wanted = relativePose(r0.poses.get('a/arm')!, block);
    near([...seen(r).position, ...seen(r).rotation], [...wanted.position, ...wanted.rotation]);
    standsApart(files, doc, r, 'a');
    const moved = applyAssemblyCommand(doc, { type: 'setMate', mate: { ...doc.mates.find((m) => m.id === 'pull')!, value: '35' } });
    const r2 = solved(files, moved);
    expect(bad(r2)).toEqual([]);
    near(where(files, moved, r2, 'a/arm'), [35, 0, 0]);
    near([...seen(r2).position, ...seen(r2).rotation], [...wanted.position, ...wanted.rotation]);
    standsApart(files, moved, r2, 'a');
  });

  it('a flexible sub-assembly inside a flexible one', () => {
    const nested: Files = { ...files, 'outer.3dba': assembly([['frame', 'frame.3dbx', at([0, 0, 0]), true], ['c', CELL, at([0, 0, 7]), true]], [], [{ type: 'setFlexible', componentIds: ['c'], value: true }]) };
    const top = (flexible: boolean) => assembly(
      [['base', 'base.3dbx', at([0, 0, 0]), true], ['o', 'outer.3dba', at([0, 0, 0]), true]],
      [mate('pull', 'distance', ['base', 'right'], ['o/c/slider', 'right'], { value: '25' })],
      flexible ? [{ type: 'setFlexible', componentIds: ['o'], value: true }] : [],
    );
    expect(bad(solved(nested, top(false)))).toEqual(['pull conflict']);
    const doc = top(true);
    const r = solved(nested, doc);
    expect(bad(r)).toEqual([]);
    near(where(nested, doc, r, 'o/c/slider'), [25, 0, 7]);
    near(where(nested, doc, r, 'o/c/arm'), [25, 0, 7]);
    expect(placesOf(nested, doc, r).get('o/c/slider')!.body).toBe('o/c/slider');
    expect(placesOf(nested, doc, r).get('o/c/plate')!.body).toBeUndefined();
    standsApart(nested, doc, r, 'o');
    const left = ['slider', 'arm'].map((id) => ({ path: ['c', id], placement: at([-4, 0, 7]) }));
    const kept = applyAssemblyCommand(applyAssemblyCommand(doc, { type: 'deleteMates', mateIds: ['pull'] }), { type: 'setPlacements', placements: [{ componentId: 'o', placement: at([0, 0, 0]), inner: left }] });
    near(where(nested, kept, solved(nested, kept), 'o/c/slider'), [-4, 0, 7]);
    const now: SubAssemblyNow = { sub: nested['outer.3dba']!, folder: '', subFolder: '', pose: at([0, 0, 0]), inner: [] };
    const apart = dissolveSubAssembly(kept, 'o', now);
    near(where(nested, apart.doc, solved(nested, apart.doc), `${apart.components[1]}/slider`), [-4, 0, 7]);
  });

  it('a part left out here still holds the others, as in a rigid one', () => {
    const doc = pair('25', ['a'], [{ type: 'setInnerStates', states: [{ path: ['a', 'slider'], suppressed: true }] }]);
    const r = solved(files, doc);
    expect(r.mates.get('pull')).toMatchObject({ status: 'suppressed' });
    near(where(files, doc, r, 'a/arm'), [10, 0, 0]);
    expect(placesOf(files, doc, r).has('a/slider')).toBe(false);
  });

  it('150 random assemblies: every mate holds, and holds as well with the sub-assembly taken apart', () => {
    let seed = 11;
    const rnd = (lo: number, hi: number) => ((seed = (seed * 48271) % 2147483647), lo + ((hi - lo) * seed) / 2147483647);
    const spin = () => axisAngle([0.36, 0.48, 0.8], rnd(-0.5, 0.5));
    let moved = 0;
    for (let k = 0; k < 150; k++) {
      const place = at([rnd(-50, 50), rnd(-50, 50), rnd(-50, 50)], spin());
      const inside = cell(rnd(0, 1) > 0.5 ? [mate('i5', 'angle', ['plate', 'right'], ['arm', 'right'], { value: String(Math.round(rnd(5, 85))) })] : []);
      const use = { [CELL]: rnd(0, 1) > 0.3 ? inside : applyAssemblyCommand(inside, { type: 'setFixed', componentIds: ['plate'], value: false }) };
      const value = Math.round(rnd(1, 90)) / 2;
      const doc = assembly(
        [['base', 'base.3dbx', place, true], ['a', CELL, composePose(place, at([rnd(-9, 9), rnd(-9, 9), rnd(-9, 9)], spin()))], ['block', 'block.3dbx', composePose(place, at([rnd(-60, 60), rnd(-60, 60), rnd(-9, 9)], spin()))]],
        [
          mate('m1', 'coincident', ['base', 'front'], ['a/plate', 'front']),
          ...(rnd(0, 1) > 0.5 ? [mate('m2', 'coincident', ['base', 'top'], ['a/plate', 'top'])] : []),
          mate('m3', 'concentric', ['a/arm', 'bore'], ['block', 'bore'], { align: 'aligned' }),
          ...(rnd(0, 1) > 0.5 ? [mate('m4', 'parallel', ['a/arm', 'right'], ['block', 'right'])] : []),
          mate('m5', 'distance', ['base', 'right'], ['a/slider', 'right'], { value: String(value) }),
          mate('m6', 'distance', ['base', 'right'], ['a/plate', 'right'], { value: String(Math.round(rnd(1, 30))) }),
        ],
        [{ type: 'setFlexible', componentIds: ['a'], value: true }],
      );
      const r = solved(use, doc);
      expect(bad(r), `#${k}`).toEqual([]);
      const s = relativePose(place, { position: where(use, doc, r, 'a/slider'), rotation: Q }).position;
      expect(s[0], `#${k}`).toBeCloseTo(value, 5);
      const slid = relativePose(r.poses.get('a')!, r.poses.get('a/slider')!).position[0];
      if (Math.abs(slid - 10) > 0.5) moved++;
      standsApart(use, doc, r, 'a');
    }
    expect(moved).toBeGreaterThan(120);
  });
});

describe('what uses the places inside a flexible sub-assembly', () => {
  const files: Files = { [CELL]: cell() };
  const structure = (doc: AssemblyDoc) => {
    const r = solved(files, doc);
    return stepStructure(doc, '', treesOf(files, doc), (id) => r.poses.get(id) ?? null, r.inner, () => null);
  };

  it('STEP: uses that stand alike share one product; one that stands otherwise has its own', () => {
    expect(structure(pair('25', [])).subs).toHaveLength(1);
    expect(structure(pair('10', ['a', 'b'])).subs).toHaveLength(1);
    const s = structure(pair('25', ['a']));
    expect(s.subs).toHaveLength(2);
    expect(s.parts).toHaveLength(4);
    expect(s.subs.map((x) => x.instances[1]!.pose.position[0]).map((x) => Math.round(x * 1e6) / 1e6)).toEqual([25, 10]);
  });

  it('a motion study drives a part inside, and each thing that moves on its own is checked on its own', () => {
    const study = applyAssemblyCommand(pair('25', ['a']), { type: 'insertMotion', motion: { id: 'motion1', name: 'run', driver: { kind: 'mate', mate: 'pull' }, from: '10', to: '40' } as never });
    const sweep = sweepAssemblyMotion(study, (id) => sourceFromTree(treesOf(files, study)[id], () => PART), 'motion1');
    const last = sweep.frames.at(-1)!.poses;
    near(last.get('a/slider')!.position, [40, 0, 0]);
    near(last.get('a/arm')!.position, [40, 0, 0], 4);
    const r = solved(files, study);
    const leaves = [...placesOf(files, study, r).values()];
    const { components, unchecked } = motionComponentsOf(leaves, (id) => r.poses.get(id) ?? null, (k) => k);
    expect(unchecked).toEqual([]);
    expect(components.map((c) => c.id)).toEqual(['base', 'a', 'a/slider', 'a/arm', 'b']);
    for (const c of components.filter((x) => x.id.includes('/'))) near(c.parts[0]!.pose.position, [0, 0, 0]);
    expect(motionDriverValue(study, (id) => sourceFromTree(treesOf(files, study)[id], () => PART), { kind: 'mate', mate: 'pull' }, last)).toBeCloseTo(40, 6);
  });

  it('commands and files: only a sub-assembly, only good places; kept in the file; not moved in or out of', () => {
    const doc = pair('25', ['a']);
    expect(() => applyAssemblyCommand(doc, { type: 'setFlexible', componentIds: ['base'], value: true })).toThrow();
    expect(() => applyAssemblyCommand(doc, { type: 'setPlacements', placements: [{ componentId: 'b', placement: at([0, 0, 0]), inner: [] }] })).toThrow();
    expect(() => applyAssemblyCommand(doc, { type: 'setPlacements', placements: [{ componentId: 'a', placement: at([0, 0, 0]), inner: [{ path: [], placement: at([0, 0, 0]) }] }] })).toThrow();
    expect(() => applyAssemblyCommand(doc, { type: 'setPlacements', placements: [{ componentId: 'a', placement: at([0, 0, 0]), inner: [{ path: ['slider'], placement: at([NaN, 0, 0]) }] }] })).toThrow();
    expect(parseAssembly(serializeAssembly(doc))).toEqual(JSON.parse(JSON.stringify(doc)));
    expect(() => parseAssembly(serializeAssembly({ ...doc, components: doc.components.map((c) => (c.id === 'a' ? { ...c, flexible: [{ path: ['slider'], placement: { position: [1, 2], rotation: Q } }] as never } : c)) }))).toThrow();
    const now: SubAssemblyNow = { sub: files[CELL]!, folder: '', subFolder: '', pose: at([0, 0, 0]), inner: [] };
    expect(() => moveIntoSubAssembly(doc, ['base'], 'a', now, [])).toThrow();
    expect(() => moveOutOfSubAssembly(doc, 'a', ['arm'], now)).toThrow();
    // an older file knows nothing of it and opens as it is
    const old = JSON.parse(serializeAssembly(pair('25', []))) as Record<string, unknown>;
    expect(parseAssembly(JSON.stringify({ ...old, schemaVersion: 11 })).components.every((c) => c.flexible === undefined)).toBe(true);
  });
});
