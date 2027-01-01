import { current, produce, type Draft } from 'immer';
import { t } from '@3db/i18n';
import { countersFor, IdAllocator, type Id } from './ids';
import { CommandError } from './commands';
import { isDatumPlaneName } from './datums';
import { evalAngle, evalLength, evalNumber, ExprError } from './expr';
import { isFilePath, joinPath, normalizePath, relativePath } from './paths';
import { colorOk } from './materials';
import { isValidPose } from './pose';
import { componentPatternProblem } from './componentPatterns';
import { activeExplosion, explodeStepProblem } from './explosion';
import { formSubAssembly } from './subAssembly';
import { copyWithMates, dissolveSubAssembly, moveIntoSubAssembly, moveOutOfSubAssembly, type CopyMate, type SubAssemblyNow } from './restructure';
import { motionProblem } from './motion';
import { innerPathKey, innerPathOk } from './innerStates';
import { ASSEMBLY_SCHEMA_VERSION, type AssemblyDoc, type Component, type ComponentPattern, type ExplodeStep, type ExplodeView, type FileLink, type FileRef, type InnerPlacement, type InnerState, type Mate, type MateRef, type MateType, type MotionStudy, type Pose } from './schema';

/**
 * Assembly commands (B7.1): the only way to change an assembly document. As with parts, new objects
 * carry their ids, so applying a command is a pure function.
 */
export type AssemblyCommand =
  /** Inserts a component (C15.1), together with its file when the assembly does not use that file yet. */
  | { type: 'insertComponent'; component: Component; file?: FileRef }
  /**
   * Fixes components, or lets them move. A fixed component is held at its placement, which a mate does not change: what fixes one where the
   * mates have put it gives the places shown as `placements`, in the same step, or it goes back to where it was before it was mated.
   */
  | { type: 'setFixed'; componentIds: Id[]; value: boolean; placements?: { componentId: Id; placement: Pose }[] }
  /**
   * Hides, suppresses or makes see-through some components (C15.5). Hidden: not shown, still solved. Suppressed: left out of
   * the assembly (not solved, not exported, their mates suppressed). Transparent: display only. `false` clears the flag,
   * so a component with none writes none.
   */
  | { type: 'setComponentState'; componentIds: Id[]; state: ComponentState; value: boolean }
  /** Where components are placed (C15.3): one step for all of them, e.g. every part a drag moved. */
  /**
   * Hides, suppresses or makes see-through components inside sub-assemblies, in this assembly only (ADR 0338); `path`: the sub-assembly's component, then down to the component.
   * `null` goes back to what the sub-assembly's file says. Whether the files have such a component is not checked here. One undo step for all of them.
   */
  | { type: 'setInnerStates'; states: { path: Id[]; hidden?: boolean | null; suppressed?: boolean | null; transparent?: boolean | null }[] }
  /** Where components are now. `inner`: where the components of a flexible sub-assembly are inside it (ADR 0342). */
  | { type: 'setPlacements'; placements: { componentId: Id; placement: Pose; inner?: InnerPlacement[] }[] }
  /** Sub-assemblies whose components may move here, or that are rigid again (and then as their file has them) (ADR 0342). */
  | { type: 'setFlexible'; componentIds: Id[]; value: boolean }
  /**
   * Points a file entry at another file (B9.4): a part file renamed, moved, or saved in another form.
   * Every component of the file follows. When the assembly already uses that file, its components
   * join that entry, renumbered where their instance numbers are taken.
   */
  | { type: 'relinkFile'; fileId: Id; path: string }
  /**
   * Sets how the assembly follows a file (B4.4, ADR 0274 §5): `linked` follows the file as it changes,
   * `locked` keeps the part as it was last built until the user asks for the newer file, `detached` no
   * longer reads the file. `lastKnownHash` records what the file was when the state was set.
   */
  | { type: 'setFileLink'; fileId: Id; state: 'linked' | 'locked' | 'detached'; lastKnownHash?: string; at?: number }
  /**
   * The colors of parts in this assembly (ADR 0335), by file path as in `FileRef`; `null` takes the color away. A part inside a sub-assembly is named the
   * same way, so whether the assembly uses the file is not checked here. One undo step for all of them.
   */
  | { type: 'setPartColors'; colors: { path: string; color: string | null }[] }
  /** Deletes components and the mates on them (as SolidWorks does). Files no component uses any more go too; all their ids stay issued. */
  | { type: 'deleteComponents'; componentIds: Id[] }
  /** Adds a mate at the end of the mates folder (C15.8). */
  | { type: 'insertMate'; mate: Mate }
  | { type: 'insertMates'; mates: Mate[] }
  /** Replaces a mate's definition, e.g. from its PropertyManager (C15.12). */
  | { type: 'setMate'; mate: Mate }
  | { type: 'deleteMates'; mateIds: Id[] }
  | { type: 'setMatesSuppressed'; mateIds: Id[]; value: boolean }
  /** Adds a pattern or mirror of a component (C15.13): the definition only, the instances are derived. */
  | { type: 'insertPattern'; pattern: ComponentPattern }
  | { type: 'setPattern'; pattern: ComponentPattern }
  | { type: 'deletePatterns'; patternIds: Id[] }
  /** The steps of the exploded view (C15.14): the definition only; no pose changes. */
  | { type: 'insertExplodeStep'; step: ExplodeStep }
  | { type: 'setExplodeStep'; step: ExplodeStep }
  | { type: 'deleteExplodeSteps'; stepIds: Id[] }
  /** Puts a step at another place in the list (they add up, so the order only matters for how they are read). */
  | { type: 'moveExplodeStep'; stepId: Id; to: number }
  /** The exploded views (v7): a new one (it becomes the active one), another name, one deleted (the first left becomes active when it was), another one shown. */
  | { type: 'insertExplosion'; explosion: ExplodeView }
  | { type: 'renameExplosion'; explosionId: Id; name: string }
  | { type: 'deleteExplosion'; explosionId: Id }
  | { type: 'setActiveExplosion'; explosionId: Id }
  /**
   * Motion studies (ADR 0301): a new one at the end, one replaced (its name, driver, values or suppression), some deleted. A study refers to its
   * driving mate by id; deleting that mate leaves the study, which then reports the mate missing when it is run.
   */
  | { type: 'insertMotion'; motion: MotionStudy }
  | { type: 'setMotion'; motion: MotionStudy }
  | { type: 'deleteMotions'; motionIds: Id[] }
  /**
   * Forms a sub-assembly (E-3): the components go into a new assembly file (written by the caller), and the assembly keeps one component for it at the origin, with the
   * mates that reach into it now going through it. `placements` is where each of the components is (the sub-assembly starts from it). See `formSubAssembly`.
   */
  | { type: 'formSubAssembly'; componentIds: Id[]; file: FileRef; componentId: Id; placements: { componentId: Id; placement: Pose }[] }
  /** Puts the components of a sub-assembly in its place (ADR 0340); its file stays as it is. See `dissolveSubAssembly`. */
  | { type: 'dissolveSubAssembly'; componentId: Id; now: SubAssemblyNow }
  /** Moves components into a sub-assembly of the assembly, or out of one. `path`: its file in the project folder, which changes too (`editedFiles`). */
  | { type: 'moveIntoSubAssembly'; componentIds: Id[]; target: Id; path: string; now: SubAssemblyNow; poses: { componentId: Id; placement: Pose }[] }
  | { type: 'moveOutOfSubAssembly'; componentIds: Id[]; target: Id; path: string; now: SubAssemblyNow }
  /** Copies components with their mates (ADR 0340). See `copyWithMates`. */
  | { type: 'copyComponents'; componentIds: Id[]; mates: CopyMate[]; placements: { componentId: Id; placement: Pose }[] }
  /** Puts another file in place of the one some components use; the other components of that file keep it. Their mates stay, and are found by name in the new file. */
  | { type: 'replaceComponents'; componentIds: Id[]; path: string };

