/**
 * ADR 0324 slice 1: referencing another part file from a part (v103). No UI; the proof is that a
 * single-part rebuild follows the other part's real geometry, keeps the last lines when the file is
 * missing or locked, refuses cycles, and is read by all three source loaders.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createEmptyPart,
  externalRefPaths,
  parsePart,
  poseMatrix,
  SCHEMA_VERSION,
  serializePart,
  type ExternalPartRef,
  type PartDoc,
  type PlaneFrame,
  type Pose,
  type Ref,
} from '@3db/model';
import { collectPackage, referencesOf, readPartFile, writePartFile } from '@3db/io';
import { PlaneGcsSolver } from '@3db/sketch';
import { Kernel } from '@3db/kernel';
import { externalRefsWithLastGeometry, projectEdge, Regenerator, type SourcePart, type SourceProvider } from '@3db/regen';
import { buildSourceProvider, loadDerivedSourcesTree } from '../../apps/mcp/src/derivedSources';
import { gatherSources } from '../../apps/web/src/state/sources';
import { build, circle, extrude, face, front, rectangle, sketch, statuses } from '../phase1/builders';

const FRONT: PlaneFrame = { origin: [0, 0, 0], xDir: [1, 0, 0], yDir: [0, 1, 0], normal: [0, 0, 1] };
const IDENTITY: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const HOLE = '{e:cap:end|x:side:h.k}';
const XREF = 'x1';
const BASE = 'base.3dbx';

let kernel: Kernel;
let solver: PlaneGcsSolver;
const kept: Regenerator[] = [];
beforeAll(async () => {
  kernel = await Kernel.load();
  solver = await PlaneGcsSolver.create();
});
afterAll(() => kept.forEach((r) => r.dispose()));

const regen = (sources?: SourceProvider) => {
  const r = new Regenerator(kernel, solver, new Map(), sources);
  kept.push(r);
  return r;
};
const file = (key: string, doc: PartDoc, sources?: SourceProvider): SourcePart => ({ key, doc, blobs: new Map(), ...(sources ? { sources } : {}) });
const provider = (files: Record<string, SourcePart>): SourceProvider => ({ get: (path) => files[path] });

/** The referenced part: a 40 × 30 × 12 plate with one through hole of radius 4 at (hx, 15). */
const baseDoc = (hx: number): PartDoc => build(
  sketch('s', front, rectangle('r', 0, 0, 40, 30)),
  extrude('e', 's', 'boss', { type: 'blind', depth: '12' }),
  sketch('h', face('e:cap:end'), circle('k', hx, 15, 4)),
  extrude('x', 'h', 'cut', { type: 'throughAll' } as never),
);
const baseProvider = (hx: number) => provider({ [BASE]: file(`/project/${BASE}`, baseDoc(hx)) });
const baseResult = (hx: number) => {
  const r = regen().rebuild(baseDoc(hx));
  expect(statuses(r)).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
  return r;
};

const edgeNo = (body: NonNullable<ReturnType<typeof baseResult>['body']>, name: string) => {
  const i = body.names.edges.indexOf(name);
  expect(i, body.names.edges.join('\n')).toBeGreaterThanOrEqual(0);
  return i;
};
const circleOf = (body: NonNullable<ReturnType<typeof baseResult>['body']>) => projectEdge(body.topology, edgeNo(body, HOLE), FRONT);

/** The referencing part: its own 60 × 30 × 10 plate, with a hole drawn from the other part's hole edge. */
const cover = (xref: ExternalPartRef, plane: Ref = face('e:cap:end')): PartDoc => ({
  ...build(
    sketch('s', front, rectangle('r', 0, 0, 60, 30)),
    extrude('e', 's', 'boss', { type: 'blind', depth: '10' }),
    sketch('h', plane, {
      entities: [
        { id: 'k:c', type: 'point', x: 20, y: 15 },
        { id: 'k', type: 'circle', center: 'k:c', radius: 4, ref: { kind: 'edge', name: HOLE, external: XREF } },
      ],
      constraints: [],
    }),
    extrude('x', 'h', 'cut', { type: 'throughAll' } as never),
  ),
  schemaVersion: SCHEMA_VERSION,
  externalRefs: [xref],
});
const xref = (extra: Partial<ExternalPartRef> = {}): ExternalPartRef => ({ id: XREF, path: BASE, pose: IDENTITY, ...extra });

