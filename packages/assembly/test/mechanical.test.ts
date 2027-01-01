/**
 * Mechanical mates (C15.10, ADR 0341), each against motion worked out from its definition: how far the driven part turns or goes for a given turn of the driver.
 */
import { describe, expect, it } from 'vitest';
import { axisAngle, composePose, IDENTITY_ROTATION, relativePose, transformPoint, type Pose, type Vec3 } from '@3db/model';
import { solve, wholeRatio, type MateGeometry, type MateSpec, type MateType, type MoveGoal, type SolverBody } from '../src';

const at = (position: Vec3, rotation = IDENTITY_ROTATION): Pose => ({ position, rotation: [...rotation] });
const base: SolverBody = { id: 'base', fixed: true, pose: at([0, 0, 0]) };
const body = (id: string, pose: Pose, size = 20): SolverBody => ({ id, fixed: false, pose, size, pivot: [0, 0, 0] });
const plane = (origin: Vec3, normal: Vec3): MateGeometry => ({ kind: 'plane', origin, normal });
const line = (origin: Vec3, dir: Vec3): MateGeometry => ({ kind: 'line', origin, dir });
const cylinder = (origin: Vec3, axis: Vec3, radius = 5, convex = true): MateGeometry => ({ kind: 'cylinder', origin, axis, radius, convex });
const Z: Vec3 = [0, 0, 1];
const O: Vec3 = [0, 0, 0];
let ids = 0;
const mate = (type: MateType, a: [string | null, MateGeometry], b: [string | null, MateGeometry], extra: Partial<MateSpec> = {}): MateSpec => ({ id: `m${++ids}`, type, a: { body: a[0], geom: a[1] }, b: { body: b[0], geom: b[1] }, ...extra });
const end = (b: string | null, geom: MateGeometry) => ({ body: b, geom });
const allOk = (s: ReturnType<typeof solve>) => expect([...s.mates.entries()].filter(([, m]) => m.status !== 'ok')).toEqual([]);
/** How far a body is turned about z (radians, in (−π, π]). */
const turnZ = (p: Pose) => {
  const x = transformPoint({ position: O, rotation: p.rotation }, [1, 0, 0]);
  return Math.atan2(x[1], x[0]);
};
/** Pulls a point of a body to a place. */
const pull = (b: string, point: Vec3, target: Vec3): MoveGoal => ({ body: b, terms: [{ kind: 'pointAt', point, target }] });
const wrap = (x: number) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
/** On an axis of `on` along z at `place`, resting on its plane z = 0. */
const pivoted = (on: string, place: Vec3, id: string) => [mate('concentric', [on, cylinder(place, Z, 5, false)], [id, cylinder(O, Z)], { align: 'aligned' }), mate('coincident', [on, plane(O, Z)], [id, plane(O, Z)], { align: 'aligned' })];
/** Holds a body at an angle about z: the driver of a mechanism. */
const turnedTo = (id: string, angle: number, place: Vec3 = O) => ({ ...body(id, at(place, axisAngle(Z, angle))), fixed: true });

