/**
 * Components inside a sub-assembly hidden or suppressed by the assembly above (ADR 0338): kept in that assembly's file, seen by everything that walks the
 * trees, without moving anything and without touching the sub-assembly's other uses.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyAssemblyCommand, ASSEMBLY_SCHEMA_VERSION, buildBom, createEmptyAssembly, formSubAssembly, leavesOf, parseAssembly, serializeAssembly, withInnerStates, type AssemblyCommand, type AssemblyDoc, type Id, type Pose, type SourceTree } from '@3db/model';
import { readPartFile, stepStructure } from '@3db/io';
import { Kernel } from '@3db/kernel';
import { PlaneGcsSolver } from '@3db/sketch';
import { Regenerator, solveAssemblyTree, type MatePart } from '@3db/regen';

const at = (x = 0, y = 0, z = 0): Pose => ({ position: [x, y, z], rotation: [0, 0, 0, 1] });
const run = (doc: AssemblyDoc, ...cmds: AssemblyCommand[]) => cmds.reduce(applyAssemblyCommand, doc);
/** Components by id, each of a file of its own name; `f:` ids are the files'. */
function assembly(parts: Record<Id, [path: string, pose?: Pose, fixed?: boolean]>): AssemblyDoc {
  let doc = createEmptyAssembly();
  for (const [id, [path, pose, fixed]] of Object.entries(parts)) {
    const known = doc.files.find((f) => f.path === path);
    const instance = doc.components.filter((c) => c.file === known?.id).length + 1;
    doc = run(doc, { type: 'insertComponent', ...(known ? {} : { file: { id: `f:${path}`, path } }), component: { id, file: `f:${path}`, instance, fixed: fixed ?? true, placement: pose ?? at() } });
  }
  return doc;
}
const part = (path: string): SourceTree => ({ kind: 'part', key: `k:${path}`, path });
const tree = (doc: AssemblyDoc, path: string, children: Record<Id, SourceTree>): SourceTree => ({ kind: 'assembly', doc, path, children });
const set = (path: Id[], flags: { hidden?: boolean | null; suppressed?: boolean | null; transparent?: boolean | null }): AssemblyCommand => ({ type: 'setInnerStates', states: [{ path, ...flags }] });

/** A cell with a pin and a nut in a box, two boxes in the machine. */
const box = () => assembly({ pin: ['pin.3dbx'], nut: ['nut.3dbx', at(5)] });
const cell = () => assembly({ box1: ['box.3dba'], box2: ['box.3dba', at(0, 10)], lid: ['lid.3dbx'] });
const machine = () => assembly({ a: ['cell.3dba'], b: ['cell.3dba', at(100)], foot: ['foot.3dbx'] });
const trees = (cellDoc = cell(), boxDoc = box()): Record<Id, SourceTree> => {
  const b = tree(boxDoc, 'box.3dba', { pin: part('pin.3dbx'), nut: part('nut.3dbx') });
  const c = tree(cellDoc, 'cell.3dba', { box1: b, box2: b, lid: part('lid.3dbx') });
  return { a: c, b: c, foot: part('foot.3dbx') };
};
const leaves = (doc: AssemblyDoc, t = trees()) => leavesOf(doc, withInnerStates(doc, t), (id) => doc.components.find((c) => c.id === id)!.placement);
const ids = (doc: AssemblyDoc, t?: Record<Id, SourceTree>) => leaves(doc, t).map((l) => l.id).sort();
const ALL = ['a/box1/nut', 'a/box1/pin', 'a/box2/nut', 'a/box2/pin', 'a/lid', 'b/box1/nut', 'b/box1/pin', 'b/box2/nut', 'b/box2/pin', 'b/lid', 'foot'];

