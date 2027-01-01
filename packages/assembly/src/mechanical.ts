import { t } from '@3db/i18n';
import type { MateType, Pose, Vec3 } from '@3db/model';
import type { Compiled, MateSpec, ResidualN } from './equations';
import { axisOf, placed, type MateGeometry } from './geometry';
import { across, cross, dot, norm, rotate, scale, sub, unit } from './math';

/**
 * The mechanical mates (C15.10, ADR 0341): gear, rack and pinion, screw, hinge, slot, universal joint.
 *
 * A gear, a rack or a screw couples how far things have turned. A pose does not say how many turns it has behind it, so the relation is kept to whole periods: one
 * tooth of a gear pair, one turn of a screw or a pinion. Every such position is one the mechanism can be in. What it is measured from is the relative pose of the two
 * components when the mate was made (`relative`), so the relation belongs to the pair and not to the assembly's axes: a planet gear on a moving arm obeys it too.
 */

/** An angle brought within half a turn of zero. */
const halfTurn = (x: number) => x - 2 * Math.PI * Math.round(x / (2 * Math.PI));
/** A fixed direction across `d`. */
const beside = (d: Vec3): Vec3 => unit(cross(d, Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]));
/** The angle about the unit `d` from `u` to `v`, both seen along it. */
const angleAbout = (d: Vec3, u: Vec3, v: Vec3): number => Math.atan2(dot(cross(u, v), d), dot(across(u, d), across(v, d)));

/** What a coupling measures: lengths and angles added up with these weights give a sum that stays the same, up to whole periods. */
interface Coupling {
  angles: (g: readonly MateGeometry[], p: readonly Pose[]) => number[];
  weights: number[];
  length?: (g: readonly MateGeometry[]) => number;
  period: number;
  /** What the sum counts for in the equation: mm for one unit of it, for directions weighed by `L`. */
  scale: (L: number) => number;
}

/** A coupling measured against the relative pose the mate was made at. */
function coupled(m: MateSpec, c: Coupling): { residual: ResidualN; follow: NonNullable<Exclude<Compiled, { unsupported: string }>['follow']> } {
  const sum = (angles: readonly number[], g: readonly MateGeometry[]) => angles.reduce((s, a, i) => s + a * c.weights[i]!, c.length?.(g) ?? 0);
  const made: Pose[] = [{ position: [0, 0, 0], rotation: [0, 0, 0, 1] }, m.relative!];
  const g0 = [placed(m.a.geom, made[0]!), placed(m.b.geom, made[1]!)];
  const wanted = sum(c.angles(g0, made), g0);
  const nearest = (v: number) => wanted + c.period * Math.round((v - wanted) / c.period);
  return {
    residual: (g, p, L) => {
      const v = sum(c.angles(g, p), g);
      return [c.scale(L) * (v - nearest(v))];
    },
    // While a solve goes on the angles are followed through whole turns from where they were, so that a fast gear does not slip a tooth on the way.
    follow: (g, p) => {
      let last = c.angles(g, p);
      const target = nearest(sum(last, g));
      const now = (g: readonly MateGeometry[], p: readonly Pose[]) => c.angles(g, p).map((a, i) => last[i]! + halfTurn(a - last[i]!));
      return {
        residual: (g, p, L) => [c.scale(L) * (sum(now(g, p), g) - target)],
        accept: (g, p) => {
          last = now(g, p);
        },
      };
    },
  };
}

const greatest = (a: number, b: number): number => (b === 0 ? a : greatest(b, a % b));

