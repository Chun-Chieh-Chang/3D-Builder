import { t } from '@3db/i18n';
import type { TopoDS_Shape } from 'libcascade/single/init';
import { ShapeIndex, type Arena, type OC } from './occt';
import { KernelError, isTrap, type Vec3 } from './types';

/** Close the inner loops of the selected end faces, then follow the wall on the other side of each loop. */
export function cavityShell(oc: OC, shape: TopoDS_Shape, openings: readonly number[], arena: Arena): TopoDS_Shape {
  const faces = ShapeIndex.of(oc, shape, 'TopAbs_FACE', arena);
  const edges = ShapeIndex.of(oc, shape, 'TopAbs_EDGE', arena);
  try {
    const ends = new Set(openings);
    if (!ends.size) throw new KernelError(t('cavity.pick'));
    const faceEdges = faces.keys.map((face) => {
      const boundary = ShapeIndex.of(oc, face, 'TopAbs_EDGE', arena);
      try {
        return boundary.keys.map((edge) => edges.indexOf(edge));
      } finally {
        boundary.dispose();
      }
    });
    const neighbors = edges.keys.map(() => [] as number[]);
    faceEdges.forEach((boundary, i) => boundary.forEach((edge) => neighbors[edge]!.push(i)));

    const rims = new Set<number>();
    const seeds = new Set<number>();
    const builder = arena.own(new oc.BRep_Builder());
    const caps: TopoDS_Shape[] = [];
    for (const end of ends) {
      const selected = faces.keys[end];
      if (!selected) throw new KernelError(t('cavity.pick'));
      const face = arena.own(oc.TopoDS.Face(arena.own(selected.Oriented(oc.TopAbs_Orientation.TopAbs_FORWARD))));
      const surface = arena.own(new oc.BRepAdaptor_Surface(face, true));
      if (String(surface.GetType()) !== 'GeomAbs_Plane') throw new KernelError(t('cavity.pick'));
      const outer = arena.own(oc.BRepTools.OuterWire(face));
      const wires = ShapeIndex.of(oc, face, 'TopAbs_WIRE', arena);
      try {
        if (wires.size < 2) throw new KernelError(t('cavity.pick'));
        for (const loop of wires.keys) {
          if (loop.IsSame(outer)) continue;
          // Retain the end face's exact plane and the wire's existing p-curves on that plane.
          const cap = arena.own(face.EmptyCopied());
          builder.Add(cap, arena.own(loop.Reversed()));
          if (!arena.own(new oc.BRepCheck_Analyzer(cap, true, false, false)).IsValid()) throw new KernelError(t('cavity.invalid'));
          caps.push(arena.own(cap.Oriented(selected.Orientation())));
          const rim = ShapeIndex.of(oc, loop, 'TopAbs_EDGE', arena);
          try {
            for (const edge of rim.keys) {
              const index = edges.indexOf(edge);
              const adjacent = neighbors[index]!;
              if (rims.has(index) || adjacent.length !== 2) throw new KernelError(t('cavity.invalid'));
              rims.add(index);
              seeds.add(adjacent[0] === end ? adjacent[1]! : adjacent[0]!);
            }
          } finally {
            rim.dispose();
          }
        }
      } finally {
        wires.dispose();
      }
    }

    // The exterior is reachable if a missing cap lets this traversal reach the back of a selected end.
    const first = seeds.values().next().value;
    if (first === undefined) throw new KernelError(t('cavity.pick'));
    const walls = new Set<number>([first]);
    for (const wall of walls) {
      if (ends.has(wall)) throw new KernelError(t('cavity.open'));
      for (const edge of faceEdges[wall]!) {
        if (!rims.has(edge)) for (const adjacent of neighbors[edge]!) walls.add(adjacent);
      }
    }
    if ([...seeds].some((seed) => !walls.has(seed))) throw new KernelError(t('cavity.invalid'));
    const shell = arena.own(new oc.TopoDS_Shell());
    builder.MakeShell(shell);
    for (const wall of walls) builder.Add(shell, arena.own(faces.keys[wall]!.Reversed()));
    for (const cap of caps) builder.Add(shell, cap);
    const check = arena.own(new oc.BRepCheck_Shell(shell));
    if (check.Orientation() !== oc.BRepCheck_Status.BRepCheck_NoError) throw new KernelError(t('cavity.invalid'));
    shell.Closed(true);
    return shell;
  } finally {
    faces.dispose();
    edges.dispose();
  }
}

export type DiscoveredCavity = { solid: TopoDS_Shape; volume: number; center: Vec3 };

type SolidClassifier = InstanceType<OC['BRepClass3d_SolidClassifier']>;

