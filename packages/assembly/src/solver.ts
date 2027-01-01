import { t } from '@3db/i18n';
import type { Id, Mate, Pose, Quat, Vec3 } from '@3db/model';
import { compileMate, mateGap, type Compiled, type MateGap, type MateEnd, type MateSpec, type ResidualN } from './equations';
import { placed, type MateGeometry } from './geometry';
import { across, add, cross, dot, expRotation, qmul, qnormalize, rotate, scale, sub, unit } from './math';
import { nullSpace, rank, solveDamped } from './linalg';

/** A component as the solver sees it (A3.1). */
export interface SolverBody {
  id: string;
  /** Fixed components never move (C15.2); floating ones have six freedoms. */
  fixed: boolean;
  /** Where the component starts: its placement, the intent for any freedom the mates leave open. */
  pose: Pose;
  /** The point it turns about, in its part's coordinates: the middle of the part. Default: the origin. */
  pivot?: Vec3;
  /** About the radius of the part (mm): turning and moving are weighed by how far its points travel. */
  size?: number;
}

export type MateResult =
  | { status: 'ok' }
  /** The mate cannot hold together with the mates before it: the assembly is over-defined (A3.4). */
  | ({ status: 'conflict'; residual: number } & Partial<Contradiction>)
  | { status: 'unsupported'; message: string };

/** Why a mate cannot hold (ADR 0325): only with `explain`, and only where it was found out. */
export interface Contradiction {
  /**
   * The mates before it that it contradicts, in order: they hold together, with this one they do not, and (up to a dozen) without any one of them they do. Empty: it cannot
   * hold whatever the other mates are (between components that never move, or an impossible one).
   */
  with: string[];
  /** What is left between its elements when the components go as near as those mates let them. */
  gap: MateGap;
}

/** A mate in an assembly's solution: solved, left out, or not found. */
export type MateState = MateResult | { status: 'suppressed' } | { status: 'missing'; message: string };

/**
 * The mates a change broke (ADR 0274 §3.3): the ones that held before and do not hold now. A part that was edited
 * can lose the element a mate was bound to (mates are bound by persistent name), and such a mate is pointed out
 * rather than silently left broken.
 *
 * It lives here, with the solver, because the rule is about what a solved mate means — and because the UI's main
 * thread may not import the geometry kernel at runtime (`scripts/check-deps.mjs`), while this package is pure
 * TypeScript: the same rule is used by the worker and by the main thread.
 */
export function brokenMates(mates: readonly Mate[], before: ReadonlySet<Id>, after: ReadonlyMap<Id, MateState>): Mate[] {
  return mates.filter((m) => {
    const now = after.get(m.id);
    if (!now || now.status === 'ok' || now.status === 'suppressed') return false;
    return !before.has(m.id);
  });
}

/** What is left between a mate's elements, as it is written: 「48.6415 mm」, 「10°」, or both. Lengths and angles too small to be the reason are left out. */
export function gapText(gap: MateGap): string {
  const four = (v: number) => +v.toFixed(4);
  const parts = [...(four(gap.mm) > 0 ? [`${four(gap.mm)} mm`] : []), ...(four(gap.deg) > 0 ? [`${four(gap.deg)}°`] : [])];
  if (parts.length > 0) return parts.join(t('mate.gapAnd'));
  return gap.mm >= gap.deg ? `${gap.mm.toExponential(1)} mm` : `${gap.deg.toExponential(1)}°`;
}

/**
 * A conflict in words (ADR 0325): the mates it contradicts, by name, and by how much. Without an explanation (during a drag, or where it could not be told)
 * only that it contradicts the ones before it.
 */
export function conflictText(r: Extract<MateResult, { status: 'conflict' }>, nameOf: (id: Id) => string): string {
  if (!r.with || !r.gap) return t('mate.conflictBefore');
  const gap = gapText(r.gap);
  if (r.with.length === 0) return t('mate.conflictAlone', { gap });
  // a long chain of parts can take dozens of mates: the first few say where it is
  const shown = r.with.length > 4 ? r.with.slice(0, 3) : r.with;
  const listed = shown.map((id) => t('mate.quoted', { name: nameOf(id) })).join(t('cmd.listSeparator'));
  const names = shown.length < r.with.length ? t('mate.andMore', { names: listed, n: r.with.length }) : listed;
  return t(r.with.length === 1 ? 'mate.conflictWith' : 'mate.conflictWithAll', { names, gap });
}

export interface BodyResult {
  /** SolidWorks' marks: fixed (f), under-defined (-), fully defined (none), over-defined (+). */
  status: 'fixed' | 'under' | 'full' | 'over';
  /** Freedoms left, 0–6 (A3.4). */
  dof: number;
}

export interface Solution {
  /** Where every component is, satisfying the mates that hold; derived, never stored. */
  poses: Map<string, Pose>;
  bodies: Map<string, BodyResult>;
  mates: Map<string, MateResult>;
  /** With a goal: the floating components solved together with the goal's (it included), the ones a move can take along. */
  group?: string[];
  ms: number;
}

/**
 * What a move asks of its component (C15.3, A3.5). Points are in the part's coordinates, lines and
 * positions in the assembly's.
 */
export type GoalTerm =
  /** A point of the part onto a line: the part dragged by that point along the line under the cursor. */
  | { kind: 'pointOnLine'; point: Vec3; origin: Vec3; dir: Vec3 }
  /** A point of the part kept in a plane (through `origin`, square to `normal`): a triad's plane handle (ADR 0179). */
  | { kind: 'pointOnPlane'; point: Vec3; origin: Vec3; normal: Vec3 }
  /** A point of the part at a position. */
  | { kind: 'pointAt'; point: Vec3; target: Vec3 }
  /** The part turned to an orientation. */
  | { kind: 'rotation'; rotation: Quat };

