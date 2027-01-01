import { proxy, wrap, type Remote } from 'comlink';
import {
  AssemblyHistory,
  assemblyIdsInUse,
  axisAngle,
  fixWhereShown,
  baseName,
  CommandError,
  composeRotations,
  lerpPose,
  cycleMessage,
  DATUM_PLANES,
  dirName,
  evalAngle,
  evalLength,
  evalNumber,
  findReferenceCycle,
  IDENTITY_ROTATION,
  IdAllocator,
  MOTION_DRIVER_TYPES,
  type MotionStudy,
  isDatumPlaneName,
  isFilePath,
  joinPath,
  ASSEMBLY_AXES,
  assemblyPhysical,
  interferenceGroups,
  interferencePart,
  type InterferenceComponent,
  bomName,
  buildBom,
  activeExplosion,
  explodeLeaves,
  explosionOffsets,
  explosionSteps,
  formSubAssembly,
  formSubAssemblyProblem,
  copyWithMates,
  dissolveSubAssembly,
  moveIntoSubAssembly,
  moveOutOfSubAssembly,
  outsideMates,
  composePose,
  leavesCentre,
  leafAt,
  leavesOf,
  mirrorKey,
  patternLeavesOf,
  nextInstance,
  planeFrame,
  relativePath,
  relativePose,
  relocateAssembly,
  serializeAssembly,
  toPartPoint,
  transformPoint,
  usedFiles,
  type AssemblyCommand,
  type AssemblyDoc,
  type BomRow,
  type Component,
  type ComponentPattern,
  type ComponentState,
  type ExplodeStep,
  type FileLink,
  type FileRef,
  type Id,
  type Leaf,
  type Mate,
  type MateRef,
  type MateType,
  type PlaneFrame,
  type PatternAxis,
  type PatternLine,
  type Physical,
  type Pose,
  type Quat,
  withInnerStates,
  type SourceTree,
  type SubAssemblyNow,
  type Vec3,
} from '@3db/model';
import { addToSelection, invertInSelection, isChosen, rangeOf, toggleComponent, toggleInner, type AssemblySelection, type InnerPick } from './assemblySelection';
import {
  axisOf,
  brokenMates,
  closerAlignment,
  currentValue,
  defaultType,
  hasAlignment,
  fromRelative,
  MATE_LABEL,
  placed,
  supportedTypes,
  triadHolds,
  triadMotion,
  triadStepsProblem,
  triadTerms,
  TRIAD_NO_STEPS,
  type GoalTerm,
  type MateGeometry,
  motionComponentsOf,
  type TriadAxis,
  type TriadGrab,
  type TriadHandle,
  type TriadMotion,
  type TriadRay,
  type TriadSteps,
} from '@3db/assembly';
import { contentKey, gatherSources } from './sources';
import { nearestFrame } from '../motion/frames';
import { ASSEMBLY_FILE_EXTENSION, assemblyFileName, assemblyName, componentName, PART_FILE_EXTENSION, readDocumentFile, sha256Hex, stepStructure, writeAssemblyFile, writePartFile } from '@3db/io';
import type { DisassemblySnapshot } from '../disassembly/export';
import { getLocale, t } from '@3db/i18n';
import type { MassProps } from '@3db/kernel';
import type { AssemblyMotionChecked, AssemblyResult } from '@3db/regen';
import type { AssemblyStepRequest, JobApi, KernelApi, PartBuildPayload, PartStage } from '../worker/protocol';
import { JobStopped, startJob, type RunningJob } from '../worker/job';
import { fileIn, listFiles, pathIn, pickAssemblySaveTarget, pickPartFile, writeFile, writeFilesInto } from '../files';
import { standardName, standardPartDoc, standardProblem, type StandardSpec } from '@3db/library';
import { watchLoad } from '../lazyLoad';
import { immovable } from './movability';
import type { AiAssemblyHost } from './aiBridge';

/** A part file of the assembly, by its path in the project folder: read and rebuilt, or why not. */
export type FileStatus =
  /** `since`: when it began (ms since the epoch), for how long it has been going on. */
  | { status: 'loading'; stage: PartStage; since: number }
  /** `assembly`: the file is a sub-assembly (C15.4), and this is its document; its own files are read too, each under its own path. */
  | { status: 'ok'; key: string; assembly?: AssemblyDoc }
  | { status: 'missing' | 'error'; message: string }
  /** The link is detached and the file is not read (ADR 0274 §5.4): the component has nothing to show after a reopen. */
  | { status: 'detached'; message: string };

/** 「插入零組件」 (C15.1). */
export interface InsertState {
  /** Part files and STEP files in the project folder; null while the folder is being read. */
  files: string[] | null;
  /** The folder held too much to read all of it: the list is partial. */
  truncated?: boolean;
  /** The part to place, by its path in the project folder. */
  chosen: string | null;
}

/** The mate being defined in its PropertyManager (C15.8): two elements, a type and its options. */
export interface MateDraft {
  /** The mate being edited; null for a new one. */
  editing: Id | null;
  a: MateRef | null;
  b: MateRef | null;
  type: MateType | null;
  align?: 'aligned' | 'antiAligned';
  /** Distance (mm) or angle (degrees), or the travel for a turn of a rack or a screw (mm), as typed. */
  value?: string;
  /** Gear: the teeth or diameters of the two, as typed. */
  ratio?: [string, string];
  /** Slot: in the middle of it. */
  centered?: boolean;
  flip?: boolean;
  /** Width: [the other width face, the other tab face]; symmetric: [the plane] (C15.9). Empty places are not picked yet. */
  more?: (MateRef | null)[];
  /** Limits of a distance or an angle, as typed; empty is none (C15.9). */
  min?: string;
  max?: string;
}

/** A mate whose elements are picked in order into named places: each place's label (`matePanel.slot.*`), where it is in the mate, and which of its two components it is on (none: any). */
interface MatePlaces {
  labels: readonly MateSlotLabel[];
  at: readonly ('a' | 'b' | 0 | 1)[];
  side?: readonly (0 | 1)[];
}
export type MateSlotLabel = 'width1' | 'width2' | 'tab1' | 'tab2' | 'entity1' | 'entity2' | 'plane' | 'axis1' | 'axis2' | 'face1' | 'face2' | 'slotEnd1' | 'slotEnd2' | 'slider' | 'rack' | 'pinion';
const PAIR: MatePlaces = { labels: ['entity1', 'entity2'], at: ['a', 'b'], side: [0, 1] };
const MATE_PLACES = {
  width: { labels: ['width1', 'width2', 'tab1', 'tab2'], at: ['a', 0, 'b', 1], side: [0, 0, 1, 1] },
  symmetric: { labels: ['entity1', 'entity2', 'plane'], at: ['a', 'b', 0] },
  gear: PAIR,
  rack: { labels: ['rack', 'pinion'], at: ['a', 'b'], side: [0, 1] },
  screw: PAIR,
  hinge: { labels: ['axis1', 'axis2', 'face1', 'face2'], at: ['a', 'b', 0, 1], side: [0, 1, 0, 1] },
  slot: { labels: ['slotEnd1', 'slotEnd2', 'slider'], at: ['a', 0, 'b'], side: [0, 0, 1] },
  universal: PAIR,
} as const satisfies Partial<Record<MateType, MatePlaces>>;
export type PlacedMateType = keyof typeof MATE_PLACES;

/** The mates whose elements are picked in order (C15.9, C15.10): the advanced and the mechanical ones. */
export const isPlacedMate = (type: MateType | null): type is PlacedMateType => type !== null && type in MATE_PLACES;
const placesOf = (type: PlacedMateType): MatePlaces => MATE_PLACES[type];
export const mateSlotLabels = (type: PlacedMateType): readonly MateSlotLabel[] => placesOf(type).labels;

/** The elements of such a mate in the order they are picked. */
export function mateSlots(d: MateDraft): (MateRef | null)[] {
  if (!isPlacedMate(d.type)) return [d.a, d.b];
  return placesOf(d.type).at.map((p) => (p === 'a' ? d.a : p === 'b' ? d.b : (d.more?.[p] ?? null)));
}

/** The draft with its elements put into the places `mateSlots` lists. */
function withMateSlots(d: MateDraft & { type: PlacedMateType }, slots: (MateRef | null)[]): MateDraft {
  const { more: _more, ...out }: MateDraft = { ...d };
  const more: (MateRef | null)[] = [];
  placesOf(d.type).at.forEach((p, i) => {
    if (p === 'a' || p === 'b') out[p] = slots[i]!;
    else more[p] = slots[i]!;
  });
  return more.length > 0 ? { ...out, more } : out;
}

/** The mate a draft shows before it is added: solved with the others, not yet in the document. */
export const PREVIEW_MATE = 'preview';

/** A component being dragged (C15.3, A3.5): moved with the left button, turned with the right. */
export interface DragState {
  component: Id;
  mode: 'move' | 'rotate';
  /** Every component where the latest pointer position puts it (derived; shown instead of the solution). */
  poses: ReadonlyMap<Id, Pose> | null;
  /** The component stopped at what it ran into (A3.6): what they are called, and the components of the assembly they are (drawn red). */
  blocked?: { names: string[]; tops: Id[] };
}

/** 「移動零組件」/「旋轉零組件」 (C15.3): what a left-button drag does while the PropertyManager is open. */
export interface MoveState {
  tool: 'move' | 'rotate';
  /** How the move by numbers starts: 「至 XYZ 位置」 when the triad's centre ball asked for it (ADR 0179). */
  mode?: 'free' | 'by' | 'to';
}

/** 「以座標軸移動」 (ADR 0179): the component the triad is on, until Esc or another command; it is also on the selected component while 移動零組件 is open. */
export interface TriadState {
  component: Id;
}

/** A numeric move of the selected component: by ΔX ΔY ΔZ (mm), its origin to X Y Z, or turned about X, Y, Z (radians). */
export type MoveOp = { kind: 'by'; delta: Vec3 } | { kind: 'to'; position: Vec3 } | { kind: 'turn'; angles: Vec3 };

/** A pattern or mirror being defined in its PropertyManager (C15.13): the definition so far, and which axis is being picked in the graphics area. */
export interface PatternDraft {
  /** The pattern being edited; null for a new one. */
  editing: Id | null;
  pattern: ComponentPattern;
  picking: 'axis1' | 'axis2' | null;
}

/** The exploded view's PropertyManager (C15.14): the step being made or edited, and whether its axis is being picked in the graphics area. */
export interface ExplodeDraft {
  /** The step being edited; null for a new one. */
  editing: Id | null;
  step: ExplodeStep;
  picking: boolean;
}

/** A motion study's driver while it is being chosen (ADR 0301 §3.8): a mate not yet picked, or a turn with some of its elements not yet picked. */
export type MotionDriverDraft = { kind: 'mate'; mate: Id | null } | { kind: 'turn'; axis: MateRef | null; a: MateRef | null; b: MateRef | null };

/** The motion study PropertyManager (ADR 0301 §3.8): the study being made or edited, where a drag in it left the components, and its run. */
export interface MotionDraft {
  /** The study in the document; null until 「執行」 first puts it there (under `id`). */
  editing: Id | null;
  id: Id;
  name: string;
  driver: MotionDriverDraft;
  /** As typed: mm, or degrees. */
  from: string;
  to: string;
  /** Which element of a turn the graphics area picks next. */
  picking: 'axis' | 'a' | 'b' | null;
  /** Where a drag in the study left the components (ADR 0301 §3.2): shown, never written to the document. */
  preview: ReadonlyMap<Id, Pose> | null;
  run: MotionRunView | null;
  /** Playback goes back and forth (往返) instead of stopping at the end. */
  pingPong: boolean;
  /** 「輸出影片」 going on (ADR 0313): how many of its pictures are done. */
  video?: MotionFilm | null;
}
export interface MotionFilm { job: number; done: number; total: number }

/** A motion study's run as the PropertyManager shows it (ADR 0301 §3.6–§3.8). */
export interface MotionRunView {
  status: 'running' | 'done' | 'failed' | 'stale';
  /** While running: the driver value of the newest frame (mm or radians). */
  value: number | null;
  result: MotionRun | null;
  error: string | null;
  /** The document it ran on, and its parts (the trees, by content): once either changes its frames are void (ADR 0301 §5). */
  doc: AssemblyDoc;
  parts: string;
  /** The frame shown (an index of `result.frames`). */
  frame: number;
  playing: boolean;
}

/** How long playing the whole of a study takes (ms), whatever its number of frames. */
export const MOTION_PLAY_MS = 4000;

/** The id a pattern being defined has while it is only previewed. */
export const PREVIEW_PATTERN = 'pattern-preview';

/** 「找不到參考的檔案」 (B9.4). */
export interface RelinkState {
  /** For each missing file (by file id), files of the project folder with its name: moved elsewhere. Null while looking. */
  candidates: ReadonlyMap<Id, string[]> | null;
}

/**
 * The open assembly's UI state. Its document (in AssemblyHistory) is the only source of truth; the
 * rest is session state (selection, the insert session) or derived data (files read, parts rebuilt).
 */
export interface AssemblyState {
  doc: AssemblyDoc;
  canUndo: boolean;
  canRedo: boolean;
  /** The file it was opened from or last saved to; null for an assembly never saved. */
  fileName: string | null;
  /** Name while never saved: 「組合件1」 … */
  untitled: string;
  dirty: boolean;
  /** The folder of the assembly file inside the project folder ("" = the project folder); file paths start from here. */
  folder: string;
  /** Part files by path in the project folder. */
  files: ReadonlyMap<string, FileStatus>;
  /** Rebuilt parts by content key. */
  builds: ReadonlyMap<string, PartBuildPayload>;
  /** A component, a mate, or a default plane ("plane:front" …). */
  selected: Id | null;
  /** Multiple components selected by a directional window or Ctrl-click. Session state only. */
  selectedComponents: Id[];
  /**
   * The component last clicked in the graphics area, kept apart from `selected` (plan §2.2) so the PropertyManager can tell a pick in the view
   * — which brings the properties forward, the way a face clicked in a part's view does — from a pick in the FeatureManager, which stays in
   * the tree. Always a component, or null: the tree, the dialogs and the 「清除選取」 action select without it.
   */
  viewPick: Id | null;
  featurePick: { component: Id; feature: Id } | null;
  /**
   * Components inside sub-assemblies, chosen in the FeatureManager or the view (ADR 0047), the last one chosen last. Kept apart from `selected`, which is null
   * meanwhile, so that no command on the selection (delete, move …) works on a whole sub-assembly, or on only some of what is chosen, instead.
   * `selectedComponents` may hold whole components chosen together with them (Ctrl).
   */
  innerPicks: readonly InnerPick[];
  /** 「隔離」 (ADR 0339): only these are shown, the others as `others` says. Session state only: the file and what is hidden in it do not change. */
  isolated: (AssemblySelection & { others: IsolateOthers }) | null;
  /**
   * Datums picked in the FeatureManager (the assembly's, or a component's own origin and planes, as SolidWorks lists them under a
   * component): shown in the graphics area, and the elements 「結合」 starts with, in the order they were picked.
   */
  picks: MateRef[];
  /** The components shown opened in the FeatureManager (a part's datums and features, a sub-assembly's components): kept while a PropertyManager takes the panel. */
  opened: ReadonlySet<Id>;
  insert: InsertState | null;
  /** The mate PropertyManager (C15.8); null while it is closed. */
  mate: MateDraft | null;
  smartMate: boolean;
  /** The mates solved (A3.2, A3.4): where the components are, how defined, which mates hold. Derived. */
  solution: AssemblyResult | null;
  /** Components or mates whose 「確認刪除」 dialog is open. */
  confirmDelete: Id[] | null;
  /** The parts updated on screen only (ADR 0324, slice 2): listed for confirmation when the assembly is saved. */
  confirmUpdates: { path: string; name: string }[] | null;
  /** The file whose 「斷開連結」 dialog is open (B4.4, ADR 0274 §5.4): detaching says what it costs before it is done. */
  confirmDetach: Id | null;
  /** Bumped when the view should fit the assembly once its parts are shown. */
  fitRequest: number;
  drag: DragState | null;
  /** A drag stops where the component would run into another (A3.6); off until the move PropertyManager asks for it. */
  collisionStop: boolean;
  /** The move PropertyManager (C15.3); null while it is closed. */
  move: MoveState | null;
  /** 「以座標軸移動」 (ADR 0179); null while no triad is asked for. */
  triad: TriadState | null;
  /** The triad's steps (ADR 0179): kept for the session, 0 (no snapping) to begin with. */
  triadSteps: TriadSteps;
  /** The dialog for part files that cannot be found (B9.4); null while it is closed. */
  relink: RelinkState | null;
  /** The pattern PropertyManager (C15.13); null while it is closed. */
  pattern: PatternDraft | null;
  /** The exploded view's PropertyManager (C15.14); null while it is closed. */
  explode: ExplodeDraft | null;
  /** The view shows the assembly exploded (a display only: no pose is changed, and nothing can be moved or mated while it is). The state it is going to: see `explodeT`. */
  exploded: boolean;
  /** How far the view is along the way from assembled (0) to exploded (1): it runs there over half a second when `exploded` changes. Only for what is drawn. */
  explodeT: number;
  /** The explode lines (the way each component goes) are drawn while the view is exploded. A display choice, not kept in the file. */
  explodeLines: boolean;
  /** The PropertyManager that forms a sub-assembly (E-3): the components picked and the file name; null while it is closed. */
  formSub: FormSubDraft | null;
  /** Components about to be moved into or out of a sub-assembly, whose file changes too: asked first (ADR 0340). */
  confirmRestructure: RestructureAsk | null;
  /** 「隨結合複製」 (ADR 0340); null while it is closed. */
  copy: CopyDraft | null;
  /** The motion study PropertyManager (ADR 0301 §3.8); null while it is closed. While it is open nothing but the study may change the assembly. */
  motion: MotionDraft | null;
}

export interface RestructureAsk {
  way: 'in' | 'out';
  ids: Id[];
  /** The sub-assembly, its file in the project folder, and how many components of this assembly use that file. */
  target: Id;
  path: string;
  uses: number;
}

export interface CopyDraft {
  ids: Id[];
  /** Their mates with the rest of the assembly: made for the copy or not, and with which element instead of the one it has (`ref`; null: the same). */
  mates: { id: Id; name: string; on: boolean; canChange: boolean; ref: MateRef | null; value?: string }[];
  /** The mate whose other element is picked in the view now. */
  picking: Id | null;
}

export interface FormSubDraft {
  ids: Id[];
  name: string;
}

export interface AssemblyHost {
  api: Remote<KernelApi>;
  changed(state: AssemblyState): void;
  notify(text: string, kind?: 'info' | 'error'): void;
  /** Every part has been read and built without the worker stopping (ADR 0242). */
  partsBuilt(): void;
  /** The project folder; when there is none yet the user is asked, with `reason`. Null if they cancel. */
  projectFolder(reason: string): Promise<FileSystemDirectoryHandle | null>;
  /**
   * The assembly is locked: a part of it is being edited in place (ADR 0274 §4.2), so nothing of the assembly may be
   * changed — not its document, not a pose, not a mate. The app asks for this; the assembly refuses by itself too.
   */
  locked?: () => boolean;
}

export interface AssemblySource {
  doc: AssemblyDoc;
  handle: FileSystemFileHandle | null;
  fileName: string | null;
  folder: string;
  untitled: string;
  project: FileSystemDirectoryHandle | null;
}

const round = (v: number) => Math.round(v * 1000) / 1000 + 0; // µm; "+ 0" turns −0 into 0

/** The longest a motion study may run (ADR 0301 §3.7), after its worker has loaded. */
export const MOTION_LIMIT_MS = 10 * 60 * 1000;

/** A motion study run (ADR 0301 §3.6): the sweep with its collisions, and the units the check could not follow (a copy whose pattern's axis is not found). */
export interface MotionRun extends AssemblyMotionChecked {
  unchecked: string[];
  /** What each unit (as the contact and clearances name them) is called: a component, or a copy with its pattern. */
  names: Record<string, string>;
}
/** Two poses alike to within `tol` (mm, and quaternion components; the solver keeps w ≥ 0). */
const samePose = (a: Pose, b: Pose, tol: number) => a.position.every((v, i) => Math.abs(v - b.position[i]!) <= tol) && a.rotation.every((v, i) => Math.abs(v - b.rotation[i]!) <= tol);
const sameRef = (x: MateRef | null, y: MateRef) => !!x && x.component === y.component && (x.path ?? []).join('/') === (y.path ?? []).join('/') && x.ref.kind === y.ref.kind && x.ref.name === y.ref.name;
/** A value as the PropertyManager shows it: mm, or degrees for angles, to a thousandth. */
const shown = (type: MateType, v: number) => String(Math.round((type === 'angle' ? (v * 180) / Math.PI : v) * 1000) / 1000 + 0);

/**
 * One open assembly (B1.1). Parts are read from the project folder by the paths the document holds
 * (B9.4) and rebuilt in the worker once per file content, so an unchanged part is never rebuilt twice
 * and a changed one shows as it is now.
 */
/** How long the exploded view takes to open or close (ms). */
export const EXPLODE_MS = 500;

/** A component inside a sub-assembly, as the FeatureManager lists it (see `subComponents`). */
/** What 「隔離」 makes of the components that are not isolated. */
export const ISOLATE_OTHERS = ['hidden', 'transparent', 'wireframe'] as const;
export type IsolateOthers = (typeof ISOLATE_OTHERS)[number];

export interface SubComponent {
  path: Id[];
  /** Its file, by its path in the project folder; null when the sub-assembly's file names none. */
  file: string | null;
  depth: number;
  name: string;
  assembly: boolean;
  missing: boolean;
  /** As it is in this assembly (ADR 0338), whether its own file or this one says so. */
  hidden: boolean;
  suppressed: boolean;
  transparent: boolean;
}

export class AssemblyStore {
  private history: AssemblyHistory;
  private handle: FileSystemFileHandle | null;
  private savedText: string;
  private project: FileSystemDirectoryHandle | null;
  /** Kept apart from the state while the document is rewritten for a new folder (see saveAs). */
  private folder: string;
  private state: AssemblyState;
  private closed = false;
  /** Bumped by reload: reads started before it are stale. */
  private generation = 0;
  /** The builds the worker of now has the shapes of. What is shown is kept here when the worker is replaced, and the new one has none of it (ADR 0242). */
  private inWorker = new Set<string>();
  /** Solves run one at a time; while one runs, only the newest request waits. */
  private solving = false;
  private solveAgain = false;
  /** Each part file as it was when read (modified time and size), to notice when it is saved again. */
  private stamps = new Map<string, string>();
  /** The master files a derived part was built from (C7.5), by the part's path, with the stamp each had: a part is read again when one of them changes. */
  private masterStamps = new Map<string, Map<string, string>>();
  /** The parts the external-reference update changed on screen only (ADR 0324, slice 2): the updated `.3dbx` bytes and the build they are shown with, by project path. Nothing is written until the assembly is saved (A3). */
  private externalUpdates = new Map<string, { bytes: Uint8Array; key: string }>();
  /** The external-reference update loop runs one at a time, after a solve. */
  private updatingExternals = false;
  /** The confirmation the save dialog is waiting for (A3): whether the updated parts are written along. */
  private updateConfirm: ((ok: boolean) => void) | null = null;
  private refreshing = false;
  /** The mates that were not holding when a part file was read again, to tell which ones the change broke (ADR 0274 §3.3). */
  private brokenBefore: ReadonlySet<Id> | null = null;
  /** Missing files are pointed out once, when the assembly has been read. */
  private missingShown = false;
  /** The drag in progress: where it was grabbed, and the solves it asked for. */
  private dragging: {
    component: Id;
    /** What is moved: the component, or what moves on its own inside it when it is a flexible sub-assembly (ADR 0342). */
    body: string;
    mode: 'move' | 'rotate';
    /** The grabbed point and the part's middle, in the part's coordinates; the middle and the orientation as the drag began. */
    grab: Vec3;
    center: Vec3;
    centerAt: Vec3;
    rotation: Quat;
    /** Where the last solve put everything: the next one starts there. */
    latest: ReadonlyMap<Id, Pose>;
    result: AssemblyResult | null;
    goal: GoalTerm[] | null;
    running: boolean;
    ending: boolean;
    /** The pairs that shared volume when the drag began (A3.6): not held against it. */
    baseline?: Set<string>;
    /** A drag of the triad's handle (ADR 0179): where it began, and how far it has gone; a solve is kept only when it is a motion the handle offers. */
    triad?: { grab: TriadGrab; motion: TriadMotion | null };
  } | null = null;
  private centers = new Map<string, Vec3>();