describe('the document', () => {
  it('keeps one entry a path, and none once every flag follows the file', () => {
    let doc = run(machine(), set(['a', 'lid'], { hidden: true }), set(['a', 'lid'], { suppressed: true }));
    expect(doc.innerStates).toEqual([{ path: ['a', 'lid'], hidden: true, suppressed: true }]);
    doc = run(doc, set(['a', 'lid'], { hidden: null }));
    expect(doc.innerStates).toEqual([{ path: ['a', 'lid'], suppressed: true }]);
    expect(run(doc, set(['a', 'lid'], { suppressed: null }))).toEqual(machine());
  });

  it('refuses a path that is not one, a component that is not there and a flag that is not one, changing nothing', () => {
    for (const path of [[], ['a'], ['a', ''], 'a/lid', null, ['a', 3]]) expect(() => run(machine(), set(path as Id[], { hidden: true }))).toThrow('路徑');
    expect(() => run(machine(), set(['zzz', 'lid'], { hidden: true }))).toThrow('zzz');
    for (const v of ['yes', 1, NaN]) expect(() => run(machine(), set(['a', 'lid'], { hidden: v as never }))).toThrow('狀態');
  });

  it('is saved and read back; an older file has none; a broken list is refused', () => {
    const doc = run(machine(), set(['a', 'box1', 'pin'], { suppressed: true }), set(['b', 'lid'], { hidden: false }));
    const read = parseAssembly(serializeAssembly(doc));
    expect(read).toEqual(doc);
    expect(read.schemaVersion).toBe(ASSEMBLY_SCHEMA_VERSION);
    expect(ASSEMBLY_SCHEMA_VERSION).toBeGreaterThanOrEqual(11);
    expect(parseAssembly(JSON.stringify({ ...machine(), schemaVersion: 10 }))).not.toHaveProperty('innerStates');
    for (const innerStates of [{}, 'x', null, [null], [{}], [{ path: ['a'] }], [{ path: ['a', 'lid'], hidden: 'yes' }], [{ path: ['a', 'lid'], suppressed: 1 }]]) {
      expect(() => parseAssembly(JSON.stringify({ ...machine(), innerStates }))).toThrow('次組合件內');
    }
  });

  it('goes with its component: deleted with it, and into the file of a sub-assembly formed of it', () => {
    const doc = run(machine(), set(['a', 'lid'], { hidden: true }), set(['b', 'lid'], { suppressed: true }));
    expect(run(doc, { type: 'deleteComponents', componentIds: ['a'] }).innerStates).toEqual([{ path: ['b', 'lid'], suppressed: true }]);
    expect(run(doc, { type: 'deleteComponents', componentIds: ['a', 'b'] })).not.toHaveProperty('innerStates');
    const { parent, sub } = formSubAssembly(doc, ['a', 'foot'], { file: { id: 'f9', path: 'new.3dba' }, componentId: 'c9' });
    expect(parent.innerStates).toEqual([{ path: ['b', 'lid'], suppressed: true }]);
    expect(sub.innerStates).toEqual([{ path: ['a', 'lid'], hidden: true }]);
    // what is shown stays the same
    const t = trees();
    expect(ids(parent, { b: t.b!, c9: tree(sub, 'new.3dba', { a: t.a!, foot: t.foot! }) })).toEqual(ids(doc).map((id) => (/^(a|foot)/.test(id) ? `c9/${id}` : id)).sort());
  });
});

