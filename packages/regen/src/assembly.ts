import { ANGLE_DRIVER_MARGIN, ASSEMBLY_AXES, MOTION_DRIVER_TYPES, turnSidesProblem, type MotionStudy, composePose, relativePose, DATUM_PLANES, mateEnds, evalAngle, evalLength, evalNumber, isDatumPlaneName, motionDriver, motionProblem, motionValues, type AssemblyDoc, type Id, type InnerPoses, type Mate, type MateRef, type PatternAxis, type PatternLine, type PlaneFrame, type Pose, type Ref, type SourceTree, type Vec3 } from '@3db/model';
import { axisOf, driverValue, turnProblem, turnValue, MotionError, placed, solve, sweepMotion, type BodyResult, type MateEnd, type MateGeometry, type MateSpec, type MateState, type MotionSweep, type MotionSweepOptions, type MoveGoal, type SolverBody } from '@3db/assembly';
import { rethrowTrap, type EdgeInfo, type FaceInfo, type Topology } from '@3db/kernel';
import { resolveRef, type ElementNames } from '@3db/naming';
import { t } from '@3db/i18n';

/** What an assembly's mates need of a part: its rebuilt model's topology and names, and its planes. */
export interface MatePart {
  topology: Topology;
  names: ElementNames;
  /** The part's reference planes (and sketch planes), by feature id. */
  frames: ReadonlyMap<Id, PlaneFrame>;
}

/**
 * What an assembly's mates need of a sub-assembly (C15.4): rigid as the assembly above sees it, so only
 * where each of its components ended up (in its own coordinates, its mates solved) and what each is.
 * Components that are left out (suppressed) are not in it.
 */
export interface SubAssemblyPart {
  kind: 'assembly';
  poses: ReadonlyMap<Id, Pose>;
  parts: ReadonlyMap<Id, MateSource | null>;
  /** Its components that are suppressed (C15.5): not solved, so without a pose or a part; a mate that goes through one is suppressed. */
  leftOut: ReadonlySet<Id>;
  /** All that is solved when it is flexible (ADR 0342): its document, and its components with the ones an assembly above suppressed, which still hold the others. */
  whole: { doc: AssemblyDoc; poses: ReadonlyMap<Id, Pose>; parts: ReadonlyMap<Id, MateSource | null> };
}

/** A component's part, or its sub-assembly; null where the file could not be read. */
export type MateSource = MatePart | SubAssemblyPart;

export const isSubAssembly = (s: MateSource): s is SubAssemblyPart => 'kind' in s;

function innerPosesOf(s: SubAssemblyPart): InnerPoses {
  const inner = new Map<Id, InnerPoses>();
  for (const [id, part] of s.parts) if (part && isSubAssembly(part)) inner.set(id, innerPosesOf(part));
  return { poses: s.poses, inner };
}

/** The source a `SourceTree` describes: parts by their keys (`partOfKey` null: not built), sub-assemblies solved on their own. */
export function sourceFromTree(tree: SourceTree | undefined, partOfKey: (key: string) => MatePart | null): MateSource | null {
  if (!tree) return null;
  if (tree.kind === 'part') return partOfKey(tree.key);
  const partOf = (id: Id) => sourceFromTree(tree.children[id], partOfKey);
  const gone = new Set(tree.leftOut);
  if (gone.size === 0) return solveSubAssembly(tree.doc, partOf).part;
  // what an assembly above suppressed is still what the others are held by in the file: solved with them, then left out, so nothing else inside moves (ADR 0338)
  const whole = { ...tree.doc, components: tree.doc.components.map(({ suppressed, ...c }) => (suppressed && !gone.has(c.id) ? { ...c, suppressed } : c)) };
  const { part } = solveSubAssembly(whole, partOf);
  const without = <V>(m: ReadonlyMap<Id, V>) => new Map([...m].filter(([id]) => !gone.has(id)));
  return { ...part, poses: without(part.poses), parts: without(part.parts), leftOut: new Set([...part.leftOut, ...gone]) };
}

/** `solveAssembly` for components described by trees. */
export function solveAssemblyTree(doc: AssemblyDoc, trees: Readonly<Record<Id, SourceTree>>, partOfKey: (key: string) => MatePart | null, options: AssemblySolveOptions = {}): AssemblyResult {
  const sources = new Map<Id, MateSource | null>();
  return solveAssembly(
    doc,
    (id) => {
      if (!sources.has(id)) sources.set(id, sourceFromTree(trees[id], partOfKey));
      return sources.get(id) ?? null;
    },
    options,
  );
}


