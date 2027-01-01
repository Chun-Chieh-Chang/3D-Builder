import { t } from '@3db/i18n';
import { assemblyIdsInUse, checkMate, nextInstance } from './assembly';
import { CommandError } from './commands';
import { countersFor, IdAllocator, type Id } from './ids';
import { innerPathKey } from './innerStates';
import { joinPath, relativePath } from './paths';
import { composePose, IDENTITY_ROTATION, relativePose } from './pose';
import type { AssemblyDoc, Component, FileRef, InnerState, Mate, MateRef, PatternAxis, Pose } from './schema';

/**
 * Changing what an assembly is made of (ADR 0340): a sub-assembly dissolved into it, components moved into or out of a sub-assembly, and components copied with
 * their mates. What is pure is here: the documents that come of it. No part moves: each is put where the mates have it now. A mate whose element has no
 * counterpart afterwards goes, and is named in `dropped`.
 */

const IDENTITY: Pose = { position: [0, 0, 0], rotation: [...IDENTITY_ROTATION] as Pose['rotation'] };
const inverse = (p: Pose): Pose => relativePose(p, IDENTITY);
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const isIdentity = (p: Pose): boolean => p.position.every((v) => Math.abs(v) < 1e-9) && p.rotation.slice(0, 3).every((v) => Math.abs(v) < 1e-12);

/** An element as it is reached afterwards, and where the component it was on is in the coordinates of the one it is on now (what a lock mate keeps is between the two). */
interface Reached {
  ref: MateRef;
  by: Pose;
}
type Reach = (ref: MateRef) => Reached | null;

const same = (ref: MateRef): Reached => ({ ref, by: IDENTITY });
const on = (ref: MateRef, component: Id | null, path: readonly Id[]): MateRef => {
  const { path: _p, ...rest } = ref;
  return { ...rest, component, ...(path.length > 0 ? { path: [...path] } : {}) };
};

/** The mate with its elements reached anew; null when one of them has no counterpart. */
export function reachMate(m: Mate, reach: Reach): Mate | null {
  const a = reach(m.a);
  const b = reach(m.b);
  const more = m.more?.map(reach);
  if (!a || !b || more?.some((r) => r === null)) return null;
  return {
    ...m,
    a: a.ref,
    b: b.ref,
    ...(more ? { more: more.map((r) => r!.ref) } : {}),
    // b seen from a, with both carried by other components now
    ...(m.relative ? { relative: composePose(composePose(a.by, m.relative), inverse(b.by)) } : {}),
  };
}

/** Everything of the document but its mates that names an element or a component. Patterns whose axis is gone go (named in the answer); so do explode steps with nothing left to move. */
function reachRest(doc: AssemblyDoc, reach: Reach, components: (id: Id) => readonly Id[]): string[] {
  const dropped: string[] = [];
  const axis = (a: PatternAxis | undefined): PatternAxis | null | undefined => {
    if (a?.kind !== 'ref') return a;
    const r = reach(a.ref);
    return r && r.ref.component !== null ? { kind: 'ref', ref: r.ref } : null;
  };
  if (doc.patterns) {
    doc.patterns = doc.patterns.flatMap((p) => {
      const [axis1, axis2] = [axis(p.axis1), axis(p.axis2)];
      if (axis1 === null || axis2 === null) {
        dropped.push(p.name);
        return [];
      }
      return [{ ...p, ...(axis1 ? { axis1 } : {}), ...(axis2 ? { axis2 } : {}) }];
    });
    if (doc.patterns.length === 0) delete doc.patterns;
  }
  for (const view of doc.explosions ?? []) {
    view.steps = view.steps.flatMap((s) => {
      const way = axis(s.axis);
      const moved = [...new Set(s.components.flatMap((id) => components(id)))];
      if (!way || moved.length === 0) {
        dropped.push(s.name);
        return [];
      }
      return [{ ...s, components: moved, axis: way }];
    });
  }
  // a study whose turn lost an element stays, and says so when it is run, as one whose mate was deleted does
  doc.motions = doc.motions?.map((m) => {
    const d = m.driver;
    return d.kind === 'turn' ? { ...m, driver: { ...d, axis: reach(d.axis)?.ref ?? d.axis, a: reach(d.a)?.ref ?? d.a, b: reach(d.b)?.ref ?? d.b } } : m;
  });
  if (!doc.motions) delete doc.motions;
  return dropped;
}