/**
 * A move of one component (dragging it, or moving it by numbers). The terms come most important
 * first: each is met as far as the mates allow, and the next only as far as those before it allow.
 */
export interface MoveGoal {
  body: string;
  terms: GoalTerm[];
}

/**
 * An equation that is not a mate (ADR 0301 §3.3: a motion study's turn about an axis): elements of components and what must be zero between them,
 * placed after the mates, so a conflict is judged as for a mate after all the others. Its result is reported under `id` with the mates'.
 */
export interface ExtraEquation {
  id: string;
  ends: MateEnd[];
  residual: ResidualN;
}

export interface SolveOptions {
  maxIterations?: number;
  /** Moves a component toward the goal through the freedoms its mates leave; the rest is solved as usual. */
  goal?: MoveGoal;
  /** Equations solved with the mates, after them (ADR 0301). */
  extra?: ExtraEquation[];
  /** Also finds, for each conflict, the mates it contradicts and by how much (`Contradiction`). Takes further solves: not for a drag or a sweep. */
  explain?: boolean;
}

interface Body {
  id: string;
  fixed: boolean;
  q: Quat;
  t: Vec3;
  pivot: Vec3;
  size: number;
  /** Position among the floating bodies of its cluster (variables 6k … 6k+5). */
  k: number;
}

interface Live {
  id: string;
  /** The elements, in the order a, b, `more` for a mate. */
  elements: MateEnd[];
  /** A mate with limits (C15.9): its rows may sit on a limit. */
  limited: boolean;
  residual: ResidualN;
  /** See `Compiled.follow`. */
  follow?: Exclude<Compiled, { unsupported: string }>['follow'];
  /** The body of each element (null: the assembly itself); a body may be the body of several. */
  ends: (Body | null)[];
  rows: number;
  gap: (g: readonly MateGeometry[], p: readonly Pose[]) => MateGap;
}

const endsOf = (spec: MateSpec): MateEnd[] => [spec.a, spec.b, ...(spec.more ?? [])];
/** The bodies a mate is on, each once: the assembly itself is not one. */
const involved = (m: Live): Body[] => [...new Set(m.ends.filter((b): b is Body => b !== null))];

const ORIGIN_POSE: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const pose = (b: Body | null): Pose => (b ? { position: b.t, rotation: b.q } : ORIGIN_POSE);

function evaluate(m: Live, L: number): number[] {
  const poses = m.ends.map(pose);
  return m.residual(m.elements.map((e, i) => placed(e.geom, poses[i]!)), poses, L);
}

/** The body moved by x[o … o+5]: a translation of its pivot, then a turn about it (scaled by its size). */
function moved(b: Body, x: ArrayLike<number>, o: number): { q: Quat; t: Vec3 } {
  const E = expRotation([x[o + 3]! / b.size, x[o + 4]! / b.size, x[o + 5]! / b.size]);
  const c = add(rotate(b.q, b.pivot), b.t);
  return { q: qnormalize(qmul(E, b.q)), t: add(add(rotate(E, sub(b.t, c)), c), [x[o]!, x[o + 1]!, x[o + 2]!]) };
}

const maxAbs = (r: ArrayLike<number>) => {
  let m = 0;
  for (let i = 0; i < r.length; i++) m = Math.max(m, Math.abs(r[i]!));
  return m;
};

/**
 * Solves the mates (A3.2, A3.4). Components connected through mates between floating components are
 * solved together, each group on its own. Every group starts from the placements, so the same
 * document always gives the same positions, and freedoms the mates leave open keep the placement.
 * A mate that cannot hold together with the mates before it (in FeatureManager order) is a conflict;
 * the others still hold.
 */