/**
 * History-free void discovery (ADR 0267): the cavities of an imported body that has no feature history to replay. The void systems are found from geometry alone: openings
 * are the inner loops whose cap disk has exterior air on one side, each region is the void reachable from one opening with every opening rim blocked, and a region is
 * sealed into a solid (walls + caps + knife-gap lids, sewn where filling lids rebuild their boundary) to integrate. One classifier serves every classification of the
 * material, and one per seal: building one costs megabytes of WASM heap that never comes back. Proven on 3D_R1-10134: 378.376 / 493.986 / 194.742 mm³ against the native
 * Rev08 readings. A void fully enclosed in material (no opening anywhere) is not discovered by design — it has no mouth to seed from.
 * The returned `solid` is an owning handle the caller puts and releases; everything else dies with the arena.
 */
export function discoverCavitySeals(
  oc: OC,
  shape: TopoDS_Shape,
  arena: Arena,
  integrate: (solid: TopoDS_Shape) => { volume: number; center: Vec3 },
): DiscoveredCavity[] {
  const builder = arena.own(new oc.BRep_Builder());
  const materialClassifier = arena.own(new oc.BRepClass3d_SolidClassifier(shape));
  const classifyMaterial = (points: ReadonlyArray<Vec3>): ('in' | 'out' | 'on')[] => classifyWith(materialClassifier, points);
  function classifyWith(classifier: SolidClassifier, points: ReadonlyArray<Vec3>): ('in' | 'out' | 'on')[] {
    return points.map((p) => {
      const q = new oc.gp_Pnt(p[0], p[1], p[2]);
      try {
        classifier.Perform(q, 1e-7);
      } finally {
        q.delete();
      }
      const s = classifier.State();
      return s === oc.TopAbs_State.TopAbs_IN ? 'in' : s === oc.TopAbs_State.TopAbs_ON ? 'on' : 'out';
    });
  }

  const faces = ShapeIndex.of(oc, shape, 'TopAbs_FACE', arena);
  const edges = ShapeIndex.of(oc, shape, 'TopAbs_EDGE', arena);
  try {
    if (faces.size === 0) return [];
    const faceEdges = faces.keys.map((face) => {
      const boundary = ShapeIndex.of(oc, face, 'TopAbs_EDGE', arena);
      try {
        return boundary.keys.map((edge) => edges.indexOf(edge));
      } finally {
        boundary.dispose();
      }
    });
    const neighbors: number[][] = edges.keys.map(() => []);
    faceEdges.forEach((boundary, i) => boundary.forEach((edge) => neighbors[edge]!.push(i)));

    // Exterior faces must be excluded from every region: where a void wall meets the part's skin, air is
    // on BOTH sides of the rim edge and no local test can tell that junction from a through-void edge.
    // A face is exterior iff every air ray from its vertices marches to beyond the part without hitting
    // material. The ladder steps geometrically up to 1.0 then linearly: a doubling ladder tunnels through
    // ~0.12 mm tube walls and ~1 mm membranes and marks void walls as exterior.
    const exteriorFaces = new Set<number>();
    {
      const extentBox = arena.own(new oc.Bnd_Box());
      oc.BRepBndLib.AddOptimal(shape, extentBox, false, false);
      const el = arena.own(extentBox.CornerMin());
      const eh = arena.own(extentBox.CornerMax());
      const diag = Math.hypot(eh.X() - el.X(), eh.Y() - el.Y(), eh.Z() - el.Z());
      const reach = diag + 10;
      const scales: number[] = [];
      for (let s = 0.06; s < 1.0; s *= 1.3) scales.push(s);
      for (let s = 1.0; s < reach; s += 1.0) scales.push(s);
      scales.push(reach);
      const axes: number[][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      const vertexKey = (p: number[]) => p.map((v) => v.toFixed(3)).join(',');
      const rays: { vertex: string; dir: number[] }[] = [];
      const raysByVertex = new Map<string, number[]>();
      const raysByFace: number[][] = faces.keys.map(() => []);
      faces.keys.forEach((face, i) => {
        const exp = arena.own(new oc.TopExp_Explorer(face, oc.TopAbs_ShapeEnum.TopAbs_VERTEX));
        while (exp.More()) {
          const p = arena.own(oc.BRep_Tool.Pnt(arena.own(oc.TopoDS.Vertex(exp.Current()))));
          const key = vertexKey([p.X(), p.Y(), p.Z()]);
          let idx = raysByVertex.get(key);
          if (!idx) {
            idx = [];
            for (const dir of axes) {
              idx.push(rays.length);
              rays.push({ vertex: key, dir });
            }
            raysByVertex.set(key, idx);
          }
          for (const r of idx) if (!raysByFace[i]!.includes(r)) raysByFace[i]!.push(r);
          exp.Next();
        }
      });
      const firstStates = classifyMaterial(rays.map((ray) => ray.vertex.split(',').map((v) => Number(v)) as Vec3));
      const survivors = rays.map((_, r) => r).filter((r) => firstStates[r] === 'out');
      const origin = (r: number): Vec3 => rays[r]!.vertex.split(',').map((v) => Number(v)) as Vec3;
      const CHUNK = 8;
      for (let start = 0; start < scales.length && survivors.length > 0; start += CHUNK) {
        const chunk = scales.slice(start, start + CHUNK);
        const pts: Vec3[] = [];
        for (const r of survivors) {
          const [x, y, z] = origin(r);
          for (const s of chunk) pts.push([x + s * rays[r]!.dir[0]!, y + s * rays[r]!.dir[1]!, z + s * rays[r]!.dir[2]!]);
        }
        const states = classifyMaterial(pts);
        for (let k = survivors.length - 1; k >= 0; k--) {
          for (let j = 0; j < chunk.length; j++) {
            if (states[k * chunk.length + j] !== 'out') {
              survivors.splice(k, 1);
              break;
            }
          }
        }
      }
      const escaped = new Set(survivors);
      faces.keys.forEach((_, i) => {
        const faceAir = raysByFace[i]!.filter((r) => firstStates[r] === 'out');
        if (faceAir.length > 0 && faceAir.every((r) => escaped.has(r))) exteriorFaces.add(i);
      });
    }

    const areaOf = (face: TopoDS_Shape): number => {
      const props = arena.own(new oc.GProp_GProps());
      oc.BRepGProp.SurfaceProperties(face, props, false, false);
      return props.Mass();
    };
    const surfaceNormal = (index: number, at: { X(): number; Y(): number; Z(): number }): number[] => {
      const face = arena.own(oc.TopoDS.Face(arena.own(faces.keys[index]!.Oriented(oc.TopAbs_Orientation.TopAbs_FORWARD))));
      const surface = arena.own(new oc.BRepAdaptor_Surface(face, true));
      const type = String(surface.GetType()).replace('GeomAbs_', '');
      if (type === 'Plane') {
        const dir = surface.Plane().Axis().Direction();
        return [dir.X(), dir.Y(), dir.Z()];
      }
      if (type === 'Cylinder' || type === 'Cone') {
        const axis = type === 'Cylinder' ? surface.Cylinder().Axis() : surface.Cone().Axis();
        const loc = axis.Location();
        const dir = axis.Direction();
        const ax = [dir.X(), dir.Y(), dir.Z()];
        const px = at.X() - loc.X(), py = at.Y() - loc.Y(), pz = at.Z() - loc.Z();
        const along = px * ax[0]! + py * ax[1]! + pz * ax[2]!;
        const len = Math.hypot(px - along * ax[0]!, py - along * ax[1]!, pz - along * ax[2]!) || 1;
        return [(px - along * ax[0]!) / len, (py - along * ax[1]!) / len, (pz - along * ax[2]!) / len];
      }
      throw new Error(`no normal support for ${type} face #${index}`);
    };

    // 1. openings: inner loops of any face, capped on the positive region whose centroid is nearest the
    //    loop's vertex average. Kept when the cap centroid is outside the solid on BOTH sides (exterior on
    //    one, void on the other); buried disks (material both sides) and step annuli are not openings.
    type Mouth = { face: number; rims: number[]; cap: TopoDS_Shape };
    const mouths: Mouth[] = [];
    let faceIndex = 0;
    for (const faceShape of faces.keys) {
      const face = arena.own(oc.TopoDS.Face(arena.own(faceShape.Oriented(oc.TopAbs_Orientation.TopAbs_FORWARD))));
      const outer = arena.own(oc.BRepTools.OuterWire(face));
      const wires = ShapeIndex.of(oc, face, 'TopAbs_WIRE', arena);
      try {
        for (const loop of wires.keys) {
          if (loop.IsSame(outer)) continue;
          const rim = ShapeIndex.of(oc, loop, 'TopAbs_EDGE', arena);
          try {
            const rims = rim.keys.map((edge) => edges.indexOf(edge));
            if (rims.some((edge) => edge < 0)) continue;
            const loopVerts = ShapeIndex.of(oc, loop, 'TopAbs_VERTEX', arena);
            let lx = 0, ly = 0, lz = 0, ln = 0;
            try {
              for (const v of loopVerts.keys) {
                const p = arena.own(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)));
                lx += p.X(); ly += p.Y(); lz += p.Z(); ln++;
              }
            } finally {
              loopVerts.dispose();
            }
            const loopC = ln > 0 ? [lx / ln, ly / ln, lz / ln] : null;
            // a periodic-remainder cap lands far away: pick the positive-area cap nearest the loop centre
            const capA = arena.own(face.EmptyCopied());
            builder.Add(capA, arena.own(loop.Reversed()));
            const capB = arena.own(face.EmptyCopied());
            builder.Add(capB, arena.own(loop));
            const capChoices: { cap: TopoDS_Shape; dist: number }[] = [];
            for (const cap of [capA, capB]) {
              if (!(areaOf(cap) > 0)) continue;
              const cp = arena.own(new oc.GProp_GProps());
              oc.BRepGProp.SurfaceProperties(cap, cp, false, false);
              const cc = cp.CentreOfMass();
              const dist = loopC ? Math.hypot(cc.X() - loopC[0]!, cc.Y() - loopC[1]!, cc.Z() - loopC[2]!) : 0;
              capChoices.push({ cap, dist });
            }
            if (!capChoices.length) continue;
            capChoices.sort((a, b) => a.dist - b.dist);
            const cap = capChoices[0]!.cap;
            const props = arena.own(new oc.GProp_GProps());
            oc.BRepGProp.SurfaceProperties(cap, props, false, false);
            const c = props.CentreOfMass();
            let normal: number[];
            try {
              normal = surfaceNormal(faceIndex, c);
            } catch (e) {
              if (isTrap(e)) throw e;
              continue;
            }
            // lateral probe: at +/- eps along the normal, step beyond the face's own outer rim
            const verts = ShapeIndex.of(oc, face, 'TopAbs_VERTEX', arena);
            let faceRim = 0;
            try {
              for (const v of verts.keys) {
                const p = arena.own(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)));
                const d = Math.hypot(p.X() - c.X(), p.Y() - c.Y(), p.Z() - c.Z());
                if (Number.isFinite(d) && d > faceRim) faceRim = d;
              }
            } finally {
              verts.dispose();
            }
            const eps = 0.02;
            const lateral = faceRim + 0.05;
            const axis = Math.abs(normal[1]!) < 0.9 ? [0, 1, 0] : [1, 0, 0];
            const cross = (p: number[], q: number[]): number[] => [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!];
            const norm = (v: number[]): number[] => {
              const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
              return [v[0]! / l, v[1]! / l, v[2]! / l];
            };
            const u1 = norm(cross(normal, axis));
            const u2 = norm(cross(normal, u1));
            const points: Vec3[] = [];
            for (const sign of [1, -1]) {
              points.push([c.X() + sign * eps * normal[0]!, c.Y() + sign * eps * normal[1]!, c.Z() + sign * eps * normal[2]!]);
              for (const u of [u1, u2, u1.map((v) => -v!), u2.map((v) => -v!)]) {
                points.push([c.X() + sign * eps * normal[0]! + lateral * u[0]!, c.Y() + sign * eps * normal[1]! + lateral * u[1]!, c.Z() + sign * eps * normal[2]! + lateral * u[2]!]);
              }
            }
            const states = classifyMaterial(points);
            const centroidOut = states[0] === 'out' && states[5] === 'out';
            const openSide = [states.slice(1, 5), states.slice(6, 10)].filter((side) => side.every((s) => s === 'out')).length;
            if (states[0] === 'in' && states[5] === 'in') continue;
            if (!centroidOut || openSide === 0) continue;
            mouths.push({ face: faceIndex, rims, cap: arena.own(cap.Oriented(faceShape.Orientation())) });
          } finally {
            rim.dispose();
          }
        }
      } finally {
        wires.dispose();
      }
      faceIndex++;
    }
    if (mouths.length === 0) return [];

    // 2. regions: BFS from one opening with every opening rim blocked, so a region is exactly the void
    //    reachable without passing through another opening. An edge is crossed only when the void wedge
    //    at it is shared by both faces: of 26 cube directions around the edge midpoint, exactly one
    //    connected 'out' component (none = buried, two or more = a crack that would pinch).
    const allRims = new Set<number>();
    for (const m of mouths) for (const edge of m.rims) allRims.add(edge);
    const dirs: number[][] = [];
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
      if (!x && !y && !z) continue;
      const l = Math.hypot(x, y, z);
      dirs.push([x / l, y / l, z / l]);
    }
    const ringStats = (states: string[]): { out: number[]; components: number } => {
      const out = [...states.entries()].filter(([, s]) => s === 'out').map(([i]) => i);
      const comp = new Map<number, number>();
      let components = 0;
      for (const i of out) {
        if (comp.has(i)) continue;
        components++;
        const stack = [i];
        comp.set(i, i);
        while (stack.length) {
          const cur = stack.pop()!;
          for (const j of out) {
            if (comp.has(j)) continue;
            if (dirs[cur]![0]! * dirs[j]![0]! + dirs[cur]![1]! * dirs[j]![1]! + dirs[cur]![2]! * dirs[j]![2]! >= 0.55) {
              comp.set(j, i);
              stack.push(j);
            }
          }
        }
      }
      return { out, components };
    };
    const edgeCrossable = new Map<number, boolean>();
    const crossable = (edge: number): boolean => {
      let verdict = edgeCrossable.get(edge);
      if (verdict === undefined) {
        let m: number[] | null = null;
        try {
          const curve = arena.own(new oc.BRepAdaptor_Curve(arena.own(oc.TopoDS.Edge(edges.keys[edge]!))));
          const p = curve.Value((curve.FirstParameter() + curve.LastParameter()) / 2);
          m = [p.X(), p.Y(), p.Z()];
        } catch (e) {
          if (isTrap(e)) throw e;
          const vs = ShapeIndex.of(oc, edges.keys[edge]!, 'TopAbs_VERTEX', arena);
          let mx = 0, my = 0, mz = 0, cnt = 0;
          try {
            for (const v of vs.keys) {
              const p = arena.own(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)));
              mx += p.X(); my += p.Y(); mz += p.Z(); cnt++;
            }
          } finally {
            vs.dispose();
          }
          m = cnt ? [mx / cnt, my / cnt, mz / cnt] : null;
        }
        if (!m) {
          verdict = true;
          edgeCrossable.set(edge, verdict);
          return verdict;
        }
        const s05 = ringStats(classifyMaterial(dirs.map((d) => [m[0]! + 0.05 * d[0]!, m[1]! + 0.05 * d[1]!, m[2]! + 0.05 * d[2]!])));
        verdict = s05.out.length >= 2 && s05.components === 1;
        edgeCrossable.set(edge, verdict);
      }
      return verdict;
    };

    type Lid = { face: TopoDS_Shape; flip: boolean | null };
    type Region = { mouth: Mouth; walls: number[]; touchedEdges: Set<number>; lids: Lid[] };
    const regions: Region[] = [];
    for (const m of mouths) {
      const walls = new Set<number>();
      for (const edge of m.rims) for (const adjacent of neighbors[edge]!) if (adjacent !== m.face) walls.add(adjacent);
      const touchedEdges = new Set<number>();
      const queue = [...walls];
      for (const wall of queue) {
        for (const edge of faceEdges[wall]!) {
          if (allRims.has(edge)) {
            touchedEdges.add(edge);
            continue;
          }
          if (!crossable(edge)) continue;
          for (const adjacent of neighbors[edge]!) {
            if (walls.has(adjacent)) continue;
            if (exteriorFaces.has(adjacent)) {
              touchedEdges.add(edge);
              continue;
            }
            walls.add(adjacent);
            queue.push(adjacent);
          }
        }
      }
      const region: Region = { mouth: m, walls: [...walls], touchedEdges, lids: [] };
      regions.push(region);
      // free borders: the void's open boundary, where a wall borders a face outside the region
      const wallSet = new Set(region.walls);
      const freeEdges: number[] = [];
      for (const wall of wallSet) {
        for (const edge of faceEdges[wall]!) {
          if (allRims.has(edge)) continue;
          if (neighbors[edge]!.some((f) => f !== wall && !wallSet.has(f))) freeEdges.push(edge);
        }
      }

      // knife-gap lids: thin walls taper to knife edges where the void wall meets the exterior surface.
      // The free borders are strung into closed wires and capped: planar chord, then a patch of each
      // adjacent exterior face's surface, then OCCT's own surface search, then BRepFill_Filling tangent
      // to the exterior beside the ring (the faithful closure), falling back to plain contact.
      try {
        const endKeys = new Map<number, string[]>();
        const byVertex = new Map<string, number[]>();
        for (const edge of freeEdges) {
          const vs = ShapeIndex.of(oc, edges.keys[edge]!, 'TopAbs_VERTEX', arena);
          const keys: string[] = [];
          try {
            for (const v of vs.keys) {
              const p = arena.own(oc.BRep_Tool.Pnt(oc.TopoDS.Vertex(v)));
              keys.push([p.X(), p.Y(), p.Z()].map((n) => n.toFixed(5)).join(','));
            }
          } finally {
            vs.dispose();
          }
          const unique = [...new Set(keys)];
          endKeys.set(edge, unique);
          for (const k of unique) {
            let list = byVertex.get(k);
            if (!list) {
              list = [];
              byVertex.set(k, list);
            }
            list.push(edge);
          }
        }
        const used = new Set<number>();
        const loops: number[][] = [];
        for (const start of freeEdges) {
          if (used.has(start)) continue;
          const startKeys = endKeys.get(start)!;
          const loop = [start];
          used.add(start);
          let endKey = startKeys[0]!;
          let closed = false;
          let guard = 0;
          while (guard++ < freeEdges.length + 2) {
            const candidates = (byVertex.get(endKey) ?? []).filter((e) => !used.has(e));
            if (!candidates.length) break;
            const next = candidates[0]!;
            used.add(next);
            loop.push(next);
            const keys = endKeys.get(next)!;
            endKey = keys[0] === endKey && keys.length > 1 ? keys[keys.length - 1]! : keys[0]!;
            if (loop.length >= 2 && startKeys.includes(endKey)) {
              closed = true;
              break;
            }
          }
          if (closed) loops.push(loop);
        }
        for (const loop of loops) {
          const maker = arena.own(new oc.BRepBuilderAPI_MakeWire());
          for (const e of loop) maker.Add(arena.own(oc.TopoDS.Edge(edges.keys[e]!)));
          if (!maker.IsDone()) continue;
          const wire = arena.own(maker.Wire());
          let lid: TopoDS_Shape | null = null;
          const planar = arena.own(new oc.BRepBuilderAPI_MakeFace(wire, true));
          if (planar.IsDone()) lid = arena.own(planar.Face());
          if (!lid) {
            const sup = [...new Set(loop.flatMap((e) => neighbors[e]!.filter((f) => exteriorFaces.has(f))))];
            for (const f of sup) {
              try {
                const fh = arena.own(oc.BRep_Tool.Surface(faces.keys[f]!));
                const fm = arena.own(new oc.BRepBuilderAPI_MakeFace(fh, 1e-6));
                fm.Add(wire);
                if (!fm.IsDone()) continue;
                const cand = arena.own(fm.Face());
                if (!(areaOf(cand) > 1e-9)) continue;
                lid = cand;
                break;
              } catch (e) {
                if (isTrap(e)) throw e;
              }
            }
          }
          if (!lid) {
            const free = arena.own(new oc.BRepBuilderAPI_MakeFace(wire, false));
            if (free.IsDone()) lid = arena.own(free.Face());
          }
          if (!lid) {
            for (const continuity of ['tangent', 'contact'] as const) {
              try {
                const filling = arena.own(new oc.BRepFill_Filling(3, 15, 2, false, 1e-5, 1e-4, 0.01, 0.1, 8, 9));
                for (const e of loop) {
                  const sup = neighbors[e]!.filter((f) => exteriorFaces.has(f));
                  if (continuity === 'tangent' && sup.length) filling.Add(arena.own(oc.TopoDS.Edge(edges.keys[e]!)), arena.own(oc.TopoDS.Face(faces.keys[sup[0]!]!)), oc.GeomAbs_Shape.GeomAbs_G1, true);
                  else filling.Add(arena.own(oc.TopoDS.Edge(edges.keys[e]!)), oc.GeomAbs_Shape.GeomAbs_C0, true);
                }
                filling.Build();
                if (!filling.IsDone()) continue;
                // the filling face rebuilds its boundary edges, so re-trim on the patch's own surface
                // with the ORIGINAL wire keeps the loop edges shared; when that yields no area (it
                // cannot on filling surfaces), the raw filling face is taken and the seal is sewn
                let cand: TopoDS_Shape | null = null;
                try {
                  const fs = arena.own(oc.BRep_Tool.Surface(filling.Face()));
                  const fm = arena.own(new oc.BRepBuilderAPI_MakeFace(fs, 1e-6));
                  fm.Add(wire);
                  if (fm.IsDone() && areaOf(arena.own(fm.Face())) > 1e-9) cand = arena.own(fm.Face());
                } catch (e) {
                  if (isTrap(e)) throw e;
                }
                if (!cand) cand = arena.own(filling.Face());
                if (!(areaOf(cand) > 1e-9)) continue;
                lid = cand;
                break;
              } catch (e) {
                if (isTrap(e)) throw e;
              }
            }
          }
          if (!lid || !(areaOf(lid) > 1e-9)) continue;
          const props = arena.own(new oc.GProp_GProps());
          oc.BRepGProp.SurfaceProperties(lid, props, false, false);
          const c = props.CentreOfMass();
          // face normals of the sealed void must point into the surrounding material; the burial probe
          // tells which side that is. Both sides air (void on one, sky on the other — knife gap) leaves
          // the flip to the seal's enumeration. Non-planar lids: six axis pairs, buried only when every
          // direction is material on both sides.
          let flip: boolean | null = null;
          const surf = arena.own(new oc.BRepAdaptor_Surface(oc.TopoDS.Face(lid), true));
          if (String(surf.GetType()) === 'GeomAbs_Plane') {
            const dir = surf.Plane().Axis().Direction();
            const st = classifyMaterial([[c.X() + 0.05 * dir.X(), c.Y() + 0.05 * dir.Y(), c.Z() + 0.05 * dir.Z()], [c.X() - 0.05 * dir.X(), c.Y() - 0.05 * dir.Y(), c.Z() - 0.05 * dir.Z()]]);
            if (st[0] === 'in' && st[1] === 'in') continue;
            if (st[0] === 'in') flip = false;
            else if (st[1] === 'in') flip = true;
          } else {
            const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
            const pairs = axes.map((a) => classifyMaterial([[c.X() + 0.05 * a[0]!, c.Y() + 0.05 * a[1]!, c.Z() + 0.05 * a[2]!], [c.X() - 0.05 * a[0]!, c.Y() - 0.05 * a[1]!, c.Z() - 0.05 * a[2]!]]));
            if (pairs.every((p) => p[0] === 'in' && p[1] === 'in')) continue;
          }
          region.lids.push({ face: lid, flip });
        }
      } catch (e) {
        if (isTrap(e)) throw e;
      }
    }
    if (regions.length === 0) return [];

    // 3. seal each region into a solid and integrate. Caps are every opening whose rim the region
    //    touched; the wall flip and the flips of caps whose material side is unknown are enumerated.
    const extentBox = arena.own(new oc.Bnd_Box());
    oc.BRepBndLib.AddOptimal(shape, extentBox, false, false);
    const el = arena.own(extentBox.CornerMin());
    const eh = arena.own(extentBox.CornerMax());
    const minX = el.X(), minY = el.Y(), minZ = el.Z();
    const maxX = eh.X(), maxY = eh.Y(), maxZ = eh.Z();
    const mv = arena.own(new oc.GProp_GProps());
    oc.BRepGProp.VolumeProperties(shape, mv, false, false, false);
    const materialVolume = mv.Mass();
    const seenWalls = new Set<string>();
    const results: DiscoveredCavity[] = [];
    for (const region of regions) {
      // two openings into the same void seal to the same wall set: keep the first
      const dedupKey = region.walls.slice().sort((a, b) => a - b).join(',');
      if (seenWalls.has(dedupKey)) continue;
      const caps = mouths.filter((c) => c.rims.some((r) => region.touchedEdges.has(r)));
      const capFaces: Lid[] = [...caps.map((c) => ({ face: c.cap, flip: null })), ...region.lids];
      const unknown = capFaces.map((c, i) => (c.flip === null ? i : -1)).filter((i) => i >= 0);
      const masks: number[] = unknown.length <= 10 ? [...Array(1 << unknown.length).keys()] : [0, (1 << unknown.length) - 1];
      const capMasks: boolean[][] = masks.map((mask) => capFaces.map((c, i) => {
        if (c.flip !== null) return c.flip;
        const ui = unknown.indexOf(i);
        return Boolean(mask & (1 << ui));
      }));
      const variants: [boolean, boolean[]][] = [
        ...capMasks.map((f) => [true, f] as [boolean, boolean[]]),
        ...capMasks.map((f) => [false, f] as [boolean, boolean[]]),
      ];
      for (const [flipWalls, capFlips] of variants) {
        let sewnUsed = false;
        let shell = arena.own(new oc.TopoDS_Shell());
        builder.MakeShell(shell);
        for (const wall of region.walls) builder.Add(shell, arena.own(flipWalls ? faces.keys[wall]!.Reversed() : faces.keys[wall]!));
        for (const [ci, c] of capFaces.entries()) builder.Add(shell, arena.own(capFlips[ci] ? c.face.Reversed() : c.face));
        const check = arena.own(new oc.BRepCheck_Shell(shell));
        let status = check.Orientation();
        if (status !== oc.BRepCheck_Status.BRepCheck_NoError && String(status).includes('NotConnected')) {
          // the raw filling lids rebuild their boundary edges, so the assembled shell has open
          // junctions; sewing closes them within tolerance and bakes one consistent orientation
          try {
            const sewing = arena.own(new oc.BRepBuilderAPI_Sewing(4.5e-2, true, true, true, false));
            for (const wall of region.walls) sewing.Add(faces.keys[wall]!);
            for (const c of capFaces) sewing.Add(c.face);
            sewing.Perform(arena.own(new oc.Message_ProgressRange()));
            const sewn = arena.own(sewing.SewedShape());
            let cand: TopoDS_Shape | null = null;
            if (sewn.ShapeType() === oc.TopAbs_ShapeEnum.TopAbs_SHELL) cand = sewn;
            else if (sewn.ShapeType() === oc.TopAbs_ShapeEnum.TopAbs_COMPOUND) {
              // Current() hands over an owned shape, unlike a ShapeIndex whose keys die with the index
              for (const ex = arena.own(new oc.TopExp_Explorer(sewn, oc.TopAbs_ShapeEnum.TopAbs_SHELL, oc.TopAbs_ShapeEnum.TopAbs_SHAPE)); ex.More() && cand === null; ex.Next()) cand = arena.own(ex.Current());
            }
            if (cand && arena.own(new oc.BRepCheck_Shell(oc.TopoDS.Shell(cand))).Orientation() === oc.BRepCheck_Status.BRepCheck_NoError) {
              shell = cand;
              status = oc.BRepCheck_Status.BRepCheck_NoError;
              sewnUsed = true;
            }
          } catch (e) {
            if (isTrap(e)) throw e;
          }
        }
        if (status !== oc.BRepCheck_Status.BRepCheck_NoError) continue;
        shell.Closed(true);
        let solid = arena.own(arena.own(new oc.BRepBuilderAPI_MakeSolid(oc.TopoDS.Shell(shell.Oriented(shell.Orientation())))).Solid());
        let classifier = arena.own(new oc.BRepClass3d_SolidClassifier(solid));
        let props: { volume: number; center: Vec3 };
        try {
          props = integrate(solid.Oriented(solid.Orientation()));
        } catch (e) {
          if (!(e instanceof KernelError)) throw e;
          continue;
        }
        if (props.volume <= 0 && sewnUsed) {
          // the sewn shell's orientation is baked; when it encloses the outside, flip the solid
          solid = arena.own(arena.own(new oc.BRepBuilderAPI_MakeSolid(oc.TopoDS.Shell(shell.Reversed()))).Solid());
          classifier = arena.own(new oc.BRepClass3d_SolidClassifier(solid));
          try {
            props = integrate(solid.Oriented(solid.Orientation()));
          } catch (e) {
            if (!(e instanceof KernelError)) throw e;
            continue;
          }
        }
        if (!(props.volume > 0)) continue;
        // far-field gate: a closed solid must have every far corner outside. A sewn shell is closed
        // within the sewing tolerance and its slivers make the classifier's rays unreliable (identical
        // sewn solids gave 7/8 and 8/8 'in'), so for those the volume bound is the structural gate and
        // the material-inclusion gate below is the truth gate.
        if (!sewnUsed) {
          const farPts: Vec3[] = [
            [maxX + 100, maxY + 100, maxZ + 100], [minX - 100, maxY + 100, maxZ + 100],
            [maxX + 100, minY - 100, maxZ + 100], [maxX + 100, maxY + 100, minZ - 100],
            [minX - 100, minY - 100, minZ - 100], [maxX + 100, minY - 100, minZ - 100],
            [minX - 100, maxY + 100, minZ - 100], [minX - 100, minY - 100, maxZ + 100],
          ];
          if (classifyWith(classifier, farPts).some((s) => s !== 'out')) continue;
        } else if (!(props.volume < materialVolume)) {
          continue;
        }
        // material-inclusion gate: every point inside the sealed void must be outside the material; a
        // lid on the wrong side swallows material and must refuse this seal. One batched classification
        // per variant — never per point.
        const box = arena.own(new oc.Bnd_Box());
        oc.BRepBndLib.Add(solid, box, false);
        const blo = arena.own(box.CornerMin());
        const bhi = arena.own(box.CornerMax());
        let seed = 0x2545f491;
        const rnd = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        const candidates: Vec3[] = [];
        for (let k = 0; k < 4000; k++) candidates.push([blo.X() + rnd() * (bhi.X() - blo.X()), blo.Y() + rnd() * (bhi.Y() - blo.Y()), blo.Z() + rnd() * (bhi.Z() - blo.Z())]);
        const solidStates = classifyWith(classifier, candidates);
        const inPts = candidates.filter((_, k) => solidStates[k] === 'in');
        if (inPts.length >= 8 && classifyMaterial(inPts).some((s) => s !== 'out')) continue;
        seenWalls.add(dedupKey);
        results.push({ solid: solid.Oriented(solid.Orientation()), volume: props.volume, center: props.center });
        break;
      }
    }
    return results;
  } finally {
    faces.dispose();
    edges.dispose();
  }
}