/** 「重合1」 as it is, or with the next number when the document has a mate of that name. */
function freeName(doc: AssemblyDoc, name: string): string {
  const used = new Set(doc.mates.map((m) => m.name));
  if (!used.has(name)) return name;
  const stem = name.replace(/\d+$/, '');
  let n = 1;
  while (used.has(`${stem}${n}`)) n++;
  return `${stem}${n}`;
}

/** Adds mates to a document, each with a new id and a name it has not; one that is not well formed there (both elements on one component now) is dropped. */
function addMates(doc: AssemblyDoc, mates: readonly { was: Mate; now: Mate | null }[], ids: IdAllocator): string[] {
  const dropped: string[] = [];
  for (const { was, now } of mates) {
    try {
      if (!now) throw new CommandError('');
      checkMate(doc, now);
      doc.mates.push({ ...now, id: ids.take('mate'), name: freeName(doc, now.name) });
    } catch (e) {
      if (!(e instanceof CommandError)) throw e;
      dropped.push(was.name);
    }
  }
  return dropped;
}

/** The document's entry for a file (its path as the document writes it), made when there is none. */
function fileEntry(doc: AssemblyDoc, file: FileRef, path: string, ids: IdAllocator): Id {
  const there = doc.files.find((f) => f.path === path);
  if (there) return there.id;
  const made = { ...clone(file), id: ids.take('file'), path };
  doc.files.push(made);
  return made.id;
}

/** A component of a file, with its own instance number while that is free. */
function numbered(doc: AssemblyDoc, file: Id, instance: number): number {
  return doc.components.some((c) => c.file === file && c.instance === instance) ? nextInstance(doc, file) : instance;
}

/** Leaves out the files no component uses any more; ids given out stay so. */
function tidyFiles(doc: AssemblyDoc): void {
  countersFor([...doc.files.map((f) => f.id), ...doc.components.map((c) => c.id), ...doc.mates.map((m) => m.id)], doc.idCounters);
  const used = new Set(doc.components.map((c) => c.file));
  doc.files = doc.files.filter((f) => used.has(f.id));
}

function setStates(doc: AssemblyDoc, states: readonly InnerState[]): void {
  const kept = states.filter((s) => s.hidden !== undefined || s.suppressed !== undefined || s.transparent !== undefined);
  if (kept.length > 0) doc.innerStates = kept;
  else delete doc.innerStates;
}

/** `over` has the last word on each flag. */
function mergedStates(under: readonly InnerState[], over: readonly InnerState[]): InnerState[] {
  const out = new Map(under.map((s) => [innerPathKey(s.path), s]));
  for (const s of over) out.set(innerPathKey(s.path), { ...out.get(innerPathKey(s.path)), ...s });
  return [...out.values()];
}

const FLAGS = ['hidden', 'suppressed', 'transparent'] as const;
/** The component with what is said of it from above, and what it gets from the sub-assembly it was in. */
function withFlags(c: Component, said: InnerState | undefined, within: Component | null): Component {
  const out = { ...c };
  for (const f of FLAGS) {
    if ((said?.[f] ?? !!c[f]) || (f !== 'suppressed' && within?.[f])) out[f] = true;
    else delete out[f];
  }
  return out;
}

export interface SubAssemblyNow {
  /** The sub-assembly's document as its file says, its paths relative to its own folder. */
  sub: AssemblyDoc;
  /** The folders of the assembly's file and of the sub-assembly's, in the project folder. */
  folder: string;
  subFolder: string;
  /** Where the sub-assembly is now in the assembly, and its components in it (their placements where there is none). */
  pose: Pose;
  inner: readonly { componentId: Id; placement: Pose }[];
  /** A flexible sub-assembly (ADR 0342): where its file has its components, which is what the mates that reach into it are counted from (`Mate.relative`). Left out: as `inner`. */
  rest?: readonly { componentId: Id; placement: Pose }[];
}