describe('what the trees say', () => {
  it('nothing said: the very same trees', () => {
    const t = trees();
    const out = withInnerStates(machine(), t);
    for (const id of Object.keys(t)) expect(out[id]).toBe(t[id]);
  });

  it('one use, at any depth; the files stay as they are', () => {
    const t = trees();
    const before = JSON.stringify(t);
    const doc = run(machine(), set(['a', 'box1', 'pin'], { suppressed: true }), set(['b', 'box2'], { hidden: true }));
    expect(ids(doc, t)).toEqual(ALL.filter((id) => id !== 'a/box1/pin'));
    expect(leaves(doc, t).filter((l) => l.hidden).map((l) => l.id).sort()).toEqual(['b/box2/nut', 'b/box2/pin']);
    expect(JSON.stringify(t)).toBe(before);
  });

  it('brings back what the file suppresses or hides, and the assembly above has the last word', () => {
    const own = run(box(), { type: 'setComponentState', componentIds: ['pin'], state: 'suppressed', value: true }, { type: 'setComponentState', componentIds: ['nut'], state: 'hidden', value: true });
    const middle = run(cell(), set(['box1', 'pin'], { suppressed: false }));
    const t = trees(middle, own);
    expect(ids(machine(), t).filter((id) => id.endsWith('pin'))).toEqual(['a/box1/pin', 'b/box1/pin']);
    const doc = run(machine(), set(['a', 'box1', 'pin'], { suppressed: true }), set(['b', 'box2', 'pin'], { suppressed: false }), set(['a', 'box2', 'nut'], { hidden: false }));
    expect(ids(doc, t).filter((id) => id.endsWith('pin'))).toEqual(['b/box1/pin', 'b/box2/pin']);
    expect(leaves(doc, t).filter((l) => l.id.endsWith('nut') && !l.hidden).map((l) => l.id)).toEqual(['a/box2/nut']);
  });

  it('see-through: one use only, over what the file says, kept with the other flags and not making another item of the parts list', () => {
    const own = run(box(), { type: 'setComponentState', componentIds: ['nut'], state: 'transparent', value: true });
    const t = trees(cell(), own);
    const doc = run(machine(), set(['a', 'lid'], { transparent: true }), set(['a', 'lid'], { hidden: false }), set(['b', 'box1', 'nut'], { transparent: false }));
    expect(leaves(doc, t).filter((l) => l.transparent).map((l) => l.id).sort()).toEqual(['a/box1/nut', 'a/box2/nut', 'a/lid', 'b/box2/nut']);
    expect(parseAssembly(serializeAssembly(doc)).innerStates).toEqual(doc.innerStates);
    expect(() => parseAssembly(JSON.stringify({ ...doc, innerStates: [{ path: ['a', 'lid'], transparent: 'x' }] }))).toThrow('次組合件內');
    expect(buildBom({ doc, trees: withInnerStates(doc, t), propsOf: () => undefined }).indented.filter((r) => r.name === 'cell').map((r) => r.qty)).toEqual([2]);
    expect(run(doc, set(['a', 'lid'], { transparent: null, hidden: null }), set(['b', 'box1', 'nut'], { transparent: null }))).toEqual(machine());
  });

  it('a path that leads nowhere any more changes nothing', () => {
    const doc = run(machine(), set(['a', 'gone'], { suppressed: true }), set(['foot', 'pin'], { suppressed: true }), set(['a', 'lid', 'pin'], { hidden: true }));
    expect(ids(doc)).toEqual(ALL);
  });

  it('200 random sets of flags: the same parts as worked out part by part', () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const paths = [...new Set(ALL.filter((id) => id.includes('/')).flatMap((id) => { const p = id.split('/'); return p.slice(1).map((_, i) => p.slice(0, i + 2).join('/')); }))];
    let changed = 0;
    for (let k = 0; k < 200; k++) {
      let doc = machine();
      const off = { hidden: new Map<string, boolean>(), suppressed: new Map<string, boolean>() };
      for (let n = random(8); n > 0; n--) {
        const path = paths[random(paths.length)]!;
        const flag = random(2) ? 'hidden' : 'suppressed';
        const value = random(3) > 0;
        off[flag].set(path, value);
        doc = run(doc, set(path.split('/'), { [flag]: value }));
      }
      const says = (flag: 'hidden' | 'suppressed', id: string) => id.split('/').some((_, i, p) => i > 0 && off[flag].get(p.slice(0, i + 1).join('/')) === true);
      const expected = ALL.filter((id) => !says('suppressed', id));
      if (expected.length < ALL.length) changed++;
      expect(ids(doc)).toEqual(expected);
      expect(leaves(doc).filter((l) => l.hidden).map((l) => l.id).sort()).toEqual(expected.filter((id) => says('hidden', id)));
      // the parts list counts what is there, hidden or not
      const flat = buildBom({ doc, trees: withInnerStates(doc, trees()), propsOf: () => undefined }).flat;
      const count = (name: string) => expected.filter((id) => id.split('/').at(-1) === name).length;
      for (const name of ['pin', 'nut', 'lid', 'foot']) expect(flat.find((r) => r.name === name)?.qty ?? 0).toBe(count(name));
    }
    expect(changed).toBeGreaterThan(50);
  });
});