export function solve(input: SolverBody[], specs: MateSpec[], options: SolveOptions = {}): Solution {
  const t0 = performance.now();
  const bodies = new Map<string, Body>();
  for (const b of input) {
    bodies.set(b.id, { id: b.id, fixed: b.fixed, q: qnormalize(b.pose.rotation), t: [...b.pose.position], pivot: b.pivot ?? [0, 0, 0], size: b.size && b.size > 0 ? b.size : 50, k: -1 });
  }
  const sizes = [...bodies.values()].map((b) => b.size);
  const L = sizes.length ? sizes.reduce((s, v) => s + v, 0) / sizes.length : 50;
  const tol = { converged: 1e-10 * Math.max(1, L), holds: 1e-6 * Math.max(1, L) };
  const maxIterations = options.maxIterations ?? 100;

  const mates = new Map<string, MateResult>();
  const live: Live[] = [];
  const sources = [
    ...specs.map((spec) => ({ id: spec.id, elements: endsOf(spec), limited: spec.min !== undefined || spec.max !== undefined || (spec.type === 'slot' && !spec.centered), spec: spec as MateSpec | null, compile: (starts: MateGeometry[]) => compileMate(spec, starts) })),
    ...(options.extra ?? []).map((x) => ({ id: x.id, elements: x.ends, limited: false, spec: null, compile: (): Compiled => ({ residual: x.residual }) })),
  ];
  for (const source of sources) {
    const ends = source.elements.map((e) => (e.body === null ? null : bodies.get(e.body)));
    if (ends.some((e) => e === undefined)) {
      mates.set(source.id, { status: 'unsupported', message: '結合參考的零組件不存在' });
      continue;
    }
    const [a, b] = ends as (Body | null)[];
    if ((a === null && b === null) || a === b) {
      mates.set(source.id, { status: 'unsupported', message: '結合的兩個元素必須在不同的零組件上' });
      continue;
    }
    const compiled = source.compile(source.elements.map((e, i) => placed(e.geom, pose(ends[i]!))));
    if ('unsupported' in compiled) {
      mates.set(source.id, { status: 'unsupported', message: compiled.unsupported });
      continue;
    }
    const m: Live = { id: source.id, elements: source.elements, limited: source.limited, residual: compiled.residual, ...(compiled.follow ? { follow: compiled.follow } : {}), ends: ends as (Body | null)[], rows: 0, gap: (g, p) => mateGap(source.spec, compiled, g, p) };
    m.rows = evaluate(m, L).length;
    live.push(m);
  }

  // Groups: floating bodies joined by mates between floating bodies.
  const parent = new Map<Body, Body>();
  const find = (b: Body): Body => {
    let r = b;
    while (parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const b of bodies.values()) if (!b.fixed) parent.set(b, b);
  const floating = (b: Body | null): b is Body => b !== null && !b.fixed;
  for (const m of live) {
    const moving = involved(m).filter(floating);
    for (const other of moving.slice(1)) parent.set(find(other), find(moving[0]!));
  }
  const groups = new Map<Body, { bodies: Body[]; mates: Live[] }>();
  for (const b of bodies.values()) {
    if (b.fixed) continue;
    const g = groups.get(find(b)) ?? { bodies: [], mates: [] };
    b.k = g.bodies.length;
    g.bodies.push(b);
    groups.set(find(b), g);
  }
  const conflicts = new Map<Live, number>();
  for (const m of live) {
    const owner = involved(m).find(floating) ?? null;
    if (owner) groups.get(find(owner))!.mates.push(m);
    else {
      // Between things that never move: it holds, or it never will.
      const r = maxAbs(evaluate(m, L));
      if (r > tol.holds) conflicts.set(m, r);
    }
  }

  const why = new Map<Live, Contradiction>();
  if (options.explain) for (const m of conflicts.keys()) why.set(m, { with: [], gap: gapOf(m) }); // so far only those between things that never move

  const dofs = new Map<Body, number>();
  const goal = options.goal;
  const goalBody = goal ? bodies.get(goal.body) : undefined;
  let group: string[] = [];
  for (const g of groups.values()) {
    const held = solveGroup(g.bodies, g.mates, L, tol, maxIterations, conflicts);
    if (goalBody && g.bodies.includes(goalBody)) {
      follow(g.bodies, held, goalBody, goal!.terms, L, tol, maxIterations);
      group = g.bodies.map((b) => b.id);
    }
    if (options.explain) {
      g.mates.forEach((m, i) => {
        const found = conflicts.has(m) ? contradiction(m, g.mates.slice(0, i).filter((x) => !conflicts.has(x)), L, tol, maxIterations) : null;
        if (found) why.set(m, found);
      });
    }
    freedoms(g.bodies, held, L).forEach((dof, i) => dofs.set(g.bodies[i]!, dof));
  }

  for (const m of live) {
    const r = conflicts.get(m);
    mates.set(m.id, r === undefined ? { status: 'ok' } : { status: 'conflict', residual: r, ...why.get(m) });
  }
  const over = new Set<Body>();
  for (const m of conflicts.keys()) for (const b of involved(m)) if (floating(b)) over.add(b);
  const results = new Map<string, BodyResult>();
  const poses = new Map<string, Pose>();
  for (const b of bodies.values()) {
    poses.set(b.id, { position: b.t, rotation: b.q });
    const dof = b.fixed ? 0 : (dofs.get(b) ?? 6);
    results.set(b.id, { status: b.fixed ? 'fixed' : over.has(b) ? 'over' : dof > 0 ? 'under' : 'full', dof });
  }
  return { poses, bodies: results, mates, ...(goal ? { group } : {}), ms: performance.now() - t0 };
}

/**
 * One group: all its mates at once. If they cannot all hold, the mates are taken in FeatureManager
 * order and the first one that cannot hold together with those before it is found by bisection; it
 * is a conflict, and the search goes on with the mates after it. Trials start where the last trial
 * that held ended; the positions returned are solved once more from the placements, so they are the
 * same as if the conflicting mates had never been there. Returns the mates kept.
 */
function solveGroup(bodies: Body[], mates: Live[], L: number, tol: { converged: number; holds: number }, maxIterations: number, conflicts: Map<Live, number>): Live[] {
  if (mates.length === 0) return [];
  const start = snapshot(bodies);
  if (settle(bodies, mates, L, tol, maxIterations)) return mates;
  let good = start;
  const holds = (set: Live[]) => {
    restore(bodies, good);
    if (!settle(bodies, set, L, tol, maxIterations)) return false;
    good = snapshot(bodies);
    return true;
  };
  let kept: Live[] = [];
  let rest = mates;
  const found: Live[] = [];
  // All of them together is already known not to hold; after each conflict, the rest is tried again.
  let unknown = false;
  while (rest.length > 0 && !(unknown && holds([...kept, ...rest]))) {
    // The shortest prefix of `rest` that cannot hold with `kept` ends at the conflict.
    let lo = 0;
    let hi = rest.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (holds([...kept, ...rest.slice(0, mid + 1)])) lo = mid + 1;
      else hi = mid;
    }
    found.push(rest[lo]!);
    kept = [...kept, ...rest.slice(0, lo)];
    rest = rest.slice(lo + 1);
    unknown = true;
  }
  if (rest.length > 0) kept = [...kept, ...rest];
  restore(bodies, start);
  settle(bodies, kept, L, tol, maxIterations);
  for (const m of found) conflicts.set(m, maxAbs(evaluate(m, L)));
  return kept;
}

const gapOf = (m: Live): MateGap => {
  const poses = m.ends.map(pose);
  return m.gap(m.elements.map((e, i) => placed(e.geom, poses[i]!)), poses);
};