  constructor(
    private readonly host: AssemblyHost,
    source: AssemblySource,
  ) {
    this.history = new AssemblyHistory(source.doc);
    this.handle = source.handle;
    this.project = source.project;
    this.folder = source.folder;
    this.savedText = serializeAssembly(source.doc);
    this.state = {
      doc: source.doc,
      canUndo: false,
      canRedo: false,
      fileName: source.fileName,
      untitled: source.untitled,
      dirty: false,
      folder: source.folder,
      files: new Map(),
      builds: new Map(),
      selected: null,
      selectedComponents: [],
      viewPick: null,
      featurePick: null,
      innerPicks: [],
      isolated: null,
      picks: [],
      opened: new Set(),
      insert: null,
      mate: null,
      smartMate: false,
      solution: null,
      confirmDelete: null,
      confirmUpdates: null,
      confirmDetach: null,
      fitRequest: 1,
      drag: null,
      collisionStop: false,
      move: null,
      triad: null,
      triadSteps: TRIAD_NO_STEPS,
      relink: null,
      pattern: null,
      explode: null,
      exploded: false,
      explodeT: 0,
      explodeLines: true,
      formSub: null,
      confirmRestructure: null,
      copy: null,
      motion: null,
    };
    this.history.subscribe(() => this.onDocChanged());
    this.loadFiles();
    this.requestSolve();
  }

  getState = (): AssemblyState => this.state;

  /** The file the assembly is saved in; null while it has not been saved. */
  fileHandle(): FileSystemFileHandle | null {
    return this.handle;
  }

  /** The assembly is replaced by another document: nothing it still has running may show up. */
  close(): void {
    this.closed = true;
    // a save waiting on the 「一起存檔」 answer must not hang when the assembly closes
    const done = this.updateConfirm;
    this.updateConfirm = null;
    done?.(false);
  }

  name(): string {
    return assemblyName(this.state.fileName, this.state.untitled);
  }

  private set(patch: Partial<AssemblyState>): void {
    if (this.closed) return;
    if ('selected' in patch) {
      if (!('selectedComponents' in patch)) patch.selectedComponents=patch.selected&&this.history.doc.components.some(c=>c.id===patch.selected)?[patch.selected]:[];
      if (!('featurePick' in patch)) patch.featurePick = null;
      if (!('innerPicks' in patch)) patch.innerPicks = [];
    }
    this.state = { ...this.state, ...patch };
    this.host.changed(this.state);
    if ('files' in patch) this.motionPartsChanged();
  }

  /** A part file read again with other content (重新計算 after it changed on disk): a motion study's frames are of the parts as they were. */
  private motionPartsChanged(): void {
    const m = this.state.motion;
    const r = m?.run;
    if (!m || !r || r.status === 'running' || r.status === 'stale') return;
    // 重新計算 empties the files and reads each again: what was read is judged once every file of the assembly has been read
    const files = this.state.files;
    const settled = this.history.doc.files.every((f) => files.has(joinPath(this.folder, f.path))) && [...files.values()].every((f) => f.status !== 'loading');
    if (!settled || JSON.stringify(this.trees()) === r.parts) return;
    this.stopMotionPlayback();
    this.set({ motion: { ...m, preview: null, run: { ...r, status: 'stale', playing: false, error: t('motion.staleParts') } } });
  }

  private onDocChanged(): void {
    const doc = this.history.doc;
    const selected = this.state.selected;
    const viewPick = this.state.viewPick;
    const there = (p: InnerPick) => this.subComponents(p.component).some((s) => s.path.join('/') === p.path.join('/'));
    const innerPicks = this.state.innerPicks.filter(there);
    const was = this.state.isolated;
    const left = was && { ...was, components: was.components.filter((id) => doc.components.some((c) => c.id === id)), inner: was.inner.filter(there) };
    const exists = (id: Id) => id.startsWith('plane:') || doc.components.some((c) => c.id === id) || doc.mates.some((m) => m.id === id);
    this.set({
      doc,
      folder: this.folder,
      canUndo: this.history.canUndo,
      canRedo: this.history.canRedo,
      dirty: this.unsaved(),
      // What undo took away is no longer selected; nor is a datum of a component deleted or suppressed.
      selected: selected && !exists(selected) ? null : selected,
      selectedComponents: this.state.selectedComponents.filter(id=>exists(id)),
      innerPicks,
      isolated: left && left.components.length + left.inner.length > 0 ? left : null,
      viewPick: viewPick && !exists(viewPick) ? null : viewPick,
      picks: this.state.picks.filter((r) => r.component === null || doc.components.some((c) => c.id === r.component && !c.suppressed)),
    });
    this.motionDocChanged(doc);
    this.loadFiles();
    this.requestSolve();
  }

  execute(cmd: AssemblyCommand): boolean {
    if (this.refuseLocked()) return false;
    // a motion study's frames are of the assembly as it is: while one is open only the study itself is changed (ADR 0301 §3.8)
    if (cmd.type !== 'insertMotion' && cmd.type !== 'setMotion' && cmd.type !== 'deleteMotions' && this.refuseStudying()) return false;
    try {
      this.history.execute(cmd);
      return true;
    } catch (e) {
      this.host.notify(e instanceof CommandError ? e.message : String(e), 'error');
      return false;
    }
  }

  /**
   * The assembly is locked while one of its parts is edited in place (ADR 0274 §4.2): nothing of it may be changed.
   * True when the change was refused (and said).
   */
  private refuseLocked(): boolean {
    if (!this.host.locked?.()) return false;
    this.host.notify(t('assembly.lockedWhileEditingPart'), 'error');
    return true;
  }

  /** While a motion study is open nothing else may change the assembly (ADR 0301 §3.8). True when refused (and said). */
  private refuseStudying(): boolean {
    if (!this.state.motion) return false;
    this.host.notify(t('motion.closeFirst'), 'error');
    return true;
  }

  undo(): void {
    this.step(() => this.history.undo(), () => this.history.redo());
  }

  redo(): void {
    this.step(() => this.history.redo(), () => this.history.undo());
  }

  /** Undo or redo. One that changes a sub-assembly's file back is refused once that file was changed by something else meanwhile: what it held would be lost. */
  private step(go: () => void, back: () => void): void {
    const before = this.history.doc.editedFiles ?? {};
    go();
    const after = this.history.doc.editedFiles ?? {};
    const lost = [...new Set([...Object.keys(before), ...Object.keys(after)])].find((p) => before[p] !== after[p] && !this.subBases.has(p));
    if (lost === undefined) return;
    back();
    this.host.notify(t('restructure.changedOutside', { path: lost }), 'error');
  }

  // ------------------------------------------------------------ sub-assembly files changed from here (ADR 0340)

  /** For each sub-assembly file changed from here: what it held before, and the text and stamp of it on the disk now. */
  private subBases = new Map<string, { doc: AssemblyDoc; written: string; stamp: string | undefined }>();

  /** What the sub-assembly file at `path` holds, with what was changed from here and is not written yet; undefined when it is not one that was read. */
  private subDoc(path: string): AssemblyDoc | undefined {
    const base = this.subBases.get(path);
    return base ? (this.history.doc.editedFiles?.[path] ?? base.doc) : (this.state.files.get(path) as { assembly?: AssemblyDoc } | undefined)?.assembly;
  }

  /** The files that do not hold what they should for `doc`. */
  private subsToWrite(doc: AssemblyDoc): { path: string; text: string; sub: AssemblyDoc }[] {
    return [...this.subBases].flatMap(([path, base]) => {
      const sub = doc.editedFiles?.[path] ?? base.doc;
      const text = serializeAssembly(sub);
      return text === base.written ? [] : [{ path, text, sub }];
    });
  }

  private unsaved(): boolean {
    const doc = this.history.doc;
    return serializeAssembly(doc) !== this.savedText || this.externalUpdates.size > 0 || this.subsToWrite(doc).length > 0;
  }

  /** A sub-assembly file read again. Changed by something else while nothing of ours waits to be written: it is as it says now. */
  private subRead(path: string, read: AssemblyDoc): void {
    const base = this.subBases.get(path);
    if (base && serializeAssembly(read) !== base.written && !this.subsToWrite(this.history.doc).some((s) => s.path === path)) this.subBases.delete(path);
  }

  /** Writes the sub-assemblies changed from here. None is written when one was changed by something else since it was read: false, and it is said. */
  private async writeSubs(doc: AssemblyDoc): Promise<boolean> {
    const project = this.project;
    const list = this.subsToWrite(doc);
    if (list.length === 0) return true;
    if (!project) return false;
    const stampOf = async (path: string) => {
      const file = await (await fileIn(project, path)).getFile();
      return `${file.lastModified}:${file.size}`;
    };
    for (const { path } of list) {
      if ((await stampOf(path).catch(() => null)) === this.subBases.get(path)!.stamp) continue;
      this.host.notify(t('restructure.cannotWrite', { path }), 'error');
      return false;
    }
    for (const { path, text, sub } of list) {
      await writeFile(await fileIn(project, path), await writeAssemblyFile(sub));
      const stamp = await stampOf(path);
      this.subBases.set(path, { ...this.subBases.get(path)!, written: text, stamp });
      this.stamps.set(path, stamp);
    }
    return true;
  }

  // ------------------------------------------------------------ the AI's live link (ADR 0253)

  /** The part files' content as last read for the link, by project path: the same bytes while the file is unchanged, so they are hashed once. */
  private agentBytes = new Map<string, { stamp: string; data: Uint8Array }>();

  /** The bytes of a part file at a project path, read again only when it changed. */
  private async agentRead(project: FileSystemDirectoryHandle, path: string): Promise<Uint8Array> {
    const file = await (await fileIn(project, path)).getFile();
    const stamp = `${file.lastModified}:${file.size}`;
    const had = this.agentBytes.get(path);
    if (had && had.stamp === stamp) return had.data;
    const data = new Uint8Array(await file.arrayBuffer());
    this.agentBytes.set(path, { stamp, data });
    return data;
  }

