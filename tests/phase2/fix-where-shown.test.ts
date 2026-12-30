/**
 * 「固定」 holds a component where it is shown (found on the installed v0.22.0, 2026-12-30): fixing a pin seated in its hole threw it back to the
 * placement it had before it was mated, and its mates then failed. The real solver and the real store command; only the worker between is left out.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyAssemblyCommand, axisAngle, createEmptyAssembly, type AssemblyDoc, type Mate, type Pose, type Vec3 } from '@3db/model';
import { readPartFile } from '@3db/io';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import { Regenerator, solveAssembly, type MatePart } from '@3db/regen';
import type { AssemblyHost, AssemblyStore } from '../../apps/web/src/state/assembly';

let parts: Record<string, MatePart>;
let Store: typeof AssemblyStore;

beforeAll(async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.window ??= { addEventListener: () => {}, removeEventListener: () => {}, location: { href: '' }, document: { title: '', addEventListener: () => {}, hidden: false } };
  g.document ??= { addEventListener: () => {}, removeEventListener: () => {}, title: '', hidden: false };
  g.Worker ??= class { postMessage() {} addEventListener() {} removeEventListener() {} terminate() {} };
  ({ AssemblyStore: Store } = await import('../../apps/web/src/state/assembly'));
  const kernel = await Kernel.load();
  const solver = await PlaneGcsSolver.create();
  const part = async (name: string): Promise<MatePart> => {
    const { doc } = await readPartFile(new Uint8Array(readFileSync(new URL(`../golden/${name}`, import.meta.url))));
    const r = new Regenerator(kernel, solver).rebuild(doc);
    return { topology: r.body!.topology, names: r.body!.names, frames: r.frames };
  };
  const pin = await part('diamond-pin.3dbx');
  parts = { plate: await part('locating-plate.3dbx'), pin, other: pin };
});

const at = (position: Vec3, rotation: Pose['rotation'] = [0, 0, 0, 1]): Pose => ({ position, rotation });
const mate = (id: string, type: Mate['type'], a: [string, string], b: [string, string], align: Mate['align']): Mate => ({
  id, name: id, type, align, suppressed: false,
  a: { component: a[0], ref: { kind: 'face', name: a[1] } },
  b: { component: b[0], ref: { kind: 'face', name: b[1] } },
});

/** The plate, a pin seated in its hole that can still turn, and a second pin whose flange lies on the first one's: each dropped elsewhere before it was mated. */
function jig(): AssemblyDoc {
  let doc = createEmptyAssembly();
  const insert = (id: string, instance: number, placement: Pose, fixed = false, file?: { id: string; path: string }) => {
    doc = applyAssemblyCommand(doc, { type: 'insertComponent', ...(file ? { file } : {}), component: { id, file: file?.id ?? 'f2', instance, fixed, placement } });
  };
  insert('plate', 1, at([0, 0, 0]), true, { id: 'f1', path: 'plate.3dbx' });
  insert('pin', 1, at([-30, 40, 12], axisAngle([0.6, 0, 0.8], 0.4)), false, { id: 'f2', path: 'pin.3dbx' });
  insert('other', 2, at([70, 25, -9], axisAngle([0, 0.6, 0.8], 0.7)));
  for (const m of [
    mate('hole', 'concentric', ['plate', 'cut1:side:sketch2.ci6'], ['pin', 'revolve1:side:sketch1.l3#1'], 'aligned'),
    mate('seat', 'coincident', ['plate', 'extrude1:cap:end'], ['pin', 'revolve1:side:sketch1.l4'], 'antiAligned'),
    mate('stack', 'coincident', ['pin', 'revolve1:side:sketch1.l4'], ['other', 'revolve1:side:sketch1.l4'], 'antiAligned'),
  ]) doc = applyAssemblyCommand(doc, { type: 'insertMate', mate: m });
  return doc;
}
const solve = (doc: AssemblyDoc) => solveAssembly(doc, (id) => parts[id] ?? null);
const apart = (a: Pose, b: Pose) => Math.max(...a.position.map((v, i) => Math.abs(v - b.position[i]!)), ...a.rotation.map((v, i) => Math.abs(v - b.rotation[i]!)));
const statuses = (r: ReturnType<typeof solve>) => [...r.mates.values()].map((m) => m.status);