describe('gear (齒輪)', () => {
  const A: Vec3 = O;
  const B: Vec3 = [30, 0, 0];
  const made = (ga = 0, gb = 0) => relativePose(at(A, axisAngle(Z, ga)), at(B, axisAngle(Z, gb)));
  /** The second gear's turn when the first stands at `angle`, both having been at 0 when the mate was made. */
  const driven = (angle: number, startB: number, extra: Partial<MateSpec>) => {
    const s = solve([base, turnedTo('a', angle), body('b', at(B, axisAngle(Z, startB)))], [...pivoted('base', B, 'b'), mate('gear', ['a', cylinder(O, Z)], ['b', cylinder(O, Z)], { relative: made(), ...extra })]);
    allOk(s);
    expect(s.bodies.get('b')).toMatchObject({ dof: 0 });
    return turnZ(s.poses.get('b')!);
  };

  it('20 and 40 teeth: the other turns half as far, the other way; internal gears the same way', () => {
    expect(driven(0.6, 0, { ratio: [20, 40] })).toBeCloseTo(-0.3, 8);
    expect(driven(0.6, 0, { ratio: [20, 40], flip: true })).toBeCloseTo(0.3, 8);
    expect(driven(0.3, 0, { ratio: [40, 20] })).toBeCloseTo(-0.6, 8);
  });

  it('axes that point opposite ways in their parts make no difference', () => {
    const s = solve([base, turnedTo('a', 0.6), body('b', at(B))], [...pivoted('base', B, 'b'), mate('gear', ['a', cylinder(O, Z)], ['b', cylinder(O, [0, 0, -1])], { relative: made(), ratio: [1, 2] })]);
    allOk(s);
    expect(turnZ(s.poses.get('b')!)).toBeCloseTo(-0.3, 8);
  });

  it('is dragged through many turns without slipping', () => {
    // the first gear (fast: 7 : 3) is pulled round in steps; what the second has done is added up from each step
    const specs = [...pivoted('base', A, 'a'), ...pivoted('base', B, 'b'), mate('gear', ['a', cylinder(O, Z)], ['b', cylinder(O, Z)], { relative: made(), ratio: [7, 3] })];
    let bodies = [base, body('a', at(A)), body('b', at(B))];
    let [ta, tb] = [0, 0];
    for (let k = 1; k <= 120; k++) {
      const angle = k * 0.25;
      const goal = pull('a', [20, 0, 0], [20 * Math.cos(angle), 20 * Math.sin(angle), 0]);
      const s = solve(bodies, specs, { goal });
      allOk(s);
      const [pa, pb] = [s.poses.get('a')!, s.poses.get('b')!];
      ta += wrap(turnZ(pa) - turnZ(bodies[1]!.pose));
      tb += wrap(turnZ(pb) - turnZ(bodies[2]!.pose));
      bodies = [base, { ...bodies[1]!, pose: pa }, { ...bodies[2]!, pose: pb }];
    }
    expect(ta).toBeCloseTo(30, 2);
    expect(tb).toBeCloseTo((-7 / 3) * ta, 5);
  });

  it('a planet on a turning arm obeys Willis: over a fixed sun it turns (1 + Zs/Zp) as far as the arm', () => {
    const arm = 0.4;
    const s = solve(
      [base, turnedTo('arm', arm), body('planet', at([30 * Math.cos(arm), 30 * Math.sin(arm), 0]))],
      [...pivoted('arm', B, 'planet'), mate('gear', ['base', cylinder(O, Z)], ['planet', cylinder(O, Z)], { relative: made(), ratio: [40, 20] })],
    );
    allOk(s);
    expect(turnZ(s.poses.get('planet')!)).toBeCloseTo(3 * arm, 7);
  });

  it('bevel gears on square axes', () => {
    const X: Vec3 = [1, 0, 0];
    const s = solve([base, turnedTo('a', 0.5), body('b', at(O))], [mate('concentric', ['base', cylinder(O, X, 5, false)], ['b', cylinder(O, X)], { align: 'aligned' }), mate('coincident', ['base', plane(O, X)], ['b', plane(O, X)], { align: 'aligned' }), mate('gear', ['a', cylinder(O, Z)], ['b', cylinder(O, X)], { relative: at(O), ratio: [1, 2] })]);
    allOk(s);
    const y = transformPoint({ position: O, rotation: s.poses.get('b')!.rotation }, [0, 1, 0]);
    expect(Math.abs(Math.atan2(y[2], y[1]))).toBeCloseTo(0.25, 8);
  });

  it('refuses a ratio of nothing, and gears on one axis', () => {
    const on = (extra: Partial<MateSpec>) => solve([base, body('b', at(B))], [mate('gear', ['base', cylinder(O, Z)], ['b', cylinder(O, Z)], { relative: made(), ...extra })]).mates;
    for (const ratio of [[0, 1], [-1, 2], [NaN, 1], [1, Math.PI]] as [number, number][]) expect([...on({ ratio }).values()][0], String(ratio)).toMatchObject({ status: 'unsupported' });
    expect([...on({ ratio: [1, 1], relative: at(O) }).values()][0]).toMatchObject({ status: 'unsupported' });
  });

  it('ratios of decimals become whole numbers', () => {
    expect(wholeRatio(20, 40)).toEqual([1, 2]);
    expect(wholeRatio(12.5, 37.5)).toEqual([1, 3]);
    expect(wholeRatio(0.3, 0.1)).toEqual([3, 1]);
    expect(wholeRatio(1, Math.PI)).toBeNull();
  });
});