  /** The assembly as the AI's live link works on it: its history, whether the user is in the middle of something, and its part files. */
  agentHost(): AiAssemblyHost {
    return {
      history: this.history,
      busy: () => {
        const s = this.state;
        // the assembly is locked while a part of it is edited in place (ADR 0274 §4.2): the agent may not change it then
        if (this.host.locked?.()) return true;
        return !!(s.insert || s.mate || s.smartMate || s.move || s.drag || s.triad || s.confirmDelete || s.confirmUpdates || s.confirmDetach || s.relink || s.pattern || s.explode || s.exploded || s.formSub || s.copy || s.confirmRestructure || s.motion);
      },
      sources: async (doc) => {
        const out = new Map<Id, Uint8Array>();
        const project = this.project;
        if (!project) return out;
        for (const f of doc.files) {
          const path = joinPath(this.folder, f.path);
          if (path === '..' || path.startsWith('../')) continue;
          try {
            out.set(f.id, await this.agentRead(project, path));
          } catch {
            // a file that cannot be read has no entry: the agent is told so when it needs it
          }
        }
        return out;
      },
      read: async (path) => {
        const project = this.project;
        if (!project) throw new Error('the assembly has no project folder yet');
        if (!isFilePath(path) || !path.toLowerCase().endsWith(PART_FILE_EXTENSION)) throw new Error(`only ${PART_FILE_EXTENSION} part files are read, by their path from the assembly's folder: ${path}`);
        const full = joinPath(this.folder, path);
        if (full === '..' || full.startsWith('../')) throw new Error(`${path} is outside the project folder ${project.name}`);
        try {
          return await this.agentRead(project, full);
        } catch (e) {
          if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) throw new Error(`there is no part file ${path} in the project folder`);
          throw e;
        }
      },
    };
  }

  // ------------------------------------------------------------ part files (B9.4)

  /** Where a file of the document is in the project folder. */
  pathOf(file: FileRef): string {
    return joinPath(this.state.folder, file.path);
  }

  private loadFiles(): void {
    this.loadFilesOf(this.history.doc, this.folder);
  }

  /**
   * Reads the files of one assembly document (the open one, or a sub-assembly just read). A detached
   * file is not read (ADR 0274 §5.4); a locked one that was read before keeps its build, and one that
   * was never read in this session is read once (the lock is about following changes, not about never
   * reading it). `fileLinks` tells both apart with a path.
   */
  private loadFilesOf(doc: AssemblyDoc, folder: string): void {
    for (const f of doc.files) {
      const path = joinPath(folder, f.path);
      const link = f.link?.state ?? 'linked';
      if (link === 'detached') {
        if (!this.state.files.has(path)) this.setFile(path, { status: 'detached', message: t('tree.linkDetachedRowTip') });
        continue;
      }
      this.load(path);
    }
  }

  /** Reads every part file again: parts changed since they were read show as they are now. */
  /** The worker was replaced: the parts stay on the screen, and each is built again in the new one when it is next read. */
  workerReplaced(): void {
    this.inWorker.clear();
  }

  reload(): void {
    this.generation += 1;
    // A detached file is not read again (ADR 0274 §5.4): what was built of it stays on the screen, so 「重新計算」
    // does not make the detached components vanish. Every other file is read again.
    const links = this.fileLinks();
    const kept = new Map<string, FileStatus>();
    for (const [path, status] of this.state.files) {
      if (links.get(path) === 'detached' && status.status !== 'loading') kept.set(path, status);
    }
    this.set({ files: kept });
    // every file is read again, so an update that only reached the screen is dropped with them (ADR 0324, slice 2)
    this.externalUpdates.clear();
    this.loadFiles();
    const chosen = this.state.insert?.chosen;
    if (chosen) this.load(chosen);
  }

  private setFile(path: string, status: FileStatus): void {
    this.set({ files: new Map(this.state.files).set(path, status) });
  }

  private load(path: string): void {
    if (this.state.files.has(path)) return;
    this.setFile(path, { status: 'loading', stage: 'reading', since: Date.now() });
    void this.readInto(path);
  }

  /** The worker has got as far as `stage` with a part file that is still loading (one already shown is read again without a word). */
  private stageReached(path: string, stage: PartStage, generation: number): void {
    const now = this.state.files.get(path);
    if (generation !== this.generation || now?.status !== 'loading' || now.stage === stage) return;
    this.setFile(path, { ...now, stage });
  }

  /** Reads a file and shows what it holds now; until then the file shows as it was. */
  private async readInto(path: string): Promise<FileStatus | null> {
    const generation = this.generation;
    const read = await this.read(path);
    if (generation !== this.generation) return null; // reloaded meanwhile
    const status = this.checked(path, read);
    this.setFile(path, status);
    // what the file holds now is what shows; an update that only reached the screen is dropped with it (ADR 0324, slice 2)
    if (this.externalUpdates.delete(path)) this.set({ dirty: this.unsaved() });
    if (status.status === 'ok' && status.assembly) {
      this.subRead(path, status.assembly);
      this.loadFilesOf(this.subDoc(path)!, dirName(path));
    }
    if (![...this.state.files.values()].some((s) => s.status === 'loading')) {
      this.settled();
      this.pointOutMissing();
      this.host.partsBuilt();
    }
    this.requestSolve();
    return status;
  }

  /** Where this assembly's own file is in the project folder; null while it has not been saved. */
  private ownPath(): string | null {
    return this.state.fileName ? joinPath(this.folder, this.state.fileName) : null;
  }

  /** The project path of this assembly's own file (what `externalRefs[].owner.assembly` names); null while unsaved. */
  ownProjectPath(): string | null {
    return this.ownPath();
  }

  /** The project paths of the files the assembly file at `path` uses; null for anything that is not an assembly read so far. `known` is a file just read, not in the state yet. */
  private refsOf(path: string, known?: { path: string; doc: AssemblyDoc }, extra?: string): string[] | null {
    if (path === this.ownPath()) return [...usedFiles(this.history.doc, this.folder), ...(extra ? [extra] : [])];
    const doc = known && known.path === path ? known.doc : this.subDoc(path);
    return doc ? usedFiles(doc, dirName(path)) : null;
  }

  /** A sub-assembly that would contain itself is an error, not a file to read further. */
  private checked(path: string, status: FileStatus): FileStatus {
    if (status.status !== 'ok' || !status.assembly) return status;
    const known = { path, doc: status.assembly };
    const cycle = findReferenceCycle(path, (p) => this.refsOf(p, known));
    return cycle ? { status: 'error', message: cycleMessage(cycle) } : status;
  }

  private async read(path: string): Promise<FileStatus> {
    const generation = this.generation;
    const project = this.project;
    if (!project) return { status: 'missing', message: '尚未選擇專案資料夾' };
    if (path === '..' || path.startsWith('../')) return { status: 'missing', message: `零件檔在專案資料夾「${project.name}」之外：${path}` };
    try {
      const file = await (await fileIn(project, path)).getFile();
      this.stamps.set(path, `${file.lastModified}:${file.size}`);
      const bytes = new Uint8Array(await file.arrayBuffer());
      let key = await sha256Hex(bytes);
      if (path.toLowerCase().endsWith(ASSEMBLY_FILE_EXTENSION)) {
        const opened = await readDocumentFile(bytes);
        if (opened.kind !== 'assembly') return { status: 'error', message: t('subassembly.notAssembly', { path }) };
        return { status: 'ok', key, assembly: opened.doc }; // its own files are read when this is known (readInto)
      }
      // a part derived from another file (C7.5) is built from that file's content too
      const masters = await gatherSources(project, path, bytes);
      this.masterStamps.set(path, masters.stamps);
      key = await contentKey(bytes, masters.sources);
      if (!this.state.builds.has(key) || !this.inWorker.has(key)) {
        const build = await this.host.api.buildPart(key, bytes, proxy((stage: PartStage) => this.stageReached(path, stage, generation)), masters.sources.length > 0 ? masters.sources : undefined);
        // A file that gave no body and said why (a STEP file that is none, a part whose features all failed) is an error, not a part to place. An empty part has nothing to say and stays.
        if (!build.mesh && build.problems.length > 0) return { status: 'error', message: `無法使用「${path}」：${build.problems.join('；')}` };
        this.inWorker.add(key);
        this.set({ builds: new Map(this.state.builds).set(key, build) });
      }
      return { status: 'ok', key };
    } catch (e) {
      if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) {
        this.stamps.delete(path);
        return { status: 'missing', message: `找不到零件檔「${path}」` };
      }
      return { status: 'error', message: e instanceof Error ? e.message : String(e) };
    }
  }

  /**
   * 「零件改過後自動更新」 (B9.4): part files saved again since they were read (from another window, or
   * another program) are read again, and missing ones looked for again. Runs when the window comes back.
   * A file whose link is `locked` or `detached` is left as it was (B4.4, ADR 0274 §5): its components keep
   * the part as it was last built until the user asks for the newer file, or reattaches it.
   */
  async refresh(): Promise<void> {
    const project = this.project;
    if (!project || this.refreshing || this.closed) return;
    this.refreshing = true;
    try {
      const links = this.fileLinks();
      for (const path of [...this.state.files.keys()]) {
        if (links.get(path) && links.get(path) !== 'linked') continue;
        const status = this.state.files.get(path);
        if (!status || status.status === 'loading') continue;
        let stamp: string | null = null;
        try {
          const file = await (await fileIn(project, path)).getFile();
          stamp = `${file.lastModified}:${file.size}`;
        } catch {
          stamp = null;
        }
        if (stamp === null ? status.status === 'missing' : stamp === this.stamps.get(path) && status.status === 'ok' && !(await this.mastersChanged(project, path))) continue;
        this.readInto(path);
      }
    } finally {
      this.refreshing = false;
    }
  }

  /**
   * The link state of each file the assembly uses, by project path: files of sub-assemblies too, since
   * they are read the same way. A file without a `link` is linked.
   */
  fileLinks(): Map<string, FileLink['state']> {
    const out = new Map<string, FileLink['state']>();
    const visit = (doc: AssemblyDoc, folder: string) => {
      for (const f of doc.files) {
        const path = joinPath(folder, f.path);
        if (out.has(path)) continue;
        out.set(path, f.link?.state ?? 'linked');
        const sub = this.subDoc(path);
        if (sub) visit(sub, dirName(path));
      }
    };
    visit(this.history.doc, this.folder);
    return out;
  }

  /**
   * Asks for the newer file of a locked or detached file now (ADR 0274 §5.2): the link goes back to
   * following the file, and the file is read again whatever its stamp says, since the lock may have
   * hidden a change that came with the same size and time. The hash of what was read is recorded, so
   * a later lock can tell whether the file changed in the meantime.
   */
  async followFileLink(fileId: Id): Promise<void> {
    const file = this.history.doc.files.find((f) => f.id === fileId);
    if (!file) return;
    const path = joinPath(this.folder, file.path);
    if (!this.execute({ type: 'setFileLink', fileId, state: 'linked' })) return;
    this.stamps.delete(path);
    this.setFile(path, { status: 'loading', stage: 'reading', since: Date.now() });
    const status = await this.readInto(path);
    if (status?.status === 'ok') this.execute({ type: 'setFileLink', fileId, state: 'linked', lastKnownHash: status.key });
  }

  /** 「更新連結」 on every file that was held back: they follow their part files again, each read again now (ADR 0274 §5.2). */
  async followFileLinks(): Promise<void> {
    for (const f of [...this.history.doc.files]) if (f.link && f.link.state !== 'linked') await this.followFileLink(f.id);
  }

  /**
   * 「鎖住連結」: the part keeps what it was last built as when its file changes (ADR 0274 §5.2). The
   * content hash of the file as it is now goes with the record, so the interface can tell later whether
   * the file changed while the link was locked.
   */
  lockFileLink(fileId: Id): void {
    const file = this.history.doc.files.find((f) => f.id === fileId);
    if (!file) return;
    const path = joinPath(this.folder, file.path);
    const status = this.state.files.get(path);
    this.execute({ type: 'setFileLink', fileId, state: 'locked', lastKnownHash: status?.status === 'ok' ? status.key : undefined });
  }

  /** 「斷開連結…」: what detaching costs is said before it is done (ADR 0274 §5.4), so the dialog opens first. */
  requestDetachFileLink(fileId: Id): void {
    if (!this.history.doc.files.some((f) => f.id === fileId)) return;
    this.set({ confirmDetach: fileId });
  }

  closeDetachFileLink(): void {
    this.set({ confirmDetach: null });
  }

  /** 「斷開連結」: the assembly no longer reads the file, and still needs it to build (ADR 0274 §5.4). */
  detachFileLink(fileId: Id): void {
    this.set({ confirmDetach: null });
    const file = this.history.doc.files.find((f) => f.id === fileId);
    if (!file) return;
    const status = this.state.files.get(joinPath(this.folder, file.path));
    this.execute({ type: 'setFileLink', fileId, state: 'detached', lastKnownHash: status?.status === 'ok' ? status.key : undefined });
  }

  /** Whether a master file that the derived part at `path` was built from has changed, or gone, since (C7.5). */
  private async mastersChanged(project: FileSystemDirectoryHandle, path: string): Promise<boolean> {
    for (const [master, stamp] of this.masterStamps.get(path) ?? []) {
      try {
        const file = await (await fileIn(project, master)).getFile();
        if (`${file.lastModified}:${file.size}` !== stamp) return true;
      } catch {
        return true;
      }
    }
    return false;
  }

  /** Every file has been read: the worker lets go of parts nothing here uses. */
  private settled(): void {
    const seen = new Set<string>();
    const keys: string[] = [];
    const visit = (path: string) => {
      if (seen.has(path)) return;
      seen.add(path);
      const s = this.state.files.get(path);
      if (s?.status !== 'ok') return;
      const assembly = this.subDoc(path);
      if (assembly) for (const f of assembly.files) visit(joinPath(dirName(path), f.path));
      else keys.push(s.key);
    };
    for (const f of this.history.doc.files) visit(joinPath(this.folder, f.path));
    if (this.state.insert?.chosen) visit(this.state.insert.chosen);
    // What the worker lets go of, the app must not count as built any more: a file that is read again after it
    // changed back is built again, not taken from a build the worker has released (ADR 0274 §3.2).
    // Only the worker's own list is pruned. The shape stays in `builds`: it is what is on the screen, and a
    // worker that is replaced must not make the part disappear (ADR 0242; `phase3-worker-crash.js`).
    const keep = new Set(keys);
    for (const key of [...this.inWorker]) if (!keep.has(key)) this.inWorker.delete(key);
    void this.host.api.retainParts(keys);
  }

  // ------------------------------------------------------------ solving (A3.2, A3.4)

  /** What the file at `path` is, down through sub-assemblies: a part by its key, or a sub-assembly and what is in it. Null: not read (yet), or not usable. */
  private treeOf(path: string, above: readonly string[] = []): SourceTree | null {
    const status = this.state.files.get(path);
    if (status?.status !== 'ok' || above.includes(path)) return null;
    const assembly = this.subDoc(path);
    if (!assembly) return { kind: 'part', key: this.externalUpdates.get(path)?.key ?? status.key, path };
    const children: Record<Id, SourceTree> = {};
    for (const c of assembly.components) {
      const file = assembly.files.find((f) => f.id === c.file);
      const child = file && this.treeOf(joinPath(dirName(path), file.path), [...above, path]);
      if (child) children[c.id] = child;
    }
    return { kind: 'assembly', doc: assembly, children, path };
  }

  /** What each component of the assembly is (components whose file is not read yet are left out), with what this assembly hides and suppresses inside its sub-assemblies (ADR 0338). */
  private trees(): Record<Id, SourceTree> {
    return withInnerStates(this.history.doc, this.fileTrees());
  }

  /** The same as the files say it, before what this assembly says of it. */
  private fileTrees(): Record<Id, SourceTree> {
    const trees: Record<Id, SourceTree> = {};
    for (const c of this.history.doc.components) {
      const file = this.history.doc.files.find((f) => f.id === c.file);
      const tree = file && this.treeOf(joinPath(this.folder, file.path));
      if (tree) trees[c.id] = tree;
    }
    return trees;
  }

  private leafCache: { doc: AssemblyDoc; files: AssemblyState['files']; solution: AssemblyResult | null; drag: AssemblyState['drag']; pattern: PatternDraft | null; explodeT: number; shown: ReadonlyMap<Id, Pose> | null; leaves: Leaf[]; problems: Map<Id, string>; explodeProblems: Map<Id, string> } | null = null;

  /** The document with the pattern being defined in it (as a preview), for what is drawn. */
  private shownDoc(): AssemblyDoc {
    const doc = this.history.doc;
    const d = this.state.pattern;
    if (!d) return doc;
    const p = d.editing ? d.pattern : { ...d.pattern, id: PREVIEW_PATTERN };
    const list = doc.patterns ?? [];
    return { ...doc, patterns: d.editing ? list.map((x) => (x.id === d.editing ? p : x)) : [...list, p] };
  }

  /** Every part to draw, where it is now (see `leavesOf`). Derived; kept while nothing it depends on changes. */
  leaves(): Leaf[] {
    const { files, solution, drag, pattern, explodeT } = this.state;
    const doc = this.history.doc;
    const shown = this.motionPoses();
    const c = this.leafCache;
    if (c && c.doc === doc && c.files === files && c.solution === solution && c.drag === drag && c.pattern === pattern && c.explodeT === explodeT && c.shown === shown) return c.leaves;
    const base = leavesOf(doc, this.trees(), (id) => this.poseOf(id), solution?.inner);
    // the parts patterns and mirrors add (C15.13); their axes are found among the parts of the components themselves
    const made = patternLeavesOf(this.shownDoc(), base, (axis) => this.lineOf(axis, base));
    let leaves = [...base, ...made.leaves];
    // the exploded view (C15.14): each component's leaves, its sub-assembly's parts and its pattern's instances moved by its offset; no pose is changed
    const exploding = explosionOffsets(doc, (axis) => this.lineOf(axis, base));
    if (explodeT > 0) leaves = explodeLeaves(leaves, exploding.offsets, explodeT);
    this.leafCache = { doc, files, solution, drag, pattern, explodeT, shown, leaves, problems: made.problems, explodeProblems: exploding.problems };
    this.ensureMirrors(leaves);
    return leaves;
  }

  /** Every part with the components at the poses given (and the parts inside sub-assemblies where `inner` has them): what a drag asks about before it shows a pose (A3.6). */
  private leavesAt(poses: ReadonlyMap<Id, Pose>, inner: AssemblyResult['inner']): Leaf[] {
    const base = leavesOf(this.history.doc, this.trees(), (id) => poses.get(id) ?? null, inner);
    return [...base, ...patternLeavesOf(this.shownDoc(), base, (axis) => this.lineOf(axis, base)).leaves];
  }

  /** Every part where it is assembled (the exploded view does not move it): what mass properties and interference are worked out on. */
  assembledLeaves(): Leaf[] {
    if (this.state.explodeT === 0) return this.leaves();
    const doc = this.history.doc;
    const base = leavesOf(doc, this.trees(), (id) => this.poseOf(id), this.state.solution?.inner);
    return [...base, ...patternLeavesOf(this.shownDoc(), base, (axis) => this.lineOf(axis, base)).leaves];
  }

  /** Every part where the mates put it, whatever a drag, a motion study or the exploded view shows: what a part edited in place is seen among (ADR 0324). */
  settledLeaves(): Leaf[] {
    const { solution } = this.state;
    return this.leavesAt(new Map([...(solution?.poses ?? []), ...this.history.doc.components.map((c) => [c.id, solution?.poses.get(c.id) ?? c.placement] as const)]), solution?.inner);
  }

  /** The motion study running, to cancel (ADR 0301 §3.7). */
  private motionJob: RunningJob<AssemblyMotionChecked> | null = null;
  motionLimitMs = MOTION_LIMIT_MS;

  /**
   * Runs the motion study `studyId` with its collisions checked (ADR 0301 §3.5–§3.7), in a worker of its own: the parts on screen and their worker
   * are not touched, and a cancel terminates only the study's worker. `progress` hears each frame's driver value. Rejects with why the study cannot
   * run, with `JobStopped` when it is cancelled, runs out of time or its worker crashes, and with `motion.stale` when the assembly changed meanwhile.
   */
  async runMotionStudy(studyId: Id, progress?: (value: number) => void): Promise<MotionRun> {
    if (this.motionJob) throw new Error(t('motion.running'));
    const doc = this.history.doc;
    const trees = this.trees();
    const unmirror = (key: string) => key.slice(0, -mirrorKey('').length);
    const leaves = this.assembledLeaves();
    const base = leaves.filter((l) => !l.instanceOf);
    const { components, unchecked } = motionComponentsOf(leaves, (id) => this.poseOf(id), unmirror, false, { patterns: this.shownDoc().patterns ?? [], lineOf: (axis) => this.lineOf(axis, base) });
    const names = Object.fromEntries(this.interferenceInput().names);
    // what moves on its own inside a flexible sub-assembly is checked on its own (ADR 0342)
    for (const l of leaves) if (l.body) names[unitOf(l)] = this.ownerLabel(l.top, l.body.split('/').slice(1));
    const keys = [...new Set(components.flatMap((c) => c.parts.map((p) => p.part)))];
    const parts = await this.host.api.motionParts(keys);
    // one wrap, kept to the end: a second wrap of the same worker would never be answered (AGENTS 2026-11-07)
    let jobApi: Remote<JobApi>;
    const job = startJob(
      () => watchLoad(new Worker(new URL('../worker/job.worker.ts', import.meta.url), { type: 'module' })),
      (worker) => (jobApi = wrap<JobApi>(worker)).init(getLocale()),
      () => jobApi.motionSweep({ doc, trees, studyId, parts, components, names }, progress ? proxy(progress) : undefined),
      this.motionLimitMs,
    );
    this.motionJob = job;
    try {
      const swept = await job.answer;
      if (this.history.doc !== doc) throw new Error(t('motion.stale'));
      return { ...swept, unchecked, names };
    } finally {
      this.motionJob = null;
    }
  }

  /** The parts in the view (by leaf id) of the units a motion study names in a contact: a component's own, or one copy's (not its seed's). */
  leavesOfUnits(units: readonly string[]): string[] {
    return this.leaves().filter((l) => units.includes(unitOf(l))).map((l) => l.id);
  }

  /** Stops the motion study running: its worker is terminated; nothing else is. */
  cancelMotionStudy(): void {
    this.motionJob?.cancel();
  }

  /**
   * What interference (E2.1) is asked of: the components as the user sees them (a sub-assembly one, each copy of a pattern or mirror its own), each as its
   * parts and where they are assembled, and what each is called in the list.
   */
  interferenceInput(at?: { poses: ReadonlyMap<Id, Pose>; inner?: AssemblyResult['inner'] }, within = false): { components: InterferenceComponent[]; names: Map<string, string>; tops: Map<string, string> } {
    const unmirror = (key: string) => key.slice(0, -mirrorKey('').length);
    const names = new Map<string, string>();
    const tops = new Map<string, string>();
    const leaves = at ? this.leavesAt(at.poses, at.inner) : this.assembledLeaves();
    // with `within` every part is a component (the ones inside a sub-assembly are compared with each other): a part in a sub-assembly is named after it
    const groups = interferenceGroups(leaves, { parts: within });
    const perTop = new Map<string, number>();
    for (const l of leaves) perTop.set(l.top, (perTop.get(l.top) ?? 0) + 1);
    const seen = new Map<string, number>();
    for (const g of groups) {
      const owner = this.ownerLabel(g.top);
      const inside = within && g.instance === null && (perTop.get(g.top) ?? 0) > 1;
      let partName = inside ? bomName(g.leaves[0]!.file ?? g.leaves[0]!.key) : '';
      if (inside) {
        // two parts of one name in a sub-assembly (a pair of pins): the second is <2>, as the components of an assembly are
        const n = (seen.get(`${g.top}|${partName}`) ?? 0) + 1;
        seen.set(`${g.top}|${partName}`, n);
        if (n > 1) partName = `${partName}<${n}>`;
      }
      const base = inside ? t('interference.inside', { owner, part: partName }) : owner;
      const pattern = g.instance ? (this.history.doc.patterns?.find((p) => p.id === g.instance!.pattern)?.name ?? g.instance.pattern) : '';
      names.set(g.id, g.instance ? (g.instance.label === null ? t('interference.mirror', { name: base, pattern }) : t('interference.instance', { name: base, pattern, label: g.instance.label })) : base);
      tops.set(g.id, g.top);
    }
    return { components: groups.map((g) => ({ id: g.id, parts: g.leaves.map((l) => interferencePart(l, unmirror)) })), names, tops };
  }

  /**
   * The mass properties of the assembly (E1.2): its parts put together at their positions. Derived.
   * `exact` has the integrated figures of parts by key (ADR 0241); a part's density stays that of its build.
   */
  physical(exact?: ReadonlyMap<string, MassProps>): Physical {
    const suffix = t('pattern.mirrorSuffix');
    return assemblyPhysical(
      this.assembledLeaves().map((l) => {
        const base = bomName(l.file ?? l.key);
        const key = l.mirrored ? l.key.slice(0, -mirrorKey('').length) : l.key;
        const mass = this.state.builds.get(key)?.mass ?? undefined;
        const better = exact?.get(key);
        return { name: l.mirrored ? `${base}${suffix}` : base, pose: l.pose, mirrored: !!l.mirrored, mass: mass && better ? { ...mass, center: better.center, inertia: better.inertia } : mass };
      }),
    );
  }

  /** The parts whose centre and inertia go into `physical`: those read with a material, each once however often it is placed. */
  physicalKeys(): string[] {
    const keys = this.assembledLeaves().map((l) => (l.mirrored ? l.key.slice(0, -mirrorKey('').length) : l.key));
    return [...new Set(keys)].filter((key) => this.state.builds.get(key)?.mass?.density != null);
  }

  /** The parts list (C15.16) of the assembly as it is now: flat and indented. Derived from the document and the parts read, never stored. */
  bom(): { flat: BomRow[]; indented: BomRow[] } {
    return buildBom({ doc: this.history.doc, trees: this.trees(), propsOf: (key) => this.state.builds.get(key)?.properties, isReference: (key) => this.state.builds.get(key)?.referenceOnly === true, problems: this.patternProblems() });
  }

  /** Capture the active explosion at each authored step without editing document or display state. */
  disassemblySnapshot(): DisassemblySnapshot {
    const doc = this.history.doc;
    const view = activeExplosion(doc);
    if (!view?.steps.length) throw new Error(t('export.disassemblyNoSteps'));
    this.stepRequest(); // validate the resolved sources and solver readiness, as with other assembly exports
    const assembled = this.assembledLeaves();
    const base = assembled.filter((leaf) => !leaf.instanceOf);
    const axisOf = (axis: PatternAxis) => this.lineOf(axis, base);
    const { paths, problems } = explosionOffsets(doc, axisOf);
    if (problems.size) throw new Error([...problems.values()].join(' · '));
    const visible = assembled.filter((leaf) => !leaf.hidden);
    if (!visible.length) throw new Error(t('export.disassemblyNoParts'));
    const bom = this.bom().flat;
    const rows = new Map(bom.map((row) => [JSON.stringify([row.path, row.mirrored]), row.item]));
    const meshes: DisassemblySnapshot['meshes'] = [];
    const meshIndices = new Map<string, number>();
    const parts = visible.map((leaf) => {
      const label = this.ownerLabel(leaf.top, leaf.path);
      let mesh = meshIndices.get(leaf.key);
      if (mesh === undefined) {
        const build = this.state.builds.get(leaf.key);
        if (!build?.mesh?.indices.length || build.problems.length) throw new Error(t('export.disassemblyMissingMesh', { part: label }));
        mesh = meshes.length;
        meshIndices.set(leaf.key, mesh);
        meshes.push(build.mesh);
      }
      return { id: leaf.id, label, mesh, item: rows.get(JSON.stringify([leaf.file ?? '', !!leaf.mirrored])), transparent: leaf.transparent };
    });
    const poses = (leaves: readonly Leaf[]) => Object.fromEntries(leaves.map(({ id, pose }) => {
      if (!pose.position.every(Number.isFinite) || !pose.rotation.every(Number.isFinite)) throw new Error(t('export.disassemblyInvalidPose'));
      return [id, pose];
    }));
    const stepsTaken = new Map<Id, number>();
    const offsets = new Map<Id, Vec3>();
    const stages = [{ name: t('export.disassemblyAssembled'), poses: poses(visible) }];
    for (const step of view.steps) {
      for (const id of step.components) {
        const index = stepsTaken.get(id) ?? 0;
        const position = paths.get(id)?.[index];
        if (position) {
          offsets.set(id, position);
          stepsTaken.set(id, index + 1);
        }
      }
      stages.push({ name: step.name, poses: poses(explodeLeaves(visible, offsets)) });
    }
    return { name: this.name(), meshes, parts, bom: bom.map(({ item, name, qty, partNo }) => ({ item, name, qty, partNo })), stages };
  }

  /** Why a pattern has no instances (its axis is gone, its definition does not read); empty when all is well. Derived. */
  patternProblems(): ReadonlyMap<Id, string> {
    this.leaves();
    return this.leafCache?.problems ?? new Map();
  }

  /** A pattern's direction or axis found in the assembly: one of its axes, or the line an element of a component stands for. */
  private lineOf(axis: PatternAxis, base: readonly Leaf[]): PatternLine | null {
    if (axis.kind === 'axis') return ASSEMBLY_AXES[axis.axis];
    const g = this.elementGeometry(axis.ref, base);
    if (!g) return null;
    if (g.kind === 'plane') return { origin: g.origin, dir: g.normal };
    const line = axisOf(g);
    return line ? { origin: line.p, dir: line.d } : null;
  }

  /** Mirrored parts asked for and not built yet (or being built). */
  private mirrorsAsked = new Set<string>();

  /** Builds the mirror of every part a mirror shows (C15.13), once, when the part itself is built. */
  private ensureMirrors(leaves: readonly Leaf[]): void {
    for (const l of leaves) {
      if (!l.mirrored || this.state.builds.has(l.key) || this.mirrorsAsked.has(l.key) || this.closed) continue;
      const partKey = l.key.slice(0, -mirrorKey('').length);
      if (!this.state.builds.has(partKey)) continue; // when the part comes, leaves() runs again
      this.mirrorsAsked.add(l.key);
      void this.host.api.buildMirrorPart(partKey).then((build) => {
        if (build && !this.closed) this.set({ builds: new Map(this.state.builds).set(build.key, build) });
      }, () => this.mirrorsAsked.delete(l.key));
    }
  }

  /**
   * Reads one part file again, whether or not it was read before (ADR 0274 §3.2): the part that was edited while the
   * assembly was put away is read again; the other parts keep the shapes they have. The worker builds a part once per
   * content, so an unchanged file is not built again either.
   */
  reread(path: string): void {
    if (this.closed) return;
    this.brokenBefore = this.notHolding();
    this.setFile(path, { status: 'loading', stage: 'reading', since: Date.now() });
    this.readInto(path);
  }

  /** The mates that are not holding now: their element is gone, or they contradict each other. */
  private notHolding(): Set<Id> {
    const out = new Set<Id>();
    for (const m of this.history.doc.mates) {
      const r = this.state.solution?.mates.get(m.id);
      if (r && r.status !== 'ok' && r.status !== 'suppressed') out.add(m.id);
    }
    return out;
  }

  /** The mates the change broke are pointed out (ADR 0274 §3.3): the assembly still builds; the mate is what is wrong. */
  private reportBroken(solution: AssemblyResult): void {
    const before = this.brokenBefore;
    this.brokenBefore = null;
    if (!before) return;
    const broke = brokenMates(this.history.doc.mates, before, solution.mates);
    if (!broke.length) return;
    this.host.notify(t('assembly.partEditBrokeMates', { n: broke.length, names: broke.map((m) => m.name).join(t('cmd.listSeparator')) }), 'error');
  }

  /** Solves the mates, with the mate being defined; a newer request replaces one still waiting. */
  private requestSolve(): void {
    if (this.solving) {
      this.solveAgain = true;
      return;
    }
    void this.solve();
  }

  /** A solve is running or waiting: `solution` may still be one made before the latest change (a file read since, a mate edited). */
  get solvePending(): boolean {
    return this.solving || this.solveAgain;
  }

  private async solve(): Promise<void> {
    this.solving = true;
    try {
      const solution = await this.host.api.solveAssembly(this.solveDoc(), this.trees());
      if (!this.solveAgain) {
        this.set({ solution });
        void this.updateExternals(solution);
      }
      this.reportBroken(solution);
    } catch (e) {
      this.host.notify(`結合求解失敗：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      this.solving = false;
      if (this.solveAgain) {
        this.solveAgain = false;
        void this.solve();
      }
    }
  }

  /**
   * Follows the external part references on the solved assembly (ADR 0324, slice 2): each part whose relative pose
   * moved is rebuilt with the new poses, at most 5 passes; an update that does not settle is rolled back whole and
   * the related parts and mates are named. What settled updates the screen and is marked unsaved; the part files
   * are written only when the assembly is saved and the user confirms it (A3).
   */
  private async updateExternals(solution: AssemblyResult): Promise<void> {
    if (this.updatingExternals || this.closed || this.host.locked?.()) return;
    const assemblyKey = this.ownPath();
    if (!assemblyKey) return; // references belong to a saved assembly file: nothing to match them against yet
    if (this.state.drag || this.motionJob) return; // what is shown now is not where the assembly sits
    this.updatingExternals = true;
    try {
      const reply = await this.host.api.updateExternalParts({ assembly: this.history.doc, assemblyKey, trees: this.trees(), poses: new Map(solution.poses) });
      if (this.closed) return;
      if (reply.status === 'unstable') {
        this.host.notify(reply.message ?? t('asm.externalUnstable'), 'error');
        return;
      }
      if (reply.updated.length === 0) return;
      const project = this.project;
      if (!project) return;
      for (const u of reply.updated) {
        const masters = await gatherSources(project, u.path, u.bytes);
        const key = await contentKey(u.bytes, masters.sources);
        const build = await this.host.api.buildPart(key, u.bytes, undefined, masters.sources.length > 0 ? masters.sources : undefined);
        if (!build.mesh && build.problems.length > 0) {
          this.host.notify(t('asm.updatesFailed', { path: u.path, why: build.problems.join('; ') }), 'error');
          continue;
        }
        this.inWorker.add(key);
        this.set({ builds: new Map(this.state.builds).set(key, build) });
        this.externalUpdates.set(u.path, { bytes: u.bytes, key });
      }
      this.set({ solution: { ...solution, poses: new Map(reply.poses) }, dirty: true });
    } catch (e) {
      this.host.notify(t('asm.externalUpdateFailed', { why: e instanceof Error ? e.message : String(e) }), 'error');
    } finally {
      this.updatingExternals = false;
    }
  }

  /** The document as solved: with the mate being defined in place of (or after) the others. */
  private solveDoc(): AssemblyDoc {
    const doc = this.history.doc;
    const d = this.state.mate;
    const m = d && this.draftMate(d, false);
    if (!d || !m) return doc;
    return { ...doc, mates: d.editing ? doc.mates.map((x) => (x.id === d.editing ? m : x)) : [...doc.mates, m] };
  }

  /** Where a component is now: as dragged, as a motion study shows it, as solved, or its placement until the first solve. */
  poseOf(componentId: Id): Pose | null {
    return (
      this.state.drag?.poses?.get(componentId) ??
      this.motionPoses()?.get(componentId) ??
      this.state.solution?.poses.get(componentId) ??
      this.history.doc.components.find((c) => c.id === componentId)?.placement ??
      null
    );
  }

  /**
   * The assembly as STEP is written (F1.2): each part file used once, each component where it is shown
   * now. Throws, saying why, when a part cannot be read (nothing is left out silently) or the mates are
   * still being solved (the poses would be the old ones).
   */
  stepRequest(): AssemblyStepRequest {
    const doc = this.history.doc;
    if (doc.components.every((c) => c.suppressed)) throw new Error('組合件沒有零組件');
    if (this.solvePending) throw new Error('結合正在求解，請稍後再輸出');
    const structure = stepStructure(doc, this.folder, this.trees(), (id) => this.poseOf(id), this.state.solution?.inner, (path) => {
      const status = this.state.files.get(path);
      return status?.status === 'missing' || status?.status === 'error' ? status.message : '尚未讀取';
    }, { axisOf: (axis) => this.lineOf(axis, this.leaves().filter((l) => !l.instanceOf)) });
    if (structure.unreadable.length) throw new Error(`有 ${structure.unreadable.length} 個零件檔無法讀取：${structure.unreadable.map((u) => `${u.path}（${u.why}）`).join('、')}`);
    return { name: this.name(), parts: structure.parts, subs: structure.subs, instances: structure.instances };
  }

  /** Whether a component is a sub-assembly (its file is an assembly that was read). */
  isSubAssembly(componentId: Id): boolean {
    const doc = this.history.doc;
    const c = doc.components.find((x) => x.id === componentId);
    const file = c && doc.files.find((f) => f.id === c.file);
    const status = file && this.state.files.get(joinPath(this.folder, file.path));
    return status?.status === 'ok' && !!status.assembly;
  }

  /** The rebuilt part of a component. */
  buildOf(componentId: Id): PartBuildPayload | null {
    const doc = this.history.doc;
    const c = doc.components.find((x) => x.id === componentId);
    const file = c && doc.files.find((f) => f.id === c.file);
    const status = file && this.state.files.get(joinPath(this.folder, file.path));
    return status?.status === 'ok' ? (this.state.builds.get(status.key) ?? null) : null;
  }

  /** The rebuilt part of a leaf (a part inside a sub-assembly, or a component that is a part). */
  buildOfLeaf(leaf: Leaf): PartBuildPayload | null {
    return this.state.builds.get(leaf.key) ?? null;
  }

  /** The part and the pose a mate's element is on: the component's own, or the leaf its path leads to inside a sub-assembly. */
  elementPart(ref: MateRef, leaves: readonly Leaf[] = this.leaves()): { build: PartBuildPayload; pose: Pose } | null {
    if (ref.component === null) return null;
    const leaf = ref.path?.length ? leafAt(leaves, ref.component, ref.path) : null;
    const build = leaf ? this.buildOfLeaf(leaf) : ref.path?.length ? null : this.buildOf(ref.component);
    const pose = leaf ? leaf.pose : ref.path?.length ? null : this.poseOf(ref.component);
    return build && pose ? { build, pose } : null;
  }

  /**
   * What 「正視於」 looks straight at in an assembly (ADR 0148): the plane — a planar face, a plane of a component or of the assembly — picked last: the mate's
   * second element, else its first, else the last datum picked in the FeatureManager. Placed where the component is now (assembly coordinates). A whole component
   * chosen with nothing flat picked looks at its front datum plane (B2.6), as SolidWorks's Normal To does. Null when there is nothing picked at all, or what is
   * picked is not flat (an edge, a vertex, an origin, a curved face): the action then returns to the isometric view, as in a part.
   */
  normalFrame(): PlaneFrame | null {
    const { mate, picks, selected } = this.state;
    const ref = mate ? (mate.b ?? mate.a) : (picks.at(-1) ?? null);
    const geometry = ref ? this.elementGeometry(ref) : null;
    if (geometry?.kind === 'plane') return planeFrame(geometry.origin, geometry.normal);
    if (ref || selected === null) return null;
    const front = this.elementGeometry({ component: selected, ref: { kind: 'datum', name: 'plane:front' } });
    return front?.kind === 'plane' ? planeFrame(front.origin, front.normal) : null;
  }

  /** An element's geometry where it is now, in assembly coordinates (for what the PropertyManager offers). */
  elementGeometry(ref: MateRef, leaves: readonly Leaf[] = this.leaves()): MateGeometry | null {
    const { name, kind } = ref.ref;
    const datum = (planes: PartBuildPayload['planes'] | undefined): MateGeometry | null => {
      if (name === 'origin') return { kind: 'point', point: [0, 0, 0] };
      const frame = isDatumPlaneName(name) ? DATUM_PLANES[name] : planes?.find((p) => p.id === name)?.frame;
      return frame ? { kind: 'plane', origin: frame.origin, normal: frame.normal } : null;
    };
    if (ref.component === null) return kind === 'datum' ? datum(undefined) : null;
    // the planes and the origin of a sub-assembly itself (no path) are where the sub-assembly is, in its own coordinates
    const own = !ref.path?.length && !this.buildOf(ref.component) && this.isSubAssembly(ref.component);
    if (own) {
      const pose = this.poseOf(ref.component);
      const local = kind === 'datum' ? datum(undefined) : null;
      return local && pose ? placed(local, pose) : null;
    }
    const part = this.elementPart(ref, leaves);
    if (!part) return null;
    const { build, pose } = part;
    let local: MateGeometry | null = null;
    if (kind === 'datum') local = datum(build.planes);
    else if (kind === 'face') local = build.faceGeometry[build.faceNames.indexOf(name)] ?? null;
    else if (kind === 'edge') local = build.edgeGeometry[build.edgeNames.indexOf(name)] ?? null;
    else if (kind === 'vertex') {
      const i = build.vertexNames.indexOf(name);
      if (i >= 0) local = { kind: 'point', point: [build.vertexPoints[3 * i]!, build.vertexPoints[3 * i + 1]!, build.vertexPoints[3 * i + 2]!] };
    }
    return local && placed(local, pose);
  }

  // ------------------------------------------------------------ mates (C15.8, C15.12)

  /** 「結合」: opens the PropertyManager; elements are then picked in the graphics area or the flyout tree. */
  startMate(): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    if (this.state.insert) this.cancelInsert();
    if (this.state.move) this.closeMove();
    if (this.state.pattern) this.cancelPattern();
    this.leaveExplode();
    const picks = this.state.picks;
    this.set({ mate: { editing: null, a: null, b: null, type: null }, selected: null, picks: [] });
    // what was picked in the FeatureManager comes first, as if picked now (SolidWorks: two planes chosen in the tree, then 結合)
    for (const ref of picks.slice(0, 2)) this.pickElement(ref);
  }

  /** Alt-drag uses the ordinary mate preview, but commits only after a successful solve. */
  startSmartMate(source:MateRef):boolean {
    if (this.host.locked?.()) return false;
    const c=this.history.doc.components.find(c=>c.id===source.component);
    if(!c || c.fixed || c.suppressed || this.state.mate || this.state.insert || this.state.move || this.state.pattern || this.state.exploded || !this.elementGeometry(source)) return false;
    this.set({smartMate:true,mate:{editing:null,a:source,b:null,type:null},selected:null,picks:[]});
    return true;
  }
  hoverSmartMate(target:MateRef|null):void {
    const d=this.state.mate;
    if(!this.state.smartMate || !d?.a) return;
    const b=target?.component!==d.a.component?target:null;
    if(b&&sameRef(d.b,b) || !d.b&&!b) return;
    const next=this.suggested({...d,b,type:null});
    this.setDraft({...next,type:next.type && ['coincident','concentric','tangent'].includes(next.type)?next.type:null});
  }
  flipMateAlignment():void {
    const d=this.state.mate;
    if(!d?.type) return;
    if(d.align) this.setMateOptions({align:d.align==='aligned'?'antiAligned':'aligned'});
    else if(d.type==='tangent') this.setMateOptions({flip:!d.flip});
  }
  private smartSeatingFace(ref:MateRef):MateRef|null {
    if(ref.ref.kind!=='edge') return null;
    const b=this.elementPart(ref)?.build;
    const index=b?.edgeNames.indexOf(ref.ref.name)??-1;
    const circle=b?.edgeGeometry[index];
    if(!b || circle?.kind!=='circle')return null;
    const faces=(b.edgeFaces?.[index]??[]).filter(i=>{
      const g=b.faceGeometry[i];
      return g?.kind==='plane' && Math.abs(g.normal.reduce((s,v,k)=>s+v*circle.normal[k]!,0))>1-1e-6;
    });
    if(faces.length!==1)return null;
    const face=faces[0]!;
    return {...ref,ref:{kind:'face',name:b.faceNames[face]!,fingerprint:b.faceFingerprints[face]}};
  }
  async finishSmartMate(cancelled:boolean):Promise<void> {
    const d=this.state.mate;
    if(!this.state.smartMate) return;
    if(cancelled || !d?.a || !d.b || !d.type) return this.cancelMate();
    const before=this.history.doc;
    const first=this.draftMate(d,true);
    if(!first) return this.cancelMate();
    const mates=[first];
    const ga=this.elementGeometry(d.a),gb=this.elementGeometry(d.b);
    if(d.type==='concentric' && ga?.kind==='circle' && gb?.kind==='circle') {
      const a=this.smartSeatingFace(d.a),b=this.smartSeatingFace(d.b);
      const pa=a&&this.elementGeometry(a),pb=b&&this.elementGeometry(b);
      if(a&&b&&pa&&pb) {
        const ids=new IdAllocator(before.idCounters,[...assemblyIdsInUse(before),first.id]);
        const seating=this.draftMate(this.withOptions({editing:null,a,b,type:'coincident'},pa,pb,false),true);
        if(seating)mates.push({...seating,id:ids.take('mate')});
      }
    }
    try {
      const solved=await this.host.api.solveAssembly({...before,mates:[...before.mates,...mates]},this.trees());
      if(this.history.doc!==before || this.state.mate!==d || !this.state.smartMate) return;
      if(mates.some(m=>solved.mates.get(m.id)?.status!=='ok') || [...solved.mates.values()].some(m=>m.status!=='ok'&&m.status!=='suppressed')) {
        this.host.notify(t('smartMate.conflict'),'error');
        return this.cancelMate();
      }
      this.set({smartMate:false,mate:null});
      this.execute({type:'insertMates',mates});
    } catch(e) {
      this.host.notify(t('smartMate.failed',{why:e instanceof Error?e.message:String(e)}),'error');
      this.cancelMate();
    }
  }

  /** 「編輯結合」: the PropertyManager with the mate's definition; ✓ replaces it. */
  editMate(id: Id): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const m = this.history.doc.mates.find((x) => x.id === id);
    if (!m) return;
    if (this.state.insert) this.cancelInsert();
    const value = m.value === undefined ? {} : { value: m.value };
    this.set({
      mate: {
        editing: id,
        a: m.a,
        b: m.b,
        type: m.type,
        ...(m.align ? { align: m.align } : {}),
        ...value,
        ...(m.flip ? { flip: true } : {}),
        ...(m.more ? { more: m.more } : {}),
        ...(m.ratio ? { ratio: m.ratio } : {}),
        ...(m.centered ? { centered: true } : {}),
        ...(m.min !== undefined ? { min: m.min } : {}),
        ...(m.max !== undefined ? { max: m.max } : {}),
      },
      selected: id,
    });
    this.requestSolve();
  }

  /**
   * A picked element fills the first empty selection box; picking a chosen one again removes it; a
   * third replaces the second. With both chosen, the mate SolidWorks would suggest is set up.
   */
  pickElement(ref: MateRef): void {
    const md = this.state.motion;
    if (md?.picking && md.driver.kind === 'turn') {
      // an element of a turn (ADR 0301 §3.3): the next one not yet picked is asked for next
      const driver = { ...md.driver, [md.picking]: ref };
      const next = (['axis', 'a', 'b'] as const).find((k) => !driver[k]) ?? null;
      this.set({ motion: { ...md, driver, picking: next, run: null } });
      return;
    }
    const ed = this.state.explode;
    if (ed?.picking) {
      // the direction of an explode step: an element of any component
      this.set({ explode: { ...ed, step: { ...ed.step, axis: { kind: 'ref', ref } }, picking: false } });
      return;
    }
    const cd = this.state.copy;
    if (cd?.picking) return this.pickForCopy(cd, ref);
    const pd = this.state.pattern;
    if (pd?.picking) {
      // a direction or axis for the pattern, an element of any component (C15.13)
      this.set({ pattern: { ...pd, pattern: { ...pd.pattern, [pd.picking]: { kind: 'ref', ref } }, picking: null } });
      return;
    }
    const d = this.state.mate;
    if (!d) return;
    if (isPlacedMate(d.type)) return this.pickPlaced({ ...d, type: d.type }, ref);
    let { a, b } = d;
    if (sameRef(a, ref)) [a, b] = [b, null];
    else if (sameRef(b, ref)) b = null;
    else {
      const other = a && b ? a : (a ?? b);
      if (other && other.component === ref.component) return this.host.notify('兩個元素必須在不同的零組件上（或一個是組合件本身的基準面）', 'error');
      if (!a) a = ref;
      else b = ref;
    }
    this.setDraft(this.suggested({ ...d, a, b }));
  }

  /**
   * An advanced or mechanical mate (C15.9, C15.10) takes its elements in order: a picked one fills the first empty place, a chosen one picked again leaves it.
   * Its places are on one or the other of its two components (`side`): both width faces on one, both tab faces on the other.
   */
  private pickPlaced(d: MateDraft & { type: PlacedMateType }, ref: MateRef): void {
    const slots = mateSlots(d);
    const at = slots.findIndex((s) => sameRef(s, ref));
    if (at >= 0) slots[at] = null;
    else {
      const free = slots.findIndex((s) => s === null);
      if (free < 0) return;
      const { side, labels } = placesOf(d.type);
      for (const [i, s] of slots.entries()) {
        if (!s || !side) continue;
        const together = side[i] === side[free];
        if (together === (s.component === ref.component)) continue;
        const first = t(`matePanel.slot.${labels[i]!}`);
        if (d.type === 'width') return this.host.notify(t(together ? 'mate.widthPickSame' : 'mate.widthPickOther'), 'error');
        return this.host.notify(t(together ? 'mate.pickSameAs' : 'mate.pickOtherThan', { first }), 'error');
      }
      slots[free] = ref;
    }
    this.setDraft(this.withPlacedOptions(withMateSlots(d, slots)));
  }

  /** What a mechanical mate starts from, once its elements are there: the sizes of the gears, a turn of the pinion, a lead of 1 mm. A rack picked second is put first. */
  private withPlacedOptions(d: MateDraft): MateDraft {
    let out = d;
    let [ga, gb] = [d.a && this.elementGeometry(d.a), d.b && this.elementGeometry(d.b)];
    if (!ga || !gb) return out;
    if (d.type === 'rack' && ga.kind !== 'line' && gb.kind === 'line') {
      out = { ...out, a: d.b, b: d.a };
      [ga, gb] = [gb, ga];
    }
    const across = (g: MateGeometry) => ('radius' in g ? Math.round(g.radius * 2e6) / 1e6 : null);
    const [da, db] = [across(ga), across(gb)];
    if (d.type === 'gear' && !d.ratio) out = { ...out, ratio: da && db ? [String(da), String(db)] : ['1', '1'] };
    if (d.type === 'rack' && d.value === undefined) out = { ...out, value: db ? `pi*${db}` : '10' };
    if (d.type === 'screw' && d.value === undefined) out = { ...out, value: '1' };
    if ((d.type === 'screw' || d.type === 'hinge') && !d.align) out = { ...out, align: closerAlignment(ga, gb) };
    return out;
  }

  /** Type, alignment and value for a pair: kept when they still fit, else what SolidWorks would take. */
  private suggested(d: MateDraft): MateDraft {
    const ga = d.a && this.elementGeometry(d.a);
    const gb = d.b && this.elementGeometry(d.b);
    if (!ga || !gb) return { editing: d.editing, a: d.a, b: d.b, type: d.b ? d.type : null, ...limitsOf(d) };
    const both = d.a!.component !== null && d.b!.component !== null;
    const type = d.type && supportedTypes(ga, gb, both).includes(d.type) ? d.type : defaultType(ga, gb, both);
    return this.withOptions({ ...d, type }, ga, gb, d.type === type);
  }

  /** The options a type needs, from the elements as they are now (unless kept from before). */
  private withOptions(d: MateDraft, ga: MateGeometry, gb: MateGeometry, keep: boolean): MateDraft {
    const out: MateDraft = { editing: d.editing, a: d.a, b: d.b, type: d.type, ...limitsOf(d) };
    if (!d.type) return out;
    if (hasAlignment(d.type, ga, gb)) out.align = keep && d.align ? d.align : closerAlignment(ga, gb);
    const now = currentValue(d.type, ga, gb);
    if (now) {
      out.value = keep && d.value !== undefined ? d.value : shown(d.type, now.value);
      out.flip = keep && d.value !== undefined ? !!d.flip : now.flip;
    }
    return out;
  }

  /** The types the PropertyManager can offer for the chosen elements. */
  mateTypes(): MateType[] {
    const d = this.state.mate;
    const ga = d?.a && this.elementGeometry(d.a);
    const gb = d?.b && this.elementGeometry(d.b);
    return ga && gb ? supportedTypes(ga, gb, d!.a!.component !== null && d!.b!.component !== null) : [];
  }

  setMateType(type: MateType): void {
    const d = this.state.mate;
    if (!d) return;
    if (isPlacedMate(type)) {
      // an advanced or mechanical mate keeps the two that are picked and waits for the rest (C15.9)
      const next: MateDraft & { type: PlacedMateType } = { editing: d.editing, a: d.a, b: d.b, type };
      return this.setDraft(this.withPlacedOptions(withMateSlots(next, mateSlots(next))));
    }
    const ga = d.a && this.elementGeometry(d.a);
    const gb = d.b && this.elementGeometry(d.b);
    const { more: _more, ratio: _ratio, centered: _centered, ...plain } = d;
    if (ga && gb) this.setDraft(this.withOptions({ ...plain, type }, ga, gb, false));
  }

  setMateOptions(options: Pick<MateDraft, 'align' | 'value' | 'flip' | 'min' | 'max' | 'ratio' | 'centered'>): void {
    const d = this.state.mate;
    if (d) this.setDraft({ ...d, ...options });
  }

  private setDraft(mate: MateDraft): void {
    this.set({ mate });
    this.requestSolve();
  }

  /**
   * The draft as a mate: null until it is complete and its value reads. `final` gives a new mate its
   * id and name (a preview has neither).
   */
  private draftMate(d: MateDraft, final: boolean): Mate | null {
    if (!d.a || !d.b || !d.type) return null;
    if (isPlacedMate(d.type) && mateSlots(d).some((s) => s === null)) return null;
    const doc = this.history.doc;
    const before = d.editing ? doc.mates.find((m) => m.id === d.editing) : undefined;
    let value: string | undefined;
    if (d.type === 'distance' || d.type === 'angle') {
      value = d.value?.trim();
      try {
        if (!value) return null;
        const v = d.type === 'distance' ? evalLength(value) : evalAngle(value);
        if (!Number.isFinite(v) || v < 0) return null;
      } catch {
        return null;
      }
    }
    if (d.type === 'rack' || d.type === 'screw') {
      value = d.value?.trim();
      try {
        if (!value || !(evalLength(value) > 0)) return null;
      } catch {
        return null;
      }
    }
    let ratio: [string, string] | undefined;
    if (d.type === 'gear') {
      ratio = [d.ratio?.[0].trim() ?? '', d.ratio?.[1].trim() ?? ''];
      try {
        if (!ratio.every((e) => e && evalNumber(e) > 0)) return null;
      } catch {
        return null;
      }
    }
    // limits (C15.9): empty is none; what is typed has to read
    let min: string | undefined;
    let max: string | undefined;
    if (d.type === 'distance' || d.type === 'angle') {
      for (const [key, typed] of [['min', d.min], ['max', d.max]] as const) {
        const text = typed?.trim();
        if (!text) continue;
        try {
          const v = d.type === 'distance' ? evalLength(text) : evalAngle(text);
          if (!Number.isFinite(v) || v < 0) return null;
        } catch {
          return null;
        }
        if (key === 'min') min = text;
        else max = text;
      }
    }
    let relative: Pose | undefined;
    if (d.type === 'lock') {
      const same = before?.type === 'lock' && before.relative && before.a.component === d.a.component && before.b.component === d.b.component;
      const pa = d.a.component ? this.mateFrame(d.a) : null;
      const pb = d.b.component ? this.mateFrame(d.b) : null;
      relative = same ? before.relative : pa && pb ? relativePose(pa, pb) : undefined;
      if (!relative) return null;
    } else if (fromRelative(d.type)) {
      // how the two stand now is where their turning is counted from; kept while nothing of the mate is changed, so that looking at it does not move the count
      const unchanged = before?.type === d.type && before.relative && sameRef(before.a, d.a) && sameRef(before.b, d.b) && before.value === value && !!before.flip === !!d.flip && before.align === d.align && before.ratio?.join() === ratio?.join();
      const [pa, pb] = [d.a, d.b].map((r) => (r.component === null ? { position: [0, 0, 0], rotation: [0, 0, 0, 1] } as Pose : this.mateFrame(r)));
      relative = unchanged ? before.relative : pa && pb ? relativePose(pa, pb) : undefined;
      if (!relative) return null;
    }
    const label = MATE_LABEL[d.type];
    const autoName = before && new RegExp(`^(${Object.values(MATE_LABEL).join('|')})\\d+$`).test(before.name);
    const name = before && (before.type === d.type || !autoName) ? before.name : final ? nextMateName(doc, label) : label;
    const id = d.editing ?? (final ? new IdAllocator(doc.idCounters, assemblyIdsInUse(doc)).take('mate') : PREVIEW_MATE);
    return {
      id,
      name,
      type: d.type,
      a: d.a,
      b: d.b,
      ...(d.align ? { align: d.align } : {}),
      ...(value !== undefined ? { value } : {}),
      ...(d.flip ? { flip: true } : {}),
      ...(relative ? { relative } : {}),
      ...(isPlacedMate(d.type) && d.more ? { more: d.more.map((r) => r!) } : {}),
      ...(ratio ? { ratio } : {}),
      ...(d.type === 'slot' && d.centered ? { centered: true } : {}),
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
      suppressed: before?.suppressed ?? false,
    };
  }

  /** Where the component of a mate's element is, as the mate keeps it (`Mate.relative`). */
  private mateFrame(ref: MateRef): Pose | null {
    const own = this.poseOf(ref.component!);
    let rest = this.state.solution?.rest?.get(ref.component!);
    const leaf = rest && ref.path?.length ? leafAt(this.leaves(), ref.component!, ref.path) : null;
    if (!leaf) return own;
    // in a flexible sub-assembly (ADR 0342): where the sub-assembly would be for the part to be where it is, with everything in it as its file has it
    let inside: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
    for (const id of ref.path!) {
      const next = rest?.poses.get(id);
      if (!next) return own;
      inside = composePose(inside, next);
      rest = rest!.inner.get(id);
    }
    return composePose(leaf.pose, relativePose(inside, { position: [0, 0, 0], rotation: [0, 0, 0, 1] }));
  }

  /**
   * ✓: adds the mate and keeps the PropertyManager open for the next one, as SolidWorks does; with
   * nothing chosen it closes. An edited mate is replaced and the PropertyManager closes.
   */
  applyMate(): void {
    const d = this.state.mate;
    if (!d) return;
    if (!d.a && !d.b && !d.editing) return this.cancelMate();
    const m = this.draftMate(d, true);
    if (!m) return this.host.notify(isPlacedMate(d.type) && mateSlots(d).some((s) => s === null) ? t('mate.incomplete') : !d.a || !d.b ? '請選擇兩個要結合的元素' : '請檢查結合類型與數值', 'error');
    if (!this.execute(d.editing ? { type: 'setMate', mate: m } : { type: 'insertMate', mate: m })) return;
    if (d.editing) this.set({ mate: null, selected: m.id });
    else this.set({ mate: { editing: null, a: null, b: null, type: null } });
    this.requestSolve();
  }

  cancelMate(): void {
    this.set({ mate: null, smartMate:false });
    this.requestSolve();
  }

  setMatesSuppressed(mateIds: Id[], value: boolean): void {
    if (mateIds.length > 0) this.execute({ type: 'setMatesSuppressed', mateIds, value });
  }

  // ------------------------------------------------------------ FeatureManager (C15.2, C15.12)

  /** Where a Shift-click in the FeatureManager starts from: the component last clicked without it. */
  private rangeFrom: InnerPick | null = null;

  select(id: Id | null): void {
    this.rangeFrom = id && this.history.doc.components.some((c) => c.id === id) ? { component: id, path: [] } : null;
    this.set({ selected: id, picks: [], viewPick: null });
  }

  /** A component inside a sub-assembly, clicked in the FeatureManager or in the view: it alone is shown as chosen, and the tree is opened to its row. */
  selectInner(component: Id, path: Id[]): void {
    this.rangeFrom = { component, path };
    this.set({
      selected: null, picks: [], viewPick: null, innerPicks: [{ component, path }],
      opened: this.state.opened.has(component) ? this.state.opened : new Set([...this.state.opened, component]),
    });
  }

  /** What is chosen now, whole components and the ones inside sub-assemblies. */
  selection(): AssemblySelection {
    return { components: this.state.selectedComponents, inner: [...this.state.innerPicks] };
  }

  private choose({ components, inner }: AssemblySelection, fromView: boolean): void {
    const selected = inner.length > 0 ? null : (components.at(-1) ?? null);
    const opened = inner.every((p) => this.state.opened.has(p.component)) ? this.state.opened : new Set([...this.state.opened, ...inner.map((p) => p.component)]);
    this.set({ selected, selectedComponents: components, innerPicks: inner, picks: [], viewPick: fromView ? selected : null, opened });
  }

  /** Ctrl-click on a component inside a sub-assembly, in the FeatureManager or the view: added to what is chosen, or let go. */
  toggleInnerSelected(component: Id, path: Id[]): void {
    this.rangeFrom = { component, path };
    this.choose(toggleInner(this.selection(), { component, path }), false);
  }

  /** Ctrl-click on a whole component. */
  toggleComponentSelected(id: Id, fromView = false): void {
    this.rangeFrom = { component: id, path: [] };
    this.choose(toggleComponent(this.selection(), id), fromView);
  }

  /** Shift-click in the FeatureManager: the rows from the one last clicked to this one, in place of what is chosen or (Ctrl too) added to it. `rows`: as they are listed. */
  selectRange(rows: readonly InnerPick[], to: InnerPick, additive: boolean): void {
    const range = rangeOf(rows, this.rangeFrom, to);
    this.choose(additive ? addToSelection(this.selection(), range) : range, false);
  }

  /** Every use of the same files as what is chosen, here and inside sub-assemblies (「選取相同的零組件」, ADR 0339), what is chosen already first. Suppressed and hidden ones are left out. */
  identical(): AssemblySelection {
    const now = this.selection();
    const doc = this.history.doc;
    const fileOf = (id: Id): string | undefined => {
      const f = doc.files.find((x) => x.id === doc.components.find((c) => c.id === id)?.file);
      return f && joinPath(this.folder, f.path);
    };
    const files = new Set<string | null | undefined>([...now.components.map(fileOf), ...now.inner.map((p) => this.subComponents(p.component).find((s) => s.path.join('/') === p.path.join('/'))?.file)]);
    files.delete(undefined);
    files.delete(null);
    const more: AssemblySelection = { components: [], inner: [] };
    for (const c of doc.components) {
      if (c.hidden || c.suppressed) continue;
      if (files.has(fileOf(c.id))) {
        more.components.push(c.id);
        continue;
      }
      const skipped: Id[][] = [];
      for (const s of this.subComponents(c.id)) {
        if (skipped.some((p) => p.every((id, i) => s.path[i] === id))) continue;
        if (s.hidden || s.suppressed) skipped.push(s.path);
        else if (files.has(s.file)) more.inner.push({ component: c.id, path: s.path });
      }
    }
    return addToSelection(now, more);
  }

  selectIdentical(): void {
    this.choose(this.identical(), false);
  }

  /** 「隔離」: shows only what is chosen. What is hidden stays so; when none of it is drawn there is nothing to show, and it says so. */
  isolate(others: IsolateOthers = 'hidden'): void {
    const { components, inner } = this.selection();
    if (components.length + inner.length === 0) return;
    const isolated = { components: [...components], inner, others };
    if (!this.leaves().some((l) => !l.hidden && isChosen(isolated, { component: l.top, path: l.path }))) return this.host.notify(t('isolate.nothing'), 'error');
    this.set({ isolated });
  }

  setIsolateOthers(others: IsolateOthers): void {
    if (this.state.isolated) this.set({ isolated: { ...this.state.isolated, others } });
  }

  exitIsolate(): void {
    if (this.state.isolated) this.set({ isolated: null });
  }

  /** The parts drawn as they are while some are isolated, by their own ids (a pattern's copies go with their whole component); null: none isolated. */
  isolatedLeafIds(): string[] | null {
    const s = this.state.isolated;
    if (!s) return null;
    return this.leaves().filter((l) => (l.instanceOf ? s.components.includes(l.top) : isChosen(s, { component: l.top, path: l.path }))).map((l) => l.id);
  }

  /** The parts drawn for what `innerPicks` chose, by their own ids: each part, or every part of a sub-assembly inside the sub-assembly. */
  innerLeafIds(): string[] {
    const picks = this.state.innerPicks;
    if (picks.length === 0) return [];
    return this.leaves().filter((l) => !l.instanceOf && isChosen({ components: [], inner: [...picks] }, { component: l.top, path: l.path })).map((l) => l.id);
  }

  selectComponentFeature(component: Id, feature: Id, fromView = false): void {
    this.set({
      selected: component, viewPick: fromView ? component : null, picks: [], featurePick: { component, feature },
      opened: this.state.opened.has(component) ? this.state.opened : new Set([...this.state.opened, component]),
    });
  }

  /**
   * A component clicked in the graphics area: it alone is selected, as the tree's `select` does, but it says it came from the view — which is
   * what brings the PropertyManager forward (plan §2.2). Right-clicking a component for its menu goes through `select` instead: the menu is
   * already the answer to that click.
   */
  selectComponentFromView(id: Id | null, additive = false): void {
    if (id && additive) this.toggleComponentSelected(id, true);
    else this.selectComponents(id ? [id] : []);
  }

  selectComponents(ids: readonly Id[], additive = false): void {
    const valid = new Set(this.leaves().map((leaf) => leaf.top));
    const components = [...new Set(ids)].filter((id) => valid.has(id));
    this.choose(additive ? addToSelection(this.selection(), { components, inner: [] }) : { components, inner: [] }, true);
  }

  /**
   * What a box in the view took: whole components, and parts inside sub-assemblies by their own ids. A sub-assembly that is all in the box is chosen as one
   * component, so every command works on it, unless a part of it is hidden: then only the parts that are seen are chosen.
   */
  selectBox(ids: readonly Id[], parts: readonly string[], additive = false, invert = false): void {
    const leaves = this.leaves().filter((l) => !l.instanceOf);
    const taken = leaves.filter((l) => parts.includes(l.id));
    if (invert) return this.choose(invertInSelection(this.selection(), ids, taken, leaves), true);
    const components = ids.filter((id) => !(taken.some((l) => l.top === id) && leaves.some((l) => l.top === id && l.hidden)));
    const inner = taken.filter((l) => !components.includes(l.top)).map((l) => ({ component: l.top, path: l.path }));
    const box = { components, inner };
    this.choose(additive ? addToSelection(this.selection(), box) : box, true);
  }

  /**
   * A datum clicked in the FeatureManager (the assembly's origin or a plane, or a component's own): it alone is picked, or with Ctrl
   * it is added to what is picked (or taken from it, when it already is). See `picks`.
   */
  pickDatum(ref: MateRef, additive: boolean): void {
    const picks = this.state.picks;
    const next = !additive ? [ref] : picks.some((p) => sameRef(p, ref)) ? picks.filter((p) => !sameRef(p, ref)) : [...picks, ref];
    this.set({ picks: next, selected: null });
  }

  /** ▸/▾ of a component's row in the FeatureManager. */
  toggleOpened(componentId: Id): void {
    const opened = new Set(this.state.opened);
    if (!opened.delete(componentId)) opened.add(componentId);
    this.set({ opened });
  }

  /**
   * 「固定」/「浮動」 (C15.2). A component is fixed where it is shown, which is where the mates have put it, not at the placement it had before. While a
   * solve is waiting, the solution may be of an earlier assembly: then only the components being fixed are placed.
   */
  setFixed(componentIds: Id[], value: boolean): void {
    if (componentIds.length === 0) return;
    this.execute(value ? fixWhereShown(this.history.doc, componentIds, (id) => this.state.solution?.poses.get(id), this.solvePending) : { type: 'setFixed', componentIds, value });
  }

  /** 「隱藏」, 「抑制」, 「透明」 and their opposites (C15.5): one undo step. */
  showHiddenComponents(): void {
    const ids = this.history.doc.components.filter(c => c.hidden).map(c => c.id);
    const inner = (this.history.doc.innerStates ?? []).filter((s) => s.hidden).map((s) => ({ path: s.path, hidden: null }));
    this.beforeStates();
    this.executeTogether([
      ...(ids.length ? [{ type: 'setComponentState' as const, componentIds: ids, state: 'hidden' as const, value: false }] : []),
      ...(inner.length ? [{ type: 'setInnerStates' as const, states: inner }] : []),
    ], 'showHiddenComponents');
  }

  /** A mate or a pattern being defined would keep pointing at what is gone. */
  private beforeStates(): void {
    if (this.state.mate) this.cancelMate();
    if (this.state.pattern) this.cancelPattern();
  }

  /**
   * 「隱藏」 or 「抑制」 on a component inside a sub-assembly, in this assembly only (ADR 0338). What the files say already is not repeated, so that the component
   * follows its own file again.
   */
  setInnerState(component: Id, path: readonly Id[], state: ComponentState, value: boolean): void {
    this.setStates([], [{ component, path: [...path] }], state, value);
  }

  /** The same on whole components and ones inside sub-assemblies together: one undo step. */
  setStates(components: readonly Id[], inner: readonly InnerPick[], state: ComponentState, value: boolean): void {
    const files = withInnerStates({}, this.fileTrees());
    const states = inner.flatMap(({ component, path }) => {
      let tree: SourceTree | undefined = files[component];
      for (const id of path.slice(0, -1)) tree = tree?.kind === 'assembly' ? tree.children[id] : undefined;
      const own = tree?.kind === 'assembly' ? tree.doc.components.find((c) => c.id === path.at(-1)) : undefined;
      return own ? [{ path: [component, ...path], [state]: value === !!own[state] ? null : value }] : [];
    });
    this.beforeStates();
    this.executeTogether([
      ...(components.length ? [{ type: 'setComponentState' as const, componentIds: [...components], state, value }] : []),
      ...(states.length ? [{ type: 'setInnerStates' as const, states }] : []),
    ], 'setStates');
  }

  /** Several commands as one undo step. */
  private executeTogether(cmds: AssemblyCommand[], label: string): void {
    if (cmds.length === 0 || this.refuseLocked() || this.refuseStudying()) return;
    this.history.applyBatch(cmds, label);
  }

  setComponentState(componentIds: Id[], state: ComponentState, value: boolean): void {
    if (componentIds.length === 0) return;
    this.beforeStates();
    this.execute({ type: 'setComponentState', componentIds, state, value });
  }

  // ------------------------------------------------------------ patterns and mirrors (C15.13)

  /** 「線性複製排列」, 「環狀複製排列」, 「鏡射零組件」: opens the PropertyManager with the selected component (or the first) as the seed. */
  startPattern(kind: ComponentPattern['kind']): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const doc = this.history.doc;
    const seed = doc.components.find((c) => c.id === this.state.selected && !c.suppressed) ?? doc.components.find((c) => !c.suppressed);
    if (!seed) return this.host.notify(t('pattern.noComponent'), 'error');
    if (this.state.insert) this.cancelInsert();
    if (this.state.mate) this.cancelMate();
    if (this.state.move) this.closeMove();
    this.leaveExplode();
    const n = (doc.patterns ?? []).filter((p) => p.kind === kind).length + 1;
    const id = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc)).take('pattern');
    const name = t(kind === 'linear' ? 'pattern.linearName' : kind === 'circular' ? 'pattern.circularName' : 'pattern.mirrorName', { n });
    const pattern: ComponentPattern =
      kind === 'linear'
        ? { id, name, kind, seed: seed.id, axis1: { kind: 'axis', axis: 'x' }, count1: 3, spacing1: '50' }
        : kind === 'circular'
          ? { id, name, kind, seed: seed.id, axis1: { kind: 'axis', axis: 'z' }, count1: 4, spacing1: '90' }
          : { id, name, kind, seed: seed.id, plane: 'plane:right' };
    this.set({ pattern: { editing: null, pattern, picking: null }, selected: seed.id });
  }

  /** 「編輯」: the PropertyManager with the pattern's definition; ✓ replaces it. */
  editPattern(id: Id): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const p = this.history.doc.patterns?.find((x) => x.id === id);
    if (!p) return;
    if (this.state.insert) this.cancelInsert();
    if (this.state.mate) this.cancelMate();
    if (this.state.move) this.closeMove();
    this.set({ pattern: { editing: id, pattern: p, picking: null }, selected: id });
  }

  /** Changes the definition being made; the preview follows. */
  setPatternDraft(patch: Partial<ComponentPattern>): void {
    const d = this.state.pattern;
    if (d) this.set({ pattern: { ...d, pattern: { ...d.pattern, ...patch } } });
  }

  /** Whether the next element picked in the graphics area is a pattern's direction or axis (and which); null stops picking. */
  pickPatternAxis(slot: 'axis1' | 'axis2' | null): void {
    const d = this.state.pattern;
    if (d) this.set({ pattern: { ...d, picking: slot } });
  }

  /** ✓: the pattern is added (or replaced) and the PropertyManager closes. */
  applyPattern(): void {
    const d = this.state.pattern;
    if (!d) return;
    if (!this.execute({ type: d.editing ? 'setPattern' : 'insertPattern', pattern: d.pattern })) return;
    this.set({ pattern: null, selected: d.pattern.id });
  }

  cancelPattern(): void {
    if (this.state.pattern) this.set({ pattern: null });
  }

  /** Deletes patterns (their instances go with them; the seeds stay). */
  deletePatterns(patternIds: Id[]): void {
    if (patternIds.length > 0) this.execute({ type: 'deletePatterns', patternIds });
  }

  // ------------------------------------------------------------ motion studies (ADR 0301 §3.8)

  /** Where a motion study shows the components: the frame played, or where a drag in the study left them; null when it shows none. */
  motionPoses(): ReadonlyMap<Id, Pose> | null {
    const m = this.state.motion;
    if (!m) return null;
    const r = m.run;
    if (r?.status === 'done' && r.result) return r.result.frames[r.frame]?.poses ?? null;
    return m.preview;
  }

  /** The assembly changed: what a drag in the study showed, and the frames of a run, are of the assembly as it was (ADR 0301 §5). */
  private motionDocChanged(doc: AssemblyDoc): void {
    const m = this.state.motion;
    if (!m) return;
    const stale = !!m.run && m.run.status !== 'running' && m.run.doc !== doc;
    if (!stale && !m.preview) return;
    if (stale) this.stopMotionPlayback();
    this.set({ motion: { ...m, preview: null, run: stale && m.run ? { ...m.run, status: 'stale', playing: false, error: t('motion.stale') } : m.run } });
  }

  /** As `cannotMove`, but a component its mates fully define may still be dragged: the study's driving mate is let go for the drag. */
  private cannotMoveInStudy(componentId: Id): string | null {
    const c = this.history.doc.components.find((x) => x.id === componentId);
    return !c || c.suppressed || c.fixed ? this.cannotMove(componentId) : null;
  }

  /** What a drag solves: the document, with a motion study's driving mate let go (ADR 0301 §3.2) so the drag can go where the study will. */
  private dragDoc(): AssemblyDoc {
    const doc = this.history.doc;
    const d = this.state.motion?.driver;
    if (d?.kind !== 'mate' || !d.mate) return doc;
    return { ...doc, mates: doc.mates.map((x) => (x.id === d.mate ? { ...x, suppressed: true } : x)) };
  }

  /**
   * 「運動研究」: opens the PropertyManager with the study `id` of the document; with no id, the last study of the document, or a new one when there
   * is none; with null, a new one, driven by the first mate that can drive (or a turn, its elements to pick in the view).
   */
  startMotion(id?: Id | null): void {
    if (this.refuseLocked()) return;
    if (this.state.motion) this.closeMotion();
    if (this.state.insert) this.cancelInsert();
    if (this.state.mate) this.cancelMate();
    if (this.state.move) this.closeMove();
    if (this.state.pattern) this.cancelPattern();
    if (this.state.formSub) this.cancelFormSub();
    this.leaveExplode();
    const doc = this.history.doc;
    const kept = id === null ? undefined : id === undefined ? doc.motions?.at(-1) : doc.motions?.find((m) => m.id === id);
    let draft: MotionDraft;
    if (kept) {
      const driver: MotionDriverDraft = kept.driver.kind === 'mate' ? { kind: 'mate', mate: kept.driver.mate } : { ...kept.driver };
      draft = { editing: kept.id, id: kept.id, name: kept.name, driver, from: kept.from, to: kept.to, picking: null, preview: null, run: null, pingPong: false };
    } else {
      const newId = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc)).take('motion');
      const mate = doc.mates.find((m) => !m.suppressed && MOTION_DRIVER_TYPES.includes(m.type));
      const driver: MotionDriverDraft = mate ? { kind: 'mate', mate: mate.id } : { kind: 'turn', axis: null, a: null, b: null };
      const n = (doc.motions?.length ?? 0) + 1;
      draft = { editing: null, id: newId, name: t('motion.viewName', { n }), driver, from: '0', to: mate?.type === 'angle' ? '90' : '10', picking: mate ? null : 'axis', preview: null, run: null, pingPong: false };
    }
    this.set({ motion: draft, selected: null, picks: [] });
  }

  /** Deletes the open saved study (one undo step) and switches the panel to the last remaining study, or a new draft if none left. */
  deleteMotion(): void {
    const m = this.state.motion;
    if (!m || !m.editing || m.run?.status === 'running' || this.dragging) return;
    this.stopMotionPlayback();
    this.motionToken++;
    if (!this.execute({ type: 'deleteMotions', motionIds: [m.editing] })) return;
    this.startMotion();
  }

  /** Closes the PropertyManager: a run going on is cancelled; the study stays in the document as 「執行」 left it. The view shows the assembly as solved. */
  closeMotion(): void {
    if (!this.state.motion) return;
    if (this.dragging) this.endDrag(true);
    this.stopMotionPlayback();
    this.cancelMotionStudy();
    this.motionToken++;
    this.set({ motion: null });
  }

  /** Changing what the study is voids its run and what a drag showed. */
  private editMotion(change: Partial<MotionDraft>): void {
    const m = this.state.motion;
    if (!m || m.run?.status === 'running') return;
    this.stopMotionPlayback();
    this.set({ motion: { ...m, run: null, ...change } });
  }

  setMotionName(name: string): void {
    this.editMotion({ name });
  }

  /** The driver: a mate of the assembly, or a turn whose elements are picked in the view next. */
  setMotionDriver(driver: MotionDriverDraft): void {
    this.editMotion({ driver, picking: driver.kind === 'turn' ? ((['axis', 'a', 'b'] as const).find((k) => !driver[k]) ?? null) : null, preview: null });
  }

  setMotionValue(which: 'from' | 'to', text: string): void {
    this.editMotion({ [which]: text });
  }

  /** Which element of a turn the view picks next (null: none). */
  pickMotionElement(which: 'axis' | 'a' | 'b' | null): void {
    const m = this.state.motion;
    if (!m || m.driver.kind !== 'turn') return;
    this.set({ motion: { ...m, picking: which } });
  }

  /** The study the draft makes, or why it does not make one yet. */
  motionStudyOf(m: MotionDraft): MotionStudy | string {
    const d = m.driver;
    let driver: MotionStudy['driver'];
    if (d.kind === 'mate') {
      if (!d.mate) return t('motion.pickMate');
      driver = { kind: 'mate', mate: d.mate };
    } else {
      if (!d.axis || !d.a || !d.b) return t('motion.pickTurn');
      driver = { kind: 'turn', axis: d.axis, a: d.a, b: d.b };
    }
    return { id: m.id, name: m.name, driver, from: m.from, to: m.to, suppressed: false };
  }

  /** Whether the driver is read in degrees (an angle mate, a turn) or in mm. */
  motionInDegrees(driver: MotionDriverDraft): boolean {
    return driver.kind === 'turn' || (!!driver.mate && this.history.doc.mates.find((x) => x.id === driver.mate)?.type === 'angle');
  }

  /** 「設為起點」「設為終點」: the driver's value where the components are shown now (ADR 0301 §3.2), to a ten-thousandth of a mm or degree. */
  async captureMotionValue(which: 'from' | 'to'): Promise<void> {
    const m = this.state.motion;
    if (!m || m.run?.status === 'running') return;
    const study = this.motionStudyOf(m);
    if (typeof study === 'string') return this.host.notify(study, 'error');
    const poses = new Map([...(this.state.solution?.poses ?? []), ...(this.motionPoses() ?? [])]);
    const token = this.motionToken;
    let v: number;
    try {
      v = await this.host.api.motionDriverValue(this.history.doc, this.trees(), study.driver, poses);
    } catch (e) {
      return this.host.notify(e instanceof Error ? e.message : String(e), 'error');
    }
    const now = this.state.motion;
    if (!now || token !== this.motionToken) return;
    const shownValue = this.motionInDegrees(now.driver) ? (v * 180) / Math.PI : v;
    this.set({ motion: { ...now, [which]: String(+shownValue.toFixed(4) + 0) } });
  }

  /** Bumped when the PropertyManager closes or a run starts: what an older one answers is not shown. */
  private motionToken = 0;

  /** 「執行」: the study goes into the document (one undo step, when it changed), then it is swept with its collisions checked (ADR 0301 §3.4–§3.7). */
  async runMotion(): Promise<void> {
    const m = this.state.motion;
    if (!m || m.run?.status === 'running' || this.dragging) return;
    const study = this.motionStudyOf(m);
    if (typeof study === 'string') return this.host.notify(study, 'error');
    const kept = this.history.doc.motions?.find((x) => x.id === study.id);
    if (!kept) {
      if (!this.execute({ type: 'insertMotion', motion: study })) return;
    } else if (JSON.stringify(kept) !== JSON.stringify({ ...study, suppressed: kept.suppressed })) {
      if (!this.execute({ type: 'setMotion', motion: { ...study, suppressed: kept.suppressed } })) return;
    }
    this.stopMotionPlayback();
    const token = ++this.motionToken;
    const doc = this.history.doc;
    const parts = JSON.stringify(this.trees());
    const base: MotionRunView = { status: 'running', value: null, result: null, error: null, doc, parts, frame: 0, playing: false };
    this.set({ motion: { ...this.state.motion!, editing: study.id, preview: null, picking: null, run: base } });
    const update = (run: Partial<MotionRunView>) => {
      const now = this.state.motion;
      if (now && token === this.motionToken && now.run) this.set({ motion: { ...now, run: { ...now.run, ...run } } });
    };
    try {
      const result = await this.runMotionStudy(study.id, (value) => update({ value }));
      if (JSON.stringify(this.trees()) !== parts) return update({ status: 'stale', error: t('motion.staleParts') });
      update({ status: 'done', result, frame: result.frames.length - 1 });
    } catch (e) {
      if (this.history.doc !== doc) return update({ status: 'stale', error: t('motion.stale') });
      const error = e instanceof JobStopped ? (e.reason === 'cancelled' ? t('motion.cancelled') : e.reason === 'time' ? t('motion.timeLimit', { min: this.motionLimitMs / 60000 }) : t('motion.crashed')) : e instanceof Error ? e.message : String(e);
      update({ status: 'failed', error });
    }
  }

  /** 「停止」 while it runs. */
  cancelMotionRun(): void {
    this.cancelMotionStudy();
  }

  /** Shows frame `index` of the run (scrubbing the timeline stops playing). */
  setMotionFrame(index: number): void {
    const m = this.state.motion;
    const r = m?.run;
    if (!m || r?.status !== 'done' || !r.result) return;
    this.stopMotionPlayback();
    const frame = Math.max(0, Math.min(r.result.frames.length - 1, Math.trunc(index)));
    this.set({ motion: { ...m, run: { ...r, frame, playing: false } } });
  }

  /** What 「輸出影片」 has done so far, and the frame it shows (ADR 0313); null ends it, or gives it up while it goes on. */
  setMotionFilm(video: MotionFilm | null, frame?: number): void {
    const m = this.state.motion;
    if (m) this.set({ motion: { ...m, video, run: m.run && frame !== undefined ? { ...m.run, frame } : m.run } });
  }

  setMotionPingPong(on: boolean): void {
    const m = this.state.motion;
    if (m) this.set({ motion: { ...m, pingPong: on } });
  }

  private motionPlayFrame: number | null = null;

  private stopMotionPlayback(): void {
    if (this.motionPlayFrame !== null) this.frameCancel(this.motionPlayFrame);
    this.motionPlayFrame = null;
    const m = this.state.motion;
    if (m?.run?.playing) this.set({ motion: { ...m, run: { ...m.run, playing: false } } });
  }

  pauseMotion(): void {
    this.stopMotionPlayback();
  }

  /**
   * 「播放」: the frames are shown at even steps of the driver's value, the whole study in `MOTION_PLAY_MS`; only the poses shown change. From the
   * end it starts again from the start; with 往返 it goes back and forth until paused. Where there are no animation frames it goes to the end.
   */
  playMotion(): void {
    const m = this.state.motion;
    const r = m?.run;
    if (!m || r?.status !== 'done' || !r.result || r.result.frames.length < 2) return;
    this.stopMotionPlayback();
    const frames = r.result.frames;
    const v0 = frames[0]!.value;
    const v1 = frames.at(-1)!.value;
    const values = frames.map((f) => f.value);
    const nearest = (target: number) => nearestFrame(values, target);
    let at = r.frame >= frames.length - 1 ? 0 : (frames[r.frame]!.value - v0) / (v1 - v0);
    let dir = 1;
    const show = (frame: number, playing: boolean) => {
      const now = this.state.motion;
      if (now?.run?.status === 'done') this.set({ motion: { ...now, run: { ...now.run, frame, playing } } });
    };
    if (!this.frameRequest) return show(frames.length - 1, false);
    show(nearest(v0 + at * (v1 - v0)), true);
    let last: number | null = null;
    const tick = (time: number) => {
      this.motionPlayFrame = null;
      const now = this.state.motion;
      if (!now?.run?.playing) return;
      const dt = last === null ? 0 : time - last;
      last = time;
      at += (dir * dt) / MOTION_PLAY_MS;
      let playing = true;
      if (at >= 1) {
        if (now.pingPong) {
          at = 2 - at;
          dir = -1;
        } else {
          at = 1;
          playing = false;
        }
      } else if (at <= 0 && dir < 0) {
        at = -at;
        dir = 1;
      }
      show(nearest(v0 + at * (v1 - v0)), playing);
      if (playing) this.motionPlayFrame = this.frameRequest!(tick);
    };
    this.motionPlayFrame = this.frameRequest(tick);
  }

  // ------------------------------------------------------------ the exploded view (C15.14)

  /** Why an explode step moves nothing (its axis is gone, its distance does not read); empty when all is well. Derived. */
  explodeProblems(): ReadonlyMap<Id, string> {
    this.leaves();
    return this.leafCache?.explodeProblems ?? new Map();
  }

  /** 「爆炸視圖」: opens the PropertyManager with a new step, the selected component first. Opening it shows the view exploded. */
  startExplode(): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    if (this.state.insert) this.cancelInsert();
    if (this.state.mate) this.cancelMate();
    if (this.state.move) this.closeMove();
    if (this.state.pattern) this.cancelPattern();
    this.set({ explode: { editing: null, step: this.newExplodeStep(), picking: false } });
    this.setExploded(true);
  }

  private newExplodeStep(): ExplodeStep {
    const doc = this.history.doc;
    const id = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc)).take('explode');
    const seed = doc.components.find((c) => c.id === this.state.selected && !c.suppressed);
    return { id, name: t('explode.stepName', { n: explosionSteps(doc).length + 1 }), components: seed ? [seed.id] : [], axis: { kind: 'axis', axis: 'z' }, distance: '50' };
  }

  /** What needs the assembled positions (mating, moving, inserting, patterns) closes the exploded view first. */
  private leaveExplode(): void {
    if (this.state.explode || this.state.exploded || this.state.explodeT !== 0) {
      this.stopExplodeAnimation();
      this.set({ explode: null, exploded: false, explodeT: 0 });
    }
  }

  closeExplode(): void {
    if (this.state.explode) this.set({ explode: null });
  }

  /** Shows the assembly exploded, or as it is assembled (a display: no pose changes). The view goes there over half a second. */
  setExploded(value: boolean): void {
    if (this.state.exploded !== value) this.set({ exploded: value });
    this.animateExplode(value ? 1 : 0);
  }

  /** What asks for the next frame of the animation; null where there are no frames (a test, a worker): the view then jumps to where it goes. Replaceable. */
  frameRequest: ((callback: (now: number) => void) => number) | null = typeof requestAnimationFrame === 'function' ? (cb) => requestAnimationFrame(cb) : null;
  frameCancel: (id: number) => void = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : undefined);
  private explodeFrame: number | null = null;

  private stopExplodeAnimation(): void {
    if (this.explodeFrame !== null) this.frameCancel(this.explodeFrame);
    this.explodeFrame = null;
  }

  /** Runs `explodeT` to `to` (0 or 1) at the pace of half a second for the whole way, slow at both ends. */
  private animateExplode(to: 0 | 1): void {
    this.stopExplodeAnimation();
    const from = this.state.explodeT;
    if (from === to) return;
    const request = this.frameRequest;
    if (!request) {
      // No frames (a test, a worker): the view jumps straight there — and the fit comes after the move.
      this.set({ explodeT: to, fitRequest: this.state.fitRequest + 1 });
      return;
    }
    const duration = EXPLODE_MS * Math.abs(to - from);
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      const k = Math.min(1, (now - start) / duration);
      const eased = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      // When the move is done the parts stand at their other extent: 「全部顯示」 again so the assembly fills the view (2026-10-14 decision C2).
      this.set({ explodeT: k >= 1 ? to : from + (to - from) * eased, ...(k >= 1 ? { fitRequest: this.state.fitRequest + 1 } : {}) });
      this.explodeFrame = k >= 1 ? null : request(tick);
    };
    this.explodeFrame = request(tick);
  }

  /** Shows or hides the explode lines. */
  setExplodeLines(value: boolean): void {
    if (this.state.explodeLines !== value) this.set({ explodeLines: value });
  }

  /**
   * The explode lines: for each component that is moved, the way it goes as one polyline (x, y, z …) from the middle of its parts where they are assembled through where each
   * step puts it, as far as the view has gone (`explodeT`). None while the view is assembled or when the lines are off. Derived.
   */
  explodeGuides(): number[][] {
    const { explodeT, explodeLines, builds } = this.state;
    if (!explodeLines || explodeT <= 0) return [];
    const doc = this.history.doc;
    const base = leavesOf(doc, this.trees(), (id) => this.poseOf(id), this.state.solution?.inner);
    const all = [...base, ...patternLeavesOf(this.shownDoc(), base, (axis) => this.lineOf(axis, base)).leaves];
    const { paths } = explosionOffsets(doc, (axis) => this.lineOf(axis, base));
    const box = new Map<string, { min: Vec3; max: Vec3 } | null>();
    const boundsOf = (key: string) => {
      if (!box.has(key)) {
        const p = builds.get(key)?.mesh?.positions;
        if (!p || p.length < 3) box.set(key, null);
        else {
          const min: Vec3 = [Infinity, Infinity, Infinity];
          const max: Vec3 = [-Infinity, -Infinity, -Infinity];
          for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k]!, p[i + k]!);
            max[k] = Math.max(max[k]!, p[i + k]!);
          }
          box.set(key, { min, max });
        }
      }
      return box.get(key)!;
    };
    const lines: number[][] = [];
    for (const [id, way] of paths) {
      const centre = leavesCentre(all.filter((l) => l.top === id && !l.hidden), boundsOf);
      if (!centre) continue;
      lines.push([...centre, ...way.flatMap((o) => [centre[0] + o[0] * explodeT, centre[1] + o[1] * explodeT, centre[2] + o[2] * explodeT])]);
    }
    return lines;
  }

  // ------------------------------------------------------------ changing what the assembly is made of (ADR 0340)

  /** A sub-assembly as it is now, for the commands that take it apart or change it; null, and why is said, when it cannot be changed from here. */
  private subNow(component: Id): { path: string; now: SubAssemblyNow } | null {
    const path = this.componentPath(component);
    const sub = path ? this.subDoc(path) : undefined;
    const pose = this.poseOf(component);
    if (!path || !sub || !pose) return null;
    if (this.solvePending || [...this.state.files.values()].some((f) => f.status === 'loading')) {
      this.host.notify(t('subassembly.stillLoading'), 'info');
      return null;
    }
    const solved = this.state.solution?.inner?.get(component)?.poses;
    const filed = this.state.solution?.rest?.get(component)?.poses;
    const rest = filed && { rest: sub.components.map((c) => ({ componentId: c.id, placement: filed.get(c.id) ?? c.placement })) };
    return { path, now: { ...rest, sub, folder: this.folder, subFolder: dirName(path), pose, inner: sub.components.map((c) => ({ componentId: c.id, placement: solved?.get(c.id) ?? c.placement })) } };
  }

  /** Runs one of them: one undo step. What was dropped is named. */
  private restructure(cmd: AssemblyCommand, made: { components: Id[]; dropped: string[] }, done: string): boolean {
    this.beforeStates();
    if (!this.execute(cmd)) return false;
    this.host.notify(made.dropped.length > 0 ? `${done}${t('restructure.dropped', { n: made.dropped.length, names: made.dropped.join(t('restructure.comma')) })}` : done);
    return true;
  }

  /** Works out what a command would make, or says why it cannot be done. */
  private tryMake<T>(make: () => T): T | null {
    try {
      return make();
    } catch (e) {
      this.host.notify(e instanceof Error ? e.message : String(e), 'error');
      return null;
    }
  }

  /** 「解散次組合件」: its components take its place here; its file stays as it is. */
  dissolve(component: Id): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const at = this.subNow(component);
    if (!at) return;
    const made = this.tryMake(() => dissolveSubAssembly(this.history.doc, component, at.now));
    const name = this.componentLabel(component);
    if (!made || !this.restructure({ type: 'dissolveSubAssembly', componentId: component, now: at.now }, made, t('restructure.dissolved', { name, n: made.components.length }))) return;
    this.choose({ components: made.components, inner: [] }, false);
  }

  /** The sub-assemblies the chosen components can be moved into. */
  moveTargets(): Id[] {
    const { components, inner } = this.selection();
    if (components.length === 0 || inner.length > 0) return [];
    return this.history.doc.components.filter((c) => !components.includes(c.id) && !c.suppressed && this.isSubAssembly(c.id)).map((c) => c.id);
  }

  /** The sub-assembly the chosen components can be moved out of: they are all directly in it. Null: none. */
  moveSource(): Id | null {
    const { components, inner } = this.selection();
    const from = inner[0]?.component;
    return from !== undefined && components.length === 0 && inner.every((p) => p.component === from && p.path.length === 1) ? from : null;
  }

  /** Asks before the chosen components are moved into a sub-assembly (`target`) or, with none, out of the one they are in. */
  askRestructure(target?: Id): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const sub = target ?? this.moveSource();
    const path = sub && this.componentPath(sub);
    if (!sub || !path) return;
    const doc = this.history.doc;
    const file = doc.components.find((c) => c.id === sub)!.file;
    if ((this.fileLinks().get(path) ?? 'linked') !== 'linked') return this.host.notify(t('restructure.locked', { path }), 'error');
    const { components, inner } = this.selection();
    this.set({ confirmRestructure: { way: target ? 'in' : 'out', ids: target ? [...components] : inner.map((p) => p.path[0]!), target: sub, path, uses: doc.components.filter((c) => c.file === file).length } });
  }

  cancelRestructure(): void {
    if (this.state.confirmRestructure) this.set({ confirmRestructure: null });
  }

  /** The move that was asked about. Both files change in one undo step; they are written when the assembly is saved. */
  applyRestructure(): void {
    const ask = this.state.confirmRestructure;
    if (!ask) return;
    this.set({ confirmRestructure: null });
    const at = this.subNow(ask.target);
    if (!at || at.path !== ask.path) return;
    const doc = this.history.doc;
    const poses = ask.ids.flatMap((id) => {
      const placement = this.poseOf(id);
      return placement ? [{ componentId: id, placement }] : [];
    });
    if (ask.way === 'in') {
      // a sub-assembly must not come to contain itself
      const reaches = (path: string, seen = new Set<string>()): boolean => path === at.path || (!seen.has(path) && (seen.add(path), (this.refsOf(path) ?? []).some((p) => reaches(p, seen))));
      if (ask.ids.some((id) => reaches(this.componentPath(id) ?? ''))) return this.host.notify(t('restructure.cycle'), 'error');
    }
    const made = this.tryMake(() => (ask.way === 'in' ? moveIntoSubAssembly(doc, ask.ids, ask.target, at.now, poses) : moveOutOfSubAssembly(doc, ask.target, ask.ids, at.now)));
    if (!made) return;
    if (!this.subBases.has(at.path)) this.subBases.set(at.path, { doc: at.now.sub, written: serializeAssembly(at.now.sub), stamp: this.stamps.get(at.path) });
    const common = { componentIds: ask.ids, target: ask.target, path: at.path, now: at.now };
    const text = t(ask.way === 'in' ? 'restructure.movedIn' : 'restructure.movedOut', { n: made.components.length, name: this.componentLabel(ask.target), path: at.path });
    if (!this.restructure(ask.way === 'in' ? { type: 'moveIntoSubAssembly', ...common, poses } : { type: 'moveOutOfSubAssembly', ...common }, made, text)) return;
    this.choose(ask.way === 'in' ? { components: [], inner: made.components.map((id) => ({ component: ask.target, path: [id] })) } : { components: made.components, inner: [] }, false);
  }

  /** 「取代零組件…」: another file, chosen with the system dialog, for the chosen components only. */
  async browseReplace(): Promise<void> {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const ids = [...this.selection().components];
    const project = this.project ?? (await this.host.projectFolder(t('restructure.replaceFolder')));
    if (!project || ids.length === 0) return;
    this.project = project;
    try {
      const picked = await pickPartFile(project);
      if (!picked?.handle) return;
      const path = await pathIn(project, picked.handle);
      if (path === null) return this.host.notify(t('restructure.outsideProject', { name: project.name }), 'error');
      this.replaceSelected(ids, path);
    } catch (e) {
      this.host.notify(t('file.openFailed', { why: e instanceof Error ? e.message : String(e) }), 'error');
    }
  }

  /** Puts the file at `projectPath` in place of the one these components use. Mates whose element the new file has not are pointed out, as after any change of a file. */
  replaceSelected(ids: Id[], projectPath: string): void {
    this.beforeStates();
    if (this.execute({ type: 'replaceComponents', componentIds: ids, path: relativePath(this.folder, projectPath) })) this.host.notify(t('restructure.replaced', { n: ids.length, path: projectPath }));
  }

  // ------------------------------------------------------------ 隨結合複製 (ADR 0340)

  startCopyMates(): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const ids = [...this.selection().components];
    if (ids.length === 0) return;
    const mates = outsideMates(this.history.doc, ids).map(({ mate, outside }) => ({ id: mate.id, name: mate.name, on: !mate.suppressed, canChange: outside !== null, ref: null, ...(mate.value !== undefined ? { value: mate.value } : {}) }));
    this.beforeStates();
    this.set({ copy: { ids, mates, picking: null } });
  }

  cancelCopyMates(): void {
    if (this.state.copy) this.set({ copy: null });
  }

  setCopyMate(id: Id, patch: { on?: boolean; value?: string }): void {
    const d = this.state.copy;
    if (d) this.set({ copy: { ...d, picking: patch.on === false && d.picking === id ? null : d.picking, mates: d.mates.map((m) => (m.id === id ? { ...m, ...patch } : m)) } });
  }

  /** Whether the next element picked in the view is the other one of this mate. */
  pickCopyMate(id: Id | null): void {
    const d = this.state.copy;
    if (d) this.set({ copy: { ...d, picking: id } });
  }

  /** The element picked for the copy's mate: of the same kind of geometry as the one it stands for, and not on what is copied. */
  private pickForCopy(d: CopyDraft, ref: MateRef): void {
    const was = outsideMates(this.history.doc, d.ids).find((o) => o.mate.id === d.picking)?.outside;
    if (!was) return;
    if (ref.component !== null && d.ids.includes(ref.component)) return this.host.notify(t('copyMates.notItself'), 'error');
    if (this.elementGeometry(ref)?.kind !== this.elementGeometry(was)?.kind) return this.host.notify(t('copyMates.otherKind'), 'error');
    this.set({ copy: { ...d, picking: null, mates: d.mates.map((m) => (m.id === d.picking ? { ...m, ref } : m)) } });
  }

  /** An element as it is said: its component and its name there. */
  refLabel(ref: MateRef): string {
    return ref.component === null ? ref.ref.name : `${this.ownerLabel(ref.component, ref.path ?? [])} ${ref.ref.name}`;
  }

  applyCopyMates(): void {
    const d = this.state.copy;
    if (!d) return;
    const doc = this.history.doc;
    // beside the original, so that a copy whose mates leave it free is seen: the mates bring it where it belongs
    let [lo, hi] = [Infinity, -Infinity];
    for (const leaf of this.leaves()) {
      if (!d.ids.includes(leaf.top) || leaf.instanceOf) continue;
      const p = this.buildOfLeaf(leaf)?.mesh?.positions ?? [];
      for (let i = 0; i < p.length; i += 3) {
        const x = transformPoint(leaf.pose, [p[i]!, p[i + 1]!, p[i + 2]!])[0];
        lo = Math.min(lo, x);
        hi = Math.max(hi, x);
      }
    }
    const reach = hi > lo ? (hi - lo) * 1.2 : 10;
    const placements = d.ids.flatMap((id) => {
      const pose = this.poseOf(id);
      return pose ? [{ componentId: id, placement: composePose({ position: [round(reach), 0, 0], rotation: [...IDENTITY_ROTATION] }, pose) }] : [];
    });
    const mates = d.mates.filter((m) => m.on).map((m) => ({ mateId: m.id, ...(m.ref ? { outside: m.ref } : {}), ...(m.value !== undefined ? { value: m.value } : {}) }));
    const made = this.tryMake(() => copyWithMates(doc, d.ids, mates, placements));
    if (!made || !this.execute({ type: 'copyComponents', componentIds: d.ids, mates, placements })) return;
    this.set({ copy: null });
    this.choose({ components: made.components, inner: [] }, false);
    this.host.notify(t('copyMates.made', { n: made.components.length }));
  }

  // ------------------------------------------------------------ forming a sub-assembly (E-3)

  /** 「形成次組合件…」: opens the PropertyManager, the selected component picked. */
  startFormSub(): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const doc = this.history.doc;
    if (doc.components.length < 2) return this.host.notify(t('subassembly.form.tooFew'), 'error');
    if (this.state.insert) this.cancelInsert();
    if (this.state.mate) this.cancelMate();
    if (this.state.move) this.closeMove();
    if (this.state.pattern) this.cancelPattern();
    this.leaveExplode();
    const picked = doc.components.find((c) => c.id === this.state.selected);
    this.set({ formSub: { ids: picked ? [picked.id] : [], name: t('subassembly.form.defaultName', { n: this.freeSubName() }) } });
  }

  /** The number that makes 「次組合件N」 a name no file of the assembly has. */
  private freeSubName(): number {
    const used = new Set(this.history.doc.files.map((f) => f.path));
    let n = 1;
    while (used.has(assemblyFileName(t('subassembly.form.defaultName', { n })))) n++;
    return n;
  }

  setFormSub(patch: Partial<FormSubDraft>): void {
    const d = this.state.formSub;
    if (d) this.set({ formSub: { ...d, ...patch } });
  }

  cancelFormSub(): void {
    if (this.state.formSub) this.set({ formSub: null });
  }

  /** Why the sub-assembly cannot be formed from what is picked and named (empty: it can). */
  formSubProblem(): string {
    const d = this.state.formSub;
    if (!d) return '';
    const name = d.name.trim();
    if (name === '') return t('subassembly.form.nameEmpty');
    if (/[\\/:*?"<>|]/.test(name) || name.startsWith('.')) return t('subassembly.form.nameBad');
    if (this.history.doc.files.some((f) => f.path === assemblyFileName(name))) return t('subassembly.form.exists', { name: assemblyFileName(name) });
    return formSubAssemblyProblem(this.history.doc, d.ids) ?? '';
  }

  /**
   * 「形成」: the new assembly file is written next to this one, then the assembly changes in one undo step (the components go, one stands for the file at the origin). The
   * sub-assembly starts at the poses the mates have put the components at, so nothing moves. A name a file in the folder has already is refused; nothing is changed when the file cannot be written.
   */
  async applyFormSub(): Promise<void> {
    const d = this.state.formSub;
    if (!d) return;
    const problem = this.formSubProblem();
    if (problem) return this.host.notify(problem, 'error');
    const doc = this.history.doc;
    const fileName = assemblyFileName(d.name.trim());
    try {
      const project = (this.project ??= await this.host.projectFolder(t('subassembly.form.needProject')));
      if (!project) return;
      const path = joinPath(this.folder, fileName);
      const taken = await fileIn(project, path).then(() => true, () => false);
      if (taken) return this.host.notify(t('subassembly.form.exists', { name: fileName }), 'error');
      const allocator = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc));
      const file = { id: allocator.take('file'), path: fileName };
      const componentId = allocator.take('comp');
      const placements = d.ids.flatMap((id) => {
        const pose = this.poseOf(id);
        return pose ? [{ componentId: id, placement: pose }] : [];
      });
      const { sub } = formSubAssembly(doc, d.ids, { file, componentId, placements: new Map(placements.map((p) => [p.componentId, p.placement])) });
      await writeFilesInto(project, [{ path, bytes: await writeAssemblyFile(sub) }]);
      if (!this.execute({ type: 'formSubAssembly', componentIds: d.ids, file, componentId, placements })) return;
      this.set({ formSub: null, selected: componentId });
      this.host.notify(t('subassembly.form.made', { name: fileName, n: sub.components.length, mates: sub.mates.length }));
    } catch (e) {
      this.host.notify(t('subassembly.form.failed', { why: e instanceof Error ? e.message : String(e) }), 'error');
    }
  }

  /** 「新增一組」: another exploded view, empty, which becomes the one that is shown and made (one undo step). */
  addExplosion(): void {
    const doc = this.history.doc;
    const id = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc)).take('explosion');
    if (this.execute({ type: 'insertExplosion', explosion: { id, name: t('explode.viewName', { n: (doc.explosions?.length ?? 0) + 1 }), steps: [] } })) this.restartExplodeDraft();
  }

  /** Shows and makes the steps of another exploded view. */
  selectExplosion(id: Id): void {
    if (activeExplosion(this.history.doc)?.id === id) return;
    if (this.execute({ type: 'setActiveExplosion', explosionId: id })) this.restartExplodeDraft();
  }

  /** Another name for the exploded view that is shown. */
  renameExplosion(name: string): void {
    const v = activeExplosion(this.history.doc);
    if (v) this.execute({ type: 'renameExplosion', explosionId: v.id, name });
  }

  /** Deletes the exploded view that is shown, with its steps; the next one is shown. */
  deleteExplosion(): void {
    const v = activeExplosion(this.history.doc);
    if (v && this.execute({ type: 'deleteExplosion', explosionId: v.id })) this.restartExplodeDraft();
  }

  /** What was being made in the PropertyManager belongs to the exploded view that was shown: a new step in the one that is now. */
  private restartExplodeDraft(): void {
    if (this.state.explode) this.set({ explode: { editing: null, step: this.newExplodeStep(), picking: false }, selected: null });
  }

  /** Changes the step being made. */
  setExplodeDraft(patch: Partial<ExplodeStep>): void {
    const d = this.state.explode;
    if (d) this.set({ explode: { ...d, step: { ...d.step, ...patch } } });
  }

  /** Whether the next element picked in the graphics area is the step's direction. */
  pickExplodeAxis(on: boolean): void {
    const d = this.state.explode;
    if (d) this.set({ explode: { ...d, picking: on } });
  }

  /** 「編輯」 on a step of the list. */
  editExplodeStep(id: Id): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    const s = explosionSteps(this.history.doc).find((x) => x.id === id);
    if (!s) return;
    if (!this.state.explode) this.startExplode();
    this.set({ explode: { editing: id, step: s, picking: false }, exploded: true, selected: id });
  }

  /** 「加入步驟」 / 「更新步驟」: the step goes into the document (one undo step) and the PropertyManager stays for the next. */
  applyExplodeStep(): void {
    const d = this.state.explode;
    if (!d) return;
    if (!this.execute({ type: d.editing ? 'setExplodeStep' : 'insertExplodeStep', step: d.step })) return;
    this.set({ explode: { editing: null, step: this.newExplodeStep(), picking: false }, exploded: true });
  }

  deleteExplodeSteps(stepIds: Id[]): void {
    if (stepIds.length === 0) return;
    if (this.execute({ type: 'deleteExplodeSteps', stepIds }) && this.state.explode) this.set({ explode: { editing: null, step: this.newExplodeStep(), picking: false } });
  }

  moveExplodeStep(stepId: Id, to: number): void {
    this.execute({ type: 'moveExplodeStep', stepId, to });
  }

  /** 「確認刪除」 for components or mates. */
  requestDelete(ids: Id[] | null): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    if (ids && ids.length === 0) return;
    this.set({ confirmDelete: ids });
  }

  /** Deletes components (with their mates) and mates. */
  deleteItems(ids: Id[]): void {
    const doc = this.history.doc;
    const componentIds = ids.filter((id) => doc.components.some((c) => c.id === id));
    const mateIds = ids.filter((id) => doc.mates.some((m) => m.id === id));
    const ok = componentIds.length > 0 ? this.execute({ type: 'deleteComponents', componentIds }) : true;
    // Mates of deleted components went with them.
    const left = mateIds.filter((id) => this.history.doc.mates.some((m) => m.id === id));
    if (ok && (left.length === 0 || this.execute({ type: 'deleteMates', mateIds: left }))) this.set({ confirmDelete: null });
  }

  // ------------------------------------------------------------ 插入零組件 (C15.1)

  /** Opens the PropertyManager with the part files of the project folder. */
  async startInsert(): Promise<void> {
    if (this.refuseStudying()) return;
    if (this.getState().insert) return; // not this.state.insert: TypeScript would keep that narrowing past the awaits below
    if (this.state.mate) this.cancelMate();
    if (this.state.move) this.closeMove();
    if (this.state.pattern) this.cancelPattern();
    this.leaveExplode();
    const project = (this.project ??= await this.host.projectFolder('插入零組件會從專案資料夾讀取零件檔（.3dbx）與 STEP 檔；組合件也要存在這個資料夾之內，才能以相對路徑找到零件。'));
    if (!project) return;
    this.set({ insert: { files: null, chosen: null }, selected: null });
    let listed = { files: [] as string[], truncated: false };
    try {
      // STEP files are taken as parts, as SolidWorks inserts them (F2.1); assembly files are sub-assemblies (C15.4), but not this one.
      listed = await listFiles(project, [PART_FILE_EXTENSION, ASSEMBLY_FILE_EXTENSION, '.step', '.stp']);
      const own = this.ownPath();
      if (own) listed.files = listed.files.filter((p) => p !== own);
    } catch (e) {
      this.host.notify(`無法讀取專案資料夾：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
    if (this.state.insert) this.set({ insert: { ...this.state.insert, files: listed.files, ...(listed.truncated ? { truncated: true } : {}) } });
  }

  /** A new assembly with nothing in it yet can still move to another project folder: no component path depends on the old one. */
  canChangeProject(): boolean {
    return this.handle === null && this.history.doc.components.length === 0;
  }

  /** Reads the part list again from `folder`, the new project folder of an empty, unsaved assembly. */
  async setProject(folder: FileSystemDirectoryHandle): Promise<void> {
    if (!this.canChangeProject()) return;
    this.project = folder;
    this.generation += 1;
    this.stamps.clear();
    this.set({ files: new Map(), insert: null });
    await this.startInsert();
  }

  /** The part to place; it is read and rebuilt at once so it can follow the cursor. */
  choosePart(path: string): void {
    const insert = this.state.insert;
    if (!insert) return;
    this.set({ insert: { ...insert, chosen: path } });
    this.load(path);
  }

  /**
   * The standard part library (F6.1): a part of the size asked for is made as a file in the project folder's 「標準件」 folder (unless it is there already)
   * and chosen for placing, like any part of the list. The click that asks is the click that lets the browser write.
   */
  async addStandardPart(spec: StandardSpec): Promise<void> {
    const insert = this.getState().insert;
    const project = this.project;
    if (!insert || !project) return;
    const problem = standardProblem(spec);
    if (problem) return this.host.notify(problem, 'error');
    const path = `${t('library.folder')}/${standardName(spec)}${PART_FILE_EXTENSION}`;
    try {
      if (!insert.files?.includes(path)) {
        await writeFilesInto(project, [{ path, bytes: await writePartFile(standardPartDoc(spec)) }]);
        const now = this.getState().insert;
        if (now) this.set({ insert: { ...now, files: [...(now.files ?? []), path].sort((a, b) => a.localeCompare(b, 'zh-Hant')) } });
        this.host.notify(t('library.made', { name: standardName(spec) }));
      }
      this.choosePart(path);
    } catch (e) {
      this.host.notify(t('library.failed', { why: e instanceof Error ? e.message : String(e) }), 'error');
    }
  }

  /** 「瀏覽」: a part file chosen with the system dialog; it must be inside the project folder. */
  async browse(): Promise<void> {
    const project = this.project;
    if (!project || !this.state.insert) return;
    try {
      const picked = await pickPartFile(project);
      if (!picked?.handle) return;
      const path = await pathIn(project, picked.handle);
      if (path === null) return this.host.notify(`零件檔必須在專案資料夾「${project.name}」之內`, 'error');
      this.choosePart(path);
    } catch (e) {
      this.host.notify(`無法開啟：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }

  /**
   * Places the chosen part: where the user clicked, or at the origin (✓). The first component of an
   * assembly is fixed, the others float, as in SolidWorks.
   */
  place(at: Vec3 | null): void {
    if (this.refuseLocked()) return;
    const insert = this.state.insert;
    if (!insert) return;
    const chosen = insert.chosen;
    if (!chosen) return this.host.notify('請先選擇要插入的零件');
    const status = this.state.files.get(chosen);
    if (status?.status !== 'ok') return this.host.notify(status?.status === 'loading' ? '零件還在載入，請稍候' : `無法使用這個零件檔：${status && 'message' in status ? status.message : ''}`, 'error');
    if (status.assembly) {
      // everything below it must be read before it can be judged; then it must not reach this assembly again (C15.4)
      if ([...this.state.files.values()].some((s) => s.status === 'loading')) return this.host.notify(t('subassembly.stillLoading'), 'info');
      const own = this.ownPath();
      const cycle = own ? findReferenceCycle(own, (p) => this.refsOf(p, undefined, chosen)) : null;
      if (cycle) return this.host.notify(cycleMessage(cycle), 'error');
    }
    const doc = this.history.doc;
    const path = relativePath(this.folder, chosen);
    const existing = doc.files.find((f) => f.path === path);
    const ids = new IdAllocator(doc.idCounters, assemblyIdsInUse(doc));
    const file: FileRef | undefined = existing ? undefined : { id: ids.take('file'), path };
    const component: Component = {
      id: ids.take('comp'),
      file: existing?.id ?? file!.id,
      instance: existing ? nextInstance(doc, existing.id) : 1,
      fixed: doc.components.length === 0,
      placement: { position: at ? [round(at[0]), round(at[1]), round(at[2])] : [0, 0, 0], rotation: [...IDENTITY_ROTATION] },
    };
    if (this.execute({ type: 'insertComponent', component, ...(file ? { file } : {}) })) {
      this.set({ insert: null, selected: component.id, ...(doc.components.length === 0 ? { fitRequest: this.state.fitRequest + 1 } : {}) });
    }
  }

  cancelInsert(): void {
    this.set({ insert: null });
  }

  // ------------------------------------------------------------ moving components (C15.3, A3.5)

  /** A component's name as the FeatureManager shows it: 「削邊銷<2>」. */
  componentLabel(componentId: Id): string {
    const doc = this.history.doc;
    const c = doc.components.find((x) => x.id === componentId);
    return c ? componentName(doc.files.find((f) => f.id === c.file)?.path, c.instance) : componentId;
  }

  /** What is inside a sub-assembly, in order, for the FeatureManager to list: each component's name, its file in the project folder and how deep it is (nested ones follow their sub-assembly). */
  subComponents(componentId: Id): SubComponent[] {
    const doc = this.history.doc;
    const c0 = doc.components.find((x) => x.id === componentId);
    const f0 = c0 && doc.files.find((f) => f.id === c0.file);
    const out: SubComponent[] = [];
    const top = this.trees()[componentId];
    const walk = (path: string, above: readonly string[], ids: Id[], tree: SourceTree | undefined) => {
      const status = this.state.files.get(path);
      const assembly = this.subDoc(path);
      if (status?.status !== 'ok' || !assembly || above.includes(path)) return;
      for (const c of assembly.components) {
        const file = assembly.files.find((f) => f.id === c.file);
        const childPath = file ? joinPath(dirName(path), file.path) : null;
        const child = childPath ? this.state.files.get(childPath) : undefined;
        const here = [...ids, c.id];
        const now = tree?.kind === 'assembly' ? (tree.doc.components.find((x) => x.id === c.id) ?? c) : c;
        out.push({ path: here, hidden: !!now.hidden, suppressed: !!now.suppressed, transparent: !!now.transparent, file: childPath, depth: here.length, name: componentName(file?.path, c.instance), assembly: child?.status === 'ok' && !!child.assembly, missing: child?.status === 'missing' || child?.status === 'error' || !child });
        if (childPath) walk(childPath, [...above, path], here, tree?.kind === 'assembly' ? tree.children[c.id] : undefined);
      }
    };
    if (f0) walk(joinPath(this.folder, f0.path), [], [], top);
    return out;
  }

  /** 「定位組<1>／削邊銷<2>」: the component of a mate element, and the components inside it on the way to the part (C15.4). */
  ownerLabel(top: Id, path: readonly Id[] = [], from = 0): string {
    const doc = this.history.doc;
    const labels = [this.componentLabel(top)];
    const c0 = doc.components.find((x) => x.id === top);
    const f0 = c0 && doc.files.find((f) => f.id === c0.file);
    let tree = f0 ? this.treeOf(joinPath(this.folder, f0.path)) : null;
    for (const id of path) {
      if (tree?.kind !== 'assembly') {
        labels.push(id);
        break;
      }
      const c = tree.doc.components.find((x) => x.id === id);
      const file = c && tree.doc.files.find((f) => f.id === c.file);
      labels.push(c ? componentName(file?.path, c.instance) : id);
      tree = tree.children[id] ?? null;
    }
    return labels.slice(from).join(t('subassembly.pathSeparator'));
  }

  /** The middle of a component's part (its bounding box), in the part's coordinates: what it turns about. */
  private centerOf(componentId: Id): Vec3 {
    if (this.isSubAssembly(componentId)) return this.subCenter(componentId);
    return this.centerOfBuild(this.buildOf(componentId));
  }

  private centerOfBuild(build: PartBuildPayload | null): Vec3 {
    if (!build?.mesh) return [0, 0, 0];
    let c = this.centers.get(build.key);
    if (!c) {
      const p = build.mesh.positions;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k]!, p[i + k]!);
          hi[k] = Math.max(hi[k]!, p[i + k]!);
        }
      }
      c = p.length ? [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2] : [0, 0, 0];
      this.centers.set(build.key, c);
    }
    return c;
  }

  /** The middle of the bounding box of everything in a sub-assembly, in the sub-assembly's own coordinates. */
  private subCenter(componentId: Id): Vec3 {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    const to = this.poseOf(componentId);
    for (const leaf of this.leaves()) {
      const build = leaf.top === componentId && !leaf.instanceOf ? this.buildOfLeaf(leaf) : null;
      if (!build?.mesh || !to) continue;
      const inside = relativePose(to, leaf.pose); // the leaf in the sub-assembly's coordinates
      const p = build.mesh.positions;
      for (let i = 0; i < p.length; i += 3) {
        const q = transformPoint(inside, [p[i]!, p[i + 1]!, p[i + 2]!]);
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k]!, q[k]!);
          hi[k] = Math.max(hi[k]!, q[k]!);
        }
      }
    }
    return lo[0]! <= hi[0]! ? [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2] : [0, 0, 0];
  }

  /** The middle of what moves on its own inside a flexible sub-assembly, in its own coordinates. */
  private innerCenter(body: string, pose: Pose): Vec3 {
    const centers = this.leaves().flatMap((l) => {
      const build = l.body === body && !l.instanceOf ? this.buildOfLeaf(l) : null;
      return build?.mesh ? [toPartPoint(pose, transformPoint(l.pose, this.centerOfBuild(build)))] : [];
    });
    return centers.reduce<Vec3>((s, c) => [s[0] + c[0] / centers.length, s[1] + c[1] / centers.length, s[2] + c[2] / centers.length], [0, 0, 0]);
  }

  /** 「設為彈性」／「設為剛性」 (ADR 0342), for the sub-assemblies named. */
  setFlexible(componentIds: readonly Id[], value: boolean): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    if (!this.execute({ type: 'setFlexible', componentIds: [...componentIds], value })) return;
    this.host.notify(t(value ? 'flexible.on' : 'flexible.off', { name: this.componentLabel(componentIds[0]!) }), 'info');
  }

  /** A mate by its name: one of this assembly, or one inside a flexible sub-assembly ("comp2/mate1"), named with the sub-assembly it is in. */
  mateName(id: Id): string {
    const own = this.history.doc.mates.find((m) => m.id === id)?.name;
    const path = id.split('/');
    if (own || path.length < 2) return own ?? id;
    let tree: SourceTree | undefined = this.trees()[path[0]!];
    for (const step of path.slice(1, -1)) tree = tree?.kind === 'assembly' ? tree.children[step] : undefined;
    const name = tree?.kind === 'assembly' ? tree.doc.mates.find((m) => m.id === path.at(-1))?.name : undefined;
    return name ? t('flexible.mateIn', { mate: name, name: this.ownerLabel(path[0]!, path.slice(1, -1)) }) : id;
  }

  /** Why a component cannot be moved: fixed, or fully defined by its mates; null when it can. */
  private cannotMove(componentId: Id): string | null {
    const c = this.history.doc.components.find((x) => x.id === componentId);
    if (!c) return '找不到零組件';
    const name = this.componentLabel(componentId);
    if (c.suppressed) return t('subassembly.suppressedCannotMove', { name });
    const why = immovable(c, this.state.solution);
    if (why === 'fixed') return `「${name}」已固定，不能移動（在設計樹按右鍵→「浮動」）`;
    if (why === 'defined') return `「${name}」已被結合完全定義，不能移動`;
    return null;
  }

  /**
   * A drag begins on a component (A3.5): the left button moves it (or turns it, when 「旋轉零組件」 is
   * open), the right button turns it. False when it cannot move: it is fixed or fully defined.
   */
  startDrag(componentId: Id, point: Vec3, button: 'left' | 'right', part?: string): boolean {
    if (this.host.locked?.()) return false;
    const body = this.leaves().find((l) => l.id === part)?.body ?? componentId;
    const pose = this.poseOf(body);
    const solution = this.state.solution;
    if (!pose || !solution || this.state.mate || this.state.insert || this.dragging) return false;
    if (this.state.exploded) {
      this.host.notify(t('explode.cannotWhileExploded'));
      return false;
    }
    const study = this.state.motion;
    if (study?.run?.status === 'running') return false;
    // in a motion study a drag only shows where the components could be, its driving mate let go (ADR 0301 §3.2): fully defined or not, it may move
    const why = body !== componentId ? (!study && solution.components.get(body)?.dof === 0 ? t('flexible.defined', { name: this.ownerLabel(componentId, body.split('/').slice(1)) }) : null) : study ? this.cannotMoveInStudy(componentId) : this.cannotMove(componentId);
    if (why) {
      this.host.notify(why);
      return false;
    }
    let latest = solution.poses;
    if (study) {
      this.stopMotionPlayback();
      latest = new Map([...solution.poses, ...(this.motionPoses() ?? [])]);
      // the drag goes on from what is shown (a frame played, or the last drag); the run's frames are no longer what is shown
      this.set({ motion: { ...study, run: null, preview: latest } });
    }
    const mode = button === 'right' || this.state.move?.tool === 'rotate' ? 'rotate' : 'move';
    const center = body === componentId ? this.centerOf(componentId) : this.innerCenter(body, pose);
    this.dragging = {
      component: componentId,
      body,
      mode,
      grab: toPartPoint(pose, point),
      center,
      centerAt: transformPoint(pose, center),
      rotation: pose.rotation,
      latest,
      result: null,
      goal: null,
      running: false,
      ending: false,
    };
    this.set({ drag: { component: componentId, mode, poses: null }, selected: componentId });
    return true;
  }

  /**
   * The pointer moved: moving, the grabbed point follows the line under the cursor and the part keeps
   * its orientation if it can; turning, it turns about its middle like a trackball (a hundred pixels
   * about one radian). Either way only as far as its mates allow.
   */
  dragTo(e: { origin: Vec3; dir: Vec3; dx: number; dy: number; right: Vec3; up: Vec3 }): void {
    const d = this.dragging;
    if (!d || d.ending) return;
    if (d.mode === 'move') {
      d.goal = [
        { kind: 'pointOnLine', point: d.grab, origin: e.origin, dir: e.dir },
        { kind: 'rotation', rotation: d.rotation },
      ];
    } else {
      // Dragging right turns the near side to the right (about the screen's up), dragging down turns it down.
      const axis: Vec3 = [0, 1, 2].map((k) => e.up[k]! * e.dx + e.right[k]! * e.dy) as Vec3;
      const length = Math.hypot(...axis);
      const rotation = length > 0 ? composeRotations(axisAngle([axis[0] / length, axis[1] / length, axis[2] / length], Math.hypot(e.dx, e.dy) / 100), d.rotation) : d.rotation;
      d.goal = [
        { kind: 'rotation', rotation },
        { kind: 'pointAt', point: d.center, target: d.centerAt },
      ];
    }
    void this.pumpDrag();
  }

  /** Drag solves run one at a time, each from where the last one ended; only the newest waiting goal is kept. */
  private async pumpDrag(): Promise<void> {
    const d = this.dragging;
    if (!d || d.running) return;
    d.running = true;
    try {
      while (d.goal && this.dragging === d) {
        const terms = d.goal;
        d.goal = null;
        const solved = await this.host.api.solveAssembly(this.dragDoc(), this.trees(), { start: d.latest, goal: { body: d.body, terms } });
        if (this.dragging !== d) return;
        // a triad handle offers one motion: what the mates allow only as another one is not taken, the component stays where it last held (ADR 0179)
        const reached = solved.poses.get(d.component);
        if (d.triad && (!reached || !triadHolds(d.triad.grab, reached))) continue;
        const guarded = this.state.collisionStop ? await this.stopBeforeContact(d, solved) : { result: solved, hit: null };
        if (this.dragging !== d) return;
        const r = guarded.result;
        d.latest = r.poses;
        d.result = r;
        this.set({ drag: { component: d.component, mode: d.mode, poses: r.poses, ...(guarded.hit ? { blocked: guarded.hit } : {}) } });
      }
    } catch (e) {
      this.host.notify(`移動失敗：${e instanceof Error ? e.message : String(e)}`, 'error');
    } finally {
      d.running = false;
      if (d.ending && this.dragging === d) this.finishDrag();
    }
  }

  /** 「碰撞偵測」 of the move PropertyManager (A3.6): a drag stops where the component would run into another, and the others it touches show red. */
  setCollisionStop(on: boolean): void {
    this.set({ collisionStop: on });
  }

  /**
   * A drag asked the solver for `candidate`; where it puts the moving components may be inside another component (A3.6). Then the poses are found a fraction of
   * the way from where the drag was to where the solver put them, the largest one that is free (found by halving, ten times), the mates are settled there, and
   * that is what is shown, with what it ran into. Collisions that were there when the drag began are not held against it.
   */
  private async stopBeforeContact(d: NonNullable<AssemblyStore['dragging']>, candidate: AssemblyResult): Promise<{ result: AssemblyResult; hit: { names: string[]; tops: Id[] } | null }> {
    const api = this.host.api;
    const moving = candidate.group && candidate.group.length > 0 ? candidate.group : [d.body];
    const movers = new Set(moving.map((id) => id.split('/')[0]!)); // the components they are in
    /** The pairs with a moving component that share volume at these poses, apart from the ones the drag began with. */
    const hits = async (poses: ReadonlyMap<Id, Pose>, inner: AssemblyResult['inner']) => {
      const input = this.interferenceInput({ poses, inner });
      const mine = [...input.tops].filter(([, top]) => movers.has(top)).map(([id]) => id);
      if (mine.length === 0 || input.components.length < 2) return { pairs: [] as { a: string; b: string }[], input };
      const r = await api.collisions(input.components, mine);
      return { pairs: r.pairs.filter((p) => !d.baseline?.has(`${p.a}|${p.b}`)), input };
    };
    if (!d.baseline) {
      // what already shares volume where the drag began: nothing is filtered yet
      d.baseline = new Set((await hits(d.latest, this.state.solution?.inner)).pairs.map((p) => `${p.a}|${p.b}`));
    }
    const at1 = await hits(candidate.poses, candidate.inner);
    if (at1.pairs.length === 0) return { result: candidate, hit: null };
    const blend = (t: number): Map<Id, Pose> => {
      const out = new Map(candidate.poses);
      for (const id of moving) {
        const from = d.latest.get(id);
        const to = candidate.poses.get(id);
        if (from && to) out.set(id, lerpPose(from, to, t));
      }
      return out;
    };
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      if ((await hits(blend(mid), candidate.inner)).pairs.length === 0) lo = mid;
      else hi = mid;
    }
    let poses: Map<Id, Pose> = new Map(lo === 0 ? d.latest : blend(lo));
    let inner = candidate.inner;
    if (lo > 0) {
      // the blend is a step along a straight path: let the mates settle it, and keep that if it is still free
      const settled = await api.solveAssembly(this.history.doc, this.trees(), { start: poses });
      if ((await hits(settled.poses, settled.inner)).pairs.length === 0) {
        poses = new Map(settled.poses);
        inner = settled.inner;
      }
    }
    const names = new Set<string>();
    const tops = new Set<Id>();
    for (const p of at1.pairs) {
      for (const id of [p.a, p.b]) {
        const top = at1.input.tops.get(id) ?? id;
        if (movers.has(top)) continue;
        names.add(at1.input.names.get(id) ?? id);
        tops.add(top);
      }
    }
    return { result: { ...candidate, poses, ...(inner ? { inner } : {}) }, hit: { names: [...names], tops: [...tops] } };
  }

  /** The button is released: where the drag left things becomes their placement (one undo step). Cancelled (Esc): nothing changes. */
  endDrag(cancelled: boolean): void {
    const d = this.dragging;
    if (!d) return;
    if (cancelled) {
      this.dragging = null;
      this.set({ drag: null });
      return;
    }
    d.ending = true;
    if (!d.running) this.finishDrag();
  }

  private finishDrag(): void {
    const d = this.dragging!;
    this.dragging = null;
    const study = this.state.motion;
    if (study) {
      // a drag in a motion study is a preview (ADR 0301 §3.2): where it left the components is shown, and nothing is written
      this.set({ drag: null, ...(d.result ? { motion: { ...study, preview: d.result.poses } } : {}) });
      return;
    }
    if (d.result) this.commitMove(d.result);
    else this.set({ drag: null });
  }

  /**
   * Keeps what a move did: the components solved with the moved one get the poses they have now as
   * their placements, so solving the document again leaves them there. The result is shown at once (the
   * document's own solve comes to the same). False when nothing moved.
   */
  private commitMove(r: AssemblyResult): boolean {
    const doc = this.history.doc;
    const before = this.state.solution?.poses;
    const group = (r.group ?? []).flatMap((id) => {
      const c = doc.components.find((x) => x.id === id);
      const pose = r.poses.get(id);
      return c && pose && !c.fixed ? [{ c, pose }] : [];
    });
    // what is inside a flexible sub-assembly (ADR 0342) is kept with it, all of it: one left out would start from the file's place the next time
    const inside = new Set((r.group ?? []).filter((id) => id.includes('/')).map((id) => id.split('/')[0]!));
    const flexible = doc.components.flatMap((c) => {
      const own = r.poses.get(c.id);
      if (!c.flexible || !own || !(inside.has(c.id) || group.some((g) => g.c === c))) return [];
      return [{ c, own, inner: [...r.poses].filter(([id]) => id.startsWith(`${c.id}/`)).map(([id, p]) => ({ path: id.split('/').slice(1), placement: relativePose(own, p) })) }];
    });
    const moved = group.some(({ c, pose }) => !samePose(before?.get(c.id) ?? c.placement, pose, 1e-7)) || (r.group ?? []).some((id) => id.includes('/') && !samePose(before?.get(id) ?? r.poses.get(id)!, r.poses.get(id)!, 1e-7));
    this.set({ drag: null, ...(moved ? { solution: r } : {}) });
    if (!moved) return false;
    const placements = [
      ...group.filter(({ c, pose }) => !flexible.some((f) => f.c === c) && !samePose(c.placement, pose, 1e-12)).map(({ c, pose }) => ({ componentId: c.id, placement: pose })),
      ...flexible.map(({ c, own, inner }) => ({ componentId: c.id, placement: c.fixed ? c.placement : own, inner })),
    ];
    return placements.length === 0 || this.execute({ type: 'setPlacements', placements });
  }

  /** 「移動零組件」 / 「旋轉零組件」: the PropertyManager for moving by numbers (dragging works with it open too). */
  startMove(tool: MoveState['tool'], mode?: MoveState['mode']): void {
    if (this.refuseLocked() || this.refuseStudying()) return;
    if (this.state.insert) this.cancelInsert();
    if (this.state.mate) this.cancelMate();
    if (this.state.pattern) this.cancelPattern();
    this.leaveExplode();
    this.set({ move: { tool, ...(mode ? { mode } : {}) } });
  }

  setMoveTool(tool: MoveState['tool']): void {
    if (this.state.move) this.set({ move: { tool } });
  }

  closeMove(): void {
    this.set({ move: null });
  }

  // ------------------------------------------------------------ 以座標軸移動 (Move with Triad, ADR 0179)

  /**
   * 「以座標軸移動」: the triad on a component (the selected one when none is named), until Esc. Refused with the reason, as a drag is, when the component
   * is fixed, fully defined or suppressed.
   */
  showTriad(componentId: Id | null = this.state.selected): boolean {
    const c = componentId ? this.history.doc.components.find((x) => x.id === componentId) : undefined;
    if (!c) {
      this.host.notify(t('triad.pickComponent'));
      return false;
    }
    const why = this.cannotMove(c.id);
    if (why) {
      this.host.notify(why, 'error');
      return false;
    }
    if (this.state.exploded) {
      this.host.notify(t('explode.cannotWhileExploded'));
      return false;
    }
    this.set({ triad: { component: c.id }, selected: c.id });
    return true;
  }

  hideTriad(): void {
    if (this.state.triad) this.set({ triad: null });
  }

  /** The component the triad is drawn on now: the one asked for, else the selected one while 移動零組件 is open; null when none (or it cannot move). */
  triadComponent(): Id | null {
    const s = this.state;
    if (s.mate || s.insert || s.pattern || s.explode || s.exploded || s.formSub) return null;
    const id = s.triad?.component ?? (s.move ? s.selected : null);
    if (!id || !s.doc.components.some((c) => c.id === id)) return null;
    return this.cannotMove(id) ? null : id;
  }

  /** Where the triad sits: the component's middle, as the drag or the solution has it now (assembly coordinates). */
  triadOrigin(componentId: Id): Vec3 | null {
    const pose = this.state.drag?.poses?.get(componentId) ?? this.poseOf(componentId);
    return pose ? transformPoint(pose, this.centerOf(componentId)) : null;
  }

  /** The steps a triad drag snaps to; refused with the reason when one is not 0 or a positive finite number (nothing is changed then). */
  setTriadSteps(steps: TriadSteps): boolean {
    const why = triadStepsProblem(steps);
    if (why) {
      this.host.notify(why, 'error');
      return false;
    }
    this.set({ triadSteps: { ...steps } });
    return true;
  }

  /** The grab of a triad drag (or turn) on a component: its middle, its orientation, its size, the ray it starts from. */
  private triadGrab(componentId: Id, handle: TriadHandle, start: TriadRay): TriadGrab | null {
    const pose = this.poseOf(componentId);
    if (!pose) return null;
    const center = this.centerOf(componentId);
    const build = this.buildOf(componentId);
    let size = 50;
    if (build?.mesh) {
      const p = build.mesh.positions;
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < p.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k]!, p[i + k]!);
          hi[k] = Math.max(hi[k]!, p[i + k]!);
        }
      }
      if (p.length) size = Math.max(1, Math.hypot(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!));
    }
    return { handle, center, centerAt: transformPoint(pose, center), rotation: pose.rotation, size, start };
  }

  /** A handle of the triad is taken hold of: a drag like a component drag, held to the handle's motion. False when it cannot move. */
  startTriadDrag(componentId: Id, handle: TriadHandle, ray: TriadRay): boolean {
    if (this.state.motion) return false;
    if (this.host.locked?.()) return false;
    const solution = this.state.solution;
    if (!solution || this.state.mate || this.state.insert || this.dragging) return false;
    if (this.state.exploded) {
      this.host.notify(t('explode.cannotWhileExploded'));
      return false;
    }
    const why = this.cannotMove(componentId);
    if (why) {
      this.host.notify(why);
      return false;
    }
    const grab = this.triadGrab(componentId, handle, ray);
    if (!grab) return false;
    const mode = handle.kind === 'ring' ? 'rotate' : 'move';
    this.dragging = {
      component: componentId,
      body: componentId,
      mode,
      grab: grab.center,
      center: grab.center,
      centerAt: grab.centerAt,
      rotation: grab.rotation,
      latest: solution.poses,
      result: null,
      goal: null,
      running: false,
      ending: false,
      triad: { grab, motion: null },
    };
    this.set({ drag: { component: componentId, mode, poses: null }, selected: componentId });
    return true;
  }

  /** The pointer moved with a handle held: the motion it makes (snapped to the steps), as goal terms. A ray along the handle's motion reads nothing: the last motion stays. */
  triadDragTo(ray: TriadRay): void {
    const d = this.dragging;
    if (!d?.triad || d.ending) return;
    const motion = triadMotion(d.triad.grab, ray, this.state.triadSteps, d.triad.motion);
    if (!motion) return;
    d.triad.motion = motion;
    d.goal = triadTerms(d.triad.grab, motion);
    void this.pumpDrag();
  }

  /** 「旋轉 90°／180°」 from a ring's right-click menu: the component turned about that axis through its middle, if its mates allow that turn (one undo step). */
  async triadTurn(axis: TriadAxis, degrees: number): Promise<void> {
    const id = this.triadComponent();
    if (!id) return;
    if (!Number.isFinite(degrees)) return this.host.notify(t('sketch.xformAngleInvalid'), 'error');
    const solution = this.state.solution;
    const grab = this.triadGrab(id, { kind: 'ring', axis }, { origin: [0, 0, 0], dir: [0, 0, 1] });
    if (!solution || !grab) return;
    try {
      const r = await this.host.api.solveAssembly(this.history.doc, this.trees(), { start: solution.poses, goal: { body: id, terms: triadTerms(grab, { kind: 'ring', angle: (degrees * Math.PI) / 180 }) } });
      const reached = r.poses.get(id);
      if (!reached || !triadHolds(grab, reached) || !this.commitMove(r)) this.host.notify(t('triad.limited', { name: this.componentLabel(id) }));
    } catch (e) {
      this.host.notify(t('triad.failed', { why: e instanceof Error ? e.message : String(e) }), 'error');
    }
  }

  /** The centre ball's 「移至 XYZ 座標…」: 移動零組件 opens on 「至 XYZ 位置」 for the triad's component. */
  triadMoveTo(): void {
    const id = this.triadComponent();
    if (!id) return;
    this.startMove('move', 'to');
    this.set({ selected: id });
  }

  /**
   * 「依據 Delta XYZ」, 「至 XYZ 位置」, and turning by degrees about the assembly's X, Y and Z (in that
   * order, about the part's middle), for the selected component: as far as its mates allow, as SolidWorks
   * does. One undo step each.
   */
  async moveSelected(op: MoveOp): Promise<void> {
    const id = this.state.selected;
    const c = id ? this.history.doc.components.find((x) => x.id === id) : undefined;
    if (!c) return this.host.notify(t('triad.pickComponent'));
    const why = this.cannotMove(c.id);
    if (why) return this.host.notify(why, 'error');
    const pose = this.poseOf(c.id);
    const solution = this.state.solution;
    if (!pose || !solution) return;
    let terms: GoalTerm[];
    if (op.kind === 'turn') {
      const [ax, ay, az] = op.angles;
      const turn = composeRotations(axisAngle([0, 0, 1], az), composeRotations(axisAngle([0, 1, 0], ay), axisAngle([1, 0, 0], ax)));
      const center = this.centerOf(c.id);
      terms = [
        { kind: 'rotation', rotation: composeRotations(turn, pose.rotation) },
        { kind: 'pointAt', point: center, target: transformPoint(pose, center) },
      ];
    } else {
      const target: Vec3 = op.kind === 'to' ? op.position : [pose.position[0] + op.delta[0], pose.position[1] + op.delta[1], pose.position[2] + op.delta[2]];
      terms = [
        { kind: 'pointAt', point: [0, 0, 0], target },
        { kind: 'rotation', rotation: pose.rotation },
      ];
    }
    try {
      const r = await this.host.api.solveAssembly(this.history.doc, this.trees(), { start: solution.poses, goal: { body: c.id, terms } });
      if (!this.commitMove(r)) this.host.notify(`「${this.componentLabel(c.id)}」受結合限制，不能這樣移動`);
    } catch (e) {
      this.host.notify(t('triad.failed', { why: e instanceof Error ? e.message : String(e) }), 'error');
    }
  }

  // ------------------------------------------------------------ files that cannot be found (B9.4)

  /** The part files of the document that are not where their paths say. */
  missingFiles(): FileRef[] {
    return this.history.doc.files.filter((f) => this.state.files.get(joinPath(this.folder, f.path))?.status === 'missing');
  }

  /** Once the assembly has been read: missing files are pointed out once; when none is left, the dialog goes. */
  private pointOutMissing(): void {
    this.pointOutNestedProblems();
    const missing = this.missingFiles().length > 0;
    if (!missing && this.state.relink) this.set({ relink: null });
    if (missing && !this.missingShown && this.project) {
      this.missingShown = true;
      void this.openRelink();
    }
  }

  /** Files a sub-assembly uses that cannot be used (missing, unreadable): said once each; fixing them means opening the sub-assembly (its own 「找不到參考的檔案」). */
  private nestedPointedOut = new Set<string>();
  private pointOutNestedProblems(): void {
    const direct = new Set(this.history.doc.files.map((f) => joinPath(this.folder, f.path)));
    for (const [path, status] of this.state.files) {
      if (direct.has(path) || (status.status !== 'missing' && status.status !== 'error') || this.nestedPointedOut.has(path)) continue;
      this.nestedPointedOut.add(path);
      this.host.notify(t('subassembly.nestedProblem', { path, why: status.message }), 'error');
    }
  }

  /** 「找不到參考的檔案」: the missing files, and files of the project folder with their names (moved elsewhere). */
  async openRelink(): Promise<void> {
    const project = this.project;
    if (!project) return;
    this.set({ relink: { candidates: null } });
    let found: string[] = [];
    try {
      found = (await listFiles(project, [PART_FILE_EXTENSION, ASSEMBLY_FILE_EXTENSION, '.step', '.stp'])).files;
    } catch {
      // the folder cannot be read: no candidates, 「瀏覽」 still works
    }
    if (!this.state.relink) return;
    const candidates = new Map<Id, string[]>();
    for (const f of this.missingFiles()) {
      const name = baseName(f.path).toLowerCase();
      const where = joinPath(this.folder, f.path);
      candidates.set(f.id, found.filter((p) => baseName(p).toLowerCase() === name && p !== where));
    }
    this.set({ relink: { candidates } });
  }

  closeRelink(): void {
    this.set({ relink: null });
  }

  /** Points a file of the assembly at a file of the project folder (by its path there): every component of it follows. */
  relink(fileId: Id, projectPath: string): void {
    this.execute({ type: 'relinkFile', fileId, path: relativePath(this.folder, projectPath) });
  }

  /** 「瀏覽…」 / 「重新指定零件檔…」: a part or STEP file chosen with the system dialog, inside the project folder. */
  async browseRelink(fileId: Id): Promise<void> {
    const project = this.project ?? (await this.host.projectFolder('重新指定零件檔要從專案資料夾中選擇。'));
    if (!project) return;
    this.project = project;
    try {
      const picked = await pickPartFile(project);
      if (!picked?.handle) return;
      const path = await pathIn(project, picked.handle);
      if (path === null) return this.host.notify(`零件檔必須在專案資料夾「${project.name}」之內`, 'error');
      this.relink(fileId, path);
    } catch (e) {
      this.host.notify(`無法開啟：${e instanceof Error ? e.message : String(e)}`, 'error');
    }
  }

  /** The file a component uses, by its path in the project folder (for 「開啟零件」). */
  componentPath(componentId: Id): string | null {
    const doc = this.history.doc;
    const c = doc.components.find((x) => x.id === componentId);
    const f = c && doc.files.find((x) => x.id === c.file);
    return f ? joinPath(this.folder, f.path) : null;
  }

  // ------------------------------------------------------------ files (B9.1, B9.4)

  /** 「儲存檔案」: into the file the assembly came from; one never saved asks where. True when saved. */
  async save(): Promise<boolean> {
    return this.handle ? this.write(this.handle) : this.saveAs();
  }

  /**
   * 「另存新檔」: inside the project folder, so the parts can be found by relative path. Saved into
   * another folder, the paths are rewritten to reach the same files from there, in every state undo
   * can reach too.
   */
  async saveAs(): Promise<boolean> {
    try {
      const project = (this.project ??= await this.host.projectFolder('組合件要存在專案資料夾之內，零件才能以相對路徑找到。'));
      if (!project) return false;
      const handle = await pickAssemblySaveTarget(project, assemblyFileName(this.name()));
      if (!handle) return false;
      const path = await pathIn(project, handle);
      if (path === null) {
        this.host.notify(`組合件必須存在專案資料夾「${project.name}」之內，零件才能以相對路徑找到`, 'error');
        return false;
      }
      const from = this.folder;
      const to = dirName(path);
      this.moveTo(from, to);
      if (await this.write(handle)) return true;
      this.moveTo(to, from); // not saved: the paths go back to where the assembly still is
      return false;
    } catch (e) {
      this.host.notify(`存檔失敗：${e instanceof Error ? e.message : String(e)}`, 'error');
      return false;
    }
  }

  /** The project folder this document reads its files from (null until one is chosen). */
  projectHandle(): FileSystemDirectoryHandle | null {
    return this.project;
  }

  /** The assembly's own file, when it has one: where 「返回組合件」 comes back to. */
  file(): FileSystemFileHandle | null {
    return this.handle;
  }

  private moveTo(from: string, to: string): void {
    if (from === to) return;
    this.folder = to;
    this.history.rebase((doc) => relocateAssembly(doc, from, to));
  }

  private async write(handle: FileSystemFileHandle): Promise<boolean> {
    const doc = this.history.doc; // what is written, even if an edit lands while writing
    try {
      if (!(await this.writeSubs(doc))) return false; // the sub-assemblies first: the assembly is not saved without what it took from them or gave them
      if (this.externalUpdates.size > 0 && !(await this.askAboutUpdates())) {
        // only the assembly is saved; the parts stay as they are on screen, still unsaved
      } else {
        await this.writeUpdatedParts();
      }
      await writeFile(handle, await writeAssemblyFile(doc));
      this.handle = handle;
      this.savedText = serializeAssembly(doc);
      this.set({ fileName: handle.name, dirty: this.unsaved() });
      this.host.notify(`已儲存 ${handle.name}`);
      return true;
    } catch (e) {
      this.host.notify(`存檔失敗：${e instanceof Error ? e.message : String(e)}`, 'error');
      return false;
    }
  }

  /** Asks whether the parts updated on screen only are written along with the assembly (A3, ADR 0324). */
  private askAboutUpdates(): Promise<boolean> {
    const files = this.history.doc.files;
    const list = [...this.externalUpdates.keys()].map((path) => {
      const own = files.find((f) => joinPath(this.folder, f.path) === path);
      return { path, name: own?.path.split('/').pop() ?? path.split('/').pop() ?? path };
    });
    this.set({ confirmUpdates: list });
    return new Promise<boolean>((done) => {
      this.updateConfirm = done;
    });
  }

  /** What the 「一起存檔」 dialog answered. */
  answerUpdates(ok: boolean): void {
    this.set({ confirmUpdates: null });
    const done = this.updateConfirm;
    this.updateConfirm = null;
    done?.(ok);
  }

  /**
   * Writes the parts updated on screen only (A3, ADR 0324). A part file that another program saved since it was
   * read is not overwritten: it is read again instead, and the update runs again on what it now holds (§5).
   */
  private async writeUpdatedParts(): Promise<void> {
    const project = this.project;
    if (!project) return;
    for (const [path, u] of [...this.externalUpdates]) {
      let stamp: string | null = null;
      try {
        const file = await (await fileIn(project, path)).getFile();
        stamp = `${file.lastModified}:${file.size}`;
      } catch {
        stamp = null;
      }
      if (stamp !== this.stamps.get(path)) {
        this.externalUpdates.delete(path);
        this.host.notify(t('asm.partChangedOutside', { path }), 'error');
        this.setFile(path, { status: 'loading', stage: 'reading', since: Date.now() });
        void this.readInto(path);
        continue;
      }
      await writeFile(await fileIn(project, path), u.bytes);
      const file = await (await fileIn(project, path)).getFile();
      this.stamps.set(path, `${file.lastModified}:${file.size}`);
      this.externalUpdates.delete(path);
      // the file now holds what the build shows: reading it again gives the same build without work
      this.setFile(path, { status: 'loading', stage: 'reading', since: Date.now() });
      void this.readInto(path);
    }
  }
}

/** What a part is checked with in a motion study: its component, or what moves on its own in a flexible one, of the seed or of a copy (`motionComponentsOf`). */
const unitOf = (l: Leaf): string => `${l.body ?? l.top}${l.instanceOf ? l.id.slice(l.id.indexOf('@')) : ''}`;

/** The limits of a draft, to carry along when its other options are rebuilt (C15.9). */
const limitsOf = (d: MateDraft): Pick<MateDraft, 'min' | 'max'> => ({ ...(d.min !== undefined ? { min: d.min } : {}), ...(d.max !== undefined ? { max: d.max } : {}) });

/** The next free name for a mate of a type: 「重合3」 after 「重合2」, as SolidWorks names them. */
function nextMateName(doc: AssemblyDoc, label: string): string {
  const pattern = new RegExp(`^${label}(\\d+)$`);
  const used = doc.mates.map((m) => Number(pattern.exec(m.name)?.[1] ?? 0));
  return `${label}${Math.max(0, ...used) + 1}`;
}