/** The assembly open in the store, shown as solved. The store writes its state itself, so the test puts the solution there. */
function opened(doc: AssemblyDoc) {
  const said: string[] = [];
  const never = () => new Promise<never>(() => {});
  const host = { api: new Proxy({}, { get: () => never }), changed: () => {}, notify: (text: string) => said.push(text), partsBuilt: () => {}, projectFolder: async () => null } as unknown as AssemblyHost;
  const store = new Store(host, { doc, handle: null, fileName: null, folder: '', untitled: 'a', project: null });
  const inside = store as unknown as { state: { solution: unknown }; solving: boolean; history: { doc: AssemblyDoc; undo(): void } };
  const shown = solve(doc);
  inside.state = { ...inside.state, solution: shown };
  inside.solving = false;
  return { store, inside, shown, said, now: () => inside.history.doc };
}

describe('「固定」 of a mated component', () => {
  it('without the places shown it goes back to where it was before it was mated: what the program did', () => {
    const doc = jig();
    const shown = solve(doc);
    expect(statuses(shown)).toEqual(['ok', 'ok', 'ok']);
    const after = solve(applyAssemblyCommand(doc, { type: 'setFixed', componentIds: ['pin'], value: true }));
    expect(apart(after.poses.get('pin')!, shown.poses.get('pin')!)).toBeGreaterThan(5);
    expect(statuses(after)).not.toEqual(['ok', 'ok', 'ok']);
  });

  it('stays where it is shown, and so does every other component; the mates still hold', () => {
    const { store, shown, said, now } = opened(jig());
    store.setFixed(['pin'], true);
    expect(said).toEqual([]);
    expect(now().components.map((c) => [c.id, c.fixed])).toEqual([['plate', true], ['pin', true], ['other', false]]);
    const after = solve(now());
    expect(statuses(after)).toEqual(['ok', 'ok', 'ok']);
    for (const id of ['plate', 'pin', 'other']) expect(apart(after.poses.get(id)!, shown.poses.get(id)!), id).toBeLessThan(1e-6);
  });

  it('is one step to undo, which puts the document back exactly', () => {
    const doc = jig();
    const { store, inside, now } = opened(doc);
    store.setFixed(['pin'], true);
    expect(now()).not.toEqual(doc);
    inside.history.undo();
    expect(now()).toEqual(doc);
  });

  it('several at once are all fixed where they are shown', () => {
    const { store, shown, now } = opened(jig());
    store.setFixed(['pin', 'other'], true);
    for (const id of ['pin', 'other']) expect(now().components.find((c) => c.id === id)!.placement).toEqual(shown.poses.get(id));
  });

  it('while a solve is waiting only the component being fixed is placed', () => {
    const doc = jig();
    const { store, inside, shown, now } = opened(doc);
    inside.solving = true;
    store.setFixed(['pin'], true);
    expect(now().components.find((c) => c.id === 'pin')!.placement).toEqual(shown.poses.get('pin'));
    expect(now().components.find((c) => c.id === 'other')).toEqual(doc.components.find((c) => c.id === 'other'));
  });

  it('「浮動」 changes no place, and a fixed or suppressed component is not given one', () => {
    const start = applyAssemblyCommand(jig(), { type: 'setComponentState', componentIds: ['other'], state: 'suppressed', value: true });
    const { store, now } = opened(start);
    store.setFixed(['plate'], false);
    expect(now().components.map((c) => c.placement)).toEqual(start.components.map((c) => c.placement));
    store.setFixed(['pin'], true);
    expect(now().components.find((c) => c.id === 'other')).toEqual(start.components.find((c) => c.id === 'other'));
  });

  it('a place that is not one, or of a component that is not there, changes nothing', () => {
    const doc = jig();
    for (const placements of [
      [{ componentId: 'pin', placement: at([NaN, 0, 0]) }],
      [{ componentId: 'pin', placement: at([0, 0, 0], [0, 0, 0, 0]) }],
      [{ componentId: 'nobody', placement: at([0, 0, 0]) }],
    ]) expect(() => applyAssemblyCommand(doc, { type: 'setFixed', componentIds: ['pin'], value: true, placements })).toThrow();
    expect(doc.components.find((c) => c.id === 'pin')!.fixed).toBe(false);
  });
});