describe('rack and pinion (齒條及小齒輪)', () => {
  // the rack runs along x; the pinion turns about z at y = 10 above it
  const P: Vec3 = [0, 10, 0];
  const travel = 2 * Math.PI * 10;
  const rackAt = (angle: number, extra: Partial<MateSpec> = {}, place: Vec3 = P) => {
    const slide = [mate('coincident', ['base', plane(O, [0, 1, 0])], ['rack', plane(O, [0, 1, 0])], { align: 'aligned' }), mate('coincident', ['base', plane(O, Z)], ['rack', plane(O, Z)], { align: 'aligned' })];
    const s = solve([base, body('rack', at([0.5, 0, 0])), turnedTo('pinion', angle, place)], [...slide, mate('rack', ['rack', line(O, [1, 0, 0])], ['pinion', cylinder(O, Z)], { relative: at(place), value: travel, ...extra })]);
    allOk(s);
    expect(s.bodies.get('rack')).toMatchObject({ dof: 0 });
    return s.poses.get('rack')!.position[0];
  };

  it('rolls without sliding: the rack goes r·θ, the way the pinion touches it', () => {
    // turning counter-clockwise, the bottom of a wheel goes +x
    expect(rackAt(0.3)).toBeCloseTo(3, 7);
    expect(rackAt(-0.3)).toBeCloseTo(-3, 7);
    expect(rackAt(0.3, { flip: true })).toBeCloseTo(-3, 7);
    expect(rackAt(0.3, {}, [0, -10, 0])).toBeCloseTo(-3, 7); // below the rack
  });

  it('refuses no travel, a rack along the axis, and elements that are not a line and a round one', () => {
    const why = (spec: MateSpec) => [...solve([base, body('b', at(P))], [spec]).mates.values()][0];
    const good = { relative: at(P), value: travel };
    expect(why(mate('rack', ['base', line(O, [1, 0, 0])], ['b', cylinder(O, Z)], { ...good, value: 0 }))).toMatchObject({ status: 'unsupported' });
    expect(why(mate('rack', ['base', line(O, Z)], ['b', cylinder(O, Z)], good))).toMatchObject({ status: 'unsupported' });
    expect(why(mate('rack', ['base', cylinder(O, [1, 0, 0])], ['b', cylinder(O, Z)], good))).toMatchObject({ status: 'unsupported' });
  });
});

