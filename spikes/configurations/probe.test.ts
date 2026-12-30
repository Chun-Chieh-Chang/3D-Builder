// Measurements for docs/configurations-plan.md §3. Not a test of the product. Writes out/configurations.log.
//   npx vitest run --config spikes/configurations/vitest.config.ts
import { beforeAll, expect, it } from 'vitest';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { sha256Hex, readPartFile, writePartFile } from '@3db/io';
import { Kernel } from '@3db/kernel';
import type { PartDoc } from '@3db/model';
import { Regenerator, suppressionTargets, type RebuildResult } from '@3db/regen';
import { PlaneGcsSolver } from '@3db/sketch';

const LOG = 'out/configurations.log';
const log = (...x: unknown[]) => appendFileSync(LOG, x.map((v) => (typeof v === 'string' ? v : JSON.stringify(v))).join(' ') + '\n');
let kernel: Kernel, solver: PlaneGcsSolver;
beforeAll(async () => { writeFileSync(LOG, ''); kernel = await Kernel.load(); solver = await PlaneGcsSolver.create(); });
const load = async (n: string) => (await readPartFile(new Uint8Array(readFileSync(`tests/golden/${n}.3dbx`)))).doc;

/** What differs in one configuration: values of variables, values of sketch dimensions ("sketch:dimension"), suppressed features. */
interface Row { vars?: Record<string, string>; dims?: Record<string, string>; off?: string[] }
/** The configuration written out as an ordinary part: nothing below this line knows about configurations. */
function applied(doc: PartDoc, row: Row): PartDoc {
  const off = new Set((row.off ?? []).flatMap((id) => [id, ...suppressionTargets(doc, id, 'suppress')]));
  return {
    ...doc,
    variables: doc.variables.map((v) => (row.vars?.[v.name] !== undefined ? { ...v, expr: row.vars[v.name]! } : v)),
    features: doc.features.map((f) => {
      const g = off.has(f.id) ? { ...f, suppressed: true } : f;
      if (g.type !== 'sketch') return g;
      return { ...g, constraints: g.constraints.map((c) => { const v = row.dims?.[`${f.id}:${c.id}`]; return v === undefined ? c : ({ ...c, value: v } as typeof c); }) };
    }),
  };
}
const run = (doc: PartDoc, g = new Regenerator(kernel, solver, new Map())) => { const r = g.rebuild(doc); return { g, r }; };
const bad = (r: RebuildResult) => r.features.filter((f) => f.status !== 'ok' && f.status !== 'suppressed').map((f) => `${f.id}=${f.status}:${f.message ?? ''}`);
const vol = (r: RebuildResult) => (r.body ? kernel.massProps(r.body.shape).volume : 0);
const heap = () => { const b = (kernel.oc as any).wasmMemory?.buffer?.byteLength as number; expect(b).toBeGreaterThan(0); return b / 1048576; };

const CASES: { part: string; rows: Record<string, Row> }[] = [
  { part: 'locating-plate', rows: {
    wide: { dims: { 'sketch1:d1': '160' } }, small: { dims: { 'sketch1:d1': '110', 'sketch1:d2': '70' } },
    noFillet: { off: ['fillet1'] }, noChamfer: { off: ['chamfer1'] }, noHoles: { off: ['cut1'] } } },
  { part: 'diamond-pin', rows: { long: { dims: { 'sketch1:d3': '25' } }, round: { off: ['sketch3', 'sketch4'] }, noChamfer: { off: ['chamfer1'] } } },
  { part: 'v-block', rows: { wide: { dims: { 'sketch1:d1': '90' } }, noFillet: { off: ['fillet1'] }, noHoles: { off: ['cut1'] } } },
  { part: 'sds-plus-bit', rows: { long: { vars: { L: '260', L_flute: '165' } }, noText: { off: ['skText'] }, noGrooves: { off: ['skOpen', 'skClosed'] } } },
];