/** Up to how many mates each is tried by solving without it: a solve each, and a message names only the first few of so many. */
const THINNED = 12;

/**
 * Which of the mates `before` it (that hold, and hold now) `m` contradicts, and by how much (ADR 0325). The set is minimal: without any one of them `m` holds with
 * the rest. Those that press against `m` where it is nearest to holding (`pressing`) are the only ones worth trying, and each is then tried by solving without
 * it, the farthest from `m` in the assembly first
 * (more than `THINNED` are left as they are: all press, not each is proved needed). Null when it cannot be told: from where the components are now they do hold together, so naming any mate
 * would be a guess. The bodies are left where they were.
 */
function contradiction(m: Live, before: Live[], L: number, tol: { converged: number; holds: number }, maxIterations: number): Contradiction | null {
  const all = [...new Set([...before, m].flatMap(involved))].filter((b) => !b.fixed);
  const home = snapshot(all);
  const ks = all.map((b) => b.k);
  /** Works on the bodies of `mates` only, numbered for the small system they make. */
  const on = <T>(mates: Live[], f: (bodies: Body[]) => T): T => {
    const bodies = [...new Set(mates.flatMap(involved))].filter((b) => !b.fixed);
    restore(all, home);
    bodies.forEach((b, i) => (b.k = i));
    return f(bodies);
  };
  /** Whether `m` holds with `mates`: gone toward it from where they are, or else as any group is solved (a part facing exactly the wrong way has no way to go). */
  const holds = (mates: Live[]) =>
    on([...mates, m], (bodies) => {
      approach(bodies, mates, m, L, tol, maxIterations);
      if (maxAbs(evaluate(m, L)) <= tol.holds) return true;
      restore(all, home);
      return settle(bodies, [...mates, m], L, tol, maxIterations);
    });
  try {
    let culprits: Live[] = [];
    if (holds([])) {
      const order = nearest(m, before);
      culprits = on([...order, m], (bodies) => {
        approach(bodies, order, m, L, tol, maxIterations);
        return pressing(bodies, order, m, L);
      });
      if (holds(culprits)) {
        culprits = order;
        if (holds(culprits)) return null;
      }
      for (const c of culprits.length > THINNED ? [] : [...culprits].reverse()) {
        const rest = culprits.filter((x) => x !== c);
        if (!holds(rest)) culprits = rest;
      }
    }
    const gap = on([...culprits, m], (bodies) => {
      approach(bodies, culprits, m, L, tol, maxIterations);
      return gapOf(m);
    });
    return { with: before.filter((x) => culprits.includes(x)).map((x) => x.id), gap };
  } finally {
    restore(all, home);
    all.forEach((b, i) => (b.k = ks[i]!));
  }
}

/**
 * Moves the bodies until `m` is as near to holding as `kept`, which hold, let it be (least squares). Each step goes only where they leave the bodies free (the
 * null space of their Jacobian), and they are solved again after it, so they hold all the way: weighing them heavily against `m` instead stops short, somewhere
 * along the curved way they allow. A step that does not bring `m` nearer is halved.
 */
function approach(bodies: Body[], kept: Live[], m: Live, L: number, tol: { converged: number; holds: number }, maxIterations: number): void {
  const n = bodies.length * 6;
  const off = () => Math.hypot(...evaluate(m, L));
  const small = 1e-9 * Math.max(1, L);
  let best = off();
  for (let iteration = 0; iteration < 50 && best > tol.converged; iteration++) {
    let N: Float64Array = Float64Array.from({ length: n * n }, (_, i) => (i % (n + 1) === 0 ? 1 : 0));
    let k = n;
    if (kept.length > 0) ({ basis: N, count: k } = nullSpace(normalEquations(blocks(kept, kept.map((x) => evaluate(x, L)), L, true), n).A, n));
    if (k === 0) return;
    const { A, g } = normalEquations(blocks([m], [evaluate(m, L)], L), n);
    // the same least squares in the coordinates of the free moves: NᵀAN·y = Nᵀg
    const AN = new Float64Array(n * k);
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (A[r * n + q] !== 0) for (let c = 0; c < k; c++) AN[r * k + c] = AN[r * k + c]! + A[r * n + q]! * N[q * k + c]!;
    const M = new Float64Array(k * k);
    const h = new Float64Array(k);
    for (let r = 0; r < n; r++) {
      for (let a = 0; a < k; a++) {
        const v = N[r * k + a]!;
        h[a] = h[a]! + v * g[r]!;
        for (let c = 0; c < k; c++) M[a * k + c] = M[a * k + c]! + v * AN[r * k + c]!;
      }
    }
    // Damped by m's own scale, not by what is left of it in the free moves: where they cannot bring it nearer that is rounding only, and the step it gives has
    // no end — parts flung so far off that a turn within the tolerance passes for the missing distance.
    let top = 0;
    for (let i = 0; i < n; i++) top = Math.max(top, A[i * n + i]!);
    const y = top > 0 ? solveDamped(M, h, k, 1e-9 * top) : null;
    if (!y) return;
    const step = new Float64Array(n);
    for (let r = 0; r < n; r++) for (let c = 0; c < k; c++) step[r] = step[r]! + N[r * k + c]! * y[c]!;
    // at most half a radian a step, as in `follow`
    let turn = 0;
    for (const b of bodies) turn = Math.max(turn, Math.hypot(step[6 * b.k + 3]!, step[6 * b.k + 4]!, step[6 * b.k + 5]!) / b.size);
    let factor = turn > 0.5 ? 0.5 / turn : 1;
    const before = snapshot(bodies);
    const was = best;
    for (let tries = 0; tries < 12 && best === was; tries++, factor /= 2) {
      restore(bodies, before);
      const x = step.map((v) => v * factor);
      for (const b of bodies) Object.assign(b, moved(b, x, 6 * b.k));
      if ((kept.length === 0 || levenbergMarquardt(bodies, kept, L, tol, maxIterations).holds) && off() < was) best = off();
    }
    if (best === was) return restore(bodies, before);
    if (was - best < small) return;
  }
}