export { motionComponentsOf, MotionError, type ClearancePoint, type MateState } from '@3db/assembly';

/** The solved assembly (A3.2, A3.4): derived from the document and its parts, never stored. */
export interface AssemblyResult {
  /** By component; and, in the same coordinates, what moves on its own inside a flexible sub-assembly by its id there ("comp2/pa", ADR 0342). `components` likewise. */
  poses: Map<Id, Pose>;
  components: Map<Id, BodyResult>;
  mates: Map<Id, MateState>;
  /** With a goal: the floating components solved together with the one moved (it included). */
  group?: Id[];
  /** For each component that is a sub-assembly: where its own components are inside it (derived; shown, never stored). */
  inner?: Map<Id, InnerPoses>;
  /** The same for the flexible ones (ADR 0342) as their files have them: what the mates that reach into them are counted from (`Mate.relative`). */
  rest?: Map<Id, InnerPoses>;
  ms: number;
}

export interface AssemblySolveOptions {
  /** Where the components start instead of their placements: where they are shown now (a drag goes on from there). */
  start?: ReadonlyMap<Id, Pose>;
  /** A move of one component (C15.3, A3.5): `body` is its id. */
  goal?: MoveGoal;
  /** Whether each conflict says which mates it contradicts and by how much (ADR 0325). Default: yes, except for a move. */
  explain?: boolean;
}

/**
 * Solves an assembly's mates. Every mate's elements are found in the parts by persistent name (B4)
 * and turned into the geometry the solver needs (A5.2); a mate whose element is gone is reported,
 * never bound to something else. Components whose part is not there keep their placement.
 */
export function solveAssembly(doc: AssemblyDoc, partOf: (componentId: Id) => MateSource | null, options: AssemblySolveOptions = {}): AssemblyResult {
  const { bodies, specs, mates, parts } = assemblyProblem(doc, partOf, options.start ?? withInsideHeld(doc, partOf));
  const s = solve(bodies, specs, { ...(options.goal ? { goal: options.goal } : {}), explain: options.explain ?? !options.goal });
  for (const [id, r] of s.mates) mates.set(id, r);
  // FeatureManager order.
  const ordered = new Map(doc.mates.map((m) => [m.id, mates.get(m.id)!] as const));
  return { poses: s.poses, components: s.bodies, mates: ordered, ...(s.group ? { group: s.group } : {}), ...innerOf(settledParts(doc, parts, s.poses)), ...restOf(doc, parts), ms: s.ms };
}

/** Where the components of each sub-assembly are inside it (shown, never stored), when there is one. */
function innerOf(parts: ReadonlyMap<Id, MateSource | null>): { inner?: Map<Id, InnerPoses> } {
  const inner = new Map<Id, InnerPoses>();
  for (const [id, part] of parts) if (part && isSubAssembly(part)) inner.set(id, innerPosesOf(part));
  return inner.size > 0 ? { inner } : {};
}

/** The sub-assemblies with the components of the flexible ones where `poses` has them (by their ids there), in the coordinates of each. */
function settledParts(doc: AssemblyDoc, parts: ReadonlyMap<Id, MateSource | null>, poses: ReadonlyMap<Id, Pose>, at = ''): Map<Id, MateSource | null> {
  const out = new Map(parts);
  for (const c of doc.components) {
    const part = parts.get(c.id);
    const own = poses.get(at + c.id);
    if (!c.flexible || !part || !isSubAssembly(part) || !own) continue;
    const key = `${at}${c.id}/`;
    const now = new Map([...part.whole.poses].filter(([id]) => !id.includes('/')));
    // one that does not move on its own moves with the sub-assembly: as its file has it
    for (const id of now.keys()) if (poses.has(key + id)) now.set(id, relativePose(own, poses.get(key + id)!));
    const all = new Map([...poses].filter(([id]) => id.startsWith(key)).map(([id, p]) => [id, p] as const));
    for (const [id, p] of now) all.set(key + id, composePose(own, p));
    const inside = settledParts(part.whole.doc, part.whole.parts, all, key);
    const shown = <V>(m: ReadonlyMap<Id, V>) => new Map([...m].filter(([id]) => part.parts.has(id)));
    out.set(c.id, { ...part, poses: shown(now), parts: shown(inside), whole: { ...part.whole, poses: now, parts: inside } });
  }
  return out;
}