/** The flags of a component (C15.5). */
export type ComponentState = 'hidden' | 'suppressed' | 'transparent';

export function createEmptyAssembly(): AssemblyDoc {
  return { kind: 'assembly', schemaVersion: ASSEMBLY_SCHEMA_VERSION, files: [], components: [], mates: [], properties: {}, idCounters: {} };
}

export function assemblyIdsInUse(doc: AssemblyDoc): Id[] {
  return [...doc.files.map((f) => f.id), ...doc.components.map((c) => c.id), ...doc.mates.map((m) => m.id), ...(doc.patterns ?? []).map((p) => p.id), ...(doc.explosions ?? []).flatMap((v) => [v.id, ...v.steps.map((s) => s.id)]), ...(doc.motions ?? []).map((m) => m.id)];
}

const MATE_TYPES: MateType[] = ['coincident', 'parallel', 'perpendicular', 'tangent', 'concentric', 'lock', 'distance', 'angle', 'width', 'symmetric', 'gear', 'rack', 'screw', 'hinge', 'slot', 'universal'];
/** The mates that keep the relative pose of their two components when they were made. */
const WITH_RELATIVE: readonly MateType[] = ['lock', 'gear', 'rack', 'screw', 'universal'];
/** What a mate's element can be (a body is never one). */
const MATE_REF_KINDS: readonly string[] = ['face', 'edge', 'vertex', 'datum'];

/** Every element a mate joins: the two, and the further ones of a width or symmetric mate (C15.9). */
export const mateEnds = (m: Mate): MateRef[] => [m.a, m.b, ...(m.more ?? [])];

