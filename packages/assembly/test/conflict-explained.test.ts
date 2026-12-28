/**
 * A conflict says which mates it contradicts and by how much (ADR 0325). Every expected value here is worked out by hand from where the elements are, and
 * what makes a set of culprits right (they contradict, and none of them is there for nothing) is checked by solving again without the explanation.
 */
import { describe, expect, it } from 'vitest';
import { axisAngle, IDENTITY_ROTATION, type Pose, type Vec3 } from '@3db/model';
import { conflictText, gapText, solve, type MateGeometry, type MateResult, type MateSpec, type MateType, type SolverBody } from '../src';

const at = (position: Vec3, rotation = IDENTITY_ROTATION): Pose => ({ position, rotation: [...rotation] });
const fixed = (id: string, pose = at([0, 0, 0])): SolverBody => ({ id, fixed: true, pose });
const floating = (id: string, pose = at([0, 0, 0]), size = 20): SolverBody => ({ id, fixed: false, pose, size });
const plane = (origin: Vec3, normal: Vec3): MateGeometry => ({ kind: 'plane', origin, normal });
const hole = (origin: Vec3, axis: Vec3): MateGeometry => ({ kind: 'cylinder', origin, axis, radius: 5, convex: false });
const pin = (origin: Vec3, axis: Vec3): MateGeometry => ({ kind: 'cylinder', origin, axis, radius: 5, convex: true });
const mate = (id: string, type: MateType, a: [string | null, MateGeometry], b: [string | null, MateGeometry], extra: Partial<MateSpec> = {}): MateSpec => ({
  id, type, a: { body: a[0], geom: a[1] }, b: { body: b[0], geom: b[1] }, ...extra,
});
type Conflict = Extract<MateResult, { status: 'conflict' }>;
const conflictOf = (bodies: SolverBody[], mates: MateSpec[], id: string): Conflict => {
  const r = solve(bodies, mates, { explain: true }).mates.get(id)!;
  expect(r.status).toBe('conflict');
  return r as Conflict;
};
const X = plane([0, 0, 0], [1, 0, 0]);
const Y = plane([0, 0, 0], [0, 1, 0]);
const Z = plane([0, 0, 0], [0, 0, 1]);