function restOf(doc: AssemblyDoc, parts: ReadonlyMap<Id, MateSource | null>): { rest?: Map<Id, InnerPoses> } {
  const rest = new Map<Id, InnerPoses>();
  for (const c of doc.components) {
    const part = c.flexible ? parts.get(c.id) : null;
    if (part && isSubAssembly(part)) rest.set(c.id, innerPosesOf(part));
  }
  return rest.size > 0 ? { rest } : {};
}

const IDENTITY: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const inverse = (p: Pose): Pose => relativePose(p, IDENTITY);

/** A component as the solver has it: the body it is on and where it is on it; inside a flexible sub-assembly, also each of its components and where its file has it. */
interface Standing {
  body: string;
  on: Pose;
  inside?: Map<Id, { at: Standing; rest: Pose }>;
}

/** The body an element of a component is on, and the component's frame on that body as the element sees it: with the sub-assemblies on the way as their files have them. */
function standingOf(s: Standing, path: readonly Id[] | undefined): { body: string; on: Pose } {
  const next = path?.[0] === undefined ? undefined : s.inside?.get(path[0]);
  if (!next) return s;
  const found = standingOf(next.at, path!.slice(1));
  return { body: found.body, on: composePose(found.on, inverse(next.rest)) };
}

/**
 * Where the components start when one of them is a flexible sub-assembly (ADR 0342): solved with everything inside as it was left. What is inside then moves only where a
 * mate asks for it, not because the sub-assembly went to its place and left it behind. Undefined when there is none: the placements.
 */
function withInsideHeld(doc: AssemblyDoc, partOf: (componentId: Id) => MateSource | null): Map<Id, Pose> | undefined {
  if (!doc.components.some((c) => c.flexible && !c.suppressed)) return undefined;
  const { bodies, specs } = assemblyProblem(doc, partOf, undefined, true);
  return solve(bodies, specs, { explain: false }).poses;
}

/**
 * What the solver is given for an assembly: its components that are not suppressed (starting at `start` where given, else at their placements),
 * the mates that can be solved, the state of the others (suppressed, or an element not found), and each component's part.
 */
function assemblyProblem(doc: AssemblyDoc, partOf: (componentId: Id) => MateSource | null, start?: ReadonlyMap<Id, Pose>, hold = false) {
  // A suppressed component (C15.5) is left out: nobody asks for its part, it is not solved, and its mates are suppressed with it.
  const active = doc.components.filter((c) => !c.suppressed);
  const leftOut = new Set(doc.components.filter((c) => c.suppressed).map((c) => c.id));
  const parts = new Map(active.map((c) => [c.id, partOf(c.id)] as const));
  const bodies: SolverBody[] = active.map((c) => {
    const part = parts.get(c.id);
    const extent = part ? extentOfSource(part) : null;
    return { id: c.id, fixed: c.fixed, pose: start?.get(c.id) ?? c.placement, ...(extent ? { pivot: extent.center, size: extent.size } : {}) };
  });
  const mates = new Map<Id, MateState>();
  const specs: MateSpec[] = [];
  const standing = new Map<Id, Standing>();
  for (const [i, c] of active.entries()) {
    const at: Standing = { body: c.id, on: IDENTITY };
    const part = parts.get(c.id);
    if (c.flexible && part && isSubAssembly(part)) {
      const pose = bodies[i]!.pose;
      at.inside = flexibleInside(part, c.id, at, pose, new Map(c.flexible.map((p) => [p.path.join('/'), p.placement])), [], start, pose, bodies, specs, hold);
    }
    standing.set(c.id, at);
  }
  const goesThroughLeftOut = (side: Mate['a']) =>
    side.component !== null && (leftOut.has(side.component) || pathLeftOut(parts.get(side.component) ?? null, side.path));
  for (const m of doc.mates) {
    if (m.suppressed || mateEnds(m).some(goesThroughLeftOut)) {
      mates.set(m.id, { status: 'suppressed' });
      continue;
    }
    const spec = specOf(m, parts);
    if (typeof spec === 'string') mates.set(m.id, { status: 'missing', message: spec });
    else specs.push(onBodies(spec, m, standing, null));
  }
  return { bodies, specs, mates, parts, standing };
}

