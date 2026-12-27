// Measurements for docs/assembly-context-references-plan.md §3. Not a test of the product. It writes out/context-references.log (or CTX_LOG).
//   npx vitest run --config spikes/context-references/vitest.config.ts
import { beforeAll, expect, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { createEmptyAssembly, composePose, poseMatrix, type AssemblyDoc, type Pose, type Vec3, type PlaneFrame, type Feature } from '@3db/model';
import { Kernel } from '@3db/kernel';
import { PlaneGcsSolver } from '@3db/sketch';
import { Regenerator, solveAssembly, projectEdge, type RebuildResult } from '@3db/regen';
import { build, circle, extrude, face, front, rectangle, sketch } from '../../tests/phase1/builders';
const log = (...x: unknown[]) => appendFileSync(process.env.CTX_LOG ?? 'out/context-references.log', x.map((v) => typeof v === 'string' ? v : JSON.stringify(v)).join(' ') + '\n');
let kernel: Kernel, solver: PlaneGcsSolver;
beforeAll(async () => { kernel = await Kernel.load(); solver = await PlaneGcsSolver.create(); });
const rows = (p: Pose) => { const m = poseMatrix(p); return [m[0]!, m[4]!, m[8]!, m[12]!, m[1]!, m[5]!, m[9]!, m[13]!, m[2]!, m[6]!, m[10]!, m[14]!]; };
const inv = (p: Pose): Pose => { const q: any = [-p.rotation[0], -p.rotation[1], -p.rotation[2], p.rotation[3]]; const r = composePose({ position: [0, 0, 0], rotation: q }, { position: p.position.map((v) => -v) as Vec3, rotation: [0, 0, 0, 1] }); return { position: r.position, rotation: q }; };
const at = (p: Pose, v: Vec3): Vec3 => composePose(p, { position: v, rotation: [0, 0, 0, 1] }).position;
const dirOf = (p: Pose, v: Vec3): Vec3 => at({ position: [0, 0, 0], rotation: p.rotation }, v);
const FRONT: PlaneFrame = { origin: [0, 0, 0], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] };
const into = (p: Pose, f: PlaneFrame): PlaneFrame => ({ origin: at(p, f.origin), xDir: dirOf(p, f.xDir), yDir: dirOf(p, f.yDir), normal: dirOf(p, f.normal) });
const regens: Regenerator[] = [];
const make = (...f: Feature[]): RebuildResult => { const g = new Regenerator(kernel, solver, new Map()); regens.push(g); const r = g.rebuild(build(...f)); expect(r.features.filter((x) => x.status !== 'ok')).toEqual([]); return r; };
const plate = (w: number, t: number, hx: number) => make(sketch('s', front, rectangle('r', 0, 0, w, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: String(t) }), sketch('h', face('e:cap:end'), circle('k', hx, 15, 4)), extrude('x', 'h', 'cut', { type: 'throughAll' } as never));
const edgeNo = (r: RebuildResult, n: string) => { const i = r.body!.names.edges.indexOf(n); expect(i, r.body!.names.edges.join('\n')).toBeGreaterThanOrEqual(0); return i; };

it('projecting with the plane moved into the other part = moving the part', () => {
  const a = plate(40, 12, 20); let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  let worst = 0, n = 0, refused = 0;
  for (let k = 0; k < 200; k++) {
    const flat = k % 2 === 0; const ang = rnd() * 6.28; let q: number[] = flat ? [0, 0, Math.sin(ang / 2), Math.cos(ang / 2)] : [rnd() - .5, rnd() - .5, rnd() - .5, rnd() - .5]; const l = Math.hypot(...q); q = q.map((v) => v / l);
    const rel: Pose = { position: [rnd() * 200 - 100, rnd() * 200 - 100, rnd() * 200 - 100], rotation: q as never };
    const moved = kernel.transformed(a.body!.shape, rows(rel)); const topo = kernel.topology(moved);
    for (let e = 0; e < topo.edges.length; e++) {
      const run = (f: () => unknown) => { try { return JSON.stringify(f(), (_, v) => v); } catch { return 'refused'; } };
      const x = run(() => projectEdge(topo, e, FRONT)), y = run(() => projectEdge(a.body!.topology, e, into(inv(rel), FRONT)));
      if (x === 'refused' || y === 'refused') { expect(x === y).toBe(true); refused++; continue; }
      const nums = (s: string) => (s.match(/-?\d+\.?\d*(e[+-]?\d+)?/g) ?? []).map(Number); const X = nums(x), Y = nums(y); expect(X.length).toBe(Y.length);
      X.forEach((v, i) => { worst = Math.max(worst, Math.abs(v - Y[i]!)); }); n++;
    }
    kernel.release(moved);
  }
  log('P1 edges', n, 'refused alike', refused, 'worst', worst);
});

