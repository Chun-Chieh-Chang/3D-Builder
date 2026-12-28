import { externalRefsWithLast, externalUses, type ExternalLast, type ExternalPartRef, type Id, type PartDoc, type PlaneFrame, type SketchFeature } from '@3db/model';
import { rethrowTrap } from '@3db/kernel';
import { resolveRef } from '@3db/naming';
import type { Regenerator, RebuildResult } from './engine';
import { inversePose, poseFrame } from './engine';
import { followReferences, type ReferenceScope } from './references';

/** The last lines and planes a rebuild gave of each external reference (ADR 0324), by its id: what is saved with the part, and what a lock keeps. */
export function externalLast(result: Pick<RebuildResult, 'externalGeometry' | 'externalPlanes'>): Map<Id, ExternalLast> {
  const out = new Map<Id, ExternalLast>();
  const of = (key: string): [ExternalLast, string] => {
    const cut = key.indexOf('|');
    const id = key.slice(0, cut);
    let x = out.get(id);
    if (!x) out.set(id, (x = {}));
    return [x, key.slice(cut + 1)];
  };
  for (const [key, line] of result.externalGeometry) {
    const [x, place] = of(key);
    (x.lastGeometry ??= {})[place] = line;
  }
  for (const [key, plane] of result.externalPlanes) {
    const [x, place] = of(key);
    (x.lastPlanes ??= {})[place] = plane;
  }
  return out;
}

/** The external reference entries of a document as they should be saved after `result`. */
export const externalRefsWithLastGeometry = (doc: PartDoc, result: RebuildResult): ExternalPartRef[] => externalRefsWithLast(doc, externalLast(result));

/** What is wrong with the other parts a document follows (ADR 0324, A4), by reference: the file is not found, refers back, or has no body. A locked or unused one is not read. */
export function externalProblems(regen: Regenerator, doc: PartDoc): Map<Id, string> {
  return new Map(
    (doc.externalRefs ?? []).flatMap((x) => {
      const why = x.locked || externalUses(doc, x.id).length === 0 ? null : regen.externalProblem(x.id);
      return why === null ? [] : [[x.id, why] as const];
    }),
  );
}

/** What pointing an external reference at another file would do, before it is done (ADR 0324 slice 4). */
export interface ExternalTrial {
  /** How many lines, points and planes are taken from the part. */
  total: number;
  /** Those the new file has no such element for, or one of another kind, by feature. */
  lost: { featureId: Id; entityId?: Id; name: string }[];
  /** Of those found, how many were told only by their shape, not by their name: a guess. */
  guessed: number;
  /** The features that fail with the new file. */
  failed: { featureId: Id; message: string }[];
  /** Why the file cannot be used at all (it is not found, refers back to this part, or makes no body); nothing else is known then. */
  refused?: string;
}

/**
 * Rebuilds `doc`, whose reference `id` already names the new file, and says which of its lines and planes are found there. `frames`: the planes of the
 * sketches as they are now, for a sketch that cannot be placed any more. The caller disposes `regen`.
 */
export function tryExternal(regen: Regenerator, doc: PartDoc, id: Id, frames: ReadonlyMap<Id, PlaneFrame>): ExternalTrial {
  const result = regen.rebuild(doc);
  const uses = externalUses(doc, id);
  const failed = result.features.flatMap((f) => (f.status === 'error' ? [{ featureId: f.id, message: f.message ?? '' }] : []));
  const refused = regen.externalProblem(id);
  if (refused !== null) return { total: uses.length, lost: [], guessed: 0, failed, refused };
  const ext = regen.externalBodyOf(id)!;
  const none: ReferenceScope = { names: { faces: [], edges: [], vertices: [] }, topology: { faces: [], edges: [], vertices: [] }, frame: { origin: [0, 0, 0], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] } };
  const lost: ExternalTrial['lost'] = [];
  let guessed = 0;
  for (const u of uses) {
    const r = resolveRef(u.ref, ext.names, ext.topology);
    let ok = r.ok;
    if (r.ok && u.entityId === undefined) ok = u.ref.kind !== 'face' || ext.topology.faces[r.index]!.surface === 'plane';
    else if (r.ok) {
      // the line alone, so that one that is lost does not hide the others
      const sketch = doc.features.find((f): f is SketchFeature => f.id === u.featureId && f.type === 'sketch')!;
      const frame = result.frames.get(u.featureId) ?? frames.get(u.featureId);
      const own = sketch.entities.find((e) => e.id === u.entityId)!;
      if (frame) {
        const local = poseFrame(frame, inversePose(ext.ref.pose));
        const scope: ReferenceScope = { ...none, frame, externals: new Map([[id, { names: ext.names, topology: ext.topology, frame: local, curves: regen.curvesOf(ext.shape, local) }]]) };
        try {
          followReferences({ ...sketch, entities: [own], constraints: [] }, scope);
        } catch (e) {
          rethrowTrap(e); // a trap must reach the page, which replaces the worker (ADR 0242)
          ok = false;
        }
      }
    }
    if (!ok) lost.push({ featureId: u.featureId, ...(u.entityId !== undefined ? { entityId: u.entityId } : {}), name: u.ref.name });
    else if (r.ok && r.via === 'fingerprint') guessed += 1;
  }
  return { total: uses.length, lost, guessed, failed };
}
