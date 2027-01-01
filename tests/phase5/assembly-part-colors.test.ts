/** ADR 0334: the color chosen for a part in an assembly — kept in the assembly file, for every copy of the part file, and over the part's own in a STEP file. */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyAssemblyCommand, ASSEMBLY_SCHEMA_VERSION, AssemblyHistory, createEmptyAssembly, formSubAssembly, IDENTITY_ROTATION, mirrorKey, parseAssembly, partColorsIn, relocateAssembly, type AssemblyCommand, type AssemblyDoc, type SourceTree } from '@3db/model';
import { exportAssemblyStep, exportColors, readDocumentFile, readPartFile, stepAssemblyPlan, stepStructure, writeAssemblyFile } from '@3db/io';
import { Kernel, type ShapeId } from '@3db/kernel';
import { PlaneGcsSolver } from '@3db/sketch';
import { Regenerator } from '@3db/regen';

const at = (x: number) => ({ position: [x, 0, 0] as [number, number, number], rotation: IDENTITY_ROTATION });
const run = (doc: AssemblyDoc, ...cmds: AssemblyCommand[]) => cmds.reduce(applyAssemblyCommand, doc);
const color = (path: string, value: string | null): AssemblyCommand => ({ type: 'setPartColors', colors: [{ path, color: value }] });

/** In 組件/: a plate, two pins, and a sub-assembly in 組件/次/ that holds a pin and a cap. */
const base = () =>
  run(
    createEmptyAssembly(),
    { type: 'insertComponent', file: { id: 'f1', path: '../板.3dbx' }, component: { id: 'plate', file: 'f1', instance: 1, fixed: true, placement: at(0) } },
    { type: 'insertComponent', file: { id: 'f2', path: '銷.3dbx' }, component: { id: 'pin1', file: 'f2', instance: 1, fixed: false, placement: at(50) } },
    { type: 'insertComponent', component: { id: 'pin2', file: 'f2', instance: 2, fixed: false, placement: at(100) } },
    { type: 'insertComponent', file: { id: 'f3', path: '次/蓋組.3dba' }, component: { id: 'sub', file: 'f3', instance: 1, fixed: false, placement: at(150) } },
    { type: 'insertPattern', pattern: { id: 'mir', name: '鏡射1', kind: 'mirror', seed: 'pin1', plane: 'plane:right' } as never },
  );
const subDoc = () =>
  run(
    createEmptyAssembly(),
    { type: 'insertComponent', file: { id: 'f1', path: '../銷.3dbx' }, component: { id: 'p', file: 'f1', instance: 1, fixed: true, placement: at(0) } },
    { type: 'insertComponent', file: { id: 'f2', path: '蓋.3dbx' }, component: { id: 'c', file: 'f2', instance: 1, fixed: false, placement: at(30) } },
  );

describe('the color chosen for a part in an assembly', () => {
  it('is set, replaced and taken away; undo brings back what was there', () => {
    const history = new AssemblyHistory(base());
    const before = history.doc;
    history.execute({ type: 'setPartColors', colors: [{ path: '銷.3dbx', color: '#AA3300' }, { path: '次/蓋.3dbx', color: '#00ff00' }] });
    expect(history.doc.partColors).toEqual([{ path: '銷.3dbx', color: '#aa3300' }, { path: '次/蓋.3dbx', color: '#00ff00' }]);
    history.execute(color('銷.3dbx', '#112233'));
    expect(history.doc.partColors).toHaveLength(2);
    history.undo();
    expect(history.doc.partColors![0]!.color).toBe('#aa3300');
    history.undo();
    expect(history.doc).toEqual(before);
    expect(run(base(), color('銷.3dbx', '#112233'), color('銷.3dbx', null))).not.toHaveProperty('partColors');
  });

  it('refuses what is not a color or not a path, and then changes nothing', () => {
    for (const bad of ['red', '#fff', '#12345g', '', '#1234567']) expect(() => run(base(), color('銷.3dbx', bad))).toThrow('#rrggbb');
    for (const path of ['', '/銷.3dbx', 'C:/銷.3dbx', 'a\\b.3dbx', './銷.3dbx']) expect(() => run(base(), color(path, '#112233'))).toThrow('路徑無效');
    const doc = base();
    expect(() => run(doc, { type: 'setPartColors', colors: [{ path: '銷.3dbx', color: '#112233' }, { path: '板.3dbx', color: 'x' }] })).toThrow();
    expect(doc).not.toHaveProperty('partColors');
  });

  it('is found by the file in the project folder, from wherever the assembly is, and follows the assembly to another folder', () => {
    const doc = run(base(), color('../板.3dbx', '#111111'), color('銷.3dbx', '#222222'));
    const find = partColorsIn(doc, '組件');
    expect([find('板.3dbx'), find('組件/銷.3dbx'), find('銷.3dbx'), find(undefined)]).toEqual(['#111111', '#222222', null, null]);
    const moved = relocateAssembly(doc, '組件', '');
    expect(moved.partColors!.map((c) => c.path)).toEqual(['板.3dbx', '組件/銷.3dbx']);
    expect(partColorsIn(moved, '')('組件/銷.3dbx')).toBe('#222222');
  });

  it('goes with a part whose file is relinked, but not over the color the other file has', () => {
    const red = run(base(), color('銷.3dbx', '#ff0000'));
    const renamed = run(red, { type: 'relinkFile', fileId: 'f2', path: '新銷.3dbx' });
    expect(partColorsIn(renamed, '')('新銷.3dbx')).toBe('#ff0000');
    const other = run(red, color('新銷.3dbx', '#0000ff'), { type: 'relinkFile', fileId: 'f2', path: '新銷.3dbx' });
    expect(partColorsIn(other, '')('新銷.3dbx')).toBe('#0000ff');
  });

  it('stays in both files when components are formed into a sub-assembly', () => {
    const doc = run(base(), color('銷.3dbx', '#ff0000'));
    const { parent, sub } = formSubAssembly(doc, ['plate', 'pin2'], { file: { id: 'f9', path: '新組.3dba' }, componentId: 'c9' });
    expect([parent, sub].map((d) => partColorsIn(d, '組件')('組件/銷.3dbx'))).toEqual(['#ff0000', '#ff0000']);
  });

  it('is saved in the assembly file and read back; an older file has none; a broken list is refused', async () => {
    const doc = run(base(), color('銷.3dbx', '#aa3300'));
    const file = await readDocumentFile(await writeAssemblyFile(doc));
    if (file.kind !== 'assembly') throw new Error(file.kind);
    expect(file.doc.partColors).toEqual([{ path: '銷.3dbx', color: '#aa3300' }]);
    expect(file.doc.schemaVersion).toBe(ASSEMBLY_SCHEMA_VERSION);
    expect(ASSEMBLY_SCHEMA_VERSION).toBeGreaterThanOrEqual(10);
    expect(parseAssembly(JSON.stringify({ ...base(), schemaVersion: 9 }))).not.toHaveProperty('partColors');
    for (const partColors of [{}, 'x', null, [null], [{ path: '銷.3dbx' }], [{ path: '銷.3dbx', color: 'red' }], [{ path: '/x', color: '#112233' }]]) {
      expect(() => parseAssembly(JSON.stringify({ ...base(), partColors }))).toThrow('零件顏色');
    }
  });
});

