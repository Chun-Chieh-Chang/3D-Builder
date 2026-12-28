import { dirName, joinPath, normalizePath, relativePose, type AssemblyDoc, type Id, type PartDoc, type Pose } from '@3db/model';
import { isTrap } from '@3db/kernel';
import { t } from '@3db/i18n';

/** How many times an assembly may rebuild and re-solve before an external-reference update is declared unstable (ADR 0324 Slice 2). */
export const EXTERNAL_UPDATE_MAX_PASSES = 5;

/** Position and orientation tolerance (mm / quaternion components) for "the relative pose has stopped moving". */
export const EXTERNAL_UPDATE_TOL = 1e-6;

const spread = (a: Pose, b: Pose) =>
  Math.max(...a.position.map((v, i) => Math.abs(v - b.position[i]!)), ...a.rotation.map((v, i) => Math.abs(v - b.rotation[i]!)));

const samePose = (a: Pose, b: Pose, tol: number) => spread(a, b) <= tol;

/** A part rebuilt with the poses its external references have in the assembly now. */
export type ExternalRebuildOutcome = { doc: PartDoc } | { error: string };

export interface ExternalUpdateRequest {
  /** The assembly that owns the references (only its `externalRefs[].owner.assembly` matches). */
  assembly: AssemblyDoc;
  /** Identity of this assembly's file (project path), matched against `externalRefs[].owner.assembly`. */
  assemblyKey: string;
  /** Component id -> project path of the part file it uses. */
  componentPaths: ReadonlyMap<Id, string>;
  /** Solved poses of the components, by component id. */
  poses: ReadonlyMap<Id, Pose>;
  /** Current part documents, by project path. */
  parts: ReadonlyMap<string, PartDoc>;
  /**
   * Rebuilds one part with the new poses of its external references, returning the updated document
   * (relative poses and last projected geometry/planes) without writing it to disk.
   */
  rebuild: (path: string, doc: PartDoc, poses: ReadonlyMap<Id, Pose>) => ExternalRebuildOutcome | Promise<ExternalRebuildOutcome>;
  /** Solves the assembly's mates on the updated parts, returning the resulting component poses. */
  solve: (parts: ReadonlyMap<string, PartDoc>) => Promise<ReadonlyMap<Id, Pose>> | ReadonlyMap<Id, Pose>;
  /** Defaults to `EXTERNAL_UPDATE_MAX_PASSES`. */
  maxPasses?: number;
  /** Defaults to `EXTERNAL_UPDATE_TOL`. */
  tol?: number;
}

export interface ExternalUpdateResult {
  /** `unchanged`: no relative pose moved; `stable`: settled; `unstable`: rolled back to the original documents and poses. */
  status: 'unchanged' | 'stable' | 'unstable';
  /** Number of rebuild/solve passes actually applied (0 on `unchanged` or a rolled-back `unstable`). */
  passes: number;
  /** Final part documents (on `unstable`, the original input map, untouched). */
  parts: ReadonlyMap<string, PartDoc>;
  /** Final component poses (on `unstable`, the original input poses). */
  poses: ReadonlyMap<Id, Pose>;
  /** Project paths of the parts that took part in the update (for the rollback report). */
  partPaths: string[];
  /** Names of the mates related to those parts (for the rollback report). */
  mateNames: string[];
  /** Why the update was rolled back, when it was. */
  message?: string;
}

/**
 * Follows external references until the relative poses of the parts stop moving (ADR 0324 Slice 2).
 *
 * A part's sketch can be drawn from the edge of another part while a mate also constrains the two, so
 * one pass can move the part and the next pass can project at a different place (3 mm further each
 * time, with every mate still reporting satisfied). Each pass compares the relative pose recorded in
 * `externalRefs[].pose` with the pose the solved assembly has now; when any differs, only the owning
 * assembly rebuilds that part with the new pose and the mates are solved again. If the poses have not
 * settled after `maxPasses`, every part document and pose is restored to what it was before the update
 * and the related parts and mates are reported. Nothing here writes to disk: the caller decides what
 * to show and what to save (A3).
 */