const innerPose = (now: SubAssemblyNow, c: Component): Pose => now.inner.find((p) => p.componentId === c.id)?.placement ?? c.placement;

function subComponent(doc: AssemblyDoc, id: Id): Component {
  const c = doc.components.find((x) => x.id === id);
  if (!c) throw new CommandError(t('subassembly.form.noComponent', { id }));
  if (c.suppressed) throw new CommandError(t('restructure.suppressed'));
  return c;
}

/** Why a sub-assembly cannot be dissolved (null: it can): it is not there, is suppressed, is empty, or a pattern repeats it. */
export function dissolveProblem(doc: AssemblyDoc, componentId: Id, sub: AssemblyDoc): string | null {
  const c = doc.components.find((x) => x.id === componentId);
  if (!c) return t('subassembly.form.noComponent', { id: componentId });
  if (c.suppressed) return t('restructure.suppressed');
  if (sub.components.length === 0) return t('restructure.empty');
  const p = doc.patterns?.find((x) => x.seed === componentId);
  return p ? t('restructure.pattern', { name: p.name }) : null;
}

/**
 * The assembly with the components of a sub-assembly in its place, and the mates among them. A component fixed in the sub-assembly stays fixed when that was fixed;
 * when it was not, the ones that were fixed in it are locked to each other, so that they still move as one. Mates to the sub-assembly's own planes and origin have
 * no counterpart, unless it was fixed at the origin: they go. Its own patterns, exploded views and studies were never shown here and stay in its file.
 */