describe('screw (螺釘)', () => {
  const held = (angle: number, z: number, extra: Partial<MateSpec> = {}) => {
    const s = solve([base, body('nut', at([1, 2, z])), turnedTo('screw', angle)], [mate('parallel', ['base', plane(O, [1, 0, 0])], ['nut', plane(O, [1, 0, 0])], { align: 'aligned' }), mate('screw', ['nut', cylinder(O, Z, 5, false)], ['screw', cylinder(O, Z)], { relative: at(O), value: 1.5, ...extra })]);
    allOk(s);
    expect(s.bodies.get('nut')).toMatchObject({ dof: 0 });
    return s.poses.get('nut')!;
  };

  it('right-handed: turned clockwise seen from behind, it goes in; the nut comes up a lead for a turn', () => {
    // a right-handed screw turned by +θ about z advances along +z against its nut, so the nut goes to −z of it
    expect(held(0.5, 0).position[2]).toBeCloseTo((-1.5 * 0.5) / (2 * Math.PI), 8);
    expect(held(0.5, 0, { flip: true }).position[2]).toBeCloseTo((1.5 * 0.5) / (2 * Math.PI), 8);
    expect(held(0.5, 0).position.slice(0, 2).map((v) => Math.abs(v) < 1e-7)).toEqual([true, true]);
  });

  it('whole turns along the thread are all places it can be: the nearest is taken', () => {
    expect(held(0, 4.6).position[2]).toBeCloseTo(4.5, 7);
  });

  it('pulled along, it turns; its place along the axis is its one freedom', () => {
    const spec = [mate('screw', ['base', cylinder(O, Z, 5, false)], ['screw', cylinder(O, Z)], { relative: at(O), value: 1.5 })];
    let pose = at(O);
    let turned = 0;
    for (let k = 1; k <= 30; k++) {
      const s = solve([base, body('screw', pose)], spec, { goal: pull('screw', O, [0, 0, k * 0.1]) });
      allOk(s);
      expect(s.bodies.get('screw')).toMatchObject({ dof: 1 });
      const next = s.poses.get('screw')!;
      turned += wrap(turnZ(next) - turnZ(pose));
      pose = next;
    }
    expect(pose.position[2]).toBeCloseTo(3, 2);
    expect((turned * 1.5) / (2 * Math.PI)).toBeCloseTo(pose.position[2], 5);
  });
});

describe('hinge (鉸鏈)', () => {
  const spec = (extra: Partial<MateSpec> = {}) => ({ ...mate('hinge', ['base', cylinder([10, 0, 0], Z, 5, false)], ['leaf', cylinder(O, Z)]), more: [end('base', plane([0, 0, 3], Z)), end('leaf', plane([0, 0, 1], [0, 0, -1]))], ...extra });

  it('is concentric and coincident in one: only the turn is left', () => {
    const s = solve([base, body('leaf', at([3, 4, 9], axisAngle([0.6, 0.8, 0], 0.3)))], [spec()]);
    allOk(s);
    expect(s.bodies.get('leaf')).toMatchObject({ dof: 1 });
    const o = transformPoint(s.poses.get('leaf')!, O);
    [10, 0, 2].forEach((v, i) => expect(o[i]).toBeCloseTo(v, 7));
  });

  it('refuses a face along the axis, and fewer elements', () => {
    const why = (x: MateSpec) => [...solve([base, body('leaf', at(O))], [x]).mates.values()][0];
    expect(why(spec({ more: [end('base', plane(O, [1, 0, 0])), end('leaf', plane(O, Z))] }))).toMatchObject({ status: 'unsupported' });
    expect(why(spec({ more: [] }))).toMatchObject({ status: 'unsupported' });
  });
});

describe('slot (狹槽)', () => {
  const e1 = cylinder([0, 0, 0], Z, 5, false);
  const e2 = cylinder([40, 0, 0], Z, 5, false);
  const pin = (start: Vec3, extra: Partial<MateSpec> = {}, goal?: Vec3) => {
    const s = solve([base, body('pin', at(start, axisAngle([1, 0, 0], 0.1)))], [{ ...mate('slot', ['base', e1], ['pin', cylinder(O, Z)]), more: [end('base', e2)], ...extra }], goal ? { goal: pull('pin', O, goal) } : {});
    allOk(s);
    return { place: s.poses.get('pin')!.position, dof: s.bodies.get('pin')!.dof };
  };

  it('keeps the pin on the line between the ends and lets it slide, turn and move along itself', () => {
    const { place, dof } = pin([12, 3, 1]);
    expect(place[0]).toBeCloseTo(12, 4);
    expect(place[1]).toBeCloseTo(0, 7);
    expect(dof).toBe(3);
  });

  it('stops it at the ends', () => {
    expect(pin([-9, 2, 0]).place[0]).toBeCloseTo(0, 6);
    expect(pin([70, 2, 0]).place[0]).toBeCloseTo(40, 6);
    let place: Vec3 = [30, 0, 0];
    for (let k = 0; k < 8; k++) place = pin(place, {}, [90, 0, 0]).place;
    expect(place[0]).toBeCloseTo(40, 3);
  });

  it('centered: in the middle', () => {
    const { place, dof } = pin([3, 3, 1], { centered: true });
    expect(place[0]).toBeCloseTo(20, 7);
    expect(dof).toBe(2);
  });

  it('refuses ends on one axis or not parallel', () => {
    for (const e of [cylinder([0, 0, 9], Z), cylinder([40, 0, 0], [1, 0, 0])]) expect([...solve([base, body('pin', at(O))], [{ ...mate('slot', ['base', e1], ['pin', cylinder(O, Z)]), more: [end('base', e)] }]).mates.values()][0]).toMatchObject({ status: 'unsupported' });
  });
});