/** A mate for the bodies its elements are on (`specOf` has each on its component, in the component's coordinates). `frame`: what the assembly's own planes are on. */
function onBodies(spec: MateSpec, m: Mate, standing: ReadonlyMap<Id, Standing>, frame: Standing | null): MateSpec {
  const where = (ref: MateRef) => (ref.component === null ? frame : standing.has(ref.component) ? standingOf(standing.get(ref.component)!, ref.path) : null);
  const end = (ref: MateRef, e: MateEnd): MateEnd => {
    const w = where(ref);
    return w ? { body: w.body, geom: w.on === IDENTITY ? e.geom : placed(e.geom, w.on) } : e;
  };
  const [a, b] = [where(m.a)?.on ?? IDENTITY, where(m.b)?.on ?? IDENTITY];
  return {
    ...spec,
    a: end(m.a, spec.a),
    b: end(m.b, spec.b),
    ...(spec.more ? { more: spec.more.map((e, i) => end(m.more![i]!, e)) } : {}),
    ...(spec.relative && (a !== IDENTITY || b !== IDENTITY) ? { relative: composePose(composePose(a, spec.relative), inverse(b)) } : {}),
  };
}

/**
 * The components of a flexible sub-assembly as bodies of their own, with its mates among them (ADR 0342). Those fixed in its file are on it (`frame`); when nothing in it is
 * fixed or held by its planes, its first component is, or the sub-assembly itself would be nowhere. `left`: where they were left (`Component.flexible`), by path. `hold`: all of
 * them are on it as they were left.
 */
function flexibleInside(sub: SubAssemblyPart, id: string, frame: Standing, framePose: Pose, left: ReadonlyMap<string, Pose>, path: readonly Id[], start: ReadonlyMap<Id, Pose> | undefined, root: Pose, bodies: SolverBody[], specs: MateSpec[], hold: boolean): Map<Id, { at: Standing; rest: Pose }> {
  const { doc, poses, parts } = sub.whole;
  const active = doc.components.filter((c) => !c.suppressed && poses.has(c.id));
  const gone = new Set(doc.components.filter((c) => c.suppressed).map((c) => c.id));
  const through = (r: MateRef) => r.component !== null && (gone.has(r.component) || pathLeftOut(parts.get(r.component) ?? null, r.path));
  const mates = doc.mates.filter((m) => !m.suppressed && !mateEnds(m).some(through));
  const held = active.some((c) => c.fixed) || mates.some((m) => mateEnds(m).some((r) => r.component === null));
  const inside = new Map<Id, { at: Standing; rest: Pose }>();
  const standing = new Map<Id, Standing>();
  for (const [i, c] of active.entries()) {
    const key = `${id}/${c.id}`;
    const rest = poses.get(c.id)!;
    const part = parts.get(c.id) ?? null;
    const own = [...path, c.id];
    let at: Standing;
    let pose: Pose;
    if (c.fixed || (!held && i === 0)) {
      at = { body: frame.body, on: composePose(frame.on, rest) };
      pose = composePose(framePose, rest);
    } else if (hold) {
      const was = left.get(own.join('/')); // in the coordinates of `root`, which is the component of the assembly: the frame of every `on`
      at = { body: frame.body, on: was ?? composePose(frame.on, rest) };
      pose = composePose(root, at.on);
    } else {
      const was = left.get(own.join('/'));
      pose = start?.get(key) ?? (was ? composePose(root, was) : composePose(framePose, rest));
      const extent = part ? extentOfSource(part) : null;
      bodies.push({ id: key, fixed: false, pose, ...(extent ? { pivot: extent.center, size: extent.size } : {}) });
      at = { body: key, on: IDENTITY };
    }
    if (c.flexible && part && isSubAssembly(part)) at.inside = flexibleInside(part, key, at, pose, left, own, start, root, bodies, specs, hold);
    inside.set(c.id, { at, rest });
    standing.set(c.id, at);
  }
  for (const m of mates) {
    const spec = specOf(m, parts);
    if (typeof spec === 'string') continue; // said where the sub-assembly is opened; its file's solve leaves it out as well
    const made = onBodies({ ...spec, id: `${id}/${m.id}` }, m, standing, frame);
    // between components that are both on the sub-assembly itself it is as its file has it
    if ([made.a, made.b, ...(made.more ?? [])].some((e) => e.body !== frame.body)) specs.push(made);
  }
  return inside;
}

