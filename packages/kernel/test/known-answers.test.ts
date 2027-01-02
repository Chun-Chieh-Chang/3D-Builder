/** ADR 0344: what is worked out about a shape is worked out once, goes with the shape, and is what working it out again would give. */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { Kernel, KernelError, type Frame, type Region, type ShapeId } from '@3db/kernel';

let kernel: Kernel;
beforeAll(async () => {
  kernel = await Kernel.load();
});

const frame: Frame = { origin: [0, 0, 0], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] };
const disc = (x: number, r: number): Region => ({ outer: [{ kind: 'circle', id: 'c', c: [x, 0], r }], holes: [] }) as unknown as Region;
const cylinder = (x: number, r: number, h: number): ShapeId => kernel.extrude(frame, [disc(x, r)], [0, 0, h]).shape;
const inside = () => kernel as unknown as { readTopology(id: ShapeId): unknown; volumeProps(id: ShapeId, eps: undefined, byKind: boolean): unknown; known: Map<ShapeId, unknown> };

describe('what is known about a shape', () => {
  it('is worked out once, for a second handle to it too', () => {
    const a = cylinder(0, 3, 10);
    const read = vi.spyOn(inside(), 'readTopology');
    const integrated = vi.spyOn(inside(), 'volumeProps');
    try {
      const fresh = cylinder(5, 2, 4);
      read.mockClear();
      integrated.mockClear();
      const topology = kernel.topology(fresh);
      const volume = kernel.massVolume(fresh);
      const copy = kernel.copy(fresh);
      expect(kernel.topology(copy)).toBe(topology);
      expect(kernel.massVolume(copy)).toBe(volume);
      expect(kernel.massProps(fresh).volume).toBe(volume);
      expect(read).toHaveBeenCalledTimes(1);
      expect(integrated).toHaveBeenCalledTimes(1);
      // a moved one is another shape
      const moved = kernel.transformed(fresh, [1, 0, 0, 7, 0, 1, 0, 0, 0, 0, 1, 0]);
      expect(kernel.topology(moved).faces[0]!.center[0]).toBeCloseTo(topology.faces[0]!.center[0] + 7, 9);
      for (const id of [a, fresh, copy, moved]) kernel.release(id);
    } finally {
      read.mockRestore();
      integrated.mockRestore();
    }
  });

  it('is still right after the shape was meshed and was the operand of a boolean', () => {
    const a = cylinder(0, 3, 10);
    const b = cylinder(2, 2, 10);
    const [topology, volume] = [kernel.topology(a), kernel.massVolume(a)];
    kernel.mesh(a);
    const cut = kernel.boolean('cut', a, b).shape;
    expect(inside().readTopology(a)).toEqual(topology);
    expect(inside().volumeProps(a, undefined, true)).toMatchObject({ volume });
    expect(volume).toBeCloseTo(Math.PI * 90, 9);
    expect(kernel.massVolume(cut)).toBeLessThan(volume);
    for (const id of [a, b, cut]) kernel.release(id);
  });

  it('is not shared through the figures given out', () => {
    const a = cylinder(4, 3, 10);
    const first = kernel.massProps(a);
    first.center[0] = 99;
    first.inertia[0] = 99;
    expect(kernel.massProps(a).center[0]).toBeCloseTo(4, 9);
    expect(kernel.massProps(a).inertia[0]).not.toBe(99);
    kernel.release(a);
  });

  it('goes with the shape: a released one is an error, and nothing is kept of it', () => {
    const before = inside().known.size;
    const a = cylinder(0, 3, 10);
    kernel.topology(a);
    kernel.massProps(a);
    expect(inside().known.size).toBeGreaterThan(before);
    kernel.release(a);
    expect(inside().known.size).toBe(before);
    expect(() => kernel.topology(a)).toThrow(KernelError);
    expect(() => kernel.massVolume(a)).toThrow(KernelError);
  });
});
