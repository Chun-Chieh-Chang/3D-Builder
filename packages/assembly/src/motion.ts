import { t } from '@3db/i18n';
import { ANGLE_DRIVER_MARGIN, motionRangeProblem, type Pose, type Vec3 } from '@3db/model';
import { measureMate, measureTurn, turnHolds, turnProblem, turnResidual, type MateSpec, type TurnSpec } from './equations';
import { placed, type MateGeometry } from './geometry';
import { add, rotate, sub } from './math';
import { solve, type ExtraEquation, type MateResult, type SolverBody } from './solver';

/**
 * Motion studies (ADR 0301 §3.4): the assembly driven frame by frame by one distance or angle mate, each frame solved from the one before.
 * Pure: no geometry kernel. Collisions (ADR 0301 §3.5) are not here; they come with the worker's sweep (S3).
 */

/**
 * A study's driver as the solver sees it, and where its value goes from and to: a mate (mm, or radians), or a turn about an axis (ADR 0301 §3.3;
 * radians, any number of turns).
 */
export type MotionDrive = { mate: string; from: number; to: number } | { turn: TurnSpec; from: number; to: number };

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
  /** A turn's nominal step is at most this (radians), however many turns it makes. Default 5°. */
  turnStep?: number;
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
export function motionValueText(spec: { type: MateSpec['type'] | 'turn' }, value: number): string {
  return spec.type === 'angle' || spec.type === 'turn' ? `${+((value * 180) / Math.PI).toFixed(4)}°` : `${+value.toFixed(4)} mm`;
}

const IDENTITY: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };

/** An element placed where its component is (null: the assembly itself, which never moves); null when its component has no pose. */
function placedEnd(end: { body: string | null; geom: MateGeometry }, poses: ReadonlyMap<string, Pose>): MateGeometry | null {
  const pose = end.body === null ? IDENTITY : poses.get(end.body);
  return pose ? placed(end.geom, pose) : null;
}

/**
 * The value a study's driving mate has where the components are (ADR 0301 §3.2: a start or end taken from where the user dragged them), or
 * null when the mate is not a distance or angle mate, or its elements' components have no pose.
 */
export function driverValue(spec: MateSpec, poses: ReadonlyMap<string, Pose>): number | null {
  const a = placedEnd(spec.a, poses);
  const b = placedEnd(spec.b, poses);
  return a && b ? measureMate(spec, a, b) : null;
}

/**
 * A turn's angle where the components are (radians, in (−π, π]; ADR 0301 §3.2, §3.3), or null where it is not defined or a component has no
 * pose. A study's turn values may go round many times; this is the angle the components show.
 */
export function turnValue(turn: TurnSpec, poses: ReadonlyMap<string, Pose>): number | null {
  const axis = placedEnd(turn.axis, poses);
  const a = placedEnd(turn.a, poses);
  const b = placedEnd(turn.b, poses);
  return axis && a && b ? measureTurn(axis, a, b) : null;
}

/** x brought into (−π, π]. */
const wrap = (x: number) => x - 2 * Math.PI * Math.ceil((x - Math.PI) / (2 * Math.PI));

/**
 * Sweeps a study (ADR 0301 §3.4). Frame 0 is where the driver is at `from`; every later frame is solved from the frame before, so the motion stays
 * on one solution. A mate that drives has its limits lifted: its value is what the study sets.
 *
 * Frame 0 of a mate is solved from the components' placements. Frame 0 of a turn is reached from the assembly as it is, by turning from the angle
 * it has there to the start (the nearer way round, at most half a turn), without keeping the frames on the way: a turn's equation also holds half
 * a turn from its target, and a solve that starts far from the target may end there (ADR 0301 §3.3).
 *
 * The mates that hold in the assembly as it is (its own driver value) must all hold at the start and in every frame, and so must the driver; a
 * start where one does not is refused, naming it. A mate that does not hold in the assembly itself (a conflict already there) is not the motion's
 * doing and is not asked. A turn must also be at its target and not half a turn from it (cos(θ − θ*) > 0).
 *
 * Steps: the first is the smallest (nothing yet says how fast things move, so the first step is the one least able to jump unseen); after a step
 * that holds and does not jump, the next may be twice as large, up to the nominal (for a turn, at most `turnStep`). A step whose mates do not all
 * hold, or that jumps, is halved; below the smallest step the sweep stops and says why. The values are refused before anything is solved when the
 * study could not run (the same rule as the command layer).
 */