const asm = (mates: any[], bAt: Vec3): AssemblyDoc => ({ ...createEmptyAssembly(), files: [{ id: 'fa', path: 'a.3dbx' }, { id: 'fb', path: 'b.3dbx' }], components: [{ id: 'A', file: 'fa', instance: 1, fixed: true, placement: { position: [0, 0, 0], rotation: [0, 0, 0, 1] } }, { id: 'B', file: 'fb', instance: 1, fixed: false, placement: { position: bAt, rotation: [0, 0, 0, 1] } }], mates: mates.map((m, i) => ({ id: `m${i}`, name: `m${i}`, suppressed: false, ...m })) } as never);
const F = (component: string, name: string) => ({ component, ref: { kind: 'face', name } }), D = (component: string | null, name: string) => ({ component, ref: { kind: 'datum', name } });
const co = (a: any, b: any, align = 'antiAligned') => ({ type: 'coincident', a, b, align });
/** Follows references until the relative position stands still; B is made from what it sees of A at the position it had. */
function follow(title: string, a: RebuildResult, start: Pose, makeB: (see: (edge: string) => any) => RebuildResult, mates: any[]) {
  let pose = start; const trail: unknown[] = [];
  for (let pass = 1; pass <= 8; pass++) {
    const rel = inv(pose); // A is at the origin: A as B sees it
    const see = (e: string) => projectEdge(a.body!.topology, edgeNo(a, e), into(inv(rel), FRONT));
    const t0 = performance.now(); const b = makeB(see); const ms = performance.now() - t0;
    const parts: any = { A: a, B: b };
    const r = solveAssembly(asm(mates, pose.position), (id) => ({ topology: parts[id].body!.topology, names: parts[id].body!.names, frames: parts[id].frames }));
    const next = r.poses.get('B')!; const d = Math.hypot(...next.position.map((v, i) => v - pose.position[i]!));
    trail.push([pass, next.position.map((v) => +v.toFixed(4)), +d.toFixed(6), [...r.mates.values()].map((m) => m.status).join(), Math.round(ms) + 'ms']);
    pose = next; if (d < 1e-6) break;
  }
  log(title); trail.forEach((t) => log('   ', t)); return pose;
}
const block = (w: number, x0: number, hole?: { c: number[]; r: number }) => make(sketch('s', front, rectangle('r', x0, 0, w, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '10' }), ...(hole ? [sketch('h', front, circle('k', hole.c[0]!, hole.c[1]!, hole.r)), extrude('x', 'h', 'cut', { type: 'throughAllBoth' } as never)] : []));
const HOLE = '{e:cap:end|x:side:h.k}';

it('loops', () => {
  const holeB = (see: any) => { const p = see(HOLE); return make(sketch('s', front, rectangle('r', 0, 0, 60, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '10' }), sketch('h', face('e:cap:end'), circle('k', p.c[0], p.c[1], p.r)), extrude('x', 'h', 'cut', { type: 'throughAll' } as never)); };
  const onTop = co(F('A', 'e:cap:end'), F('B', 'e:cap:start')), side = co(F('A', 'e:side:s.rl0'), F('B', 'e:side:s.rl0'), 'aligned');
  const left = co(F('A', 'e:side:s.rl3'), F('B', 'e:side:s.rl3'), 'aligned'), right = co(F('A', 'e:side:s.rl1'), F('B', 'e:side:s.rl1'), 'aligned');
  const start: Pose = { position: [0, 0, 12], rotation: [0, 0, 0, 1] };
  follow('P2a hole of A moved 20 -> 25, B held by its own faces', plate(40, 12, 25), start, holeB, [onTop, side, left]);
  follow('P2b A thicker 12 -> 20 and wider 40 -> 50, B held at the far side', plate(50, 20, 20), { position: [-20, 0, 12], rotation: [0, 0, 0, 1] }, holeB, [onTop, side, right]);
  follow('P2c B held by the very hole it took from A', plate(40, 12, 25), start, holeB, [onTop, side, { type: 'concentric', a: F('A', 'x:side:h.k'), b: F('B', 'x:side:h.k'), align: 'aligned' }]);
  const edgeB = (see: any) => { const p = see('{e:cap:end|e:side:s.rl1}'); return make(sketch('s', front, rectangle('r', p.a[0], 0, 20, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '10' })); };
  follow('P2d B held 3 mm from the edge its own outline was drawn on (a contradiction)', plate(40, 12, 20), start, edgeB, [onTop, side, { type: 'distance', value: '3', a: F('A', 'e:side:s.rl1'), b: F('B', 'e:side:s.rl3'), align: 'antiAligned' }]);
  regens.forEach((r) => r.dispose());
});

it('cost: parts that follow one plate', () => {
  const heap = () => { const n = (kernel.oc as any).wasmMemory?.buffer?.byteLength; expect(n).toBeGreaterThan(0); return n / 2 ** 20; };
  const N = 30, gens = Array.from({ length: N }, () => new Regenerator(kernel, solver, new Map())), base = new Regenerator(kernel, solver, new Map());
  const start = heap(), times: number[] = [], project: number[] = []; let seen = 0;
  for (let round = 0; round < 40; round++) {
    const hx = 20 + (round % 10) * 0.5;
    const a = base.rebuild(build(sketch('s', front, rectangle('r', 0, 0, 60, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '12' }), sketch('h', face('e:cap:end'), circle('k', hx, 15, 4)), extrude('x', 'h', 'cut', { type: 'throughAll' } as never)));
    const t0 = performance.now(); let p: any; for (let i = 0; i < N; i++) p = projectEdge(a.body!.topology, edgeNo(a, HOLE), FRONT); const t1 = performance.now();
    for (const g of gens) { const r = g.rebuild(build(sketch('s', front, rectangle('r', 0, 0, 60, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '10' }), sketch('h', face('e:cap:end'), circle('k', p.c[0], p.c[1], p.r)), extrude('x', 'h', 'cut', { type: 'throughAll' } as never))); expect(r.features.every((f) => f.status === 'ok')).toBe(true); seen++; }
    project.push(t1 - t0); times.push(performance.now() - t1);
    if (round % 10 === 9) log('P3 rounds', round + 1, 'heap MiB', +(heap() - start).toFixed(1));
  }
  const mid = (x: number[]) => +[...x].sort((a, b) => a - b)[x.length >> 1]!.toFixed(2);
  log('P3 start heap', start, 'parts rebuilt', seen, 'one update of', N, 'parts: ms', mid(times), 'projecting all', mid(project));
  [...gens, base].forEach((g) => g.dispose());
}, 120_000);