export function dissolveSubAssembly(before: AssemblyDoc, componentId: Id, now: SubAssemblyNow): { doc: AssemblyDoc; components: Id[]; dropped: string[] } {
  const problem = dissolveProblem(before, componentId, now.sub);
  if (problem) throw new CommandError(problem);
  const doc = clone(before);
  const ids = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc));
  const at = doc.components.findIndex((c) => c.id === componentId);
  const [stood] = doc.components.splice(at, 1) as [Component];
  const atFrame = stood.fixed && isIdentity(now.pose);
  const members = now.sub.components;
  const fresh = new Map(members.map((c) => [c.id, ids.take('comp')]));
  const poses = new Map(members.map((c) => [c.id, innerPose(now, c)]));
  const rest = new Map(members.map((c) => [c.id, now.rest?.find((p) => p.componentId === c.id)?.placement ?? poses.get(c.id)!]));
  const base = members.find((c) => !c.suppressed);
  const anchored = members.some((c) => c.fixed);
  const said = new Map((doc.innerStates ?? []).filter((s) => s.path[0] === componentId && s.path.length === 2).map((s) => [s.path[1]!, s]));
  const made: Component[] = [];
  for (const c of members) {
    const file = now.sub.files.find((f) => f.id === c.file);
    if (!file) throw new CommandError(t('restructure.noFile', { file: c.file }));
    const entry = fileEntry(doc, file, relativePath(now.folder, joinPath(now.subFolder, file.path)), ids);
    const placed: Component = {
      ...withFlags(c, said.get(c.id), stood),
      id: fresh.get(c.id)!,
      file: entry,
      instance: numbered(doc, entry, c.instance),
      fixed: stood.fixed && (c.fixed || (!anchored && c === base)),
      placement: composePose(now.pose, poses.get(c.id)!),
    };
    // a flexible sub-assembly in a flexible one stays as it was left here
    const own = (stood.flexible ?? []).find((p) => p.path.length === 1 && p.path[0] === c.id)?.placement ?? rest.get(c.id)!;
    const left = (stood.flexible ?? []).filter((p) => p.path.length > 1 && p.path[0] === c.id).map((p) => ({ path: p.path.slice(1), placement: relativePose(own, p.placement) }));
    if (placed.flexible && left.length > 0) placed.flexible = left;
    doc.components.push(placed); // counted among the instances of its file
    made.push(placed);
  }
  doc.components = doc.components.filter((c) => !made.includes(c));
  doc.components.splice(at, 0, ...made);

  // the elements the assembly reached through the sub-assembly, and the ones of its own mates
  const outside: Reach = (ref) => {
    if (ref.component !== componentId) return same(ref);
    const [first, ...below] = ref.path ?? [];
    const c = first === undefined ? undefined : fresh.get(first);
    if (c) return { ref: on(ref, c, below), by: inverse(rest.get(first!)!) };
    return first === undefined && atFrame ? { ref: on(ref, null, []), by: IDENTITY } : null;
  };
  const inside: Reach = (ref) => {
    if (ref.component === null) return atFrame ? same(ref) : null;
    const c = fresh.get(ref.component);
    return c ? same(on(ref, c, ref.path ?? [])) : null;
  };
  const dropped: string[] = [];
  doc.mates = doc.mates.flatMap((m) => {
    const next = reachMate(m, outside);
    try {
      if (!next) throw new CommandError('');
      checkMate(doc, next);
      return [next];
    } catch (e) {
      if (!(e instanceof CommandError)) throw e;
      dropped.push(m.name);
      return [];
    }
  });
  dropped.push(...addMates(doc, now.sub.mates.map((m) => ({ was: m, now: reachMate(m, inside) })), ids));
  if (!stood.fixed) {
    const [first, ...others] = members.filter((c) => c.fixed && !c.suppressed);
    const origin = (c: Component): MateRef => ({ component: fresh.get(c.id)!, ref: { kind: 'datum', name: 'origin' } });
    for (const c of others) {
      const lock: Mate = { id: '', name: t('restructure.lockName', { n: 1 }), type: 'lock', a: origin(first!), b: origin(c), relative: relativePose(poses.get(first!.id)!, poses.get(c.id)!), suppressed: false };
      addMates(doc, [{ was: lock, now: lock }], ids);
    }
  }
  dropped.push(...reachRest(doc, outside, (id) => (id === componentId ? made.map((c) => c.id) : [id])));
  const below = (s: InnerState, path: readonly Id[]): InnerState[] => {
    const c = fresh.get(path[0]!);
    return c && path.length > 1 ? [{ ...s, path: [c, ...path.slice(1)] }] : [];
  };
  setStates(doc, [
    ...(doc.innerStates ?? []).filter((s) => s.path[0] !== componentId),
    ...mergedStates((now.sub.innerStates ?? []).flatMap((s) => below(s, s.path)), (doc.innerStates ?? []).filter((s) => s.path[0] === componentId).flatMap((s) => below(s, s.path.slice(1)))),
  ]);
  countersFor([componentId], doc.idCounters);
  tidyFiles(doc);
  return { doc, components: made.map((c) => c.id), dropped };
}

/** Something has to stay where it is in a sub-assembly; when what held the others is gone, the first one does. */
function anchor(sub: AssemblyDoc): void {
  const first = sub.components.find((c) => !c.suppressed);
  if (first && !sub.components.some((c) => c.fixed)) first.fixed = true;
}

function patternOf(doc: AssemblyDoc, ids: ReadonlySet<Id>): string | null {
  const uses = (a: PatternAxis | undefined) => a?.kind === 'ref' && a.ref.component !== null && ids.has(a.ref.component);
  const p = doc.patterns?.find((x) => ids.has(x.seed) || uses(x.axis1) || uses(x.axis2));
  return p ? t('subassembly.form.pattern', { name: p.name }) : null;
}

/**
 * Components of the assembly moved into one of its sub-assemblies: both documents. Mates with every element on them or in the sub-assembly go with them; the
 * others reach them through it. When one of them was fixed, the sub-assembly is fixed where it is. `poses`: where the components are now.
 */