describe('which mates a conflict contradicts, and by how much (ADR 0325)', () => {
  it('the assembly that was reported: a plane at x = 0 and an axis at x = -48.6415', () => {
    const mates = [
      mate('mate1', 'coincident', ['jig', X], ['part', X]),
      mate('other', 'coincident', ['jig', Z], ['part', Z]),
      mate('mate2', 'concentric', ['jig', hole([-48.6415, 7, 0], [0, 0, 1])], ['part', pin([0, 0, 0], [0, 0, 1])]),
    ];
    const r = conflictOf([fixed('jig'), floating('part')], mates, 'mate2');
    expect(r.with).toEqual(['mate1']); // not 'other', which has nothing to do with it
    expect(r.gap!.mm).toBeCloseTo(48.6415, 4);
    expect(r.gap!.deg).toBeCloseTo(0, 6);
    expect(conflictText(r, (id) => ({ mate1: '重合1' })[id] ?? id)).toBe('與「重合1」矛盾，差 48.6415 mm：組合件過多定義');
  });

  it('measures what cannot be made up, not where the part happens to stand', () => {
    // the pin is 100 away along y, where it is free to go: only the 30 along x are in the way
    const r = conflictOf([fixed('jig'), floating('part', at([0, 100, 0]))], [
      mate('x', 'coincident', ['jig', X], ['part', X]),
      mate('axis', 'concentric', ['jig', hole([30, 0, 0], [0, 0, 1])], ['part', pin([0, 0, 0], [0, 0, 1])]),
    ], 'axis');
    expect(r.residual).toBeGreaterThan(100 - 1e-6);
    expect(r.gap!.mm).toBeCloseTo(30, 4);
  });

  it('two mates that only together are in the way are both named, in the order of the tree', () => {
    // sliding along x + y = 0 and along x − y = 0 leaves the origin only; the point asked for is anywhere in the plane x = 10: either of them alone leaves a way there
    const s = Math.SQRT1_2;
    const mates = [
      mate('z', 'coincident', ['jig', Z], ['part', Z]),
      mate('a', 'coincident', ['jig', plane([0, 0, 0], [s, s, 0])], ['part', { kind: 'point', point: [0, 0, 0] }]),
      mate('b', 'coincident', ['jig', plane([0, 0, 0], [s, -s, 0])], ['part', { kind: 'point', point: [0, 0, 0] }]),
      mate('c', 'coincident', ['jig', plane([10, 0, 0], [1, 0, 0])], ['part', { kind: 'point', point: [0, 0, 0] }]),
    ];
    const r = conflictOf([fixed('jig'), floating('part')], mates, 'c');
    expect(r.with).toEqual(['a', 'b']);
    expect(r.gap!.mm).toBeCloseTo(10, 4);
    expect(conflictText(r, (id) => id)).toContain('與「a」、「b」合在一起時矛盾，差 10 mm');
  });

  it('follows the chain of parts between the two', () => {
    const r = conflictOf([fixed('jig'), floating('p'), floating('q')], [
      mate('side', 'coincident', ['jig', Y], ['q', Y]),
      mate('jp', 'distance', ['jig', X], ['p', X], { value: 10 }),
      mate('pq', 'distance', ['p', X], ['q', X], { value: 5 }),
      mate('jq', 'distance', ['jig', X], ['q', X], { value: 18 }),
    ], 'jq');
    expect(r.with).toEqual(['jp', 'pq']);
    expect(r.gap!.mm).toBeCloseTo(3, 4);
  });

  it('an angle is told in degrees, also where the residual is a sine or a chord', () => {
    const turned = (deg: number): Vec3 => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0];
    const flat = mate('flat', 'coincident', ['jig', X], ['part', X]);
    const bodies = [fixed('jig'), floating('part')];
    const parallel = conflictOf(bodies, [flat, mate('p', 'parallel', ['jig', plane([0, 0, 0], turned(40))], ['part', X])], 'p');
    expect([parallel.with, +parallel.gap!.deg.toFixed(4), +parallel.gap!.mm.toFixed(4)]).toEqual([['flat'], 40, 0]);
    const square = conflictOf(bodies, [flat, mate('s', 'perpendicular', ['jig', plane([0, 0, 0], turned(70))], ['part', X])], 's');
    expect(square.gap!.deg).toBeCloseTo(20, 4);
    const angle = conflictOf(bodies, [flat, mate('a', 'angle', ['jig', X], ['part', X], { value: Math.PI / 6 })], 'a');
    expect(angle.gap!.deg).toBeCloseTo(30, 3);
    expect(conflictText(angle, () => '重合1')).toBe('與「重合1」矛盾，差 30°：組合件過多定義');
    const limits = conflictOf(bodies, [flat, mate('l', 'angle', ['jig', X], ['part', X], { value: 1, min: Math.PI / 4, max: Math.PI / 2 })], 'l');
    expect(limits.gap!.deg).toBeCloseTo(45, 3);
  });

  it('a lock: how far and how much turned from where it was locked', () => {
    const lid = fixed('lid', at([3, 4, 0], axisAngle([0, 0, 1], Math.PI / 5)));
    const r = conflictOf([fixed('jig'), lid], [mate('k', 'lock', ['jig', X], ['lid', X], { relative: at([0, 0, 0]) })], 'k');
    expect(r.with).toEqual([]);
    expect(r.gap!.mm).toBeCloseTo(5, 9);
    expect(r.gap!.deg).toBeCloseTo(36, 9);
    expect(conflictText(r, (id) => id)).toContain('這個結合本身無法成立，差 5 mm、36°');
  });

  it('a mate that no other mate is to blame for names none', () => {
    const lid = conflictOf([fixed('jig'), fixed('lid', at([0, 0, 5]))], [mate('ok', 'parallel', ['jig', Z], ['lid', Z]), mate('d', 'distance', ['jig', Z], ['lid', Z], { value: 3 })], 'd');
    expect([lid.with, lid.gap!.mm]).toEqual([[], 2]);
    // a symmetric mate between two components that never move, beside a part that does
    const askew = plane([0, 0, 10], [0, Math.SQRT1_2, Math.SQRT1_2]);
    const self = conflictOf([fixed('jig'), fixed('stop', at([9, 0, 0])), floating('part')], [
      mate('first', 'coincident', ['jig', X], ['part', X]),
      mate('sym', 'symmetric', ['jig', X], ['stop', X], { more: [{ body: 'jig', geom: askew }] }),
    ], 'sym');
    expect(self.with).toEqual([]);
  });

  it('only when asked, and it changes nothing else in the solution', () => {
    const bodies = [fixed('jig'), floating('p', at([1, 2, 3], axisAngle([0, 0.6, 0.8], 0.4))), floating('q', at([9, 2, 3]))];
    const mates = [
      mate('a', 'coincident', ['jig', X], ['p', X]),
      mate('bad', 'distance', ['jig', X], ['p', X], { value: 7 }),
      mate('c', 'distance', ['p', Y], ['q', Y], { value: 4 }),
      mate('worse', 'distance', ['jig', X], ['p', X], { value: 9 }),
    ];
    const plain = solve(bodies, mates);
    const told = solve(bodies, mates, { explain: true });
    expect([...told.poses]).toEqual([...plain.poses]);
    expect([...told.bodies]).toEqual([...plain.bodies]);
    for (const [id, r] of plain.mates) {
      expect(told.mates.get(id)).toMatchObject(r);
      expect(r).not.toHaveProperty('with');
      expect(r).not.toHaveProperty('gap');
    }
    // the second conflict is not blamed on the first, which does not hold either
    expect((told.mates.get('worse') as Conflict).with).toEqual(['a']);
    expect(conflictText(plain.mates.get('bad') as Conflict, (id) => id)).toBe('與前面的結合矛盾：組合件過多定義');
  });

  it('leaves the parts where the mates that hold put them, though it moves them to measure', () => {
    // the pin goes 100 along y to come as near as it can
    const bodies = [fixed('jig'), floating('part', at([0, 100, 0]))];
    const mates = [mate('x', 'coincident', ['jig', X], ['part', X]), mate('axis', 'concentric', ['jig', hole([30, 0, 0], [0, 0, 1])], ['part', pin([0, 0, 0], [0, 0, 1])])];
    expect([...solve(bodies, mates, { explain: true }).poses]).toEqual([...solve(bodies, mates).poses]);
  });

  it('never blames a mate that does not hold itself, however near it is', () => {
    const r = conflictOf([fixed('jig'), floating('p'), floating('q')], [
      mate('jp', 'coincident', ['jig', X], ['p', X]),
      mate('pq', 'coincident', ['p', X], ['q', X]),
      mate('bad', 'distance', ['jig', X], ['q', X], { value: 7 }),
      mate('worse', 'distance', ['jig', X], ['q', X], { value: 9 }),
    ], 'worse');
    expect(r.with).toEqual(['jp', 'pq']);
    expect(r.gap!.mm).toBeCloseTo(9, 6);
  });

  it('a long chain is told by its first few mates and their number', () => {
    const r: Conflict = { status: 'conflict', residual: 1, with: ['a', 'b', 'c', 'd', 'e'], gap: { mm: 3, deg: 0 } };
    expect(conflictText(r, (id) => id)).toBe('與「a」、「b」、「c」等 5 個結合合在一起時矛盾，差 3 mm：組合件過多定義');
    expect(conflictText({ ...r, with: ['a', 'b', 'c', 'd'] }, (id) => id)).toContain('「c」、「d」合在一起');
  });

  it('writes a gap in the units it has, and never as nothing', () => {
    expect(gapText({ mm: 12.3456789, deg: 1e-9 })).toBe('12.3457 mm');
    expect(gapText({ mm: 0, deg: 10 })).toBe('10°');
    expect(gapText({ mm: 1.5, deg: 2 })).toBe('1.5 mm、2°');
    expect(gapText({ mm: 2e-5, deg: 0 })).toBe('2.0e-5 mm');
  });
});
