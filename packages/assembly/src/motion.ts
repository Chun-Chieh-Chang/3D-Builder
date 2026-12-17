import { t } from '@3db/i18n';
import { motionRangeProblem, type Pose, type Vec3 } from '@3db/model';
import { measureMate, type MateSpec } from './equations';
import { placed } from './geometry';
import { add, rotate, sub } from './math';
import { solve, type MateResult, type SolverBody } from './solver';

/**
 * Motion studies (ADR 0301 §3.4): the assembly driven frame by frame by one distance or angle mate, each frame solved from the one before.
 * Pure: no geometry kernel. Collisions (ADR 0301 §3.5) are not here; they come with the worker's sweep (S3).
 */

/** A study's driver as the solver sees it: the mate, and where its value goes from and to (mm, or radians). */
export interface MotionDrive {
  mate: string;
  from: number;
  to: number;
}

/** One frame: the driver's value, and where every component is. */
export interface MotionFrame {
  value: number;
  poses: Map<string, Pose>;
}

/** Why a sweep ended (ADR 0301 §3.4): it got to the end, or it stopped after the last frame it could solve, and why. */
export type MotionStop =
  | { reason: 'done' }
  /** The mates that held at the start do not all hold past `value`, even in the smallest step (e.g. past a dead point). */
  | { reason: 'unsolvable'; value: number; message: string }
  /** Past `value` a component jumps further than the steps before it lead to expect, even in the smallest step: the mechanism went over to another solution. */
  | { reason: 'branch'; value: number; message: string };

export interface MotionSweep {
  /** From the start value on, in order; the last is where it stopped. */
  frames: MotionFrame[];
  stop: MotionStop;
  /** How many times the mates were solved (frames, and steps tried and halved). */
  solves: number;
  ms: number;
}

export interface MotionSweepOptions {
  /** A mate's name as the user knows it, for messages (default: its id). */
  nameOf?: (mateId: string) => string;
  /** The nominal number of steps from start to end. Default 200. */
  steps?: number;
  /** The smallest step, as a fraction of the nominal one: 1/`refine`. Default 64. */
  refine?: number;
  /** A step jumps when a component moves more than `jump` times what the step before it leads to expect. Default 4. */
  jump?: number;
  /** ... and more than this (mm): small movements are never jumps. Default 0.01. */
  floor?: number;
}

/** A study that cannot be swept, and why (said in the user's language). */
export class MotionError extends Error {
  override name = 'MotionError';
}