/** What a mate needs to be well formed; whether it can hold is for the solver. */
export function checkMate(doc: AssemblyDoc, m: Mate): void {
  if (!m.name.trim()) throw new CommandError('名稱不可空白');
  if (!MATE_TYPES.includes(m.type)) throw new CommandError(`不明的結合類型：${m.type}`);
  for (const end of mateEnds(m)) {
    if (end.component !== null && !doc.components.some((c) => c.id === end.component)) throw new CommandError(`找不到零組件：${end.component}`);
    if (end.component === null && (end.ref.kind !== 'datum' || !/^(plane:(front|top|right)|origin)$/.test(end.ref.name))) {
      throw new CommandError('組合件本身只能選基準面或原點');
    }
    if (!end.ref.name) throw new CommandError('請選擇兩個要結合的元素');
    // a component's element is a face, an edge, a vertex, or one of its datums: its origin, a default plane, or a reference plane by its feature id
    // (whether that feature is there is for the solver: the part file is not read here). A body, or "plane:back", is never one.
    if (!MATE_REF_KINDS.includes(end.ref.kind)) throw new CommandError(t('mate.badRefKind', { kind: String(end.ref.kind) }));
    if (end.ref.kind === 'datum' && end.ref.name.startsWith('plane:') && !isDatumPlaneName(end.ref.name)) throw new CommandError(t('mate.badDatum', { name: end.ref.name }));
    // Whether the component is a sub-assembly, and the path leads to a part in it, is for the solver: the file is not read here.
    if (end.path !== undefined) {
      if (end.component === null) throw new CommandError(t('subassembly.pathNeedsComponent'));
      if (end.path.length === 0 || end.path.some((id) => typeof id !== 'string' || id === '')) throw new CommandError(t('subassembly.badPath'));
    }
  }
  if (m.a.component === m.b.component) throw new CommandError('結合的兩個元素必須在不同的零組件上');
  if (m.align !== undefined && m.align !== 'aligned' && m.align !== 'antiAligned') throw new CommandError('對齊方式無效');
  // width and symmetric mates have more elements, the others have none (C15.9)
  const more = m.more?.length ?? 0;
  if (m.type === 'width') {
    if (more !== 2) throw new CommandError(t('mate.widthNeedsFour'));
    if (m.more![0]!.component !== m.a.component || m.more![1]!.component !== m.b.component) throw new CommandError(t('mate.widthSameComponent'));
  } else if (m.type === 'symmetric') {
    if (more !== 1) throw new CommandError(t('mate.symmetricNeedsPlane'));
  } else if (m.type === 'hinge') {
    if (more !== 2) throw new CommandError(t('mate.hingeNeedsFour'));
    if (m.more![0]!.component !== m.a.component || m.more![1]!.component !== m.b.component) throw new CommandError(t('mate.hingeSameComponent'));
  } else if (m.type === 'slot') {
    if (more !== 1) throw new CommandError(t('mate.slotNeedsThree'));
    if (m.more![0]!.component !== m.a.component) throw new CommandError(t('mate.slotSameComponent'));
  } else if (m.more !== undefined) throw new CommandError(t('mate.noMore'));
  if ((m.min !== undefined || m.max !== undefined) && m.type !== 'distance' && m.type !== 'angle') throw new CommandError(t('mate.limitOnlyDistanceAngle'));
  if (m.type === 'distance' || m.type === 'angle') {
    if (m.value === undefined) throw new CommandError(`${m.type === 'distance' ? '距離' : '角度'}結合需要數值`);
    let v: number;
    try {
      v = m.type === 'distance' ? evalLength(m.value) : evalAngle(m.value);
    } catch (e) {
      throw new CommandError(e instanceof ExprError ? e.message : String(e));
    }
    if (m.type === 'distance' && !(v >= 0)) throw new CommandError(`距離不可為負：「${m.value}」`);
    if (m.type === 'angle' && !(v >= 0 && v <= Math.PI + 1e-12)) throw new CommandError(`角度必須在 0° 到 180° 之間：「${m.value}」`);
    // the limits (C15.9): numbers of the same kind, the least not above the greatest, and the value between them
    const limit = (e: string | undefined): number | undefined => {
      if (e === undefined) return undefined;
      try {
        return m.type === 'distance' ? evalLength(e) : evalAngle(e);
      } catch (err) {
        throw new CommandError(err instanceof ExprError ? err.message : String(err));
      }
    };
    const lo = limit(m.min);
    const hi = limit(m.max);
    if (lo !== undefined && !(lo >= 0)) throw new CommandError(t('mate.limitNegative', { value: String(m.min) }));
    if (m.type === 'angle' && hi !== undefined && !(hi <= Math.PI + 1e-12)) throw new CommandError(t('mate.limitAngleRange', { value: String(m.max) }));
    if (lo !== undefined && hi !== undefined && lo > hi + 1e-12) throw new CommandError(t('mate.limitOrder', { min: String(m.min), max: String(m.max) }));
    if ((lo !== undefined && v < lo - 1e-9) || (hi !== undefined && v > hi + 1e-9)) throw new CommandError(t('mate.valueOutsideLimits', { value: String(m.value) }));
  } else if (m.type === 'rack' || m.type === 'screw') {
    let v: number;
    try {
      v = evalLength(m.value ?? '');
    } catch (e) {
      throw new CommandError(e instanceof ExprError ? e.message : String(e));
    }
    if (!(v > 0) || !Number.isFinite(v)) throw new CommandError(t('mate.travelPositive'));
  } else if (m.value !== undefined) {
    throw new CommandError('只有距離與角度結合有數值');
  }
  if (m.type === 'gear') {
    if (!Array.isArray(m.ratio) || m.ratio.length !== 2) throw new CommandError(t('mate.gearRatio'));
    for (const e of m.ratio) {
      let v: number;
      try {
        v = evalNumber(e);
      } catch (err) {
        throw new CommandError(err instanceof ExprError ? err.message : String(err));
      }
      if (!(v > 0) || !Number.isFinite(v)) throw new CommandError(t('mate.gearRatio'));
    }
  } else if (m.ratio !== undefined) throw new CommandError(t('mate.ratioOnlyGear'));
  if (m.centered !== undefined && (m.type !== 'slot' || typeof m.centered !== 'boolean')) throw new CommandError(t('mate.centeredOnlySlot'));
  if (WITH_RELATIVE.includes(m.type) ? !m.relative || !isValidPose(m.relative) : m.relative !== undefined) throw new CommandError(t(m.type === 'lock' ? 'mate.lockRelative' : 'mate.noRelative'));
}