/** A motion study swept (ADR 0301), with where the components of each sub-assembly are inside it (rigid: the same in every frame). */
export interface AssemblyMotion extends MotionSweep {
  inner?: Map<Id, InnerPoses>;
}

/**
 * Sweeps the motion study `studyId` of an assembly (ADR 0301 §3.4): its driving mate set from the study's start value to its end value, frame by
 * frame. A study that cannot run (not found, suppressed, its mate gone, suppressed, of another type or with an element not found, values that do
 * not read or are refused) throws a `MotionError` that says why; nothing is solved then.
 */
export function sweepAssemblyMotion(doc: AssemblyDoc, partOf: (componentId: Id) => MateSource | null, studyId: Id, options: MotionSweepOptions = {}): AssemblyMotion {
  const study = doc.motions?.find((m) => m.id === studyId);
  if (!study) throw new MotionError(t('motion.notFound', { id: studyId }));
  if (study.suppressed) throw new MotionError(t('motion.suppressed', { name: study.name }));
  const nameOf = (id: Id) => doc.mates.find((m) => m.id === id)?.name ?? id;
  const driver = study.driver;
  if (driver.kind === 'turn') {
    const problem = motionProblem(doc, study);
    if (problem) throw new MotionError(problem);
    let values: ReturnType<typeof motionValues>;
    try {
      values = motionValues(study);
    } catch (e) {
      rethrowTrap(e);
      throw new MotionError(e instanceof Error ? e.message : String(e));
    }
    const { bodies, specs, parts, standing } = assemblyProblem(doc, partOf, withInsideHeld(doc, partOf));
    const leftOut = new Set(doc.components.filter((c) => c.suppressed).map((c) => c.id));
    const ends: MateEnd[] = [];
    for (const [side, what] of [[driver.axis, t('motion.turnAxis')], [driver.a, t('motion.turnFrom')], [driver.b, t('motion.turnTo')]] as const) {
      if (side.component !== null && (leftOut.has(side.component) || pathLeftOut(parts.get(side.component) ?? null, side.path))) throw new MotionError(t('motion.turnSuppressed', { what }));
      const g = endGeometry(side, parts, what);
      if (typeof g === 'string') throw new MotionError(g);
      ends.push(endOnBody(side, g, standing));
    }
    const [axis, a, b] = ends as [MateEnd, MateEnd, MateEnd];
    return { ...sweepMotion(bodies, specs, { turn: { axis, a, b }, from: values.from, to: values.to }, { nameOf, ...options }), ...innerOf(parts) };
  }
  const mate = motionDriver(doc, { ...study, driver });
  if (typeof mate === 'string') throw new MotionError(mate);
  let values: ReturnType<typeof motionValues>;
  try {
    values = motionValues(study, mate);
  } catch (e) {
    rethrowTrap(e);
    throw new MotionError(e instanceof Error ? e.message : String(e));
  }
  const { bodies, specs, mates, parts } = assemblyProblem(doc, partOf, withInsideHeld(doc, partOf));
  const state = mates.get(mate.id);
  if (state && state.status !== 'ok') throw new MotionError(state.status === 'missing' || state.status === 'unsupported' ? state.message : t('motion.mateSuppressed', { name: mate.name }));
  return { ...sweepMotion(bodies, specs, { mate: mate.id, from: values.from, to: values.to }, { nameOf, ...options }), ...innerOf(parts) };
}

/**
 * The value a study's driver has where the components are (ADR 0301 §3.2, 「設為起點」「設為終點」): the driving mate's measured value (mm or radians), or
 * the turn's angle (radians, in (−π, π]). The driver need not be in the document yet (the study being edited); its mate must be. Throws a
 * `MotionError` saying why when it cannot be measured (the mate is gone, of another type, an element is not found, a component has no pose).
 */