describe('universal joint (萬向接頭)', () => {
  it('follows tan(out) = tan(in)·cos β, the known law of a Hooke joint', () => {
    const beta = 0.5;
    // the driven shaft's axis leans by β in the xz plane; the driver's pin is then along y when the mate is made
    const lean = axisAngle([0, 1, 0], beta);
    const axis: Vec3 = [Math.sin(beta), 0, Math.cos(beta)];
    const out = at(O, lean);
    for (const input of [-1.2, -0.4, 0.3, 0.9, 1.4]) {
      const s = solve(
        [base, turnedTo('in', input), body('out', out)],
        [mate('concentric', ['base', cylinder(O, axis, 5, false)], ['out', cylinder(O, Z)], { align: 'aligned' }), mate('coincident', ['base', plane(O, axis)], ['out', plane(O, Z)], { align: 'aligned' }), mate('universal', ['in', cylinder(O, Z)], ['out', cylinder(O, Z)], { relative: out })],
      );
      allOk(s);
      const turn = turnZ(relativePose(out, s.poses.get('out')!));
      // measured from where the driver's pin is square to the plane of the shafts
      expect(Math.tan(turn), `in ${input}`).toBeCloseTo(Math.tan(input) * Math.cos(beta), 6);
    }
  });
});

describe('fuzz: gear and screw against their definition', () => {
  it('120 random pairs in any placement keep the relation', () => {
    let seed = 7;
    const rnd = (lo: number, hi: number) => ((seed = (seed * 16807) % 2147483647), lo + ((hi - lo) * seed) / 2147483647);
    for (let k = 0; k < 120; k++) {
      const whole = at([rnd(-90, 90), rnd(-90, 90), rnd(-90, 90)], axisAngle([0.48, 0.6, 0.64], rnd(-3, 3)));
      const place = (p: Pose) => composePose(whole, p);
      const g = (v: MateGeometry): MateGeometry => v;
      const B: Vec3 = [rnd(15, 80), rnd(-40, 40), 0];
      const teeth: [number, number] = [Math.round(rnd(9, 90)), Math.round(rnd(9, 90))];
      const flip = rnd(0, 1) > 0.5;
      const angle = rnd(-1, 1) * Math.min(2.5, (2.5 * teeth[1]) / teeth[0]);
      const rel = relativePose(at(O), at(B));
      const s = solve(
        [{ ...base, pose: whole }, { ...turnedTo('a', 0), pose: place(at(O, axisAngle(Z, angle))) }, body('b', place(at(B, axisAngle(Z, ((flip ? 1 : -1) * angle * teeth[0]) / teeth[1] + rnd(-0.4, 0.4) / teeth[1]))))],
        [...pivoted('base', B, 'b'), { ...mate('gear', ['a', g(cylinder(O, Z))], ['b', cylinder(O, Z)], { relative: rel, ratio: teeth }), ...(flip ? { flip: true } : {}) }],
      );
      expect([...s.mates.values()].every((m) => m.status === 'ok'), `#${k} ${teeth} ${flip}`).toBe(true);
      const tb = turnZ(relativePose(whole, s.poses.get('b')!));
      expect(wrap(tb - ((flip ? 1 : -1) * angle * teeth[0]) / teeth[1]), `#${k} ${teeth}`).toBeCloseTo(0, 6);
    }
  });
});