/** What a pattern needs to be well formed: a name, a seed that is there, axes that are elements of components that are there, numbers that read. Whether its axes can be found is for whoever sees the geometry. */
function checkPattern(doc: AssemblyDoc, p: ComponentPattern): void {
  if (!p.name.trim()) throw new CommandError(t('pattern.nameEmpty'));
  if (!doc.components.some((c) => c.id === p.seed)) throw new CommandError(t('pattern.noSeed', { id: p.seed }));
  for (const a of [p.axis1, p.axis2]) {
    if (a?.kind === 'ref' && (a.ref.component === null || !doc.components.some((c) => c.id === a.ref.component))) throw new CommandError(t('pattern.noSeed', { id: String(a.ref.component) }));
  }
  const problem = componentPatternProblem(p);
  if (problem) throw new CommandError(problem);
}
function mateOf(draft: Draft<AssemblyDoc>, id: Id): Draft<Mate> {
  const m = draft.mates.find((x) => x.id === id);
  if (!m) throw new CommandError(`找不到結合：${id}`);
  return m;
}

/** The instance number for another component of a file: one above the highest in use. */
export function nextInstance(doc: AssemblyDoc, fileId: Id): number {
  return Math.max(0, ...doc.components.filter((c) => c.file === fileId).map((c) => c.instance)) + 1;
}

/**
 * The same files seen from another folder: the assembly was saved into `to` after its paths were
 * written relative to `from` (both relative to the project folder).
 */
export function relocateAssembly(doc: AssemblyDoc, from: string, to: string): AssemblyDoc {
  if (from === to) return doc;
  return produce(doc, (d) => {
    for (const f of [...d.files, ...(d.partColors ?? [])]) f.path = relativePath(to, joinPath(from, f.path));
  });
}

/** The color chosen for a part file (its path in the project folder, `Leaf.file`) in an assembly that is in `folder`; null when none was. */
export function partColorsIn(doc: Pick<AssemblyDoc, 'partColors'>, folder: string): (file: string | undefined) => string | null {
  const colors = new Map((doc.partColors ?? []).map((c) => [joinPath(folder, c.path), c.color]));
  return (file) => (file === undefined ? null : (colors.get(normalizePath(file)) ?? null));
}

function componentOf(draft: Draft<AssemblyDoc>, id: Id): Draft<Component> {
  const c = draft.components.find((x) => x.id === id);
  if (!c) throw new CommandError(`找不到零組件：${id}`);
  return c;
}

function placement(pose: Pose): void {
  if (!isValidPose(pose)) throw new CommandError('零組件的位置或方向無效');
}

/** The draft as another document: every field of it, and no other. */
function become(draft: Draft<AssemblyDoc>, next: AssemblyDoc): void {
  for (const key of Object.keys(draft)) delete (draft as Record<string, unknown>)[key];
  Object.assign(draft, next);
}