/**
 * The mates of `kept` that press against `m` where it is as near to holding as they let it (`approach`): there its pull Jᵀr is balanced by theirs, as forces
 * are, and a mate whose share is nil has no part in it. Where several could take the same share it is spread over them all (the least shares), none is missed.
 */
function pressing(bodies: Body[], kept: Live[], m: Live, L: number): Live[] {
  const n = bodies.length * 6;
  const bs = blocks(kept, kept.map((x) => evaluate(x, L)), L);
  const { A } = normalEquations(bs, n);
  const pull = normalEquations(blocks([m], [evaluate(m, L)], L), n).g;
  let top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, A[i * n + i]!);
  const z = top > 0 ? solveDamped(A, pull, n, 1e-10 * top) : null;
  if (!z) return kept;
  const shares = bs.map(({ mate, parts }) => {
    let most = 0;
    for (let row = 0; row < mate.rows; row++) {
      let v = 0;
      for (const { body, d } of parts) for (let j = 0; j < 6; j++) v += d[row * 6 + j]! * z[6 * body.k + j]!;
      most = Math.max(most, Math.abs(v));
    }
    return most;
  });
  const most = Math.max(...shares);
  return kept.filter((_, i) => shares[i]! > 1e-5 * most);
}

/** The mates that `m` is connected to through floating components, the nearest first; those it is not connected to have no part in it. */
function nearest(m: Live, mates: Live[]): Live[] {
  const floating = (x: Live) => involved(x).filter((b) => !b.fixed);
  const reached = new Set(floating(m));
  const order: Live[] = [];
  let rest = mates;
  for (;;) {
    const next = rest.filter((x) => floating(x).some((b) => reached.has(b)));
    if (next.length === 0) return order;
    rest = rest.filter((x) => !next.includes(x));
    order.push(...next);
    for (const x of next) for (const b of floating(x)) reached.add(b);
  }
}

const snapshot = (bodies: Body[]) => bodies.map((b) => ({ q: b.q, t: b.t }));
const restore = (bodies: Body[], s: { q: Quat; t: Vec3 }[]) => bodies.forEach((b, i) => Object.assign(b, s[i]!));

/**
 * Levenberg–Marquardt, and once more from a slightly turned start if that fails: a part facing
 * exactly the wrong way sits where every small turn looks equally bad, and cannot start turning.
 */
function settle(bodies: Body[], mates: Live[], L: number, tol: { converged: number; holds: number }, maxIterations: number): boolean {
  if (levenbergMarquardt(bodies, mates, L, tol, maxIterations).holds) return true;
  const turn = expRotation([0.3 / Math.sqrt(14), 0.6 / Math.sqrt(14), 0.9 / Math.sqrt(14)]);
  for (const b of bodies) {
    const c = add(rotate(b.q, b.pivot), b.t);
    b.q = qnormalize(qmul(turn, b.q));
    b.t = add(rotate(turn, sub(b.t, c)), c);
  }
  return levenbergMarquardt(bodies, mates, L, tol, maxIterations).holds;
}

/** One mate's derivatives: rows × 6 for each floating body it moves. */
interface Block {
  mate: Live;
  r: number[];
  parts: { body: Body; d: Float64Array }[];
}

/** A mate's elements as placed now, and the poses of their components. */
const standing = (m: Live): [MateGeometry[], Pose[]] => {
  const poses = m.ends.map(pose);
  return [m.elements.map((e, i) => placed(e.geom, poses[i]!)), poses];
};

/** At most this far (radians) a step turns a component while a mate follows turns: well within the half turn up to which an angle is told from the last. */
const TURN_STEP = 1;

function levenbergMarquardt(bodies: Body[], given: Live[], L: number, tol: { converged: number; holds: number }, maxIterations: number): { holds: boolean; progressed: boolean } {
  const n = bodies.length * 6;
  const followers: (() => void)[] = [];
  const mates = given.map((m) => {
    if (!m.follow) return m;
    const f = m.follow(...standing(m));
    followers.push(() => f.accept(...standing(m)));
    return { ...m, residual: f.residual };
  });
  const residuals = () => mates.map((m) => evaluate(m, L));
  const cost = (r: number[][]) => r.reduce((s, row) => row.reduce((t, v) => t + v * v, s), 0);
  const worst = (r: number[][]) => r.reduce((s, row) => Math.max(s, maxAbs(row)), 0);
  let r = residuals();
  let c = cost(r);
  let lambda = 1e-3;
  // Steps that hardly lower the error, twice in a row: stuck in a minimum that is not a solution.
  // Converging to zero, even slowly, lowers it by a steady fraction; converging to something above
  // zero lowers it by ever smaller fractions.
  let stalled = 0;
  let progressed = false;
  for (let iteration = 0; iteration < maxIterations && worst(r) > tol.converged && stalled < 2; iteration++) {
    const { A, g } = normalEquations(blocks(mates, r, L), n);
    let improved = false;
    // Up to six ever more cautious tries per step; if none helps, this is as good as it gets.
    for (let tries = 0; tries < 6 && !improved; tries++) {
      const dx = solveDamped(A, g, n, lambda);
      if (!dx) {
        lambda *= 10;
        continue;
      }
      if (followers.length > 0) {
        let turn = 0;
        for (const b of bodies) turn = Math.max(turn, Math.hypot(dx[6 * b.k + 3]!, dx[6 * b.k + 4]!, dx[6 * b.k + 5]!) / b.size);
        if (turn > TURN_STEP) for (let i = 0; i < n; i++) dx[i] = (dx[i]! * TURN_STEP) / turn;
      }
      const before = snapshot(bodies);
      for (const b of bodies) Object.assign(b, moved(b, dx, 6 * b.k));
      const r2 = residuals();
      const c2 = cost(r2);
      if (c2 < c) {
        stalled = c - c2 < 1e-6 * c ? stalled + 1 : 0;
        r = r2;
        c = c2;
        lambda = Math.max(lambda / 3, 1e-9);
        improved = progressed = true;
        for (const accept of followers) accept();
      } else {
        restore(bodies, before);
        lambda *= 10;
      }
    }
    if (!improved) break;
  }
  return { holds: worst(r) <= tol.holds, progressed };
}

