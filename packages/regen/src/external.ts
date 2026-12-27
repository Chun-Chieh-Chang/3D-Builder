import type { ExternalPartRef, ExternalProjected, PartDoc, PlaneFrame } from '@3db/model';
import type { RebuildResult } from './engine';

/**
 * The external reference entries as they should be saved after a rebuild (v103, ADR 0324): the last
 * projected lines of every resolved entity, and the last plane of every sketch whose plane came from
 * an external face. Design intent is unchanged; only the fallback lines and plane are refreshed.
 */
export function externalRefsWithLastGeometry(doc: PartDoc, result: RebuildResult): ExternalPartRef[] {
  const planes = new Map<string, PlaneFrame>();
  for (const f of doc.features) {
    if (f.type !== 'sketch' || !f.plane.external) continue;
    const frame = result.frames.get(f.id);
    if (frame) planes.set(f.plane.external, frame);
  }
  return (doc.externalRefs ?? []).map((x) => {
    const lastGeometry: Record<string, ExternalProjected> = { ...(x.lastGeometry ?? {}) };
    for (const [key, projected] of result.externalGeometry) {
      const [xref, entityKey] = key.split('|');
      if (xref === x.id && entityKey) lastGeometry[entityKey] = projected;
    }
    const lastPlane = planes.get(x.id) ?? x.lastPlane;
    return { ...x, ...(Object.keys(lastGeometry).length > 0 ? { lastGeometry } : {}), ...(lastPlane ? { lastPlane } : {}) };
  });
}