it('names that survive a change of configuration', async () => {
  for (const c of CASES) {
    const doc = await load(c.part);
    const base = run(doc);
    const t = performance.now(); run(doc).g.dispose(); const fresh = performance.now() - t;
    log('NAMES', c.part, 'bad', bad(base.r), 'rebuild ms', +fresh.toFixed(0));
    for (const [name, row] of Object.entries(c.rows)) {
      const x = run(applied(doc, row));
      const share = (k: 'faces' | 'edges' | 'vertices') => { const now = new Set(x.r.body!.names[k]); const all = base.r.body!.names[k]; return `${all.filter((n) => now.has(n)).length}/${all.length}`; };
      log('   ', name, 'faces', share('faces'), 'edges', share('edges'), 'vertices', share('vertices'), 'volume', +(vol(x.r) - vol(base.r)).toFixed(2), 'bad', bad(x.r));
      const lost = base.r.body!.names.faces.filter((n) => !x.r.body!.names.faces.includes(n));
      if (lost.length) log('        faces gone', lost.slice(0, 8));
      // a name that still exists but now means another face: only where features were left out, so nothing should have moved
      if (row.off) {
        const f = (r: RebuildResult) => new Map(r.body!.names.faces.map((n, i) => [n, r.body!.topology.faces[i]!.center] as const));
        const A = f(base.r), B = f(x.r);
        const moved = [...A].flatMap(([n, p]) => { const q = B.get(n); const d = q ? Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) : 0; return d > 1 ? [`${n} ${d.toFixed(1)}mm`] : []; });
        if (moved.length) log('        same name, face centre elsewhere', moved.length, moved.slice(0, 6));
      }
      x.g.dispose();
    }
    base.g.dispose();
  }
});

it('the shape depends on the row only: not on the order, nor on where a sketch was last solved', async () => {
  for (const c of CASES.filter((x) => x.part !== 'sds-plus-bit')) { // 4.6 s a rebuild: left out
    const doc = await load(c.part);
    const g = new Regenerator(kernel, solver, new Map());
    const rows = Object.entries(c.rows);
    const alone = new Map(rows.map(([n, row]) => { const x = run(applied(doc, row)); const v = vol(x.r); x.g.dispose(); return [n, v] as const; }));
    let worst = 0, seeded = 0;
    for (const [from, a] of rows) for (const [to, b] of rows) {
      const first = g.rebuild(applied(doc, a));
      // as if the sketches had been solved, and stored, in `from`
      const moved: PartDoc = { ...doc, features: doc.features.map((f) => {
        const s = f.type === 'sketch' ? (first.sketches.get(f.id) as any) : undefined;
        const solved: ReadonlyMap<string, any> | undefined = s?.solved.geometry;
        if (f.type !== 'sketch' || !solved) return f;
        seeded++;
        return { ...f, entities: f.entities.map((e) => { const p = e.type === 'point' ? solved.get(e.id) : undefined; return p ? { ...e, x: p.p[0], y: p.p[1] } : e; }) } as typeof f;
      }) };
      worst = Math.max(worst, Math.abs(vol(g.rebuild(applied(doc, b))) - alone.get(to)!));
      const again = Math.abs(vol(g.rebuild(applied(moved, b))) - alone.get(to)!);
      if (again > 1e-3) log('    seeds of', from, 'change', to, 'by', again);
    }
    log('ORDER', c.part, 'worst volume difference', worst, 'sketches seeded', seeded);
    g.dispose();
  }
});

it('one file, many rows', async () => {
  const doc = await load('sds-plus-bit');
  const a = await writePartFile(doc), b = await writePartFile(doc);
  log('SIZE written twice, same bytes', (await sha256Hex(a)) === (await sha256Hex(b)), 'plain', a.length);
  for (const n of [5, 50, 200]) {
    const rows = Array.from({ length: n }, (_, i) => ({ id: `cfg${i}`, name: `L${200 + i}`, vars: Object.fromEntries(doc.variables.slice(0, 10).map((v, k) => [v.id, String(10 + k + i * 0.5)])), off: i % 2 ? ['skText'] : [], properties: { PartNo: `SDS-${i}` } }));
    log('   ', n, 'rows of 10 values', (await writePartFile({ ...doc, configurations: rows } as unknown as PartDoc)).length, 'json', JSON.stringify(rows).length);
  }
});

it('memory of switching', async () => {
  for (const part of ['locating-plate', 'sds-plus-bit']) {
    const c = CASES.find((x) => x.part === part)!; const doc = await load(part); const rows = Object.values(c.rows);
    const N = part === 'sds-plus-bit' ? 6 : 300; const h0 = heap(); const t = performance.now(); const trail: number[] = [];
    const g = new Regenerator(kernel, solver, new Map());
    for (let i = 0; i < N; i++) { g.rebuild(applied(doc, rows[i % rows.length]!)); if ((i + 1) % (N / 6) === 0) trail.push(Math.round(heap() - h0)); }
    g.dispose();
    log('HEAP', part, N, 'switches', Math.round((performance.now() - t) / N), 'ms each; growth MiB', trail, 'from', Math.round(h0));
  }
});
