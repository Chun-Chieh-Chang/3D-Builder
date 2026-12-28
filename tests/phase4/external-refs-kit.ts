/** Parts for the tests of managing external references (ADR 0324 slice 4): one that is referred to, and one whose outline, hole, point and plane come from it. */
import { applyCommand, IdAllocator, SCHEMA_VERSION, idsInUse, type ExternalPartRef, type PartDoc, type Pose, type Ref, type SketchFeature } from '@3db/model';
import { PlaneGcsSolver } from '@3db/sketch';
import { referenceEntities } from '@3db/sketch/ops';
import { Kernel } from '@3db/kernel';
import { convertEdges, externalRefsWithLastGeometry, faceEdges, inversePose, poseFrame, Regenerator, type RebuildResult, type SourcePart, type SourceProvider } from '@3db/regen';
import { build, circle, extrude, face, front, sketch, type SketchParts } from '../phase1/builders';

export const XREF = 'x1';
export const BASE = 'base.3dbx';
export const IDENTITY: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };

export async function kit() {
  const kernel = await Kernel.load();
  const solver = await PlaneGcsSolver.create();
  const kept: Regenerator[] = [];
  const regen = (sources?: SourceProvider) => {
    const r = new Regenerator(kernel, solver, new Map(), sources);
    kept.push(r);
    return r;
  };
  return { kernel, solver, regen, dispose: () => kept.splice(0).forEach((r) => r.dispose()) };
}
export type Kit = Awaited<ReturnType<typeof kit>>;

export const part = (key: string, doc: PartDoc, sources?: SourceProvider): SourcePart => ({ key, doc, blobs: new Map(), ...(sources ? { sources } : {}) });
export const provider = (files: Record<string, PartDoc>): SourceProvider => ({ get: (path) => (files[path] ? part(`/project/${path}`, files[path]!) : undefined) });

/** A w × h rectangle with its corners rounded by r: four lines and four arcs that share their ends. */
export function roundedOutline(w: number, h: number, r: number): SketchParts {
  const at: [number, number][] = [[r, 0], [w - r, 0], [w, r], [w, h - r], [w - r, h], [r, h], [0, h - r], [0, r]];
  const centers: [number, number][] = [[w - r, r], [w - r, h - r], [r, h - r], [r, r]];
  return {
    entities: [
      ...at.map(([x, y], i) => ({ id: `p${i}`, type: 'point', x, y }) as const),
      ...centers.map(([x, y], i) => ({ id: `c${i}`, type: 'point', x, y }) as const),
      ...[0, 1, 2, 3].flatMap((i) => [
        { id: `l${i}`, type: 'line', p1: `p${2 * i}`, p2: `p${2 * i + 1}` } as const,
        { id: `a${i}`, type: 'arc', center: `c${i}`, start: `p${2 * i + 1}`, end: `p${(2 * i + 2) % 8}` } as const,
      ]),
    ],
    constraints: [...at.keys()].map((i) => ({ id: `f${i}`, type: 'fix', point: `p${i}` }) as const).concat([...centers.keys()].map((i) => ({ id: `g${i}`, type: 'fix', point: `c${i}` }) as const) as never),
  };
}

/** The part referred to: a rounded w × h × t plate with a hole of radius 4. Without the hole, the edge and the point of it are gone. */
export const baseDoc = ({ w = 40, h = 30, r = 5, t = 12, hx = 20, hole = true } = {}): PartDoc =>
  build(sketch('s', front, roundedOutline(w, h, r)), extrude('e', 's', 'boss', { type: 'blind', depth: String(t) }), ...(hole ? [sketch('h', face('e:cap:end'), circle('k', hx, h / 2, 4)), extrude('x', 'h', 'cut', { type: 'throughAll' } as never)] : []));

export const xref = (extra: Partial<ExternalPartRef> = {}): ExternalPartRef => ({ id: XREF, path: BASE, pose: IDENTITY, ...extra });

/** Puts the outline of the other part's end face (with its hole) into `sketchId` the way 「轉換實體引用」 does. */
export function converted(k: Kit, doc: PartDoc, sketchId: string, other: PartDoc, x: ExternalPartRef, pick?: (refs: Ref[]) => Ref[]): PartDoc {
  const ext = k.regen().rebuild(other).body!;
  const f = doc.features.find((g): g is SketchFeature => g.id === sketchId)!;
  const own = k.regen(provider({ [x.path]: other })).rebuild({ ...doc, externalRefs: doc.externalRefs ?? [x] });
  const frame = poseFrame(own.frames.get(sketchId)!, inversePose(x.pose));
  const scope = { names: ext.names, topology: ext.topology, frame, externals: new Map([[x.id, { names: ext.names, topology: ext.topology, frame }]]) };
  const all = faceEdges(scope, { ...face('e:cap:end'), external: x.id });
  const made = convertEdges(scope, pick ? pick(all) : all, 'convert');
  if (made.errors.length > 0) throw new Error(made.errors.join('; '));
  const r = referenceEntities(f, new IdAllocator(doc.idCounters, idsInUse(doc)), made.items);
  if ('error' in r) throw new Error(r.error);
  return applyCommand(doc, { type: 'editSketch', featureId: sketchId, ...r.edit } as never);
}

/** A part whose block is the outline of the other part (with its hole left out as an island), on its own front plane. */
export function outlineCover(k: Kit, other: PartDoc, x: ExternalPartRef = xref()): PartDoc {
  const empty: PartDoc = { ...build(sketch('o', front)), schemaVersion: SCHEMA_VERSION, externalRefs: [x] };
  const doc = converted(k, empty, 'o', other, x);
  return applyCommand(doc, { type: 'insertFeature', index: 1, feature: extrude('b', 'o', 'boss', { type: 'blind', depth: '10' }) });
}

/** The document as it is after a save: with the last lines and planes. */
export const savedAfter = (doc: PartDoc, r: RebuildResult): PartDoc => ({ ...doc, externalRefs: externalRefsWithLastGeometry(doc, r) });

/** What two rebuilds must agree on when nothing of the shape may change. */
export const shapeOf = (k: Kit, r: RebuildResult) => {
  const m = k.kernel.massProps(r.body!.shape);
  return { volume: m.volume, area: m.area, center: m.center, faces: r.body!.names.faces.length, edges: r.body!.topology.edges.length, points: r.body!.topology.vertices.map((v) => v.point) };
};