export function sweepMotion(bodies: SolverBody[], specs: MateSpec[], drive: MotionDrive, options: MotionSweepOptions = {}): MotionSweep {
  const t0 = performance.now();
  const turn = 'turn' in drive ? drive.turn : null;
  const spec = 'mate' in drive ? specs.find((s) => s.id === drive.mate) : undefined;
  if ('mate' in drive && !spec) throw new MotionError(t('motion.mateNotFound', { id: drive.mate }));
  const type = spec ? spec.type : 'turn';
  const problem = motionRangeProblem(type, drive.from, drive.to, spec?.min, spec?.max);
  if (problem) throw new MotionError(problem);
  const steps = options.steps ?? 200;
  const refine = options.refine ?? 64;
  const jump = options.jump ?? 4;
  const floor = options.floor ?? 0.01;
  const turnStep = options.turnStep ?? (5 * Math.PI) / 180;
  if (!(Number.isInteger(steps) && steps >= 1) || !(refine >= 1) || !(jump > 1) || !(floor >= 0) || !(turnStep > 0 && turnStep <= Math.PI)) throw new RangeError('sweepMotion: bad options');
  if (turn) {
    const ids = new Set(bodies.map((b) => b.id));
    for (const e of [turn.axis, turn.a, turn.b]) if (e.body !== null && !ids.has(e.body)) throw new MotionError(t('motion.turnComponentNotFound', { id: e.body }));
    if (turn.axis.body !== turn.a.body) throw new MotionError(t('motion.turnAxisSide'));
    if (turn.b.body === turn.a.body) throw new MotionError(t('motion.turnSameSide'));
  }
  // the turn's equation goes to the solver under an id no mate has
  let turnId = 'motion:turn';
  while (specs.some((s) => s.id === turnId)) turnId += "'";
  const driverId = spec ? spec.id : turnId;
  const nameOf = (id: string) => (id === turnId && turn ? t('motion.turnName') : (options.nameOf?.(id) ?? id));
  const show = (value: number) => motionValueText({ type }, value);

  const unlimited = spec ? (({ min: _min, max: _max, ...rest }) => rest)(spec) : null;
  const solveAt = (value: number, from: ReadonlyMap<string, Pose> | null) => {
    solves++;
    const start = from ? bodies.map((b) => ({ ...b, pose: from.get(b.id) ?? b.pose })) : bodies;
    if (!turn) return solve(start, specs.map((s) => (s === spec ? { ...unlimited!, value } : s)));
    const extra: ExtraEquation = { id: turnId, ends: [turn.axis, turn.b, turn.a], residual: turnResidual(value) };
    return solve(start, specs, { extra: [extra] });
  };
  const markers = new Map(bodies.map((b) => [b.id, markersOf(b)]));
  let solves = 0;

  // the mates that hold in the assembly as it is must go on holding, and so must the driver
  solves++;
  const asIs = solve(bodies, specs);
  const holding = [...asIs.mates].filter(([, r]) => r.status === 'ok').map(([id]) => id);
  if (!holding.includes(driverId)) holding.push(driverId);
  /** The first of the mates (and the driver) that does not hold in a solve at `value`; a turn half a turn from its target is the driver's. */
  const broken = (m: Map<string, MateResult>, poses: ReadonlyMap<string, Pose>, value: number): string | undefined => {
    const gone = holding.find((id) => m.get(id)?.status !== 'ok');
    if (gone !== undefined || !turn) return gone;
    const theta = turnValue(turn, poses);
    return theta !== null && turnHolds(theta, value) ? undefined : turnId;
  };
  const refuseStart = (id: string, r: MateResult | undefined): never => {
    throw new MotionError(t('motion.startUnsolvable', { message: `${nameOf(id)}: ${why(r)}` }));
  };

  /**
   * Drives the value from `from` to `to`, starting from `poses` (where the driver is at `from`), each step from the one before. Hands each frame
   * to `keep`; returns where it got to, and why it stopped there if that is not `to`.
   */
  const march = (from: number, to: number, poses: ReadonlyMap<string, Pose>, keep: (frame: MotionFrame) => void) => {
    let nominal = (to - from) / steps;
    if (turn && Math.abs(nominal) > turnStep) nominal = Math.sign(nominal) * turnStep;
    const smallest = Math.abs(nominal) / refine;
    let step = Math.sign(nominal) * smallest;
    /** mm a marker moved per unit of the driver in the last step that was taken; unknown before the first */
    let rate: number | null = null;
    let value = from;
    const ahead = (v: number) => (to > from ? v < to : v > to);
    while (ahead(value)) {
      const next = ahead(value + step) ? value + step : to; // the last step ends on the end value
      const taken = next - value;
      const s = solveAt(next, poses);
      let failed: 'unsolvable' | 'branch' | null = null;
      let moved = 0;
      const gone = broken(s.mates, s.poses, next);
      // a turn found half a turn from its target went over to the other solution of its equation
      if (gone !== undefined) failed = gone === turnId && s.mates.get(turnId)?.status === 'ok' ? 'branch' : 'unsolvable';
      else {
        moved = displacement(markers, poses, s.poses);
        if (rate !== null && moved > floor && moved > jump * rate * Math.abs(taken)) failed = 'branch';
      }
      if (failed) {
        if (Math.abs(taken) / 2 < smallest) return { value, poses, stop: failed };
        step = taken / 2;
        continue;
      }
      rate = moved / Math.abs(taken);
      value = next;
      poses = s.poses;
      keep({ value, poses: s.poses });
      step = Math.sign(nominal) * Math.min(Math.abs(nominal), Math.abs(taken) * 2);
    }
    return { value, poses, stop: null };
  };

  let first: ReturnType<typeof solve>;
  if (!turn) first = solveAt(drive.from, null);
  else {
    const [axis, a, b] = [turn.axis, turn.a, turn.b].map((e) => placedEnd(e, asIs.poses)!) as [MateGeometry, MateGeometry, MateGeometry];
    const bad = turnProblem(axis, a, b, ANGLE_DRIVER_MARGIN);
    if (bad) throw new MotionError(bad);
    const theta0 = measureTurn(axis, a, b)!;
    // the start's angle the nearer way round from where the assembly is
    const near = theta0 + wrap(drive.from - theta0);
    let poses: ReadonlyMap<string, Pose> = asIs.poses;
    if (Math.abs(near - theta0) > 1e-12) {
      const lead = march(theta0, near, poses, () => {});
      if (lead.stop) throw new MotionError(t('motion.startUnsolvable', { message: t(lead.stop === 'branch' ? 'motion.stopBranch' : 'motion.stopUnsolvable', { value: show(lead.value) }) }));
      poses = lead.poses;
    }
    first = solveAt(drive.from, poses);
  }
  const gone = broken(first.mates, first.poses, drive.from);
  if (gone !== undefined) refuseStart(gone, first.mates.get(gone));

  const frames: MotionFrame[] = [{ value: drive.from, poses: first.poses }];
  const end = march(drive.from, drive.to, first.poses, (f) => frames.push(f));
  const ms = performance.now() - t0;
  if (!end.stop) return { frames, stop: { reason: 'done' }, solves, ms };
  const message = t(end.stop === 'branch' ? 'motion.stopBranch' : 'motion.stopUnsolvable', { value: show(end.value) });
  return { frames, stop: { reason: end.stop, value: end.value, message }, solves, ms };
}