export function moveIntoSubAssembly(before: AssemblyDoc, componentIds: readonly Id[], target: Id, now: SubAssemblyNow, poses: readonly { componentId: Id; placement: Pose }[]): { doc: AssemblyDoc; sub: AssemblyDoc; components: Id[]; dropped: string[] } {
  const into = subComponent(before, target);
  if (into.flexible) throw new CommandError(t('restructure.flexible'));
  const moving = new Set(componentIds);
  if (moving.size === 0 || moving.has(target)) throw new CommandError(t('restructure.nothing'));
  for (const id of moving) subComponent(before, id);
  const problem = patternOf(before, moving);
  if (problem) throw new CommandError(problem);
  const doc = clone(before);
  const sub = clone(now.sub);
  const ids = new IdAllocator(sub.idCounters, assemblyIdsInUse(sub));
  const placed = new Map(sub.components.map((c) => [c.id, innerPose(now, c)]));
  for (const c of sub.components) c.placement = clone(placed.get(c.id)!);
  const members = doc.components.filter((c) => moving.has(c.id));
  const local = new Map(members.map((c) => [c.id, relativePose(now.pose, poses.find((p) => p.componentId === c.id)?.placement ?? c.placement)]));
  const fresh = new Map(members.map((c) => [c.id, ids.take('comp')]));
  const anchored = members.some((c) => c.fixed);
  for (const c of members) {
    const file = doc.files.find((f) => f.id === c.file)!;
    const entry = fileEntry(sub, file, relativePath(now.subFolder, joinPath(now.folder, file.path)), ids);
    sub.components.push({ ...c, id: fresh.get(c.id)!, file: entry, instance: numbered(sub, entry, c.instance), placement: local.get(c.id)! });
  }
  anchor(sub);
  doc.components = doc.components.filter((c) => !moving.has(c.id));
  const stands = doc.components.find((c) => c.id === target)!;
  stands.placement = clone(now.pose);
  stands.fixed = into.fixed || anchored;

  const lies = (r: MateRef) => r.component !== null && (moving.has(r.component) || r.component === target);
  const inside: Reach = (ref) => {
    if (ref.component !== target) return same(on(ref, fresh.get(ref.component!)!, ref.path ?? []));
    const [first, ...rest] = ref.path ?? [];
    if (first === undefined) return same(on(ref, null, []));
    return placed.has(first) ? { ref: on(ref, first, rest), by: inverse(placed.get(first)!) } : null;
  };
  const through: Reach = (ref) => (ref.component !== null && moving.has(ref.component) ? { ref: on(ref, target, [fresh.get(ref.component)!, ...(ref.path ?? [])]), by: local.get(ref.component)! } : same(ref));
  const refs = (m: Mate) => [m.a, m.b, ...(m.more ?? [])];
  const going = doc.mates.filter((m) => refs(m).every(lies) && refs(m).some((r) => moving.has(r.component!)));
  doc.mates = doc.mates.filter((m) => !going.includes(m)).map((m) => reachMate(m, through)!);
  const dropped = addMates(sub, going.map((m) => ({ was: m, now: reachMate(m, inside) })), ids);
  dropped.push(...reachRest(doc, through, (id) => [moving.has(id) ? target : id]));
  const states = doc.innerStates ?? [];
  setStates(sub, [...(sub.innerStates ?? []), ...states.filter((s) => moving.has(s.path[0]!)).map((s) => ({ ...s, path: [fresh.get(s.path[0]!)!, ...s.path.slice(1)] }))]);
  setStates(doc, states.filter((s) => !moving.has(s.path[0]!)));
  countersFor([...moving, ...going.map((m) => m.id)], doc.idCounters);
  tidyFiles(doc);
  tidyFiles(sub);
  return { doc, sub, components: [...fresh.values()], dropped };
}

/**
 * Components of a sub-assembly moved up into the assembly: both documents. The mates they had in the sub-assembly go with them, the other elements reached through it.
 * The other uses of the same sub-assembly file lose the components too; what the assembly's mates did with them there is dropped.
 */
