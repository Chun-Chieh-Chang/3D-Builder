import { t } from '@3db/i18n';
import type { PlaneFrame } from './datums';
import { countersFor, IdAllocator, type Id } from './ids';
import { mapRefs } from './refs';
import { idsInUse } from './sketch-rules';
import type { ExternalLast, ExternalPartRef, ExternalSaved, Feature, PartDoc, Ref, RefPlaneFeature, SketchConstraint, SketchEntity, SketchFeature } from './schema';

/**
 * What a part takes from another part file (ADR 0324 slice 4): where each external reference is used, whether its last lines are all known, and what the
 * part becomes when the reference is broken. Pure: the same document says the same.
 */

/** One place a feature points at another part. */
export interface ExternalUse {
  featureId: Id;
  /** The sketch entity that follows the element; absent when it is a plane the feature lies on or uses. */
  entityId?: Id;
  ref: Ref;
}

/** A feature that points at another part some way other than a sketch line, a sketch point or a plane: its last shape is not kept. */
const plain = (u: ExternalUse) => u.entityId !== undefined || u.ref.kind === 'face';

/** Where the last line of an entity is kept in `lastGeometry`. */
export const lastLineKey = (sketchId: Id, entityId: Id): string => `${sketchId}:${entityId}`;
/** Where the last place of a plane is kept in `lastPlanes`. */
export const lastPlaneKey = (featureId: Id, face: string): string => `${featureId}:${face}`;

/** Every place one external reference is used, in the order of the history. */
export function externalUses(doc: PartDoc, id: Id): ExternalUse[] {
  return doc.features.flatMap((f) => {
    const uses: ExternalUse[] = [];
    const own = new Set<Ref>();
    if (f.type === 'sketch') {
      for (const e of f.entities) {
        const ref = e.type === 'point' ? (e.pierce ?? e.ref) : 'ref' in e ? e.ref : undefined;
        if (ref?.external !== id) continue;
        own.add(ref);
        uses.push({ featureId: f.id, entityId: e.id, ref });
      }
    }
    mapRefs(f, (ref) => {
      if (ref.external === id && !own.has(ref)) uses.push({ featureId: f.id, ref });
      return ref;
    });
    return uses;
  });
}

/** The last lines and planes of a reference with those of a newer rebuild over them. */
export const mergeLast = (x: ExternalLast, last: ExternalLast | undefined): ExternalLast => ({
  ...(x.lastGeometry || last?.lastGeometry ? { lastGeometry: { ...x.lastGeometry, ...last?.lastGeometry } } : {}),
  ...(x.lastPlanes || last?.lastPlanes ? { lastPlanes: { ...x.lastPlanes, ...last?.lastPlanes } } : {}),
});

/** The uses whose last line or plane is not known: a sketch never rebuilt (suppressed, after the rollback bar), or a file never found. */
export function usesWithoutLast(doc: PartDoc, id: Id, last: ExternalLast): ExternalUse[] {
  return externalUses(doc, id).filter((u) =>
    !plain(u) || (u.entityId === undefined ? !last.lastPlanes?.[lastPlaneKey(u.featureId, u.ref.name)] : !last.lastGeometry?.[lastLineKey(u.featureId, u.entityId)]),
  );
}

/** The last lines and planes that are still used: what an entity or feature that is gone left behind is dropped. */
export function usedLast(doc: PartDoc, x: ExternalPartRef): ExternalPartRef {
  const { lastGeometry, lastPlanes, ...rest } = x;
  const uses = externalUses(doc, x.id);
  const lines = new Set(uses.flatMap((u) => (u.entityId === undefined ? [] : [lastLineKey(u.featureId, u.entityId)])));
  const planes = new Set(uses.flatMap((u) => (u.entityId === undefined ? [lastPlaneKey(u.featureId, u.ref.name)] : [])));
  const keep = <V>(all: Record<string, V> | undefined, used: ReadonlySet<string>) => Object.entries(all ?? {}).filter(([k]) => used.has(k));
  const g = keep(lastGeometry, lines);
  const p = keep(lastPlanes, planes);
  return { ...rest, ...(g.length > 0 ? { lastGeometry: Object.fromEntries(g) } : {}), ...(p.length > 0 ? { lastPlanes: Object.fromEntries(p) } : {}) };
}

/**
 * The external reference entries as they should be saved after a rebuild (v103): the last projected lines of every resolved entity, and the last plane of
 * every feature that lies on a face of another part. Design intent is unchanged; only these are refreshed, and what is no longer used goes.
 */
export function externalRefsWithLast(doc: PartDoc, last: ReadonlyMap<Id, ExternalLast>): ExternalPartRef[] {
  // a locked reference keeps what it was locked with
  return (doc.externalRefs ?? []).map((x) => usedLast(doc, x.locked ? x : { ...x, ...mergeLast(x, last.get(x.id)) }));
}