export function motionDriverValue(doc: AssemblyDoc, partOf: (componentId: Id) => MateSource | null, driver: MotionStudy['driver'], poses: ReadonlyMap<Id, Pose>): number {
  const { parts, standing } = assemblyProblem(doc, partOf, poses);
  const leftOut = new Set(doc.components.filter((c) => c.suppressed).map((c) => c.id));
  let value: number | null;
  if (driver.kind === 'turn') {
    const sides = turnSidesProblem(doc, driver);
    if (sides) throw new MotionError(sides);
    const ends: MateEnd[] = [];
    for (const [side, what] of [[driver.axis, t('motion.turnAxis')], [driver.a, t('motion.turnFrom')], [driver.b, t('motion.turnTo')]] as const) {
      if (side.component !== null && (leftOut.has(side.component) || pathLeftOut(parts.get(side.component) ?? null, side.path))) throw new MotionError(t('motion.turnSuppressed', { what }));
      const g = endGeometry(side, parts, what);
      if (typeof g === 'string') throw new MotionError(g);
      ends.push(endOnBody(side, g, standing));
    }
    const [axis, a, b] = ends as [MateEnd, MateEnd, MateEnd];
    const problem = turnProblem(axis.geom, a.geom, b.geom, ANGLE_DRIVER_MARGIN);
    if (problem) throw new MotionError(problem);
    value = turnValue({ axis, a, b }, poses);
  } else {
    const mate = doc.mates.find((m) => m.id === driver.mate);
    if (!mate) throw new MotionError(t('motion.mateNotFound', { id: driver.mate }));
    if (!MOTION_DRIVER_TYPES.includes(mate.type)) throw new MotionError(t('motion.badDriverType', { type: mate.type }));
    if (mateEnds(mate).some((side) => side.component !== null && leftOut.has(side.component))) throw new MotionError(t('motion.mateSuppressed', { name: mate.name }));
    const spec = specOf(mate, parts);
    if (typeof spec === 'string') throw new MotionError(spec);
    value = driverValue(onBodies(spec, mate, standing, null), poses);
  }
  if (value === null || !Number.isFinite(value)) throw new MotionError(t('motion.noValue'));
  return value;
}

/**
 * A sub-assembly solved on its own and what a parent needs of it: the mates of its file hold inside it, then it is
 * rigid. `partOf` gives the part or sub-assembly of each of its components, as for `solveAssembly`.
 */
export function solveSubAssembly(doc: AssemblyDoc, partOf: (componentId: Id) => MateSource | null): { part: SubAssemblyPart; result: AssemblyResult } {
  const parts = new Map<Id, MateSource | null>();
  for (const c of doc.components) if (!c.suppressed) parts.set(c.id, partOf(c.id)); // once each: a sub-assembly's own parts are built when it is asked for
  const result = solveAssembly(doc, (id) => parts.get(id) ?? null, { explain: false }); // the assembly above only takes its poses
  const leftOut = new Set(doc.components.filter((c) => c.suppressed).map((c) => c.id));
  const settled = settledParts(doc, parts, result.poses);
  return { part: { kind: 'assembly', poses: result.poses, parts: settled, leftOut, whole: { doc, poses: result.poses, parts: settled } }, result };
}

/** Whether a mate element's path goes through a component that is suppressed somewhere down the sub-assemblies. */
function pathLeftOut(source: MateSource | null, path: readonly Id[] | undefined): boolean {
  let s = source;
  for (const id of path ?? []) {
    if (!s || !isSubAssembly(s)) return false;
    if (s.leftOut.has(id)) return true;
    s = s.parts.get(id) ?? null;
  }
  return false;
}

/** The geometry of one element of a mate (or of a study's turn), in its component's coordinates; `what` names it in a message. */
function endGeometry(side: MateRef, parts: ReadonlyMap<Id, MateSource | null>, what: string): MateGeometry | string {
  if (side.component === null) return mateGeometry(side.ref, null, what); // the assembly itself: its planes and origin
  return mateGeometryIn(side.ref, side.path, parts.get(side.component) ?? null, what);
}

/** An element of a component as an element of the body it is on. */
function endOnBody(ref: MateRef, geom: MateGeometry, standing: ReadonlyMap<Id, Standing>): MateEnd {
  const at = ref.component === null ? null : standing.get(ref.component);
  if (!at) return { body: ref.component, geom };
  const w = standingOf(at, ref.path);
  return { body: w.body, geom: placed(geom, w.on) };
}

