import { describe, expect, it } from 'vitest';
import {
  applyAssemblyCommand, AssemblyHistory, axisAngle, composePose, copyWithMates, createEmptyAssembly, dirName, dissolveSubAssembly, formSubAssembly, joinPath, leavesOf, moveIntoSubAssembly, moveOutOfSubAssembly,
  parseAssembly, relativePose, serializeAssembly, withInnerStates, type AssemblyDoc, type Id, type Leaf, type Mate, type MateRef, type Pose, type SourceTree, type SubAssemblyNow,
} from '@3db/model';

/** ADR 0340: taking a sub-assembly apart, moving components in and out of one, copying with mates. Whatever is done, no part moves and every mate that is left joins the same elements of the same parts. */

let seed = 1;
const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
const pose = (): Pose => {
  const [x, y, z] = [random(7) - 3, random(7) - 3, random(6) + 1];
  const l = Math.hypot(x, y, z);
  return { position: [random(200) - 100, random(200) - 100, random(200) - 100], rotation: axisAngle([x / l, y / l, z / l], random(300) / 100) };
};
const face = (component: Id | null, name: string, path?: Id[]): MateRef => ({ component, ...(path ? { path } : {}), ref: { kind: component === null ? 'datum' : 'face', name } });
const mate = (id: Id, a: MateRef, b: MateRef, relative?: Pose): Mate => ({ id, name: id, type: relative ? 'lock' : 'coincident', a, b, suppressed: false, ...(relative ? { relative } : {}) });
type Row = [id: Id, file: string, fixed?: boolean];
function assembly(rows: Row[], poses: Record<Id, Pose>, mates: Mate[]): AssemblyDoc {
  let doc = createEmptyAssembly();
  for (const [id, path, fixed] of rows) {
    const there = doc.files.find((f) => f.path === path);
    const file = there?.id ?? `file${doc.files.length + 1}`;
    const instance = doc.components.filter((c) => c.file === file).length + 1;
    doc = applyAssemblyCommand(doc, { type: 'insertComponent', component: { id, file, instance, fixed: !!fixed, placement: poses[id]! }, ...(there ? {} : { file: { id: file, path } }) });
  }
  return applyAssemblyCommand(doc, { type: 'insertMates', mates });
}

type Files = Record<string, AssemblyDoc>;
const treeOf = (files: Files, path: string): SourceTree => {
  const doc = files[path];
  if (!doc) return { kind: 'part', key: path, path };
  return { kind: 'assembly', doc, path, children: childrenOf(files, doc, dirName(path)) };
};
const childrenOf = (files: Files, doc: AssemblyDoc, folder: string): Record<Id, SourceTree> => Object.fromEntries(doc.components.map((c) => [c.id, treeOf(files, joinPath(folder, doc.files.find((f) => f.id === c.file)!.path))]));
const leaves = (files: Files, doc: AssemblyDoc, folder = ''): Leaf[] => leavesOf(doc, withInnerStates(doc, childrenOf(files, doc, folder)), (id) => doc.components.find((c) => c.id === id)!.placement);
const num = (x: number) => Math.round(x * 1e6) / 1e6 + 0;
const at = (p: Pose) => [0, 1, 2].map((k) => composePose(p, { position: [k === 0 ? 50 : 0, k === 1 ? 50 : 0, k === 2 ? 50 : 0], rotation: [0, 0, 0, 1] }).position.map(num)).join(' ');
/** Every part as it is seen: its file, where it is, and its flags. */
const seen = (files: Files, doc: AssemblyDoc) => leaves(files, doc).map((l) => `${l.file} ${at(l.pose)} ${l.hidden} ${l.transparent}`).sort();
/** What each mate joins, in the assembly's coordinates: the parts by their place, or the datums of what they belong to. */
function joins(files: Files, doc: AssemblyDoc, frame: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] }, folder = ''): Record<string, string> {
  const mine = leaves(files, doc, folder);
  const where = (r: MateRef) => {
    if (r.component === null) return `${r.ref.name} ${at(frame)}`;
    const leaf = mine.find((l) => l.id === [r.component, ...(r.path ?? [])].join('/'));
    return `${r.ref.name} ${at(composePose(frame, leaf?.pose ?? doc.components.find((c) => c.id === r.component)!.placement))}`;
  };
  return Object.fromEntries(doc.mates.map((m) => [m.name, [m.a, m.b].map(where).join(' | ')]));
}
/** A lock keeps b as it is seen from a: with every part in its place, it must hold as it is. */
function locksHold(doc: AssemblyDoc): void {
  for (const m of doc.mates.filter((x) => x.type === 'lock')) {
    const [a, b] = [m.a, m.b].map((r) => doc.components.find((c) => c.id === r.component)?.placement ?? { position: [0, 0, 0], rotation: [0, 0, 0, 1] } as Pose);
    expect(at(m.relative!)).toBe(at(relativePose(a!, b!)));
  }
}