describe('STEP of an assembly with chosen colors', () => {
  let kernel: Kernel;
  let shape: ShapeId;
  let regen: Regenerator; // keeps the shape alive
  beforeAll(async () => {
    kernel = await Kernel.load();
    regen = new Regenerator(kernel, await PlaneGcsSolver.create());
    shape = regen.rebuild((await readPartFile(new Uint8Array(readFileSync(new URL('../golden/diamond-pin.3dbx', import.meta.url))))).doc).body!.shape;
  });

  it('every copy of the part — mirrored, in a sub-assembly — goes out in the chosen color, over its own; the others keep theirs', () => {
    const part = (key: string, path: string): SourceTree => ({ kind: 'part', key, path });
    const trees: Record<string, SourceTree> = {
      plate: part('kPlate', '板.3dbx'),
      pin1: part('kPin', '組件/銷.3dbx'),
      pin2: part('kPin', '組件/銷.3dbx'),
      sub: { kind: 'assembly', doc: subDoc(), path: '組件/次/蓋組.3dba', children: { p: part('kPin', '組件/銷.3dbx'), c: part('kCap', '組件/次/蓋.3dbx') } },
    };
    const doc = run(base(), color('銷.3dbx', '#aa3300'), color('次/蓋.3dbx', '#0055cc'));
    const s = stepStructure(doc, '組件', trees, (id) => doc.components.find((c) => c.id === id)!.placement, undefined, () => null);
    expect(s.unreadable).toEqual([]);
    expect(Object.fromEntries(s.parts.map((p) => [p.key, p.color]))).toEqual({ kPlate: undefined, kPin: '#aa3300', [mirrorKey('kPin')]: '#aa3300', kCap: '#0055cc' });

    const own = kernel.topology(shape).faces.map((_, i) => (i === 1 ? '#00ff00' : null)); // one face has a color of its own in the part file
    // all four parts have the same content here, so the same shape: each is a product of its own still, and nothing is left behind
    const live = kernel.liveShapes;
    const text = exportAssemblyStep(kernel, '夾具', s.parts.map((p) => ({ shape, name: p.name, faceColors: exportColors(own, p.color) })), s.instances, s.subs);
    expect(kernel.liveShapes).toBe(live);
    const plan = stepAssemblyPlan(kernel, text);
    const read = (name: string) => {
      const p = plan.prototypes.find((x) => x.name === name)!.part!;
      return Array.from({ length: p.faceCount }, (_, i) => p.faceColors?.[i] ?? p.color ?? null);
    };
    const near = (a: string | null, b: string) => a !== null && [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 1);
    expect(read('銷')).toHaveLength(own.length);
    expect(read('銷').every((c) => near(c, '#aa3300'))).toBe(true);
    expect(read('蓋').every((c) => near(c, '#0055cc'))).toBe(true);
    expect(read('板').filter((c) => c !== null)).toHaveLength(1);
    expect(near(read('板')[1]!, '#00ff00')).toBe(true);
  });
});