/**
 * Each mate's derivatives by central differences: moving one body changes only the mates on it. With `free` a row of a mate with limits that sits exactly on
 * a limit (it is nil on one side and not on the other) is left out: the part may go into its range from there, and is brought back by the solve if the step
 * goes out of it (E4: at the upper limit the half slope of the difference held the part there).
 */
function blocks(mates: Live[], r: number[][], L: number, free = false): Block[] {
  const h = 1e-6;
  const x = [0, 0, 0, 0, 0, 0];
  const derivative = (m: Live, b: Body) => {
    const d = new Float64Array(m.rows * 6);
    const home = { q: b.q, t: b.t };
    const limited = free && m.limited;
    const oneSided = new Array<boolean>(m.rows).fill(false);
    for (let j = 0; j < 6; j++) {
      const at = (step: number) => {
        x[j] = step;
        Object.assign(b, moved({ ...b, ...home }, x, 0));
        x[j] = 0;
        return evaluate(m, L);
      };
      const plus = at(h);
      const minus = at(-h);
      Object.assign(b, home);
      for (let row = 0; row < m.rows; row++) {
        d[row * 6 + j] = (plus[row]! - minus[row]!) / (2 * h);
        if ((plus[row] === 0) !== (minus[row] === 0)) oneSided[row] = true;
      }
    }
    if (limited) for (let row = 0; row < m.rows; row++) if (oneSided[row]) for (let j = 0; j < 6; j++) d[row * 6 + j] = 0;
    return d;
  };
  return mates.map((m, i) => ({ mate: m, r: r[i]!, parts: involved(m).filter((b) => !b.fixed).map((body) => ({ body, d: derivative(m, body) })) }));
}

/** JᵀJ and −Jᵀr, built block by block: each mate adds to the rows and columns of its two bodies only. */
function normalEquations(bs: Block[], n: number): { A: Float64Array; g: Float64Array } {
  const A = new Float64Array(n * n);
  const g = new Float64Array(n);
  for (const { mate, r, parts: moved_ } of bs) {
    const parts: [Float64Array, number][] = moved_.map((p) => [p.d, 6 * p.body.k]);
    for (const [d1, o1] of parts) {
      for (let i = 0; i < 6; i++) {
        let s = 0;
        for (let row = 0; row < mate.rows; row++) s -= d1[row * 6 + i]! * r[row]!;
        g[o1 + i] = g[o1 + i]! + s;
        for (const [d2, o2] of parts) {
          for (let j = 0; j < 6; j++) {
            let t = 0;
            for (let row = 0; row < mate.rows; row++) t += d1[row * 6 + i]! * d2[row * 6 + j]!;
            A[(o1 + i) * n + o2 + j] = A[(o1 + i) * n + o2 + j]! + t;
          }
        }
      }
    }
  }
  return { A, g };
}

/**
 * Freedoms left to each body (A3.4): the moves that break no mate form the null space of the mates'
 * Jacobian; a body's freedoms are how many independent moves of its own that space holds. A part
 * that can only ride along with another counts as free, as in SolidWorks: it can still move.
 */
function freedoms(bodies: Body[], mates: Live[], L: number): number[] {
  if (mates.length === 0) return bodies.map(() => 6);
  const n = bodies.length * 6;
  const { A } = normalEquations(blocks(mates, mates.map((m) => evaluate(m, L)), L), n);
  const { basis, count } = nullSpace(A, n);
  if (count === 0) return bodies.map(() => 0);
  return bodies.map((b) => rank(basis.subarray(6 * b.k * count, (6 * b.k + 6) * count), 6, count, 1e-5));
}

// ---------------------------------------------------------------- moving a component (C15.3, A3.5)

const X: Vec3 = [1, 0, 0];
const Y: Vec3 = [0, 1, 0];

/** A goal term as equations of the body's pose, all zero when it is met exactly. */
type Equations = (q: Quat, t: Vec3, L: number) => number[];
/** `depth`: how far along the line of sight the term's point is, which the term does not ask for and the user does not see. `position`: asks for a place, depth and all. */
type Term = Equations & { depth?: Equations; position?: boolean };

/** A way a part is free to go that leans less than this (rad, 2°) from the line of sight is not one a drag takes. */
const EDGE_ON = 1 / 30;

