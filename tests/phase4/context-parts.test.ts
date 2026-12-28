/**
 * ADR 0324 slice 3a: the other parts shown round the one being edited in its assembly — where they are in its coordinates, and which of them can be
 * referenced. What is drawn and picked needs a browser: tests/e2e/manual-asm-context-parts.js.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { createEmptyAssembly, mirrorKey, transformPoint, type AssemblyDoc, type Leaf, type Pose, type Quat, type Vec3 } from '@3db/model';
import { contextPartsOf } from '../../apps/web/src/state/contextParts';
import { parseOptions } from '../../apps/web/src/options';
import type { AssemblyHost } from '../../apps/web/src/state/assembly';

class MockWorker {
  postMessage() {}
  addEventListener() {}
  removeEventListener() {}
  terminate() {}
}
const g = globalThis as unknown as Record<string, unknown>;
g.Worker ??= MockWorker;
g.window ??= { addEventListener: () => {}, removeEventListener: () => {}, location: { href: '' } };
g.document ??= { addEventListener: () => {}, removeEventListener: () => {}, title: '', hidden: false };

const IDENTITY: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const at = (x: number, y = 0, z = 0): Pose => ({ position: [x, y, z], rotation: [0, 0, 0, 1] });
const leaf = (id: string, pose: Pose, more: Partial<Leaf> = {}): Leaf => ({ id, top: id, path: [], key: `k-${id}`, file: `parts/${id}.3dbx`, pose, hidden: false, transparent: false, ...more });

/** A turn by a unit quaternion worked out from the cross product, not from the matrix the program uses. */
const turned = ([x, y, z, w]: Quat, v: Vec3): Vec3 => {
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const u: Vec3 = [x, y, z];
  const t1 = cross(u, v).map((c) => 2 * c) as Vec3;
  const t2 = cross(u, t1);
  return [v[0] + w * t1[0] + t2[0], v[1] + w * t1[1] + t2[1], v[2] + w * t1[2] + t2[2]];
};
const placed = (p: Pose, v: Vec3): Vec3 => turned(p.rotation, v).map((c, k) => c + p.position[k]!) as Vec3;

describe('the parts round the one being edited (ADR 0324 slice 3a)', () => {
  it('300 random placements: a point of another part is where it is in the assembly', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 2 - 1;
    const pose = (): Pose => {
      const q = [rnd(), rnd(), rnd(), rnd()];
      const n = Math.hypot(...q);
      return { position: [rnd() * 500, rnd() * 500, rnd() * 500], rotation: q.map((c) => c / n) as Quat };
    };
    let worst = 0;
    let moved = 0;
    for (let i = 0; i < 300; i++) {
      const own = pose();
      const other = pose();
      const [part] = contextPartsOf([leaf('a', own), leaf('b', other)], 'a');
      const p: Vec3 = [rnd() * 100, rnd() * 100, rnd() * 100];
      const inOwn = transformPoint(part!.pose, p);
      const there = placed(own, inOwn);
      const truth = placed(other, p);
      worst = Math.max(worst, ...there.map((c, k) => Math.abs(c - truth[k]!)));
      moved = Math.max(moved, Math.hypot(...inOwn.map((c, k) => c - p[k]!)));
    }
    expect(worst).toBeLessThan(1e-9);
    expect(moved).toBeGreaterThan(100); // the placements do move the parts: the check above is not of the identity
  });

  it('leaves out the edited part and hidden ones, and says which cannot be referenced and why', () => {
    const parts = contextPartsOf(
      [
        leaf('own', at(5)),
        leaf('ok', at(10)),
        leaf('twin', at(20), { key: 'k-own', file: 'parts/own.3dbx' }),
        leaf('own~2', at(25), { top: 'own', key: 'k-own', file: 'parts/own.3dbx', instanceOf: 'p1' }),
        leaf('mirrorOfOwn', at(26), { key: mirrorKey('k-own'), file: undefined, instanceOf: 'm1', mirrored: true }),
        leaf('copy', at(30), { instanceOf: 'p1' }),
        leaf('sub/in', at(40), { top: 'sub', path: ['in'] }),
        leaf('bought', at(50), { file: 'parts/bought.STEP' }),
        leaf('upper', at(55), { file: 'parts/upper.3DBX' }),
        leaf('unknown', at(58), { file: undefined }),
        leaf('hidden', at(60), { hidden: true }),
      ],
      'own',
    );
    expect(Object.fromEntries(parts.map((p) => [p.id, p.problem]))).toEqual({
      ok: null, twin: 'samePart', 'own~2': 'samePart', mirrorOfOwn: 'samePart', copy: 'derived', 'sub/in': 'subAssembly', bought: 'notNative', upper: null, unknown: 'notNative',
    });
    expect(parts.find((p) => p.id === 'ok')!.pose.position).toEqual([5, 0, 0]);
  });

  it('shows nothing when the edited component is not drawn or is only a copy or a part of a sub-assembly', () => {
    expect(contextPartsOf([leaf('b', IDENTITY)], 'a')).toEqual([]);
    expect(contextPartsOf([leaf('a/x', IDENTITY, { top: 'a', path: ['x'] }), leaf('b', IDENTITY)], 'a')).toEqual([]);
    expect(contextPartsOf([leaf('b', IDENTITY)], '')).toEqual([]);
  });

  it('the switch is on at first and anything but a yes or no is that', () => {
    expect(parseOptions({}).showOtherParts).toBe(true);
    expect(parseOptions({ showOtherParts: 'no' }).showOtherParts).toBe(true);
    expect(parseOptions({ showOtherParts: false }).showOtherParts).toBe(false);
  });

  describe('the places are the mates\' own', () => {
    let AssemblyStore: typeof import('../../apps/web/src/state/assembly').AssemblyStore;
    beforeAll(async () => {
      ({ AssemblyStore } = await import('../../apps/web/src/state/assembly'));
    });

    it('not those a drag, a motion study or the exploded view shows', () => {
      const doc: AssemblyDoc = {
        ...createEmptyAssembly(),
        files: [{ id: 'f', path: 'a.3dbx' }],
        components: ['a', 'b'].map((id, i) => ({ id, file: 'f', instance: i + 1, fixed: false, placement: at(i) })),
      };
      const api = new Proxy({}, { get: () => async () => undefined }); // the worker: nothing is asked of it here
      const host = { api, changed: () => {}, notify: () => {}, partsBuilt: () => {}, projectFolder: async () => null, locked: () => true } as unknown as AssemblyHost;
      const a = new AssemblyStore(host, { doc, handle: null, fileName: null, folder: '', untitled: 'x', project: null });
      const inside = a as unknown as { state: Record<string, unknown>; trees: () => unknown; motionPoses: () => ReadonlyMap<string, Pose> | null };
      inside.trees = () => ({ a: { kind: 'part', key: 'k', path: 'a.3dbx' }, b: { kind: 'part', key: 'k', path: 'a.3dbx' } });
      const x = () => a.settledLeaves().map((l) => l.pose.position[0]);
      inside.state = { ...inside.state, solution: null };
      expect(x()).toEqual([0, 1]); // not solved yet: where they were put
      inside.state = { ...inside.state, solution: { poses: new Map([['b', at(7)]]) } };
      expect(x()).toEqual([0, 7]);
      inside.state = { ...inside.state, drag: { poses: new Map([['b', at(99)]]) } };
      inside.motionPoses = () => new Map([['a', at(50)]]);
      expect(a.poseOf('b')!.position[0]).toBe(99); // what is shown does follow them
      expect(a.poseOf('a')!.position[0]).toBe(50);
      expect(x()).toEqual([0, 7]);
    });
  });
});