export function moveOutOfSubAssembly(before: AssemblyDoc, target: Id, componentIds: readonly Id[], now: SubAssemblyNow): { doc: AssemblyDoc; sub: AssemblyDoc; components: Id[]; dropped: string[] } {
  const from = subComponent(before, target);
  if (from.flexible) throw new CommandError(t('restructure.flexible'));
  const moving = new Set(componentIds);
  if (moving.size === 0) throw new CommandError(t('restructure.nothing'));
  for (const id of moving) if (!now.sub.components.some((c) => c.id === id)) throw new CommandError(t('subassembly.form.noComponent', { id }));
  if (now.sub.components.every((c) => moving.has(c.id))) throw new CommandError(t('restructure.allOut'));
  const problem = patternOf(now.sub, moving);
  if (problem) throw new CommandError(problem);
  const doc = clone(before);
  const sub = clone(now.sub);
  const ids = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc));
  const placed = new Map(sub.components.map((c) => [c.id, innerPose(now, c)]));
  for (const c of sub.components) c.placement = clone(placed.get(c.id)!);
  const members = sub.components.filter((c) => moving.has(c.id));
  const fresh = new Map(members.map((c) => [c.id, ids.take('comp')]));
  const others = new Set(doc.components.filter((c) => c.file === from.file && c.id !== target).map((c) => c.id));
  const states = doc.innerStates ?? [];
  const made = members.map((c): Component => {
    const file = sub.files.find((f) => f.id === c.file)!;
    const entry = fileEntry(doc, file, relativePath(now.folder, joinPath(now.subFolder, file.path)), ids);
    const said = states.find((s) => s.path.length === 2 && s.path[0] === target && s.path[1] === c.id);
    const placedHere = { ...withFlags(c, said, from), id: fresh.get(c.id)!, file: entry, instance: numbered(doc, entry, c.instance), fixed: c.fixed && from.fixed, placement: composePose(now.pose, placed.get(c.id)!) };
    doc.components.push(placedHere);
    return placedHere;
  });
  doc.components = doc.components.filter((c) => !made.includes(c));
  doc.components.splice(doc.components.findIndex((c) => c.id === target) + 1, 0, ...made);
  sub.components = sub.components.filter((c) => !moving.has(c.id));
  anchor(sub);

  const outside: Reach = (ref) => {
    const [first, ...rest] = ref.path ?? [];
    if (ref.component === null || first === undefined || !moving.has(first)) return same(ref);
    if (others.has(ref.component)) return null;
    return ref.component === target ? { ref: on(ref, fresh.get(first)!, rest), by: inverse(placed.get(first)!) } : same(ref);
  };
  const up: Reach = (ref) => {
    if (ref.component === null) return same(on(ref, target, []));
    const c = fresh.get(ref.component);
    return c ? same(on(ref, c, ref.path ?? [])) : { ref: on(ref, target, [ref.component, ...(ref.path ?? [])]), by: placed.get(ref.component)! };
  };
  const dropped: string[] = [];
  doc.mates = doc.mates.flatMap((m) => {
    const next = reachMate(m, outside);
    try {
      if (!next) throw new CommandError('');
      checkMate(doc, next);
      return [next];
    } catch (e) {
      if (!(e instanceof CommandError)) throw e;
      dropped.push(m.name);
      return [];
    }
  });
  const going = sub.mates.filter((m) => [m.a, m.b, ...(m.more ?? [])].some((r) => r.component !== null && moving.has(r.component)));
  sub.mates = sub.mates.filter((m) => !going.includes(m));
  dropped.push(...addMates(doc, going.map((m) => ({ was: m, now: reachMate(m, up) })), ids));
  dropped.push(...reachRest(doc, outside, (id) => (id === target ? [target, ...fresh.values()] : [id])));
  const gone = new Set([target, ...others]);
  const ownStates = sub.innerStates ?? [];
  const renamed = (s: InnerState, path: readonly Id[]): InnerState => ({ ...s, path: [fresh.get(path[0]!)!, ...path.slice(1)] });
  setStates(doc, [
    ...states.filter((s) => !(gone.has(s.path[0]!) && moving.has(s.path[1]!))),
    ...mergedStates(ownStates.filter((s) => moving.has(s.path[0]!)).map((s) => renamed(s, s.path)), states.filter((s) => s.path[0] === target && moving.has(s.path[1]!) && s.path.length > 2).map((s) => renamed(s, s.path.slice(1)))),
  ]);
  setStates(sub, ownStates.filter((s) => !moving.has(s.path[0]!)));
  for (const view of sub.explosions ?? []) {
    view.steps = view.steps.map((s) => ({ ...s, components: s.components.filter((id) => !moving.has(id)) })).filter((s) => s.components.length > 0 && !(s.axis.kind === 'ref' && moving.has(s.axis.ref.component ?? '')));
  }
  countersFor([...moving, ...going.map((m) => m.id)], sub.idCounters);
  tidyFiles(sub);
  tidyFiles(doc);
  return { doc, sub, components: [...fresh.values()], dropped };
}