function termOf(g: GoalTerm): Term {
  switch (g.kind) {
    case 'pointOnLine': {
      // The two components of the point's offset across the line.
      const d = unit(g.dir);
      const e1 = unit(across(Math.abs(d[0]) < 0.9 ? X : Y, d));
      const e2 = cross(d, e1);
      const off = (q: Quat, t: Vec3) => sub(add(rotate(q, g.point), t), g.origin);
      return Object.assign(
        (q: Quat, t: Vec3) => {
          const v = off(q, t);
          return [dot(v, e1), dot(v, e2)];
        },
        { depth: (q: Quat, t: Vec3) => [dot(off(q, t), d)] },
      );
    }
    case 'pointOnPlane': {
      const n = unit(g.normal);
      return Object.assign((q: Quat, t: Vec3) => [dot(sub(add(rotate(q, g.point), t), g.origin), n)], { position: true });
    }
    case 'pointAt':
      return Object.assign((q: Quat, t: Vec3) => sub(add(rotate(q, g.point), t), g.target), { position: true });
    case 'rotation': {
      // Two axes of the part against the same axes turned as asked: rank 3, and no singular angle.
      const target = qnormalize(g.rotation);
      const tx = rotate(target, X);
      const ty = rotate(target, Y);
      return (q, _t, L) => [...scale(sub(rotate(q, X), tx), L), ...scale(sub(rotate(q, Y), ty), L)];
    }
  }
}

/** How far a term is from being met, in mm (an orientation counts as L times its angle, about). */
const distance = (term: Term, b: Body, L: number) => Math.hypot(...term(b.q, b.t, L));

/**
 * Moves a group toward a goal without breaking its mates (C15.3, A3.5). A step goes only where the
 * mates let the group go (the null space of their Jacobian): toward the first term, then with the
 * freedom that leaves toward the next, and no further than needed. The mates are then solved again
 * from there, so the group follows curved paths too (a pin turning in its hole). A step that does not
 * bring the goal closer, term by term in order, is halved.
 */
function follow(bodies: Body[], mates: Live[], body: Body, goal: GoalTerm[], L: number, tol: { converged: number; holds: number }, maxIterations: number): void {
  const terms = goal.map(termOf);
  const distances = () => terms.map((term) => distance(term, body, L));
  // Where the goal cannot be met, the distance is flat at its least: a finer test resolves the turn to about 1e-6 rad.
  const same = 1e-12 * Math.max(1, L);
  let best = distances();
  // A part at a limit is let go of it, as it may be on its way back; brought back to where it was, it is on its way out, and does not go that way again. Going at
  // it again and again gets nowhere but where each bringing back happens to leave it a hair nearer to the goal.
  const barred: Float64Array[] = [];
  for (let iteration = 0; iteration < 50; iteration++) {
    const step = goalStep(bodies, mates, body, terms, L, barred);
    if (!step) return;
    // Turning moves points along arcs: at most half a radian a step keeps the mates close to holding.
    let turn = 0;
    for (const b of bodies) turn = Math.max(turn, Math.hypot(step[6 * b.k + 3]!, step[6 * b.k + 4]!, step[6 * b.k + 5]!) / b.size);
    let factor = turn > 0.5 ? 0.5 / turn : 1;
    if (maxAbs(step) * factor < 1e-12 * Math.max(1, L)) return;
    let accepted = false;
    const tried = barred.length;
    for (let tries = 0; tries < 6 && !accepted; tries++, factor /= 2) {
      const before = snapshot(bodies);
      const x = step.map((v) => v * factor);
      for (const b of bodies) Object.assign(b, moved(b, x, 6 * b.k));
      const holds = mates.length === 0 || levenbergMarquardt(bodies, mates, L, tol, maxIterations).holds;
      const now = distances();
      if (holds && tries === 0 && travelled(bodies, before) < 0.01 * Math.hypot(...x)) barred.push(Float64Array.from(x));
      if (holds && closer(now, best, same)) {
        best = now;
        accepted = true;
      } else {
        restore(bodies, before);
      }
    }
    if (!accepted && barred.length === tried) return;
  }
}

/** How far the bodies are from where they were, turns counted at their size. */
function travelled(bodies: Body[], before: ReturnType<typeof snapshot>): number {
  const now = snapshot(bodies);
  const middles = () => bodies.map((b) => add(rotate(b.q, b.pivot), b.t));
  const to = middles();
  restore(bodies, before);
  const from = middles();
  const turns = bodies.map((b, i) => 2 * b.size * Math.hypot(...qmul(now[i]!.q, [-b.q[0], -b.q[1], -b.q[2], b.q[3]]).slice(0, 3)));
  restore(bodies, now);
  return Math.hypot(...to.flatMap((p, i) => [...sub(p, from[i]!), turns[i]!]));
}

/** Term by term: the first that differs by more than `same` decides. */
function closer(now: number[], best: number[], same: number): boolean {
  for (let i = 0; i < now.length; i++) {
    if (now[i]! < best[i]! - same) return true;
    if (now[i]! > best[i]! + same) return false;
  }
  return false;
}

/**
 * The linear step toward the goal: least squares for each term in turn, inside the moves the mates
 * and the terms before it leave free, `barred` ways left out; the smallest such step. Null when the mates leave no move.
 */