/** Lines that are the sketch's own from now on, where their projections last were, and fixed there. */
function ownLines(sketch: SketchFeature, xref: Id, lines: Record<string, ExternalSaved>, ids: IdAllocator): SketchFeature {
  const at = new Map<Id, [number, number]>();
  const radius = new Map<Id, number>();
  const freed = new Set<Id>();
  const mine: SketchEntity[] = [];
  for (const e of sketch.entities) {
    const ref = e.type === 'point' ? (e.pierce ?? e.ref) : 'ref' in e ? e.ref : undefined;
    if (ref?.external !== xref) continue;
    const p = lines[lastLineKey(sketch.id, e.id)]!;
    freed.add(e.id);
    mine.push(e);
    if (e.type === 'point' && p.kind === 'point') at.set(e.id, p.at);
    else if (e.type === 'line' && p.kind === 'line') {
      at.set(e.p1, p.a);
      at.set(e.p2, p.b);
    } else if (e.type === 'circle' && p.kind === 'circle') {
      at.set(e.center, p.c);
      radius.set(e.id, p.r);
    } else if (e.type === 'arc' && p.kind === 'arc') {
      at.set(e.center, p.c);
      at.set(e.start, p.start);
      at.set(e.end, p.end);
    } else if (e.type === 'spline' && p.kind === 'spline' && e.points.length === p.points.length) e.points.forEach((id, i) => at.set(id, p.points[i]!));
    else throw new Error(t('reference.changedKind', { id: e.id }));
  }
  const pointsOf = (e: SketchEntity): Id[] => (e.type === 'point' ? [e.id] : e.type === 'line' ? [e.p1, e.p2] : e.type === 'circle' ? [e.center] : e.type === 'arc' ? [e.center, e.start, e.end] : e.type === 'spline' ? e.points : []);
  const shared = new Map<Id, number>();
  for (const e of mine) for (const p of new Set(pointsOf(e))) shared.set(p, (shared.get(p) ?? 0) + 1);
  // a point is held once however many lines meet there: held twice it would be called redundant
  const held = new Set(sketch.constraints.flatMap((c) => (c.type === 'fix' ? [c.point] : [])));
  const added: SketchConstraint[] = [];
  for (const e of mine) {
    const points = pointsOf(e);
    const alone = points.every((p) => !held.has(p) && shared.get(p) === 1);
    // one relation for the whole curve where nothing else holds a part of it
    if (e.type === 'circle' ? !held.has(e.center) && shared.get(e.center) === 1 : alone && (e.type === 'line' || e.type === 'arc')) {
      added.push({ id: ids.take('c'), type: 'block', entity: e.id });
      for (const p of points) held.add(p);
      continue;
    }
    for (const p of points) {
      if (held.has(p)) continue;
      held.add(p);
      added.push({ id: ids.take('c'), type: 'fix', point: p });
    }
    if (e.type === 'circle') added.push({ id: ids.take('c'), type: 'radius', circle: e.id, value: String(radius.get(e.id)!) });
  }
  const entities = sketch.entities.map((e): SketchEntity => {
    const place = at.get(e.id);
    const r = radius.get(e.id);
    let next: SketchEntity = e;
    if (freed.has(e.id)) {
      const rest = { ...e } as SketchEntity & { ref?: Ref; pierce?: Ref };
      delete rest.ref;
      delete rest.pierce;
      next = rest;
    }
    if (place && next.type === 'point') next = { ...next, x: place[0], y: place[1] };
    if (r !== undefined && next.type === 'circle') next = { ...next, radius: r };
    return next;
  });
  return { ...sketch, entities, constraints: [...sketch.constraints, ...added] };
}

/** Why a reference cannot be broken or locked: the features whose last lines are not known. */
export function withoutLastMessage(doc: PartDoc, uses: readonly ExternalUse[]): string {
  const names = [...new Set(uses.map((u) => doc.features.find((f) => f.id === u.featureId)?.name ?? u.featureId))];
  return t('cmd.externalRefNoLast', { names: names.join(t('cmd.listSeparator')) });
}

/**
 * The part once a reference is broken (ADR 0324 §11): every line and point taken from the other part stays where it last was as the sketch's own, fixed
 * there; a plane taken from it becomes a fixed reference plane before the feature that lies on it; the reference is gone. The shape does not change.
 * `freeName` gives a name no other feature has. Throws when a last line or plane is not known.
 */
export function withoutExternal(doc: PartDoc, id: Id, last: ExternalLast, freeName: (features: readonly Feature[], name: string) => string): Pick<PartDoc, 'features' | 'rollbackIndex' | 'externalRefs' | 'idCounters'> {
  const missing = usesWithoutLast(doc, id, last);
  if (missing.length > 0) throw new Error(withoutLastMessage(doc, missing));
  const ids = new IdAllocator(doc.idCounters, idsInUse(doc));
  const used = new Set(externalUses(doc, id).map((u) => u.featureId));
  const features: Feature[] = [];
  let rollbackIndex = doc.rollbackIndex;
  doc.features.forEach((f, index) => {
    if (!used.has(f.id)) return void features.push(f);
    let next: Feature = f.type === 'sketch' ? ownLines(f, id, last.lastGeometry ?? {}, ids) : f;
    const planes = new Map<string, Id>();
    next = mapRefs(next, (ref) => {
      if (ref.external !== id) return ref;
      let plane = planes.get(ref.name);
      if (!plane) {
        plane = ids.take('plane');
        planes.set(ref.name, plane);
        const frame: PlaneFrame = last.lastPlanes![lastPlaneKey(f.id, ref.name)]!;
        const made: RefPlaneFeature = { id: plane, type: 'refPlane', name: freeName(features.concat(doc.features.slice(index)), `${t('feature.refPlane')}1`), suppressed: false, ...(f.folder !== undefined ? { folder: f.folder } : {}), def: { mode: 'fixed', frame } };
        features.push(made);
        if (rollbackIndex !== null && index < doc.rollbackIndex!) rollbackIndex += 1;
      }
      return { kind: 'datum', name: plane };
    }).feature;
    features.push(next);
  });
  const externalRefs = (doc.externalRefs ?? []).filter((x) => x.id !== id);
  return { features, rollbackIndex, ...(externalRefs.length > 0 ? { externalRefs } : {}), idCounters: countersFor(idsInUse({ ...doc, features }), { ...doc.idCounters }) };
}
