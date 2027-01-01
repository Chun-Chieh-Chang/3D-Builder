/** Measures a solid of a connector by asking the kernel whether points are in it: nothing here knows how the part was made. The axis is y. */
import { applyCommand, createEmptyPart, type PartDoc } from '@3db/model';
import type { Kernel, ShapeId } from '@3db/kernel';
import { buildLuer, type LuerId, type LuerOptions } from '@3db/library';

export type P3 = [number, number, number];

export function luerDoc(id: LuerId, change: Record<string, number> = {}, options: LuerOptions = {}): PartDoc {
  const made = buildLuer(id, options);
  let doc = createEmptyPart();
  for (const variable of made.variables) {
    const key = variable.name.replace(/^luer_/, '');
    doc = applyCommand(doc, { type: 'addVariable', variable: { ...variable, expr: String(change[key] ?? variable.expr) } });
  }
  made.features.forEach((feature, index) => {
    doc = applyCommand(doc, { type: 'insertFeature', feature, index });
  });
  return doc;
}

/**
 * One classifier serves every question about a solid: `Kernel.classify` builds one a call, and on a thread's faces each costs 2.4 MB of WASM heap that is
 * never given back (measured: 300 calls, +665 MB; 300 points in one call, +0). A few hundred bisections crashed the module.
 */
export class Gauge {
  private readonly classifier: { Perform(p: unknown, tolerance: number): void; State(): unknown };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private readonly oc: any;
  constructor(kernel: Kernel, shape: ShapeId) {
    this.oc = kernel.oc;
    this.classifier = new this.oc.BRepClass3d_SolidClassifier((kernel as unknown as { get(id: ShapeId): unknown }).get(shape));
  }
  inside(p: P3): boolean {
    const q = new this.oc.gp_Pnt(p[0], p[1], p[2]);
    this.classifier.Perform(q, 1e-7);
    q.delete();
    return this.classifier.State() === this.oc.TopAbs_State.TopAbs_IN;
  }
  /** Where the surface is between two points, of which exactly one is in the solid (to 1e-7 of their distance). */
  between(a: P3, b: P3): P3 {
    const at = (s: number): P3 => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s];
    const first = this.inside(a);
    if (first === this.inside(b)) throw new Error(`no surface between ${a} and ${b}`);
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (this.inside(at(mid)) === first) lo = mid;
      else hi = mid;
    }
    return at((lo + hi) / 2);
  }
  /** The diameter at height y, in the direction `angle` (degrees about y), met between the radii r1 and r2. */
  diameter(y: number, r1: number, r2: number, angle = 0): number {
    const a = (angle * Math.PI) / 180;
    const p = this.between([r1 * Math.cos(a), y, r1 * Math.sin(a)], [r2 * Math.cos(a), y, r2 * Math.sin(a)]);
    return 2 * Math.hypot(p[0], p[2]);
  }
  /** The height of a surface on the line at radius r, between y1 and y2. */
  height(r: number, y1: number, y2: number, angle = 0): number {
    const a = (angle * Math.PI) / 180;
    return this.between([r * Math.cos(a), y1, r * Math.sin(a)], [r * Math.cos(a), y2, r * Math.sin(a)])[1];
  }
}