const SUB = 'parts/cell.3dba';
/** An assembly of two uses of a cell (a plate, two pins, a box of a nut), a foot and an arm, all at odd poses, with mates of each kind between them. */
function machine(fixedCell: boolean): { files: Files; doc: AssemblyDoc } {
  const p: Record<Id, Pose> = Object.fromEntries(['a', 'b', 'foot', 'arm', 'plate', 'pin1', 'pin2', 'box', 'nut'].map((id) => [id, pose()]));
  const box = assembly([['nut', 'nut.3dbx', true]], p, []);
  const cell = assembly([['plate', '../plate.3dbx', true], ['pin1', 'pin.3dbx'], ['pin2', 'pin.3dbx', random(2) === 0], ['box', 'box.3dba']], p, [
    mate('c1', face('plate', 'f1'), face('pin1', 'f2')),
    mate('c2', face('pin2', 'f3'), face('box', 'f4', ['nut'])),
    mate('c3', face(null, 'plane:top'), face('plate', 'f5')),
    mate('c4', face('plate', 'f6'), face('box', 'f7', ['nut']), relativePose(p.plate!, p.box!)),
  ]);
  const doc = assembly([['a', SUB, fixedCell], ['b', SUB], ['foot', 'foot.3dbx'], ['arm', 'parts/pin.3dbx', random(3) === 0]], p, [
    mate('m1', face('foot', 'g1'), face('a', 'g2', ['pin1'])),
    mate('m2', face('a', 'g3', ['plate']), face('arm', 'g4')),
    mate('m3', face('b', 'g5', ['pin1']), face('foot', 'g6')),
    mate('m4', face('foot', 'g7'), face('arm', 'g8'), relativePose(p.foot!, p.arm!)),
    mate('m5', face('a', 'g9', ['box', 'nut']), face('arm', 'g10'), relativePose(p.a!, p.arm!)),
    mate('m6', face('a', 'g11', ['plate']), face('b', 'g12', ['plate'])),
  ]);
  return { files: { [SUB]: cell, 'parts/box.3dba': box }, doc: applyAssemblyCommand(doc, { type: 'setInnerStates', states: [{ path: ['a', 'pin1'], transparent: true }, { path: ['a', 'box', 'nut'], hidden: true }] }) };
}
const nowOf = (files: Files, doc: AssemblyDoc, id: Id): SubAssemblyNow => ({ sub: files[SUB]!, folder: '', subFolder: 'parts', pose: doc.components.find((c) => c.id === id)!.placement, inner: [] });
const wellFormed = (doc: AssemblyDoc) => expect(parseAssembly(serializeAssembly(doc))).toEqual(JSON.parse(JSON.stringify(doc)));
const kept = (was: Record<string, string>, now: Record<string, string>) => {
  for (const [name, what] of Object.entries(now)) if (was[name]) expect([name, what]).toEqual([name, was[name]]);
};