function specOf(m: Mate, parts: ReadonlyMap<Id, MateSource | null>): MateSpec | string {
  const end = (side: Mate['a'], what: string) => endGeometry(side, parts, what);
  const a = end(m.a, '第一個元素');
  if (typeof a === 'string') return a;
  const b = end(m.b, '第二個元素');
  if (typeof b === 'string') return b;
  // the further elements of a width or symmetric mate (C15.9)
  const more: MateSpec['more'] = [];
  for (const [i, ref] of (m.more ?? []).entries()) {
    const g = end(ref, t('mate.moreElement', { n: i + 3 }));
    if (typeof g === 'string') return g;
    more.push({ body: ref.component, geom: g });
  }
  let value: number | undefined;
  let min: number | undefined;
  let max: number | undefined;
  let ratio: [number, number] | undefined;
  try {
    const read = m.type === 'angle' ? evalAngle : evalLength;
    if (m.value !== undefined) value = read(m.value);
    if (m.min !== undefined) min = read(m.min);
    if (m.max !== undefined) max = read(m.max);
    if (m.ratio) ratio = [evalNumber(m.ratio[0]), evalNumber(m.ratio[1])];
  } catch (e) {
    rethrowTrap(e);
    return e instanceof Error ? e.message : String(e);
  }
  return {
    id: m.id,
    type: m.type,
    a: { body: m.a.component, geom: a },
    b: { body: m.b.component, geom: b },
    ...(m.align ? { align: m.align } : {}),
    ...(value !== undefined ? { value } : {}),
    ...(m.flip ? { flip: true } : {}),
    ...(m.relative ? { relative: m.relative } : {}),
    ...(more.length > 0 ? { more } : {}),
    ...(min !== undefined ? { min } : {}),
    ...(max !== undefined ? { max } : {}),
    ...(ratio ? { ratio } : {}),
    ...(m.centered ? { centered: true } : {}),
  };
}

/**
 * The geometry of one element (A5.2): a default or reference plane, the origin, or a face, edge or
 * vertex found by persistent name. `part` null is the assembly itself (its planes and origin).
 */
export function mateGeometry(ref: Ref, part: MatePart | null, what = '元素'): MateGeometry | string {
  if (ref.kind === 'datum') {
    if (ref.name === 'origin') return { kind: 'point', point: [0, 0, 0] };
    const frame = isDatumPlaneName(ref.name) ? DATUM_PLANES[ref.name] : part?.frames.get(ref.name);
    return frame ? { kind: 'plane', origin: frame.origin, normal: frame.normal } : `${what}：找不到基準面 ${ref.name}`;
  }
  if (!part) return `${what}：組合件本身只能選基準面或原點`;
  const r = resolveRef(ref, part.names, part.topology);
  if (!r.ok) return `遺失參考：${what}「${ref.name}」找不到`;
  if (ref.kind === 'vertex') return { kind: 'point', point: part.topology.vertices[r.index]!.point };
  if (ref.kind === 'edge') return edgeMateGeometry(part.topology.edges[r.index]!) ?? `${what}：這條邊線不是直線或圓，不能用於結合`;
  const face = part.topology.faces[r.index]!;
  return faceMateGeometry(face) ?? `${what}：這種面（${face.surface}）不能用於結合`;
}

/**
 * The geometry of an element of a component, in the component's own coordinates. A part is as for `mateGeometry`. For a
 * sub-assembly the `path` leads through its components to the part the element is on, and the geometry is carried
 * out by the poses on the way (C15.4); without a path the element is the sub-assembly's own plane or origin.
 */
export function mateGeometryIn(ref: Ref, path: readonly Id[] | undefined, source: MateSource | null, what = '元素'): MateGeometry | string {
  if (!source) return t('subassembly.notLoaded', { what });
  if (!isSubAssembly(source)) return path && path.length > 0 ? t('subassembly.pathOnPart', { what }) : mateGeometry(ref, source, what);
  if (!path || path.length === 0) return mateGeometry(ref, null, what);
  const [first, ...rest] = path as [Id, ...Id[]];
  const pose = source.poses.get(first);
  if (!pose || !source.parts.has(first)) return t('subassembly.noComponent', { what, id: first });
  const inner = mateGeometryIn(ref, rest, source.parts.get(first) ?? null, what);
  return typeof inner === 'string' ? inner : placed(inner, pose);
}