function goalStep(bodies: Body[], mates: Live[], body: Body, terms: Term[], L: number, barred: Float64Array[]): Float64Array | null {
  const n = bodies.length * 6;
  let N: Float64Array;
  let k: number;
  if (mates.length === 0) {
    N = new Float64Array(n * n);
    for (let i = 0; i < n; i++) N[i * n + i] = 1;
    k = n;
  } else {
    const { A } = normalEquations(blocks(mates, mates.map((m) => evaluate(m, L)), L, true), n);
    ({ basis: N, count: k } = nullSpace(A, n));
  }
  for (const way of barred) {
    const w = Float64Array.from({ length: k }, (_, c) => way.reduce((sum, v, i) => sum + v * N[i * k + c]!, 0));
    const size = Math.hypot(...w);
    if (size === 0) continue;
    const rest = nullSpace(Float64Array.from({ length: k * k }, (_, i) => (w[Math.floor(i / k)]! * w[i % k]!) / (size * size)), k);
    N = within(N, n, k, rest);
    k = rest.count;
  }
  if (k === 0) return null;
  const o = 6 * body.k;
  const step = new Float64Array(n);
  /** The free move that goes along the line of sight (`depth`), if there is one. */
  let unseen: Float64Array | null = null;
  for (const term of terms) {
    const r = term(body.q, body.t, L);
    const rows = r.length;
    const J = termJacobian(term, body, L, rows);
    // B = J · (the body's rows of N); e = what is left of the term after the steps so far.
    const B = new Float64Array(rows * k);
    const e = Float64Array.from(r);
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < 6; j++) {
        const Jij = J[i * 6 + j]!;
        e[i] = e[i]! + Jij * step[o + j]!;
        for (let c = 0; c < k; c++) B[i * k + c] = B[i * k + c]! + Jij * N[(o + j) * k + c]!;
      }
    }
    const M = new Float64Array(k * k);
    const g = new Float64Array(k);
    for (let a = 0; a < k; a++) {
      for (let i = 0; i < rows; i++) g[a] = g[a]! - B[i * k + a]! * e[i]!;
      for (let b = 0; b <= a; b++) {
        let s = 0;
        for (let i = 0; i < rows; i++) s += B[i * k + a]! * B[i * k + b]!;
        M[a * k + b] = s;
        M[b * k + a] = s;
      }
    }
    let top = 0;
    for (let a = 0; a < k; a++) top = Math.max(top, M[a * k + a]!);
    if (term.depth) {
      // Where the mates stop the point short of the cursor, what is left of the way can be taken up by going along the line of sight, if a free move goes that way
      // but not quite: thousands of mm for the last one, and the user sees no more than the part standing still. That move is left to the terms that ask for a position.
      const D = termJacobian(term.depth, body, L, 1);
      const deep = new Float64Array(k);
      for (let c = 0; c < k; c++) for (let j = 0; j < 6; j++) deep[c] = deep[c]! + D[j]! * N[(o + j) * k + c]!;
      const most = deep.reduce((sum, v) => sum + v * v, 0);
      if (most > 1e-20) {
        // Sliding only: a move that turns the part is seen, whatever its depth.
        const seen = M.slice();
        for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) for (let j = 3; j < 6; j++) seen[a * k + b] = seen[a * k + b]! + N[(o + j) * k + a]! * N[(o + j) * k + b]!;
        // The most depth² a free move gains for its across², a move of no use either way left out of account: 1 / (lean² + EDGE_ON²) for a slide.
        const gains = solveDamped(seen, deep, k, EDGE_ON * EDGE_ON * most)?.reduce((sum, v, c) => sum + v * deep[c]!, 0) ?? 0;
        const way = gains > 1 / (2 * EDGE_ON * EDGE_ON) ? solveDamped(seen, deep, k, 1e-9 * most) : null;
        if (way) {
          unseen = new Float64Array(n);
          for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) unseen[i] = unseen[i]! + N[i * k + c]! * way[c]!;
        }
      }
    }
    if (unseen && !term.position) without(M, g, k, Float64Array.from({ length: k }, (_, c) => unseen!.reduce((sum, v, i) => sum + v * N[i * k + c]!, 0)));
    const y = top > 0 ? solveDamped(M, g, k, 1e-12 * top) : null;
    if (y) for (let i = 0; i < n; i++) for (let c = 0; c < k; c++) step[i] = step[i]! + N[i * k + c]! * y[c]!;
    // What this term leaves free, for the terms after it.
    const free = nullSpace(M, k);
    if (free.count === 0) break;
    N = within(N, n, k, free);
    k = free.count;
  }
  return step;
}

/** The moves `N` (n × k) narrowed to those of a basis in their coordinates. */
function within(N: Float64Array, n: number, k: number, { basis, count }: { basis: Float64Array; count: number }): Float64Array {
  const out = new Float64Array(n * count);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < count; c++) {
      let s = 0;
      for (let m = 0; m < k; m++) s += N[i * k + m]! * basis[m * count + c]!;
      out[i * count + c] = s;
    }
  }
  return out;
}

/** Takes the direction `w` out of the least squares M·y = g (k unknowns): its answer then has nothing of it. */
function without(M: Float64Array, g: Float64Array, k: number, w: Float64Array): void {
  const size = Math.hypot(...w);
  if (size === 0) return;
  const u = w.map((v) => v / size);
  const Mu = new Float64Array(k);
  for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) Mu[a] = Mu[a]! + M[a * k + b]! * u[b]!;
  const uMu = u.reduce((sum, v, a) => sum + v * Mu[a]!, 0);
  const ug = u.reduce((sum, v, a) => sum + v * g[a]!, 0);
  for (let a = 0; a < k; a++) {
    g[a] = g[a]! - ug * u[a]!;
    for (let b = 0; b < k; b++) M[a * k + b] = M[a * k + b]! - u[a]! * Mu[b]! - Mu[a]! * u[b]! + uMu * u[a]! * u[b]!;
  }
}

/** A term's derivatives by the body's six variables (central differences): rows × 6. */
function termJacobian(term: Equations, b: Body, L: number, rows: number): Float64Array {
  const h = 1e-6;
  const d = new Float64Array(rows * 6);
  const x = [0, 0, 0, 0, 0, 0];
  for (let j = 0; j < 6; j++) {
    const at = (s: number) => {
      x[j] = s;
      const m = moved(b, x, 0);
      x[j] = 0;
      return term(m.q, m.t, L);
    };
    const plus = at(h);
    const minus = at(-h);
    for (let row = 0; row < rows; row++) d[row * 6 + j] = (plus[row]! - minus[row]!) / (2 * h);
  }
  return d;
}
