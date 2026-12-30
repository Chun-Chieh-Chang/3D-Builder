import { beforeAll, expect, it } from 'vitest';
import { Kernel, type Frame, type ProjectedView, type ShapeId, type Vec3 } from '@3db/kernel';
import { projectDrawingView } from '@3db/regen';
let kernel: Kernel;
beforeAll(async () => { kernel = await Kernel.load(); });
const frame: Frame = { origin: [0, 0, 0], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] };
/** A block w × h × 10 with its lower left corner at the origin. */
const block = (w: number, h: number): ShapeId => {
  const pts: [number, number][] = [[0, 0], [w, 0], [w, h], [0, h]];
  return kernel.extrude(frame, [{ outer: pts.map((a, i) => ({ kind: 'line' as const, a, b: pts[(i + 1) % 4]!, source: 'e' + i })), holes: [] }], [0, 0, 10]).shape;
};
const length = (cut: ProjectedView['cut']): number => (cut ?? []).reduce((s, l) => s + Math.hypot(l[2]! - l[0]!, l[3]! - l[1]!), 0);
const at = (x: number, y: number, z: number) => ({ position: [x, y, z] as Vec3, rotation: [0, 0, 0, 1] as [number, number, number, number] });
const axes = { dir: [0, 0, -1] as Vec3, up: [0, 1, 0] as Vec3 };

// The cutting block was as big as the part and stood at the plane's origin, so a small part far from that origin was not cut (ADR 0332).
it.each([[0, 0], [300, 0], [0, 300], [-250, 291]])('cuts a small part that is %d, %d from the origin of the plane', (x, y) => {
  const shape = kernel.transformed(block(6, 4), [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, 0]);
  const view = kernel.sectionView(shape, { origin: [0, 0, 5], normal: [0, 0, 1] }, [0, 1, 0]);
  expect(view.cut).toHaveLength(4);
  expect(length(view.cut)).toBeCloseTo(20, 6);
});

it('takes away a part that is far in front of the plane, and leaves one far behind it uncut', () => {
  const small = block(6, 4);
  const front = kernel.sectionView(kernel.transformed(small, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 400]), { origin: [0, 0, 5], normal: [0, 0, 1] }, [0, 1, 0]);
  expect(front).toMatchObject({ visible: [], hidden: [], cut: [] });
  const behind = kernel.sectionView(kernel.transformed(small, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, -400]), { origin: [0, 0, 5], normal: [0, 0, 1] }, [0, 1, 0]);
  expect(behind.cut).toEqual([]);
  expect(behind.visible.length).toBeGreaterThan(0);
});

it('gives every cut part of an assembly its own region to hatch, however far it is from the section line', () => {
  const parts = [{ shape: block(400, 20), pose: at(0, 0, 0), mirrored: false, component: 'base' }, { shape: block(6, 4), pose: at(390, 20, 0), mirrored: false, component: 'far' }, { shape: block(6, 4), pose: at(2, 20, 0), mirrored: false, component: 'near' }];
  const view = projectDrawingView(kernel, parts, axes, { origin: [0, 0, 5], normal: [0, 0, 1] });
  expect(view.cutRegions?.map((r) => [r.component, Math.round(length(r.cut))])).toEqual([['base', 840], ['far', 20], ['near', 20]]);
});