/**
 * A component pattern's direction or axis found in the assembly (C15.13): one of its own axes, or the line an element of a component stands for (a
 * plane's normal, a straight edge, an axis) where `poseOf` has the component. Null when it cannot be found, and a face or edge only by its own name:
 * the pattern then has no copies and is reported. For components that are parts, from their rebuilt models (the app finds the same line in what its
 * worker sent it, `lineOf` in state/assembly.ts).
 */
export function patternLineOf(axis: PatternAxis, partOf: (componentId: Id) => MatePart | null, poseOf: (componentId: Id) => Pose | null): PatternLine | null {
  if (axis.kind === 'axis') return ASSEMBLY_AXES[axis.axis];
  const { component, path, ref } = axis.ref;
  if (path?.length) return null;
  const part = component === null ? null : partOf(component);
  const pose = component === null ? null : poseOf(component);
  if (component !== null && (!part || !pose)) return null;
  const names = ref.kind === 'face' ? part?.names.faces : ref.kind === 'edge' ? part?.names.edges : null;
  if (names && !names.includes(ref.name)) return null;
  const own = mateGeometry(ref, part);
  if (typeof own === 'string') return null;
  const g = pose ? placed(own, pose) : own;
  if (g.kind === 'plane') return { origin: g.origin, dir: g.normal };
  const line = axisOf(g);
  return line ? { origin: line.p, dir: line.d } : null;
}

/** The middle of a part or a sub-assembly and about its radius (see `extentOf`). */
function extentOfSource(s: MateSource): { center: Vec3; size: number } | null {
  if (!isSubAssembly(s)) return extentOf(s.topology);
  const spheres: { center: Vec3; size: number }[] = [];
  for (const [id, part] of s.parts) {
    const pose = s.poses.get(id);
    const extent = part && pose ? extentOfSource(part) : null;
    if (extent && pose) spheres.push({ center: composePose(pose, { position: extent.center, rotation: [0, 0, 0, 1] }).position, size: extent.size });
  }
  if (spheres.length === 0) return null;
  const center = spheres.reduce<Vec3>((c, p) => [c[0] + p.center[0] / spheres.length, c[1] + p.center[1] / spheres.length, c[2] + p.center[2] / spheres.length], [0, 0, 0]);
  return { center, size: Math.max(1, ...spheres.map((p) => Math.hypot(p.center[0] - center[0], p.center[1] - center[1], p.center[2] - center[2]) + p.size)) };
}

/** What a mate can use of a face: its plane, cylinder, cone or sphere; null for other surfaces. */
export function faceMateGeometry(face: FaceInfo): MateGeometry | null {
  const g = face.geometry;
  switch (g?.type) {
    case 'plane':
      return { kind: 'plane', origin: g.origin, normal: g.normal };
    case 'cylinder':
      return { kind: 'cylinder', origin: g.origin, axis: g.axis, radius: g.radius, convex: g.convex };
    case 'cone':
      return { kind: 'cone', apex: g.apex, axis: g.axis, halfAngle: g.halfAngle, convex: g.convex };
    case 'sphere':
      return { kind: 'sphere', center: g.center, radius: g.radius, convex: g.convex };
  }
  return null;
}

/** What a mate can use of an edge: its line or circle; null for other curves. */
export function edgeMateGeometry(edge: EdgeInfo): MateGeometry | null {
  const g = edge.geometry;
  if (g?.type === 'line') return { kind: 'line', origin: g.origin, dir: g.dir };
  if (g?.type === 'circle') return { kind: 'circle', center: g.center, normal: g.normal, radius: g.radius };
  return null;
}

/** The middle of a part and about its radius: where it turns about and how far its points travel. */
function extentOf(t: Topology): { center: Vec3; size: number } | null {
  const points = [...t.vertices.map((v) => v.point), ...t.faces.map((f) => f.center)];
  if (points.length === 0) return null;
  const lo: Vec3 = [Infinity, Infinity, Infinity];
  const hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, p[k]!);
      hi[k] = Math.max(hi[k]!, p[k]!);
    }
  }
  const center: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  return { center, size: Math.max(1, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2) };
}