/** What becomes of one of the mates of the copied components with the rest of the assembly: made again with the same elements, with another one in place of the outside one, or not made. */
export interface CopyMate {
  mateId: Id;
  outside?: MateRef;
  value?: string;
}

/** The mates of the components to be copied that have an element elsewhere, and that element when there is one only (it can be another for the copy). */
export function outsideMates(doc: AssemblyDoc, componentIds: readonly Id[]): { mate: Mate; outside: MateRef | null }[] {
  const ids = new Set(componentIds);
  return doc.mates.flatMap((mate) => {
    const refs = [mate.a, mate.b, ...(mate.more ?? [])];
    const out = refs.filter((r) => r.component === null || !ids.has(r.component));
    return out.length === 0 || out.length === refs.length ? [] : [{ mate, outside: out.length === 1 && mate.type !== 'lock' ? out[0]! : null }];
  });
}

/**
 * Copies of components with their mates (ADR 0340): the mates among them again among the copies, and those with the rest of the assembly as `mates` says (one it does
 * not name is not made). `placements`: where the copies start from. A copy is not fixed, or its mates could not place it.
 */
export function copyWithMates(before: AssemblyDoc, componentIds: readonly Id[], mates: readonly CopyMate[], placements: readonly { componentId: Id; placement: Pose }[]): { doc: AssemblyDoc; components: Id[] } {
  const chosen = new Set(componentIds);
  if (chosen.size === 0) throw new CommandError(t('restructure.nothing'));
  for (const id of chosen) subComponent(before, id);
  const doc = clone(before);
  const ids = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc));
  const members = doc.components.filter((c) => chosen.has(c.id));
  const fresh = new Map(members.map((c) => [c.id, ids.take('comp')]));
  for (const c of members) doc.components.push({ ...clone(c), id: fresh.get(c.id)!, instance: nextInstance(doc, c.file), fixed: false, placement: clone(placements.find((p) => p.componentId === c.id)?.placement ?? c.placement) });
  const copied: Reach = (ref) => same(ref.component !== null && chosen.has(ref.component) ? on(ref, fresh.get(ref.component)!, ref.path ?? []) : ref);
  const outside = new Map(outsideMates(before, componentIds).map((o) => [o.mate.id, o]));
  for (const m of before.mates) {
    const refs = [m.a, m.b, ...(m.more ?? [])];
    const inside = refs.every((r) => r.component !== null && chosen.has(r.component));
    const how = mates.find((x) => x.mateId === m.id);
    if (!inside && !how) continue;
    const other = how?.outside;
    if (other && !outside.get(m.id)?.outside) throw new CommandError(t('restructure.noOther', { name: m.name }));
    const made = reachMate(m, (ref) => (other && !(ref.component !== null && chosen.has(ref.component)) ? same(other) : copied(ref)))!;
    const next = { ...made, id: ids.take('mate'), name: freeName(doc, m.name), ...(how?.value !== undefined ? { value: how.value } : {}) };
    checkMate(doc, next);
    doc.mates.push(next);
  }
  setStates(doc, [...(doc.innerStates ?? []), ...(doc.innerStates ?? []).filter((s) => chosen.has(s.path[0]!)).map((s) => ({ ...s, path: [fresh.get(s.path[0]!)!, ...s.path.slice(1)] }))]);
  tidyFiles(doc);
  return { doc, components: [...fresh.values()] };
}