describe('external part references (v103, ADR 0324)', () => {
  it('the format carries an external reference list and is refused by older programs', async () => {
    expect(SCHEMA_VERSION).toBeGreaterThanOrEqual(103);
    const doc = cover(xref());
    const bytes = await writePartFile(doc);
    const back = await readPartFile(bytes);
    expect(back.doc.schemaVersion).toBe(SCHEMA_VERSION);
    expect(back.doc.externalRefs).toEqual(doc.externalRefs);
    expect(back.doc.features[2]!.type).toBe('sketch');
    if (back.doc.features[2]!.type === 'sketch') {
      expect(back.doc.features[2]!.entities.find((e) => e.id === 'k')).toMatchObject({ ref: { kind: 'edge', name: HOLE, external: XREF } });
    }
    expect(externalRefPaths(back.doc)).toEqual([BASE]);
    expect(parsePart(serializePart(createEmptyPart())).externalRefs).toBeUndefined();
    // A program that does not know the version refuses the file rather than draw wrong lines.
    expect(() => parsePart(JSON.stringify({ ...JSON.parse(serializePart(doc)), schemaVersion: SCHEMA_VERSION + 1 }))).toThrow();
    expect(serializePart(doc)).toContain(`"schemaVersion": ${SCHEMA_VERSION}`);
  });

  it('a single-part rebuild follows the other part when its shape changes', () => {
    const r1 = regen(baseProvider(20)).rebuild(cover(xref()));
    expect(statuses(r1)).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
    expect(r1.externalGeometry.get(`${XREF}|h:k`)).toEqual({ kind: 'circle', c: [20, 15], r: 4 });
    expect(kernel.massProps(r1.body!.shape).volume).toBeCloseTo(60 * 30 * 10 - Math.PI * 16 * 10, 6);

    const r2 = regen(baseProvider(25)).rebuild(cover(xref()));
    expect(statuses(r2)).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
    expect(r2.externalGeometry.get(`${XREF}|h:k`)).toEqual({ kind: 'circle', c: [25, 15], r: 4 });
    expect(kernel.massProps(r2.body!.shape).volume).toBeCloseTo(60 * 30 * 10 - Math.PI * 16 * 10, 6);
    expect(circleOf(r2.body!)).toEqual({ kind: 'circle', c: [25, 15], r: 4 });
  });

  it('300 random relative poses agree with moving the other part and projecting it', () => {
    const a = baseResult(20);
    let seed = 913;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    let worst = 0;
    let expectingRefusal = 0;
    for (let k = 0; k < 300; k++) {
      const flat = k % 2 === 0;
      const ang = rnd() * 6.28;
      const q: number[] = flat ? [0, 0, Math.sin(ang / 2), Math.cos(ang / 2)] : [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5, rnd() - 0.5];
      const len = Math.hypot(...q);
      const pose: Pose = {
        position: [rnd() * 200 - 100, rnd() * 200 - 100, rnd() * 200 - 100],
        rotation: q.map((v) => v / len) as Pose['rotation'],
      };
      const m = poseMatrix(pose);
      const rows = [m[0]!, m[4]!, m[8]!, m[12]!, m[1]!, m[5]!, m[9]!, m[13]!, m[2]!, m[6]!, m[10]!, m[14]!];
      const moved = kernel.transformed(a.body!.shape, rows);
      const truth = (() => { try { return projectEdge(kernel.topology(moved), edgeNo(a.body!, HOLE), FRONT); } catch { return 'refused'; } })();
      kernel.release(moved);
      const rebuilt = regen(baseProvider(20)).rebuild(cover(xref({ pose })));
      const got = rebuilt.externalGeometry.get(`${XREF}|h:k`);
      if (truth === 'refused') {
        expect(got).toBeUndefined();
        expectingRefusal++;
        continue;
      }
      expect(got?.kind).toBe('circle');
      if (got?.kind === 'circle' && truth.kind === 'circle') {
        worst = Math.max(worst, Math.abs(got.c[0] - truth.c[0]), Math.abs(got.c[1] - truth.c[1]), Math.abs(got.r - truth.r));
      }
    }
    expect(expectingRefusal).toBeGreaterThan(0);
    expect(worst).toBeLessThan(1e-9);
  });

  it('lock unit is the other part: locking keeps every line taken from it', () => {
    const saved = { 'h:k': { kind: 'circle' as const, c: [20, 15] as [number, number], r: 4 } };
    const doc = cover(xref({ locked: true, lastGeometry: saved }));
    const r = regen(baseProvider(25)).rebuild(doc);
    expect(statuses(r)).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
    expect(r.externalGeometry.get(`${XREF}|h:k`)).toEqual(saved['h:k']);
    expect(circleOf(r.body!)).toEqual({ kind: 'circle', c: [20, 15], r: 4 });
  });

  it('a missing file keeps the last saved lines and reports a warning', () => {
    const doc = cover(xref({ lastGeometry: { 'h:k': { kind: 'circle', c: [22, 15], r: 4 } } }));
    const r = regen(provider({})).rebuild(doc);
    expect(statuses(r)).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
    expect(circleOf(r.body!)).toEqual({ kind: 'circle', c: [22, 15], r: 4 });
    expect(r.features.some((f) => f.warnings?.some((w) => w.includes(BASE)))).toBe(true);
  });

  it('a sketch plane aligned to an external face follows the other part pose', () => {
    const doc = cover(xref({ pose: { position: [0, 0, 5], rotation: IDENTITY.rotation } }), { kind: 'face', name: 'e:cap:end', external: XREF });
    const r = regen(baseProvider(20)).rebuild(doc);
    expect(statuses(r)).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
    expect(r.frames.get('h')!.origin[2]).toBeCloseTo(17, 9);
    expect(r.externalGeometry.get(`${XREF}|h:k`)).toEqual({ kind: 'circle', c: [20, 15], r: 4 });
  });

  it('rejects an external part that refers back to this one', () => {
    const saved = { 'h:k': { kind: 'circle' as const, c: [20, 15] as [number, number], r: 4 } };
    const a = cover(xref({ path: 'b.3dbx', lastGeometry: saved }));
    const b = cover(xref({ lastGeometry: saved }));
    const sources = provider({ [BASE]: file('/project/' + BASE, b), 'b.3dbx': file('/project/b.3dbx', a) });
    const r = regen(sources).rebuild(a);
    expect(r.features.find((f) => f.id === 'h')?.message).toMatch(/直接或間接參照回本零件/);
    expect(r.features.some((f) => f.status === 'error')).toBe(true);
  });

  it('records the last lines so a later save can keep them', () => {
    const doc = cover(xref());
    const r = regen(baseProvider(20)).rebuild(doc);
    const saved = externalRefsWithLastGeometry(doc, r);
    expect(saved[0]!.lastGeometry).toEqual({ 'h:k': { kind: 'circle', c: [20, 15], r: 4 } });
    const lost = regen(provider({})).rebuild({ ...doc, externalRefs: saved });
    expect(circleOf(lost.body!)).toEqual({ kind: 'circle', c: [20, 15], r: 4 });
    expect(lost.features.some((f) => f.warnings?.some((w) => w.includes(BASE)))).toBe(true);
  });

  it('repeated updates keep shape ownership clean and reports real WASM heap growth', () => {
    const heap = () => {
      const n = (kernel.oc as any).wasmMemory?.buffer?.byteLength;
      expect(n).toBeGreaterThan(0);
      return n / 2 ** 20;
    };
    let currentOther = baseDoc(20);
    const sources: SourceProvider = { get: (p) => (p === BASE ? file('/project/' + BASE, currentOther) : undefined) };
    const coverRegen = regen(sources);
    const start = heap();
    let live = -1;
    let doc = cover(xref());
    for (let i = 0; i < 30; i++) {
      currentOther = baseDoc(20 + (i % 5));
      const r = coverRegen.rebuild(doc);
      expect(r.features.every((f) => f.status === 'ok')).toBe(true);
      doc = { ...doc, externalRefs: externalRefsWithLastGeometry(doc, r) };
      if (i === 0) live = kernel.liveShapes;
      else expect(kernel.liveShapes).toBe(live);
    }
    const growth = heap() - start;
    expect(growth).toBeLessThan(512);
    console.log(`external references: 30 updates heap growth ${growth.toFixed(1)} MiB, liveShapes ${kernel.liveShapes}`);
  });

  it('the three source readers and packaging all find the other part', async () => {
    const doc = cover(xref());
    const coverBytes = await writePartFile(doc);
    const baseBytes = await writePartFile(baseDoc(20));
    expect(await referencesOf('cover.3dbx', coverBytes)).toEqual([BASE]);
    const pkg = await collectPackage('cover.3dbx', async (p) => (p === BASE ? baseBytes : p === 'cover.3dbx' ? coverBytes : null));
    expect(pkg.files.map((f) => f.path).sort()).toEqual(['base.3dbx', 'cover.3dbx']);

    const folder = join(tmpdir(), '3db-extref-test-' + Date.now());
    await mkdir(folder);
    try {
      await writeFile(join(folder, BASE), baseBytes);
      await writeFile(join(folder, 'cover.3dbx'), coverBytes);
      const tree = await loadDerivedSourcesTree(doc, join(folder, 'cover.3dbx'), async (p) => p);
      expect(tree.map((x) => x.ref)).toEqual([BASE]);
      const mcp = regen(buildSourceProvider(tree)).rebuild(doc);
      expect(statuses(mcp)).toEqual(['s=ok', 'e=ok', 'h=ok', 'x=ok']);
      expect(mcp.externalGeometry.get(`${XREF}|h:k`)).toEqual({ kind: 'circle', c: [20, 15], r: 4 });

      const files = new Map<string, Uint8Array>([[BASE, baseBytes], ['cover.3dbx', coverBytes]]);
      const dir = {
        async getFileHandle(path: string) {
          const bytes = files.get(path);
          if (!bytes) throw new Error('missing ' + path);
          return { async getFile() { return new Blob([new Uint8Array(bytes)]); } };
        },
      } as unknown as FileSystemDirectoryHandle;
      const web = await gatherSources(dir, 'cover.3dbx', doc);
      expect(web.sources.map((s) => s.ref)).toEqual([BASE]);
      expect(web.stamps.has(BASE)).toBe(true);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