/** Immer recipe: mutates the draft or throws CommandError, leaving the document untouched. */
export function mutateAssembly(draft: Draft<AssemblyDoc>, cmd: AssemblyCommand): void {
  switch (cmd.type) {
    case 'insertComponent': {
      const { component: c, file } = cmd;
      const fresh = file ? [c.id, file.id] : [c.id];
      const inUse = new Set(assemblyIdsInUse(draft as AssemblyDoc));
      for (const id of fresh) if (!id || inUse.has(id)) throw new CommandError(`ID 已被使用：${id}`);
      if (file) {
        if (file.id === c.id) throw new CommandError(`ID 已被使用：${file.id}`);
        if (!isFilePath(file.path)) throw new CommandError(`檔案路徑無效：「${file.path}」`);
        if (draft.files.some((f) => f.path === file.path)) throw new CommandError(`組合件已經使用這個檔案：${file.path}`);
        if (c.file !== file.id) throw new CommandError('零組件必須使用一起加入的檔案');
      } else if (!draft.files.some((f) => f.id === c.file)) {
        throw new CommandError(`找不到零組件的檔案：${c.file}`);
      }
      if (!Number.isInteger(c.instance) || c.instance < 1) throw new CommandError(`實例編號無效：${c.instance}`);
      if (draft.components.some((x) => x.file === c.file && x.instance === c.instance)) throw new CommandError(`實例編號 <${c.instance}> 已被使用`);
      placement(c.placement);
      if (file) draft.files.push(file);
      draft.components.push(c as Draft<Component>);
      countersFor(fresh, draft.idCounters);
      return;
    }
    case 'setFixed': {
      const targets = cmd.componentIds.map((id) => componentOf(draft, id)); // all exist, or nothing changes
      const places = (cmd.placements ?? []).map((p) => {
        placement(p.placement);
        return [componentOf(draft, p.componentId), p.placement] as const;
      });
      for (const c of targets) c.fixed = cmd.value;
      for (const [c, pose] of places) c.placement = pose as Draft<Pose>;
      return;
    }
    case 'setComponentState': {
      if (cmd.state !== 'hidden' && cmd.state !== 'suppressed' && cmd.state !== 'transparent') throw new CommandError(t('subassembly.badState', { state: String(cmd.state) }));
      const targets = cmd.componentIds.map((id) => componentOf(draft, id)); // all exist, or nothing changes
      for (const c of targets) {
        if (cmd.value) c[cmd.state] = true;
        else delete c[cmd.state];
      }
      return;
    }
    case 'setInnerStates': {
      for (const s of cmd.states) {
        if (!innerPathOk(s.path)) throw new CommandError(t('subassembly.badPath'));
        componentOf(draft, s.path[0]!);
        for (const v of [s.hidden, s.suppressed, s.transparent]) if (v !== undefined && v !== null && typeof v !== 'boolean') throw new CommandError(t('subassembly.badState', { state: String(v) }));
      }
      const next = new Map((draft.innerStates ?? []).map((s) => [innerPathKey(s.path), { ...s, path: [...s.path] } as InnerState]));
      for (const s of cmd.states) {
        const key = innerPathKey(s.path);
        const entry = next.get(key) ?? { path: [...s.path] };
        for (const flag of ['hidden', 'suppressed', 'transparent'] as const) {
          const v = s[flag];
          if (v === null) delete entry[flag];
          else if (v !== undefined) entry[flag] = v;
        }
        if (entry.hidden === undefined && entry.suppressed === undefined && entry.transparent === undefined) next.delete(key);
        else next.set(key, entry);
      }
      if (next.size > 0) draft.innerStates = [...next.values()];
      else delete draft.innerStates;
      return;
    }
    case 'setPlacements': {
      const targets = cmd.placements.map((p) => {
        placement(p.placement);
        const c = componentOf(draft, p.componentId);
        if (p.inner && !c.flexible) throw new CommandError(t('flexible.notFlexible'));
        for (const x of p.inner ?? []) {
          placement(x.placement);
          if (!innerPathOk([c.id, ...x.path])) throw new CommandError(t('subassembly.badPath'));
        }
        return [c, p] as const;
      }); // all valid, or nothing changes
      for (const [c, p] of targets) {
        c.placement = p.placement as Draft<Pose>;
        if (p.inner) c.flexible = p.inner as Draft<InnerPlacement[]>;
      }
      return;
    }
    case 'setFlexible': {
      if (typeof cmd.value !== 'boolean') throw new CommandError(t('subassembly.badState', { state: String(cmd.value) }));
      const targets = cmd.componentIds.map((id) => componentOf(draft, id));
      for (const c of targets) if (!draft.files.find((f) => f.id === c.file)?.path.toLowerCase().endsWith('.3dba')) throw new CommandError(t('flexible.onlySub'));
      for (const c of targets) {
        if (!cmd.value) delete c.flexible;
        else c.flexible ??= [];
      }
      return;
    }
    case 'relinkFile': {
      const file = draft.files.find((f) => f.id === cmd.fileId);
      if (!file) throw new CommandError(`找不到檔案：${cmd.fileId}`);
      if (!isFilePath(cmd.path)) throw new CommandError(`檔案路徑無效：「${cmd.path}」`);
      if (file.path === cmd.path) return;
      const other = draft.files.find((f) => f.path === cmd.path);
      // A file pointed at another one follows it again (ADR 0274 §5.4): the link state belonged to the old file.
      delete file.link;
      // The part keeps its color under its new path, unless the new file has one already. The old entry stays: a sub-assembly may still use the old file.
      const color = draft.partColors?.find((c) => c.path === file.path)?.color;
      if (color && !draft.partColors!.some((c) => c.path === cmd.path)) draft.partColors!.push({ path: cmd.path, color });
      if (!other) {
        file.path = cmd.path;
        return;
      }
      // Instance numbers already taken there go to numbers above all of them; the others are kept.
      const taken = new Set(draft.components.filter((c) => c.file === other.id).map((c) => c.instance));
      const moving = draft.components.filter((c) => c.file === file.id);
      for (const c of moving) c.file = other.id;
      let next = Math.max(...draft.components.filter((c) => c.file === other.id).map((c) => c.instance)) + 1;
      for (const c of moving) if (taken.has(c.instance)) c.instance = next++;
      countersFor([file.id], draft.idCounters); // its id is never handed out again
      draft.files = draft.files.filter((f) => f.id !== file.id);
      return;
    }
    case 'setPartColors': {
      for (const { path, color } of cmd.colors) {
        if (!isFilePath(path)) throw new CommandError(t('asm.partColorPath', { path: String(path) }));
        if (color !== null && !colorOk(color)) throw new CommandError(t('cmd.colorInvalid'));
      }
      const next = new Map((draft.partColors ?? []).map((c) => [c.path, c.color]));
      for (const { path, color } of cmd.colors) {
        if (color === null) next.delete(path);
        else next.set(path, color.toLowerCase());
      }
      if (next.size > 0) draft.partColors = [...next].map(([path, color]) => ({ path, color }));
      else delete draft.partColors;
      return;
    }
    case 'setFileLink': {
      const file = draft.files.find((f) => f.id === cmd.fileId);
      if (!file) throw new CommandError(t('asm.fileNotFound', { id: cmd.fileId }));
      if (cmd.state !== 'linked' && cmd.state !== 'locked' && cmd.state !== 'detached') throw new CommandError(t('asm.linkStateInvalid', { state: String(cmd.state) }));
      if (cmd.lastKnownHash !== undefined && !/^[0-9a-f]{64}$/.test(cmd.lastKnownHash)) throw new CommandError(t('asm.contentHashInvalid'));
      // `linked` is the state of every file that has no `link` at all: setting it without a hash takes
      // the record back off the file. A hash given with it (what 「更新連結」 read) is kept, so the
      // interface can tell whether a later lock hid a change in the meantime.
      if (cmd.state === 'linked') {
        if (cmd.lastKnownHash === undefined) {
          delete file.link;
          return;
        }
        file.link = { state: 'linked', lastKnownHash: cmd.lastKnownHash, lastSeenAt: cmd.at ?? Date.now() };
        return;
      }
      const link: FileLink = { state: cmd.state };
      if (cmd.lastKnownHash !== undefined) link.lastKnownHash = cmd.lastKnownHash;
      else if (file.link?.lastKnownHash !== undefined) link.lastKnownHash = file.link.lastKnownHash;
      link.lastSeenAt = cmd.at ?? Date.now();
      file.link = link;
      return;
    }
    case 'deleteComponents': {
      const ids = new Set(cmd.componentIds);
      for (const id of ids) componentOf(draft, id);
      if (ids.size === 0) return;
      countersFor([...ids, ...draft.files.map((f) => f.id), ...draft.mates.map((m) => m.id)], draft.idCounters); // deleted ids are never handed out again
      draft.components = draft.components.filter((c) => !ids.has(c.id));
      if (draft.innerStates) {
        draft.innerStates = draft.innerStates.filter((s) => !ids.has(s.path[0]!));
        if (draft.innerStates.length === 0) delete draft.innerStates;
      }
      draft.mates = draft.mates.filter((m) => !mateEnds(m as Mate).some((e) => ids.has(e.component ?? '')));
      if (draft.patterns) {
        // a pattern of a deleted component goes with it, and so does one whose axis is an element of it (its instances would have no axis)
        const gone = draft.patterns.filter((p) => ids.has(p.seed) || [p.axis1, p.axis2].some((a) => a?.kind === 'ref' && ids.has(a.ref.component ?? '')));
        countersFor(gone.map((p) => p.id), draft.idCounters);
        draft.patterns = draft.patterns.filter((p) => !gone.includes(p));
        if (draft.patterns.length === 0) delete draft.patterns;
      }
      for (const view of draft.explosions ?? []) {
        // a deleted component leaves the steps that moved it, in every exploded view; a step left with none, or whose axis is an element of it, goes (the view stays, empty or not)
        for (const s of view.steps) s.components = s.components.filter((id) => !ids.has(id));
        const gone = view.steps.filter((s) => s.components.length === 0 || (s.axis.kind === 'ref' && ids.has(s.axis.ref.component ?? '')));
        countersFor(gone.map((s) => s.id), draft.idCounters);
        view.steps = view.steps.filter((s) => !gone.includes(s));
      }
      const used = new Set(draft.components.map((c) => c.file));
      draft.files = draft.files.filter((f) => used.has(f.id));
      return;
    }
    case 'insertMates': {
      for(const mate of cmd.mates) mutateAssembly(draft,{type:'insertMate',mate});
      return;
    }
    case 'insertMate': {
      if (!cmd.mate.id || assemblyIdsInUse(draft as AssemblyDoc).includes(cmd.mate.id)) throw new CommandError(`ID 已被使用：${cmd.mate.id}`);
      checkMate(draft as AssemblyDoc, cmd.mate);
      draft.mates.push(cmd.mate as Draft<Mate>);
      countersFor([cmd.mate.id], draft.idCounters);
      return;
    }
    case 'setMate': {
      const at = draft.mates.findIndex((m) => m.id === cmd.mate.id);
      if (at < 0) throw new CommandError(`找不到結合：${cmd.mate.id}`);
      checkMate(draft as AssemblyDoc, cmd.mate);
      draft.mates[at] = cmd.mate as Draft<Mate>;
      return;
    }
    case 'deleteMates': {
      const ids = new Set(cmd.mateIds);
      for (const id of ids) mateOf(draft, id);
      countersFor(ids, draft.idCounters);
      draft.mates = draft.mates.filter((m) => !ids.has(m.id));
      return;
    }
    case 'insertPattern': {
      const p = cmd.pattern;
      if (!p.id || assemblyIdsInUse(draft as AssemblyDoc).includes(p.id)) throw new CommandError(t('pattern.idInUse', { id: p.id }));
      checkPattern(draft as AssemblyDoc, p);
      (draft.patterns ??= []).push(p as Draft<ComponentPattern>);
      countersFor([p.id], draft.idCounters);
      return;
    }
    case 'setPattern': {
      const at = draft.patterns?.findIndex((x) => x.id === cmd.pattern.id) ?? -1;
      if (at < 0) throw new CommandError(t('pattern.notFound', { id: cmd.pattern.id }));
      checkPattern(draft as AssemblyDoc, cmd.pattern);
      draft.patterns![at] = cmd.pattern as Draft<ComponentPattern>;
      return;
    }
    case 'insertExplodeStep': {
      const s = cmd.step;
      if (!s.id || assemblyIdsInUse(draft as AssemblyDoc).includes(s.id)) throw new CommandError(t('pattern.idInUse', { id: s.id }));
      const problem = explodeStepProblem(s, draft as AssemblyDoc);
      if (problem) throw new CommandError(problem);
      // the steps are made in the view that is shown; an assembly with none gets its first
      let view = activeExplosion(draft as AssemblyDoc) as Draft<ExplodeView> | undefined;
      if (!view) {
        const id = new IdAllocator(draft.idCounters, assemblyIdsInUse(draft as AssemblyDoc)).take('explosion');
        view = { id, name: t('explode.viewName', { n: 1 }), steps: [] };
        (draft.explosions ??= []).push(view);
        draft.activeExplosion = id;
        countersFor([id], draft.idCounters);
      }
      view.steps.push(s as Draft<ExplodeStep>);
      countersFor([s.id], draft.idCounters);
      return;
    }
    case 'setExplodeStep': {
      const steps = (activeExplosion(draft as AssemblyDoc) as Draft<ExplodeView> | undefined)?.steps;
      const at = steps?.findIndex((x) => x.id === cmd.step.id) ?? -1;
      if (!steps || at < 0) throw new CommandError(t('explode.notFound', { id: cmd.step.id }));
      const problem = explodeStepProblem(cmd.step, draft as AssemblyDoc);
      if (problem) throw new CommandError(problem);
      steps[at] = cmd.step as Draft<ExplodeStep>;
      return;
    }
    case 'deleteExplodeSteps': {
      const view = activeExplosion(draft as AssemblyDoc) as Draft<ExplodeView> | undefined;
      const ids = new Set(cmd.stepIds);
      for (const id of ids) if (!view?.steps.some((s) => s.id === id)) throw new CommandError(t('explode.notFound', { id }));
      countersFor(ids, draft.idCounters);
      view!.steps = view!.steps.filter((s) => !ids.has(s.id));
      return;
    }
    case 'insertExplosion': {
      const v = cmd.explosion;
      if (!v.id || assemblyIdsInUse(draft as AssemblyDoc).includes(v.id)) throw new CommandError(t('pattern.idInUse', { id: v.id }));
      if (!v.name.trim()) throw new CommandError(t('explode.nameEmpty'));
      const used = assemblyIdsInUse(draft as AssemblyDoc);
      for (const s of v.steps) {
        if (!s.id || used.includes(s.id) || v.steps.filter((x) => x.id === s.id).length > 1) throw new CommandError(t('pattern.idInUse', { id: s.id }));
        const problem = explodeStepProblem(s, draft as AssemblyDoc);
        if (problem) throw new CommandError(problem);
      }
      (draft.explosions ??= []).push(v as Draft<ExplodeView>);
      draft.activeExplosion = v.id;
      countersFor([v.id, ...v.steps.map((s) => s.id)], draft.idCounters);
      return;
    }
    case 'renameExplosion': {
      const view = draft.explosions?.find((v) => v.id === cmd.explosionId);
      if (!view) throw new CommandError(t('explode.viewNotFound', { id: cmd.explosionId }));
      if (!cmd.name.trim()) throw new CommandError(t('explode.nameEmpty'));
      view.name = cmd.name.trim();
      return;
    }
    case 'deleteExplosion': {
      const at = draft.explosions?.findIndex((v) => v.id === cmd.explosionId) ?? -1;
      if (!draft.explosions || at < 0) throw new CommandError(t('explode.viewNotFound', { id: cmd.explosionId }));
      const gone = draft.explosions[at]!;
      countersFor([gone.id, ...gone.steps.map((s) => s.id)], draft.idCounters);
      draft.explosions.splice(at, 1);
      if (draft.explosions.length === 0) {
        delete draft.explosions;
        delete draft.activeExplosion;
      } else if (draft.activeExplosion === gone.id || !draft.explosions.some((v) => v.id === draft.activeExplosion)) draft.activeExplosion = draft.explosions[Math.min(at, draft.explosions.length - 1)]!.id;
      return;
    }
    case 'formSubAssembly': {
      const { parent } = formSubAssembly(draft as AssemblyDoc, cmd.componentIds, { file: cmd.file, componentId: cmd.componentId, placements: new Map(cmd.placements.map((p) => [p.componentId, p.placement])) });
      become(draft, parent);
      return;
    }
    case 'dissolveSubAssembly': {
      become(draft, dissolveSubAssembly(current(draft) as AssemblyDoc, cmd.componentId, cmd.now).doc);
      return;
    }
    case 'moveIntoSubAssembly': {
      const made = moveIntoSubAssembly(current(draft) as AssemblyDoc, cmd.componentIds, cmd.target, cmd.now, cmd.poses);
      become(draft, { ...made.doc, editedFiles: { ...made.doc.editedFiles, [cmd.path]: made.sub } });
      return;
    }
    case 'moveOutOfSubAssembly': {
      const made = moveOutOfSubAssembly(current(draft) as AssemblyDoc, cmd.target, cmd.componentIds, cmd.now);
      become(draft, { ...made.doc, editedFiles: { ...made.doc.editedFiles, [cmd.path]: made.sub } });
      return;
    }
    case 'copyComponents': {
      become(draft, copyWithMates(current(draft) as AssemblyDoc, cmd.componentIds, cmd.mates, cmd.placements).doc);
      return;
    }
    case 'replaceComponents': {
      if (!isFilePath(cmd.path)) throw new CommandError(t('restructure.badPath', { path: cmd.path }));
      const targets = cmd.componentIds.map((id) => componentOf(draft, id));
      let file = draft.files.find((f) => f.path === cmd.path);
      if (targets.every((c) => c.file === file?.id)) return;
      if (!file) {
        draft.files.push({ id: new IdAllocator(draft.idCounters, assemblyIdsInUse(draft as AssemblyDoc)).take('file'), path: cmd.path });
        file = draft.files.at(-1)!;
      }
      for (const c of targets) {
        if (c.file === file.id) continue;
        const instance = nextInstance(draft as AssemblyDoc, file.id);
        c.file = file.id;
        c.instance = instance;
        // the places were those of the other file's components
        if (c.flexible && file.path.toLowerCase().endsWith('.3dba')) c.flexible = [];
        else delete c.flexible;
      }
      countersFor(draft.files.map((f) => f.id), draft.idCounters);
      const used = new Set(draft.components.map((c) => c.file));
      draft.files = draft.files.filter((f) => used.has(f.id));
      return;
    }
    case 'insertMotion': {
      const m = cmd.motion;
      if (!m.id || assemblyIdsInUse(draft as AssemblyDoc).includes(m.id)) throw new CommandError(t('motion.idInUse', { id: m.id }));
      const problem = motionProblem(draft as AssemblyDoc, m);
      if (problem) throw new CommandError(problem);
      (draft.motions ??= []).push(m as Draft<MotionStudy>);
      countersFor([m.id], draft.idCounters);
      return;
    }
    case 'setMotion': {
      const at = draft.motions?.findIndex((x) => x.id === cmd.motion.id) ?? -1;
      if (!draft.motions || at < 0) throw new CommandError(t('motion.notFound', { id: cmd.motion.id }));
      const problem = motionProblem(draft as AssemblyDoc, cmd.motion);
      if (problem) throw new CommandError(problem);
      draft.motions[at] = cmd.motion as Draft<MotionStudy>;
      return;
    }
    case 'deleteMotions': {
      const ids = new Set(cmd.motionIds);
      for (const id of ids) if (!draft.motions?.some((x) => x.id === id)) throw new CommandError(t('motion.notFound', { id }));
      if (ids.size === 0) return;
      countersFor([...ids], draft.idCounters); // deleted ids are never handed out again
      draft.motions = draft.motions!.filter((x) => !ids.has(x.id));
      if (draft.motions.length === 0) delete draft.motions;
      return;
    }
    case 'setActiveExplosion': {
      if (!draft.explosions?.some((v) => v.id === cmd.explosionId)) throw new CommandError(t('explode.viewNotFound', { id: cmd.explosionId }));
      draft.activeExplosion = cmd.explosionId;
      return;
    }
    case 'moveExplodeStep': {
      const list = (activeExplosion(draft as AssemblyDoc) as Draft<ExplodeView> | undefined)?.steps;
      const from = list?.findIndex((x) => x.id === cmd.stepId) ?? -1;
      if (!list || from < 0) throw new CommandError(t('explode.notFound', { id: cmd.stepId }));
      if (!Number.isInteger(cmd.to) || cmd.to < 0 || cmd.to >= list.length) throw new CommandError(t('explode.badPlace'));
      const [moved] = list.splice(from, 1);
      list.splice(cmd.to, 0, moved!);
      return;
    }
    case 'deletePatterns': {
      const ids = new Set(cmd.patternIds);
      for (const id of ids) if (!draft.patterns?.some((p) => p.id === id)) throw new CommandError(t('pattern.notFound', { id }));
      countersFor(ids, draft.idCounters);
      draft.patterns = draft.patterns!.filter((p) => !ids.has(p.id));
      if (draft.patterns.length === 0) delete draft.patterns;
      return;
    }    case 'setMatesSuppressed': {
      const targets = cmd.mateIds.map((id) => mateOf(draft, id));
      for (const m of targets) m.suppressed = cmd.value;
      return;
    }
  }
}

/** Pure command application: returns a new document, the input is never modified. */
export function applyAssemblyCommand(doc: AssemblyDoc, cmd: AssemblyCommand): AssemblyDoc {
  return produce(doc, (d) => mutateAssembly(d, cmd));
}

/**
 * The command that fixes components where they are shown. `poseOf` is where the mates have put a component. The others that can move keep that place too,
 * or one with some freedom left would be solved again from its old placement and move; `onlyThese` leaves them out, for poses that may be out of date.
 */
export function fixWhereShown(doc: AssemblyDoc, componentIds: Id[], poseOf: (id: Id) => Pose | null | undefined, onlyThese = false): AssemblyCommand {
  const placements = doc.components.flatMap((c) => {
    const pose = poseOf(c.id);
    if (!pose || c.fixed || c.suppressed || (onlyThese && !componentIds.includes(c.id))) return [];
    const same = pose.position.every((v, i) => Math.abs(v - c.placement.position[i]!) <= 1e-12) && pose.rotation.every((v, i) => Math.abs(v - c.placement.rotation[i]!) <= 1e-12);
    return same ? [] : [{ componentId: c.id, placement: pose }];
  });
  return { type: 'setFixed', componentIds, value: true, ...(placements.length ? { placements } : {}) };
}