export async function updateExternalParts(req: ExternalUpdateRequest): Promise<ExternalUpdateResult> {
  const maxPasses = req.maxPasses ?? EXTERNAL_UPDATE_MAX_PASSES;
  const tol = req.tol ?? EXTERNAL_UPDATE_TOL;
  const related = new Set<string>();
  const components = new Set<Id>();

  // Which parts and mates are involved, even when the first pass already stands still.
  for (const [componentId, path] of req.componentPaths) {
    const doc = req.parts.get(path);
    for (const x of doc?.externalRefs ?? []) {
      if (x.owner?.assembly !== req.assemblyKey || x.owner.component !== componentId) continue;
      related.add(path);
      components.add(componentId);
      if (x.owner.otherComponent) components.add(x.owner.otherComponent);
    }
  }
  const partPaths = [...related].sort();
  const mateNames = req.assembly.mates
    .filter((m) => {
      const target = (r: { component: Id | null } | undefined) => r?.component !== null && r?.component !== undefined && components.has(r.component);
      return target(m.a) || target(m.b);
    })
    .map((m) => m.name);

  const fail = (message: string): ExternalUpdateResult => ({
    status: 'unstable',
    passes: 0,
    parts: req.parts,
    poses: req.poses,
    partPaths,
    mateNames,
    message,
  });

  let currentParts = req.parts;
  let currentPoses = req.poses;
  let applied = 0;

  for (let pass = 1; pass <= maxPasses + 1; pass++) {
    const overrides = new Map<string, Map<Id, Pose>>();
    for (const [componentId, path] of req.componentPaths) {
      const doc = currentParts.get(path);
      if (!doc?.externalRefs?.length) continue;
      const ownPose = currentPoses.get(componentId);
      if (!ownPose) continue;
      for (const x of doc.externalRefs) {
        // Locked references keep their last geometry and do not follow (A2).
        if (x.locked || x.owner?.assembly !== req.assemblyKey || x.owner.component !== componentId) continue;
        // that component must still use the file the reference names: another part's place would put its lines somewhere else (slice 4)
        const otherPath = req.componentPaths.get(x.owner.otherComponent);
        if (otherPath === undefined || normalizePath(otherPath) !== normalizePath(joinPath(dirName(path), x.path))) continue;
        const otherPose = currentPoses.get(x.owner.otherComponent);
        if (!otherPose) continue;
        const rel = relativePose(ownPose, otherPose);
        if (samePose(rel, x.pose, tol)) continue;
        let byXref = overrides.get(path);
        if (!byXref) overrides.set(path, (byXref = new Map()));
        byXref.set(x.id, rel);
      }
    }
    if (overrides.size === 0) {
      return {
        status: applied === 0 ? 'unchanged' : 'stable',
        passes: applied,
        parts: currentParts,
        poses: currentPoses,
        partPaths,
        mateNames,
      };
    }
    if (pass > maxPasses) {
      return fail(
        t('regen.externalUnstable', {
          parts: partPaths.join(t('cmd.listSeparator')),
          mates: mateNames.length > 0 ? mateNames.join(t('cmd.listSeparator')) : t('regen.externalNoMates'),
        }),
      );
    }
    const nextParts = new Map(currentParts);
    for (const [path, poses] of overrides) {
      const doc = currentParts.get(path);
      if (!doc) continue;
      try {
        const outcome = await req.rebuild(path, doc, poses);
        if ('error' in outcome) return fail(outcome.error);
        nextParts.set(path, outcome.doc);
      } catch (e) {
        if (isTrap(e)) throw e; // a trap must reach the page, which replaces the worker (ADR 0242)
        return fail(e instanceof Error ? e.message : String(e));
      }
    }
    let nextPoses: ReadonlyMap<Id, Pose>;
    try {
      nextPoses = await req.solve(nextParts);
    } catch (e) {
      if (isTrap(e)) throw e; // a trap must reach the page, which replaces the worker (ADR 0242)
      return fail(e instanceof Error ? e.message : String(e));
    }
    currentParts = nextParts;
    currentPoses = nextPoses;
    applied += 1;
  }
  return fail(t('regen.externalUnstable', { parts: partPaths.join(t('cmd.listSeparator')), mates: mateNames.join(t('cmd.listSeparator')) }));
}