/** Two numbers of teeth (or diameters) as the smallest whole numbers in the same ratio; null when they are not positive, or have no such within a billion. */
export function wholeRatio(a: number, b: number): [number, number] | null {
  if (!(a > 0 && b > 0) || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  for (let k = 1; k <= 1e6; k *= 10) {
    const [x, y] = [Math.round(a * k), Math.round(b * k)];
    if (Math.abs(x - a * k) > 1e-9 * a * k || Math.abs(y - b * k) > 1e-9 * b * k) continue;
    const g = greatest(x, y);
    return x / g <= 1e6 && y / g <= 1e6 ? [x / g, y / g] : null;
  }
  return null;
}

const axes = (g: readonly MateGeometry[]) => [axisOf(g[0]!)!, axisOf(g[1]!)!] as const;
const madeAt = (m: MateSpec): readonly [MateGeometry, MateGeometry] => [m.a.geom, placed(m.b.geom, m.relative!)];

/** Gear: both turn in a fixed ratio, each angle seen from the line between the axes (or, for bevel gears, from the other axis). */
function gear(m: MateSpec): Compiled {
  const teeth = m.ratio && wholeRatio(m.ratio[0], m.ratio[1]);
  if (!teeth) return { unsupported: t('mate.gearRatio') };
  const [a0, b0] = axes(madeAt(m));
  const bevel = norm(cross(a0.d, b0.d)) > 0.02;
  if (!bevel && norm(across(sub(b0.p, a0.p), a0.d)) < 1e-6) return { unsupported: t('mate.gearCoaxial') };
  const sense = (dot(a0.d, b0.d) < -1e-6 ? -1 : 1) * (m.flip ? -1 : 1);
  const [ra, rb] = [beside(axisOf(m.a.geom)!.d), beside(axisOf(m.b.geom)!.d)];
  const c = coupled(m, {
    angles: (g, p) => {
      const [a, b] = axes(g);
      const line = sub(b.p, a.p);
      return [angleAbout(a.d, bevel ? b.d : line, rotate(p[0]!.rotation, ra)), angleAbout(b.d, bevel ? a.d : line, rotate(p[1]!.rotation, rb))];
    },
    weights: [teeth[0], sense * teeth[1]],
    period: 2 * Math.PI,
    scale: (L) => L / Math.max(...teeth),
  });
  return c;
}

/** Rack and pinion: the pinion's axis goes `value` along the rack for each turn of the pinion. */
function rack(m: MateSpec): Compiled {
  const travel = m.value ?? 0;
  if (!(travel > 0)) return { unsupported: t('mate.travelPositive') };
  const [a0, b0] = axes(madeAt(m));
  const normal = cross(b0.d, a0.d);
  if (norm(normal) < 0.5) return { unsupported: t('mate.rackAcross') };
  // rolling: which way it goes depends on the side of the rack the pinion is on
  const above = dot(sub(b0.p, a0.p), normal) < 0 ? -1 : 1;
  const sense = above * (m.flip ? -1 : 1);
  const rb = beside(axisOf(m.b.geom)!.d);
  return coupled(m, {
    // about the pinion's axis, from the direction square to the rack; d × n is along −rack for n = d × rack
    angles: (g, p) => {
      const [a, b] = axes(g);
      return [angleAbout(b.d, cross(b.d, a.d), rotate(p[1]!.rotation, rb))];
    },
    weights: [(sense * travel) / (2 * Math.PI)],
    length: (g) => {
      const [a, b] = axes(g);
      return dot(sub(b.p, a.p), a.d);
    },
    period: travel,
    scale: () => 1,
  });
}

/** Screw: on one axis, and `value` along it for each turn; right-handed unless flipped. */
function screw(m: MateSpec): Compiled {
  const lead = m.value ?? 0;
  if (!(lead > 0)) return { unsupported: t('mate.travelPositive') };
  const [a0, b0] = axes(madeAt(m));
  const way = m.align ? (m.align === 'aligned' ? 1 : -1) : dot(a0.d, b0.d) < 0 ? -1 : 1;
  const [ra, rb] = [beside(axisOf(m.a.geom)!.d), beside(axisOf(m.b.geom)!.d)];
  const c = coupled(m, {
    angles: (g, p) => [angleAbout(axisOf(g[0]!)!.d, rotate(p[0]!.rotation, ra), rotate(p[1]!.rotation, rb))],
    weights: [((m.flip ? 1 : -1) * lead) / (2 * Math.PI)],
    length: (g) => {
      const [a, b] = axes(g);
      return dot(sub(b.p, a.p), a.d);
    },
    period: lead,
    scale: () => 1,
  });
  const onAxis = (g: readonly MateGeometry[], L: number): number[] => {
    const [a, b] = axes(g);
    return [...across(sub(b.p, a.p), a.d), ...scale(sub(a.d, scale(b.d, way)), L)];
  };
  const withAxis = (r: ResidualN): ResidualN => (g, p, L) => [...onAxis(g, L), ...r(g, p, L)];
  return {
    facing: true,
    residual: withAxis(c.residual),
    follow: (g, p) => {
      const f = c.follow(g, p);
      return { residual: withAxis(f.residual), accept: f.accept };
    },
  };
}

/** Universal joint: each shaft's fork holds a pin of the cross, and the pins stay square. Where the shafts are is for other mates. */
function universal(m: MateSpec): Compiled {
  const [a0, b0] = axes(madeAt(m));
  if (Math.abs(dot(a0.d, b0.d)) < 0.02) return { unsupported: t('mate.universalSquare') };
  const both = cross(a0.d, b0.d);
  const pinA = norm(both) > 1e-6 ? unit(both) : beside(a0.d);
  const pinB = unit(cross(b0.d, pinA));
  const inB = rotate([-m.relative!.rotation[0], -m.relative!.rotation[1], -m.relative!.rotation[2], m.relative!.rotation[3]], pinB);
  return { residual: (_g, p, L) => [L * dot(rotate(p[0]!.rotation, pinA), rotate(p[1]!.rotation, inB))] };
}

/** Hinge: two round elements on one axis, and two faces in one plane. Ends in the order a (axis), b (axis), a's face, b's face. */
function hinge(m: MateSpec, starts: readonly MateGeometry[]): Compiled {
  if (starts.length !== 4 || starts[2]!.kind !== 'plane' || starts[3]!.kind !== 'plane' || !axisOf(starts[0]!) || !axisOf(starts[1]!)) return { unsupported: t('mate.hingeElements') };
  const [a0, b0] = axes(starts);
  const planes = starts as [MateGeometry, MateGeometry, Plane, Plane];
  const way = m.align ? (m.align === 'aligned' ? 1 : -1) : dot(a0.d, b0.d) < 0 ? -1 : 1;
  // the faces must be square to the axes, or the two halves could not both hold as it turns
  for (const [axis, plane] of [[a0, planes[2]], [b0, planes[3]]] as const) if (Math.abs(dot(axis.d, plane.normal)) < 1 - 1e-6) return { unsupported: t('mate.hingeSquare') };
  return {
    facing: true,
    residual: (g, _p, L) => {
      const [a, b] = axes(g);
      const [pa, pb] = [g[2] as Plane, g[3] as Plane];
      return [...across(sub(b.p, a.p), a.d), dot(pa.normal, sub(pb.origin, pa.origin)), ...scale(sub(a.d, scale(b.d, way)), L)];
    },
  };
}
type Plane = Extract<MateGeometry, { kind: 'plane' }>;

/** Slot: a round element in a straight slot, given by the round ends of the slot: on the line between their axes, anywhere between them or in the middle. Ends in the order a (one end), b (what slides), the other end. */
function slot(m: MateSpec, starts: readonly MateGeometry[]): Compiled {
  if (starts.length !== 3 || starts.some((g) => g.kind === 'line' || !axisOf(g))) return { unsupported: t('mate.slotElements') };
  const [e1, , e2] = starts.map((g) => axisOf(g)!) as [Axis, Axis, Axis];
  if (norm(cross(e1.d, e2.d)) > 1e-6 || norm(across(sub(e2.p, e1.p), e1.d)) < 1e-6) return { unsupported: t('mate.slotEnds') };
  return {
    residual: (g, _p, L) => {
      const [one, pin, two] = g.map((x) => axisOf(x)!) as [Axis, Axis, Axis];
      const along = across(sub(two.p, one.p), one.d);
      const length = norm(along);
      const u = scale(along, 1 / length);
      const from = across(sub(pin.p, one.p), one.d);
      const s = dot(from, u);
      return [dot(from, cross(one.d, u)), m.centered ? s - length / 2 : s - Math.min(Math.max(s, 0), length), ...scale(cross(one.d, pin.d), L)];
    },
  };
}
type Axis = { p: Vec3; d: Vec3 };

export const MECHANICAL_MATES: readonly MateType[] = ['gear', 'rack', 'screw', 'hinge', 'slot', 'universal'];

/** The mates that are measured from how the two components stood when the mate was made. */
export const fromRelative = (type: MateType): boolean => type === 'lock' || type === 'gear' || type === 'rack' || type === 'screw' || type === 'universal';

/** The equations of a mechanical mate; null for any other. */
export function compileMechanical(m: MateSpec, starts: readonly MateGeometry[]): Compiled | null {
  if (m.type === 'hinge') return hinge(m, starts);
  if (m.type === 'slot') return slot(m, starts);
  if (!MECHANICAL_MATES.includes(m.type)) return null;
  const [a, b] = [starts[0]!, starts[1]!];
  if (!axisOf(a) || !axisOf(b)) return { unsupported: t('mate.needsAxes') };
  if (m.type === 'rack' && (a.kind !== 'line' || b.kind === 'line')) return { unsupported: t('mate.rackElements') };
  if (!m.relative) return { unsupported: t('mate.noRelative') };
  return m.type === 'gear' ? gear(m) : m.type === 'rack' ? rack(m) : m.type === 'screw' ? screw(m) : universal(m);
}