describe('the structure of an assembly (ADR 0340)', () => {
  it('dissolving: 100 assemblies, no part moves, the mates left join what they joined, what has no counterpart is named', () => {
    let locked = 0;
    for (let k = 0; k < 100; k++) {
      const fixed = random(2) === 0;
      const { files, doc } = machine(fixed);
      const r = dissolveSubAssembly(doc, 'a', nowOf(files, doc, 'a'));
      expect(seen(files, r.doc)).toEqual(seen(files, doc));
      const was = { ...joins(files, doc), ...joins(files, files[SUB]!, doc.components[0]!.placement, 'parts') };
      const now = joins(files, r.doc);
      kept(was, now);
      expect(r.dropped).toEqual(['c3']); // on the plane of the sub-assembly itself
      expect(Object.keys(now).filter((n) => was[n]).sort()).toEqual(['c1', 'c2', 'c4', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6']);
      locksHold(r.doc);
      wellFormed(r.doc);
      if (!fixed) expect(r.doc.components.filter((c) => r.components.includes(c.id)).every((c) => !c.fixed)).toBe(true);
      locked += r.doc.mates.length - 9;
      expect(r.doc.components.slice(0, 4).map((c) => c.id)).toEqual(r.components);
      expect(files[SUB]!.components).toHaveLength(4);
    }
    expect(locked).toBeGreaterThan(5); // two fixed in a cell that was not: locked to each other
  });

  it('dissolving one that stands fixed at the origin keeps the mates to its planes; one that is repeated, empty or suppressed is refused', () => {
    const { files, doc } = machine(true);
    const identity: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
    const home = applyAssemblyCommand(doc, { type: 'setPlacements', placements: [{ componentId: 'a', placement: identity }] });
    const now = nowOf(files, home, 'a');
    expect(dissolveSubAssembly(home, 'a', now).dropped).toEqual([]);
    const repeated = applyAssemblyCommand(home, { type: 'insertPattern', pattern: { id: 'pattern1', name: 'row', kind: 'linear', seed: 'a', axis1: { kind: 'axis', axis: 'x' }, count1: 2, spacing1: '10' } });
    expect(() => dissolveSubAssembly(repeated, 'a', now)).toThrow('row');
    expect(() => dissolveSubAssembly(home, 'a', { ...now, sub: createEmptyAssembly() })).toThrow('空的');
    expect(() => dissolveSubAssembly(applyAssemblyCommand(home, { type: 'setComponentState', componentIds: ['a'], state: 'suppressed', value: true }), 'a', now)).toThrow('抑制');
  });

  it('moving in: 100 assemblies, every part of this use stays, the mates inside go with it, and the other use gets the part too', () => {
    for (let k = 0; k < 100; k++) {
      const { files, doc } = machine(random(2) === 0);
      const ids = random(2) ? ['arm'] : ['foot', 'arm'];
      const r = moveIntoSubAssembly(doc, ids, 'a', nowOf(files, doc, 'a'), []);
      const after = { ...files, [SUB]: r.sub };
      const own = (d: AssemblyDoc, f: Files) => leaves(f, d).filter((l) => l.top !== 'b').map((l) => `${l.file} ${at(l.pose)} ${l.hidden} ${l.transparent}`).sort();
      expect(own(r.doc, after)).toEqual(own(doc, files));
      expect(leaves(after, r.doc).filter((l) => l.top === 'b')).toHaveLength(4 + ids.length);
      const [was, out, inside] = [joins(files, doc), joins(after, r.doc), joins(after, r.sub, doc.components[0]!.placement, 'parts')];
      kept({ ...was, ...joins(files, files[SUB]!, doc.components[0]!.placement, 'parts') }, { ...out, ...inside });
      expect(Object.keys({ ...out, ...inside }).sort()).toEqual(['c1', 'c2', 'c3', 'c4', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6']);
      expect(Object.keys(inside)).toEqual(expect.arrayContaining(['m2', 'm5']));
      locksHold(r.doc);
      locksHold(r.sub);
      wellFormed(r.doc);
      wellFormed(r.sub);
      expect(r.dropped).toEqual([]);
      if (doc.components[3]!.fixed) expect(r.doc.components.find((c) => c.id === 'a')!.fixed).toBe(true);
    }
  });

  it('moving out: 100 assemblies, the same, and the mates with the other use of the part are named as gone', () => {
    for (let k = 0; k < 100; k++) {
      const { files, doc } = machine(random(2) === 0);
      const ids = [['pin1'], ['box'], ['pin1', 'plate'], ['pin2', 'box']][random(4)]!;
      const r = moveOutOfSubAssembly(doc, 'a', ids, nowOf(files, doc, 'a'));
      const after = { ...files, [SUB]: r.sub };
      const own = (d: AssemblyDoc, f: Files) => leaves(f, d).filter((l) => l.top !== 'b').map((l) => `${l.file} ${at(l.pose)} ${l.hidden} ${l.transparent}`).sort();
      expect(own(r.doc, after)).toEqual(own(doc, files));
      const was = { ...joins(files, doc), ...joins(files, files[SUB]!, doc.components[0]!.placement, 'parts') };
      const now = { ...joins(after, r.doc), ...joins(after, r.sub, doc.components[0]!.placement, 'parts') };
      kept(was, now);
      expect(r.dropped).toEqual([...(ids.includes('pin1') ? ['m3'] : []), ...(ids.includes('plate') ? ['m6'] : [])]);
      expect(Object.keys(now).sort()).toEqual(Object.keys(was).filter((n) => !r.dropped.includes(n)).sort());
      locksHold(r.doc);
      locksHold(r.sub);
      wellFormed(r.doc);
      wellFormed(r.sub);
      expect(r.sub.components.some((c) => c.fixed)).toBe(true);
    }
    const { files, doc } = machine(true);
    expect(() => moveOutOfSubAssembly(doc, 'a', ['plate', 'pin1', 'pin2', 'box'], nowOf(files, doc, 'a'))).toThrow('全部');
    expect(() => moveOutOfSubAssembly(doc, 'a', ['gone'], nowOf(files, doc, 'a'))).toThrow('gone');
  });

  it('in and out again gives the same parts and mates; one undo takes back both files, and neither is written in the assembly', () => {
    const { files, doc } = machine(true);
    const history = new AssemblyHistory(doc);
    history.execute({ type: 'moveIntoSubAssembly', componentIds: ['foot'], target: 'a', path: SUB, now: nowOf(files, doc, 'a'), poses: [] });
    const sub = history.doc.editedFiles![SUB]!;
    expect(sub.components).toHaveLength(5);
    expect(serializeAssembly(history.doc)).not.toContain('editedFiles');
    const back = moveOutOfSubAssembly(history.doc, 'a', [sub.components.at(-1)!.id], { ...nowOf(files, history.doc, 'a'), sub });
    expect(back.sub.components.map((c) => c.id)).toEqual(files[SUB]!.components.map((c) => c.id));
    expect(seen(files, { ...back.doc, editedFiles: undefined } as AssemblyDoc)).toEqual(seen(files, doc));
    expect(joins(files, back.doc)).toEqual(joins(files, doc));
    history.undo();
    expect(history.doc).toEqual(doc);
    history.redo();
    expect(history.doc.editedFiles![SUB]).toEqual(sub);
  });

  it('a lock mate still holds when its component is formed into a sub-assembly', () => {
    for (let k = 0; k < 20; k++) {
      const { files, doc } = machine(true);
      const r = formSubAssembly(doc, ['foot', 'b'], { file: { id: 'file9', path: 'new.3dba' }, componentId: 'comp9' });
      locksHold(r.parent);
      expect(seen({ ...files, 'new.3dba': r.sub }, r.parent)).toEqual(seen(files, doc));
    }
  });

  it('a copy has the mates among the copied, and the others with the same element, another one, or not at all', () => {
    const { doc } = machine(true);
    const other = face('b', 'g99', ['plate']);
    const r = copyWithMates(doc, ['foot', 'arm'], [{ mateId: 'm1', outside: other }, { mateId: 'm2' }], []);
    const [foot, arm] = r.components as [Id, Id];
    const made = r.doc.mates.slice(doc.mates.length);
    expect(made.map((m) => [m.type, m.a, m.b])).toEqual([
      ['coincident', face(foot, 'g1'), other],
      ['coincident', face('a', 'g3', ['plate']), face(arm, 'g4')],
      ['lock', face(foot, 'g7'), face(arm, 'g8')],
    ]);
    expect(new Set(r.doc.mates.map((m) => m.name)).size).toBe(r.doc.mates.length);
    expect(r.doc.components.slice(-2).map((c) => [c.fixed, c.instance])).toEqual([[false, 2], [false, 2]]);
    expect(r.doc.mates.slice(0, doc.mates.length)).toEqual(doc.mates);
    wellFormed(r.doc);
    expect(() => copyWithMates(doc, ['arm'], [{ mateId: 'm4', outside: other }], [])).toThrow('m4'); // a lock has no other element
    expect(() => copyWithMates(doc, ['arm'], [{ mateId: 'm2', outside: face('gone', 'x') }], [])).toThrow('gone');
  });

  it('another file for some components only: the others keep theirs, mates and places stay', () => {
    const { doc } = machine(true);
    const d = applyAssemblyCommand(doc, { type: 'replaceComponents', componentIds: ['b'], path: 'parts/other.3dba' });
    const path = (id: Id) => d.files.find((f) => f.id === d.components.find((c) => c.id === id)!.file)!.path;
    expect([path('a'), path('b')]).toEqual([SUB, 'parts/other.3dba']);
    expect(d.mates).toEqual(doc.mates);
    const joined = applyAssemblyCommand(d, { type: 'replaceComponents', componentIds: ['foot', 'b'], path: 'parts/pin.3dbx' });
    expect(joined.components.filter((c) => c.file === joined.components[3]!.file).map((c) => c.instance).sort()).toEqual([1, 2, 3]);
    expect(joined.files.map((f) => f.path).sort()).toEqual([SUB, 'parts/pin.3dbx']);
    wellFormed(joined);
    expect(() => applyAssemblyCommand(doc, { type: 'replaceComponents', componentIds: ['b'], path: 'C:/x.3dbx' })).toThrow('路徑');
  });
});