describe('the parts list and STEP', () => {
  const step = (doc: AssemblyDoc) => stepStructure(doc, '', withInnerStates(doc, trees()), (id) => doc.components.find((c) => c.id === id)!.placement, undefined, () => null);

  it('two uses that differ are two items and two products; two that only differ in what is hidden are one', () => {
    const doc = run(machine(), set(['a', 'box1', 'pin'], { suppressed: true }));
    const cells = (d: AssemblyDoc) => buildBom({ doc: d, trees: withInnerStates(d, trees()), propsOf: () => undefined }).indented.filter((r) => r.name === 'cell').map((r) => r.qty);
    expect(cells(machine())).toEqual([2]);
    expect(cells(doc)).toEqual([1, 1]);
    expect(step(machine()).subs.map((s) => s.name).sort()).toEqual(['box', 'cell']);
    const s = step(doc);
    expect(s.subs.map((x) => [x.name, x.instances.length]).sort()).toEqual([['box', 1], ['box', 2], ['cell', 3], ['cell', 3]]);
    const hidden = run(machine(), set(['a', 'box1', 'pin'], { hidden: true }));
    expect(cells(hidden)).toEqual([2]);
    expect(step(hidden)).toEqual(step(machine()));
  });
});

describe('solved with real parts', () => {
  let plate: MatePart;
  let pin: MatePart;
  const kept: Regenerator[] = [];
  beforeAll(async () => {
    const kernel = await Kernel.load();
    const solver = await PlaneGcsSolver.create();
    const build = async (name: string): Promise<MatePart> => {
      const regen = new Regenerator(kernel, solver);
      kept.push(regen);
      const r = regen.rebuild((await readPartFile(new Uint8Array(readFileSync(new URL(`../golden/${name}`, import.meta.url))))).doc);
      return { topology: r.body!.topology, names: r.body!.names, frames: r.frames };
    };
    plate = await build('locating-plate.3dbx');
    pin = await build('diamond-pin.3dbx');
  });

  it('the part that held the others is left out and they stay where it held them; mates through it are suppressed', () => {
    const f = (name: string) => ({ kind: 'face' as const, name });
    const mate = (id: string, type: 'concentric' | 'coincident', a: string, b: string, align: 'aligned' | 'antiAligned'): AssemblyCommand => ({ type: 'insertMate', mate: { id, name: id, type, align, suppressed: false, a: { component: 'plate', ref: f(a) }, b: { component: 'pin', ref: f(b) } } });
    const jig = run(
      assembly({ plate: ['plate.3dbx'], pin: ['pin.3dbx', at(-30, 40, 7), false] }),
      mate('m1', 'concentric', 'cut1:side:sketch2.ci6', 'revolve1:side:sketch1.l3#1', 'aligned'),
      mate('m2', 'coincident', 'extrude1:cap:end', 'revolve1:side:sketch1.l4', 'antiAligned'),
    );
    const through = (id: string, component: string): AssemblyCommand => ({ type: 'insertMate', mate: { id, name: id, type: 'coincident', align: 'aligned', suppressed: false, a: { component, path: ['plate'], ref: f('extrude1:cap:end') }, b: { component: null, ref: { kind: 'datum', name: 'plane:top' } } } });
    const doc = run(assembly({ one: ['jig.3dba', at(), false], two: ['jig.3dba', at(200), false] }), through('t1', 'one'), through('t2', 'two'));
    const t = { one: tree(jig, 'jig.3dba', { plate: part('plate.3dbx'), pin: part('pin.3dbx') }), two: tree(jig, 'jig.3dba', { plate: part('plate.3dbx'), pin: part('pin.3dbx') }) };
    const partOf = (key: string) => (key === 'k:plate.3dbx' ? plate : pin);
    const whole = solveAssemblyTree(doc, t, partOf);
    expect([...whole.mates.values()].map((m) => m.status)).toEqual(['ok', 'ok']);
    const held = whole.inner!.get('one')!.poses.get('pin')!;
    expect(Math.hypot(held.position[0] + 30, held.position[1] - 40, held.position[2] - 7)).toBeGreaterThan(1); // the mates moved it from where its file places it
    const less = run(doc, set(['one', 'plate'], { suppressed: true }));
    const solved = solveAssemblyTree(less, withInnerStates(less, t), partOf);
    expect(solved.mates.get('t1')!.status).toBe('suppressed');
    expect(solved.mates.get('t2')!.status).toBe('ok');
    const inner = solved.inner!.get('one')!.poses;
    expect([...inner.keys()]).toEqual(['pin']);
    inner.get('pin')!.position.forEach((v, i) => expect(Math.abs(v - held.position[i]!)).toBeLessThan(1e-9));
    expect([...solved.inner!.get('two')!.poses.keys()].sort()).toEqual(['pin', 'plate']);
  });
});