const AXES: Vec3[] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** Points that move as each component does: its pivot and a size away from it along its three axes (in its part's coordinates). */
function markersOf(b: SolverBody): Vec3[] {
  const p = b.pivot ?? [0, 0, 0];
  const s = b.size && b.size > 0 ? b.size : 50;
  return AXES.map((e) => add(p, [e[0] * s, e[1] * s, e[2] * s]));
}

const at = (pose: Pose, v: Vec3): Vec3 => add(rotate(pose.rotation, v), pose.position);

/** How far the farthest marker of any component moved between two frames (mm). */
function displacement(markers: Map<string, Vec3[]>, a: ReadonlyMap<string, Pose>, b: ReadonlyMap<string, Pose>): number {
  let most = 0;
  for (const [id, points] of markers) {
    const pa = a.get(id);
    const pb = b.get(id);
    if (!pa || !pb) continue;
    for (const v of points) {
      const d = sub(at(pb, v), at(pa, v));
      most = Math.max(most, Math.hypot(d[0], d[1], d[2]));
    }
  }
  return most;
}

const why = (r: MateResult | undefined): string => (!r ? '' : r.status === 'unsupported' ? r.message : r.status === 'conflict' ? t('motion.mateConflict', { residual: r.residual.toExponential(2) }) : '');

/** The driver's value as the user reads it: mm, or degrees. */
export function motionValueText(spec: Pick<MateSpec, 'type'>, value: number): string {
  return spec.type === 'angle' ? `${+((value * 180) / Math.PI).toFixed(4)}°` : `${+value.toFixed(4)} mm`;
}

/**
 * The value a study's driving mate has where the components are (ADR 0301 §3.2: a start or end taken from where the user dragged them), or
 * null when the mate is not a distance or angle mate, or its elements' components have no pose.
 */
export function driverValue(spec: MateSpec, poses: ReadonlyMap<string, Pose>): number | null {
  const identity: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
  const pose = (body: string | null) => (body === null ? identity : poses.get(body));
  const pa = pose(spec.a.body);
  const pb = pose(spec.b.body);
  if (!pa || !pb) return null;
  return measureMate(spec, placed(spec.a.geom, pa), placed(spec.b.geom, pb));
}

/**
 * Sweeps a study (ADR 0301 §3.4). Frame 0 is solved from the components' placements with the driver at `from`; every later frame from the frame
 * before, so the motion stays on one solution. The driver's limits are lifted while it is driven: its value is what the study sets.
 *
 * The mates that hold in the assembly as it is (its own driver value) must all hold at the start and in every frame; a start where one does not is
 * refused, naming it. A mate that does not hold in the assembly itself (a conflict already there) is not the motion's doing and is not asked.
 *
 * Steps: the first is the smallest (nothing yet says how fast things move, so the first step is the one least able to jump unseen); after a step
 * that holds and does not jump, the next may be twice as large, up to the nominal. A step whose mates do not all hold, or that jumps, is halved; below the smallest step the sweep stops
 * and says why. The values are refused before anything is solved when the study could not run (the same rule as the command layer).
 */
export function sweepMotion(bodies: SolverBody[], specs: MateSpec[], drive: MotionDrive, options: MotionSweepOptions = {}): MotionSweep {
  const t0 = performance.now();
  const spec = specs.find((s) => s.id === drive.mate);
  if (!spec) throw new MotionError(t('motion.mateNotFound', { id: drive.mate }));
  const problem = motionRangeProblem(spec.type, drive.from, drive.to, spec.min, spec.max);
  if (problem) throw new MotionError(problem);
  const steps = options.steps ?? 200;
  const refine = options.refine ?? 64;
  const jump = options.jump ?? 4;
  const floor = options.floor ?? 0.01;
  if (!(Number.isInteger(steps) && steps >= 1) || !(refine >= 1) || !(jump > 1) || !(floor >= 0)) throw new RangeError('sweepMotion: bad options');

  const { min: _min, max: _max, ...unlimited } = spec;
  const driven = (value: number): MateSpec[] => specs.map((s) => (s === spec ? { ...unlimited, value } : s));
  const markers = new Map(bodies.map((b) => [b.id, markersOf(b)]));
  let solves = 0;
  const solveAt = (value: number, from: ReadonlyMap<string, Pose> | null) => {
    solves++;
    return solve(
      from ? bodies.map((b) => ({ ...b, pose: from.get(b.id) ?? b.pose })) : bodies,
      driven(value),
    );
  };

  // the mates that hold in the assembly as it is must go on holding
  solves++;
  const asIs = solve(bodies, specs);
  const holding = [...asIs.mates].filter(([, r]) => r.status === 'ok').map(([id]) => id);
  const broken = (m: Map<string, MateResult>) => holding.find((id) => m.get(id)?.status !== 'ok');
  const holds = (m: Map<string, MateResult>) => broken(m) === undefined;
  const first = solveAt(drive.from, null);
  const gone = broken(first.mates) ?? (first.mates.get(spec.id)?.status === 'ok' ? undefined : spec.id);
  if (gone !== undefined) {
    const name = options.nameOf?.(gone) ?? gone;
    throw new MotionError(t('motion.startUnsolvable', { message: `${name}: ${why(first.mates.get(gone))}` }));
  }

  const frames: MotionFrame[] = [{ value: drive.from, poses: first.poses }];
  const nominal = (drive.to - drive.from) / steps;
  const smallest = Math.abs(nominal) / refine;
  let step = Math.sign(nominal) * smallest;
  /** mm a marker moved per unit of the driver in the last step that was taken; unknown before the first */
  let rate: number | null = null;
  let value = drive.from;
  let poses = first.poses;
  const ahead = (v: number) => (drive.to > drive.from ? v < drive.to : v > drive.to);
  const stop = (reason: 'unsolvable' | 'branch'): MotionSweep => ({
    frames,
    stop: { reason, value, message: t(reason === 'branch' ? 'motion.stopBranch' : 'motion.stopUnsolvable', { value: motionValueText(spec, value) }) },
    solves,
    ms: performance.now() - t0,
  });

  while (ahead(value)) {
    const next = ahead(value + step) ? value + step : drive.to; // the last step ends on the end value
    const taken = next - value;
    const s = solveAt(next, poses);
    let failed: 'unsolvable' | 'branch' | null = null;
    let moved = 0;
    if (!holds(s.mates)) failed = 'unsolvable';
    else {
      moved = displacement(markers, poses, s.poses);
      if (rate !== null && moved > floor && moved > jump * rate * Math.abs(taken)) failed = 'branch';
    }
    if (failed) {
      if (Math.abs(taken) / 2 < smallest) return stop(failed);
      step = taken / 2;
      continue;
    }
    rate = moved / Math.abs(taken);
    value = next;
    poses = s.poses;
    frames.push({ value, poses });
    step = Math.sign(nominal) * Math.min(Math.abs(nominal), Math.abs(taken) * 2);
  }
  return { frames, stop: { reason: 'done' }, solves, ms: performance.now() - t0 };
}
