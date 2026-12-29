/** ADR 0330: the corners and centers of the other parts of the assembly, as the cursor snaps to them and as the sketch then follows them. */
import { describe, expect, it } from 'vitest';
import { IdAllocator, type SketchEntity } from '@3db/model';
import { snapModel } from '../src/interact';
import { anchorModel, anchorModelForSelection, type Maker, type ModelItem } from '../src/ops';
import type { P2 } from '../src/types';

const PIN = '銷<1>';
const ref = (name: string, external?: string) => ({ kind: 'edge' as const, name, ...(external ? { external } : {}) });
const own: ModelItem[] = [
  { ref: ref('bottom'), projected: { kind: 'line', a: [0, 0], b: [40, 0] } },
  { ref: ref('hole'), projected: { kind: 'circle', c: [20, 15], r: 5 }, off: 3 },
];
const corner = (at: P2, external = 'xref1'): ModelItem => ({ ref: { kind: 'vertex', name: 'v', external }, vertex: at, off: 0, other: PIN });
const hole = (c: P2, external = 'xref1'): ModelItem => ({ ref: ref('hole', external), projected: { kind: 'circle', c, r: 4 }, off: 0, other: PIN });
const maker = (): Maker => ({ ids: new IdAllocator({}, []), entities: [], constraints: [] });
const circles = (m: Maker) => m.entities.filter((e): e is Extract<SketchEntity, { type: 'circle' }> => e.type === 'circle');

describe('snapping to the other parts of the assembly (ADR 0330)', () => {
  it('takes a corner and a center of another part', () => {
    const items = [...own, corner([60, 10]), hole([70, 20])];
    expect(snapModel(items, [60.2, 10.1], 0.5, true)).toMatchObject({ part: 'vertex', p: [60, 10], item: { other: PIN } });
    expect(snapModel(items, [70.2, 20.1], 0.5, true)).toMatchObject({ part: 'center', p: [70, 20], item: { other: PIN } });
  });

  it('prefers any corner, center or middle of the part itself, even a farther one', () => {
    const near: P2 = [20.3, 15];
    expect(snapModel([...own, corner(near)], near, 0.5, true)).toMatchObject({ part: 'center', item: { ref: { name: 'hole' } } });
    expect(snapModel([...own, corner([20, 0.3])], [20, 0.3], 0.5, true)).toMatchObject({ part: 'mid', item: { ref: { name: 'bottom' } } });
  });

  it('never takes a place along an edge of another part, nor anything of it with the select tool', () => {
    expect(snapModel([hole([70, 20])], [74, 20], 0.5)).toBeNull();
    expect(snapModel([hole([70, 20]), corner([60, 10])], [70, 20], 0.5, false, false)).toBeNull();
    expect(snapModel([corner([60, 10])], [60, 10], 0.5, false, false)).toBeNull();
  });

  it.each([['anchorModel', anchorModel], ['anchorModelForSelection', anchorModelForSelection]] as const)('%s tells apart elements of the same name in different parts', (_, anchor) => {
    const none = { entities: [] };
    const m = maker();
    const ids = [
      anchor(none, new Map(), m, own[1]!, 'center', [20, 15]),
      anchor(none, new Map(), m, hole([70, 20]), 'center', [70, 20]),
      anchor(none, new Map(), m, hole([90, 20], 'xref2'), 'center', [90, 20]),
    ];
    expect(new Set(ids).size).toBe(3);
    expect(circles(m).map((c) => c.ref?.external)).toEqual([undefined, 'xref1', 'xref2']);
    expect(anchor(none, new Map(), m, hole([70, 20]), 'center', [70, 20])).toBe(ids[1]); // the same one again: nothing new
    expect(circles(m)).toHaveLength(3);
  });

  it('does not join the centers of two parts that happen to meet: each follows its own part', () => {
    const m = maker();
    const a = anchorModel({ entities: [] }, new Map(), m, own[1]!, 'center', [20, 15]);
    const b = anchorModel({ entities: [] }, new Map(), m, hole([20, 15]), 'center', [20, 15]);
    expect(b).not.toBe(a);
  });

  it('a corner becomes one point that follows it, and nothing else', () => {
    const m = maker();
    const id = anchorModel({ entities: [] }, new Map(), m, corner([60, 10]), 'vertex', [60, 10]);
    expect(m.entities).toEqual([{ id, type: 'point', x: 60, y: 10, ref: { kind: 'vertex', name: 'v', external: 'xref1' } }]);
    expect(m.constraints).toEqual([]);
  });
});
