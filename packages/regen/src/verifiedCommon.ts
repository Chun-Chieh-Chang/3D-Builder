import { t } from '@3db/i18n';
import { KernelError, rethrowTrap, type Kernel, type MeshData, type ShapeId } from '@3db/kernel';
import { placementRows, type InterferenceComponent, type Vec3 } from '@3db/model';

/**
 * What two solids share, checked against something that is not a boolean (ADR 0333). Where two faces nearly lie on each other (a taper pressed in, a pin
 * with interference) and are off by what a mate leaves over (1e-10 mm) or by a very small tilt, OCCT's common can come back empty, short of a piece, or as
 * the whole of one solid, with no error; cut and fuse are wrong in the same way, so their volumes do not show it, and a fuzzy tolerance does not help.
 *
 * The check: points a little way under the faces of each solid. One that is inside both has to be inside the common, and one inside the common has to be
 * inside both. The common's volume has to be that of its mesh: a common with the right points can have a face with a piece too much or none, and 3.0 mm³
 * for 6.2. An answer that fails is asked again with one solid moved by some 1e-5 mm. When none passes, the one whose volume is nearest its mesh's is
 * taken if its points were right (that the two overlap is sure), else that is said (an error), not "nothing shared".
 */

/** How far under a face the points lie (mm). An overlap thinner than this is not seen by the check: the boolean's answer stands. */
export const CHECK_DEPTH = 0.005;
/** The mesh the points come from is off the face by less than the depth, so that a point under a hollow face is still in the material. */
const CHECK_MESH = { tolerance: 0.8 * CHECK_DEPTH, angular: 0.25 };
/** How far (of the volume) a common's integral may be from its mesh's: right ones were 0.1 % off, wrong ones 1 % to 50 % (ADR 0333). */
const VOLUME_SLACK = 0.005;
/** The most points of one solid asked about for a pair, and of a common. */
const MAX_POINTS = 80;
const MAX_COMMON_POINTS = 40;
/** A common smaller than this is none. The caller's least volume is applied after the check: a small overlap is found and left out, not missed. */
const NOTHING = 1e-9;
const NONE: Common = { volume: 0, center: null, shape: null };
/**
 * Where the second solid is put, in turn (mm). First as it is. Every shift goes some way along each axis: across the axis of a taper only, none of 1e-5 to
 * 1e-3 mm cured it; with a part along it, all did.
 */
export const CHECK_SHIFTS: readonly Vec3[] = [
  [0, 0, 0],
  [-6e-6, 5e-6, 8e-6],
  [6e-6, -1e-5, -8e-6],
  [3e-5, 2e-5, -4e-5],
  [-8e-5, -6e-5, 2e-5],
  [1e-4, 1e-4, -1e-4],
];

type Box = { min: readonly number[]; max: readonly number[] };
type Common = ReturnType<Kernel['common']>;
type PartPlace = InterferenceComponent['parts'][number];

/** A solid in its place, with its box and the points under its faces. */
export interface CheckedSolid {
  shape: ShapeId;
  box: Box;
  points(): readonly Vec3[];
}

/** Points `CHECK_DEPTH` under the faces of a solid, one for each triangle of its mesh. */
function pointsUnder({ positions: p, indices }: MeshData): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]! * 3, indices[i + 1]! * 3, indices[i + 2]! * 3];
    const [ux, uy, uz] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
    const [vx, vy, vz] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (!(l > 1e-9)) continue; // no direction to go in
    out.push([0, 1, 2].map((k) => (p[a + k]! + p[b + k]! + p[c + k]!) / 3 - (CHECK_DEPTH * n[k]!) / l) as unknown as Vec3);
  }
  return out;
}

/** The volume a closed mesh holds, reckoned from its first point (so that far from the origin no digits are lost), and its area. */
function measure({ positions: p, indices }: MeshData): { volume: number; area: number } {
  if (indices.length === 0) return { volume: 0, area: 0 };
  const o = indices[0]! * 3;
  const at = (i: number) => [0, 1, 2].map((k) => p[indices[i]! * 3 + k]! - p[o + k]!) as [number, number, number];
  let six = 0;
  let two = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
    six += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    const [u, v] = [b.map((x, k) => x - a[k]!), c.map((x, k) => x - a[k]!)];
    two += Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!);
  }
  return { volume: six / 6, area: two / 2 };
}

/** The points of each part, worked out once in the part's own frame however many times it is placed. */
export function partPoints(kernel: Kernel, shapeOf: (part: string) => ShapeId | null): (p: PartPlace) => readonly Vec3[] {
  const own = new Map<string, Vec3[]>();
  return (p) => {
    let local = own.get(p.part);
    if (!local) {
      // a copy: meshing the part itself would leave this finer mesh in what the viewer shows
      const copy = kernel.transformed(shapeOf(p.part)!, moveBy([0, 0, 0]));
      try {
        own.set(p.part, (local = pointsUnder(kernel.mesh(copy, CHECK_MESH))));
      } finally {
        kernel.release(copy);
      }
    }
    const m = placementRows(p.pose, p.mirrored);
    return local.map((q) => [0, 4, 8].map((r) => m[r]! * q[0] + m[r + 1]! * q[1] + m[r + 2]! * q[2] + m[r + 3]!) as unknown as Vec3);
  };
}

const moveBy = (d: Vec3) => [1, 0, 0, d[0], 0, 1, 0, d[1], 0, 0, 1, d[2]];
const within = (p: readonly number[], b: Box) => [0, 1, 2].every((k) => p[k]! > b.min[k]! && p[k]! < b.max[k]!);
const spread = <T>(all: readonly T[], most: number): T[] => {
  const step = Math.max(1, Math.ceil(all.length / most));
  return all.filter((_, i) => i % step === 0);
};

/** The points of the two solids that are inside both. */
function inBoth(kernel: Kernel, a: CheckedSolid, b: CheckedSolid): Vec3[] {
  const shared: Vec3[] = [];
  for (const [from, other] of [[a, b], [b, a]] as const) {
    const some = spread(from.points().filter((p) => within(p, other.box)), MAX_POINTS);
    if (some.length === 0) continue;
    const there = kernel.classify(other.shape, some);
    const inOther = some.filter((_, i) => there[i] === 'in');
    if (inOther.length === 0) continue;
    // a point under a sharp corner or a thin wall can be outside its own solid
    const here = kernel.classify(from.shape, inOther);
    shared.push(...inOther.filter((_, i) => here[i] === 'in'));
  }
  return shared;
}

/** How far an answer's volume is from its mesh's, as a part of the volume (Infinity when its points are wrong), and its area. */
function misfit(kernel: Kernel, a: ShapeId, b: ShapeId, common: Common, shared: readonly Vec3[]): { off: number; area: number } {
  const wrong = { off: Infinity, area: 0 };
  if (common.shape === null) return shared.length === 0 ? { off: 0, area: 0 } : wrong;
  if (shared.length > 0 && kernel.classify(common.shape, shared).includes('out')) return wrong;
  const mesh = kernel.mesh(common.shape, CHECK_MESH);
  const own = spread(pointsUnder(mesh), MAX_COMMON_POINTS);
  const inside = own.length === 0 ? [] : kernel.classify(common.shape, own);
  const sure = own.filter((_, i) => inside[i] === 'in');
  if (sure.length > 0 && (kernel.classify(a, sure).includes('out') || kernel.classify(b, sure).includes('out'))) return wrong;
  const { volume, area } = measure(mesh);
  return { off: Math.abs(volume - common.volume) / common.volume, area };
}

/** `Kernel.common`, checked. A KernelError when no answer passes. The caller releases the shape. */
export function verifiedCommon(kernel: Kernel, a: CheckedSolid, b: CheckedSolid, minVolume: number): Common {
  const shared = inBoth(kernel, a, b);
  let best = null as { common: Common; off: number } | null;
  let near = false;
  let why: unknown = null;
  try {
    for (const shift of CHECK_SHIFTS) {
      // copies each time: the boolean raises the tolerances of what it is given, and the next answer (this pair's or another's) would depend on it
      const copies: ShapeId[] = [];
      let common: Common | null = null;
      try {
        copies.push(kernel.transformed(a.shape, moveBy([0, 0, 0])));
        copies.push(kernel.transformed(b.shape, moveBy(shift)));
        common = kernel.common(copies[0]!, copies[1]!, NOTHING);
        const { off, area } = misfit(kernel, copies[0]!, copies[1]!, common, shared); // against the solids as they were asked about, the shift with them
        // solids that only touch, one moved into the other by the shift: a sheet no thicker than the shift, with half its area on each side
        if (off < Infinity && shared.length === 0 && common.volume <= 0.55 * area * Math.hypot(...shift)) return NONE;
        // the classifier is wrong now and then too (a cord that bends back: "inside" 4.6 mm away from it). Solids with room between them share nothing (one
        // inside the other is at no distance). Asked only when an answer was refused: it can take seconds
        if (off === Infinity && !near) {
          if (kernel.distance(a.shape, b.shape).distance > 1e-6) return NONE;
          near = true;
        }
        if (off < (best?.off ?? Infinity)) [best, common] = [{ common, off }, best?.common ?? null];
        if (best && best.off <= VOLUME_SLACK) break;
      } catch (e) {
        rethrowTrap(e);
        why = e;
      } finally {
        if (common?.shape != null) kernel.release(common.shape);
        for (const id of copies) kernel.release(id);
      }
    }
    if (!best) throw new KernelError(t('interference.unsure', { why: why instanceof Error ? `: ${why.message}` : '' }));
    const { common } = best;
    if (common.shape !== null && !(common.volume > minVolume)) return { volume: common.volume, center: null, shape: null };
    best = null; // the caller's now
    return common;
  } finally {
    if (best?.common.shape != null) kernel.release(best.common.shape);
  }
}
