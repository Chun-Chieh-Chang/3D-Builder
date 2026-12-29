/**
 * Steering a leader or a row tries thousands of places for one dimension at a time. Each try draws only that dimension and compares it with the rest of the sheet
 * (`redrawn`); it used to build the whole sheet. The short way is held to the long one here: every try of real drawings says what the whole build says.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { writePartFile } from '@3db/io';
import { applyDrawingCommand, page, type DrawingCommand, type DrawingDoc } from '@3db/model';
import * as B from '../../../tests/phase1/builders';
import { CadSession } from '../src/session';
import { callTool } from '../src/server';
import { drawingOf } from '../src/drawingTools';

let s: CadSession;
const root = mkdtempSync(join(tmpdir(), 'drawing-steering-'));
beforeAll(async () => {
  s = await CadSession.create({ root, locale: 'en' });
});
afterAll(() => {
  s?.dispose();
  rmSync(root, { recursive: true, force: true });
});

type Said = { hits: () => boolean; info: () => { score: number; groups: Set<string>; failed: number } };
/** What the test reads of the drawer, which keeps these to itself. */
interface Inside {
  redrawn(doc: DrawingDoc, pageIndex: number, built: unknown, id: string): (trial: DrawingDoc) => Said;
  build(doc: DrawingDoc, pageIndex: number): unknown;
  arrowHitsView(built: unknown, pg: unknown, id: string): boolean;
  clutterInfo(doc: DrawingDoc, pageIndex: number, built: unknown, fill: boolean): { score: number; groups: Set<string>; failed: number };
}

/** A closed outline of straight lines, end to end. */
const outline = (pts: [number, number][]) => pts.map(([x, y], i) => B.line(`l${i}`, x, y, ...pts[(i + 1) % pts.length]!));

it('every try says what building the whole sheet says', async () => {
  const slant = B.sketch('s', B.front, ...outline([[0, 0], [70, 0], [70, 25], [55, 40], [12, 40], [0, 20]]), ...[[14, 12], [30, 12], [46, 12], [22, 28], [40, 28]].map(([x, y], i) => B.circle(`c${i}`, x!, y!, 2 + i * 0.5)));
  writeFileSync(join(root, 'plate.3dbx'), await writePartFile(B.build(slant, B.extrude('e', 's', 'boss', { type: 'blind', depth: '8' }))));
  await s.open('plate.3dbx');
  const drawer = drawingOf(s) as unknown as Inside;
  const short = drawer.redrawn.bind(drawer);
  const kinds: Record<string, number> = {};
  const wrong: unknown[] = [];
  const seen = { hit: 0, miss: 0, worse: 0, clear: 0 };
  drawer.redrawn = (doc, pageIndex, built, id) => {
    const redraw = short(doc, pageIndex, built, id);
    return (trial) => {
      const said = redraw(trial);
      const whole = drawer.build(trial, pageIndex);
      const pg = page(trial, pageIndex);
      const want = { hits: drawer.arrowHitsView(whole, pg, id), info: drawer.clutterInfo(trial, pageIndex, whole, true) };
      const got = { hits: said.hits(), info: said.info() };
      // kept for the end: the steering takes an error here for a patch the dimension does not take
      if (!isDeepStrictEqual(got, want)) wrong.push({ id, trial: pg.dimensions.find((d) => d.id === id), got, want });
      const kind = pg.dimensions.find((d) => d.id === id)!.kind;
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      seen[want.hits ? 'hit' : 'miss']++;
      seen[want.info.groups.has(id) ? 'worse' : 'clear']++;
      return said;
    };
  };
  const r = await callTool(s, 'drawing_create', { path: 'plate.3dbd', sheet: 'A4', picture: false });
  expect(r.isError, JSON.stringify(r.content[0]).slice(0, 500)).toBeFalsy();
  expect(wrong.slice(0, 3)).toEqual([]);
  expect(Object.keys(kinds).sort()).toEqual(expect.arrayContaining(['diameter', 'linear']));
  for (const n of Object.values(seen)) expect(n).toBeGreaterThan(0);
}, 120_000);

it('so it does where a try runs off the sheet or cannot be drawn', () => {
  const drawer = drawingOf(s) as unknown as Inside & { doc: DrawingDoc };
  const doc = drawer.doc;
  const built = drawer.build(doc, 0);
  type Patch = Extract<DrawingCommand, { type: 'setDimension' }>['patch'];
  const seen = { outside: 0, failed: 0 };
  for (const d of page(doc).dimensions) {
    const patches: Patch[] = d.kind === 'linear' ? [{ offset: 400 }, { offset: -400 }, { orientation: 'horizontal' }, { orientation: 'vertical' }] : d.kind === 'diameter' ? [{ leader: 400, angle: 0 }, { leader: 400, angle: 180 }] : [];
    const redraw = drawer.redrawn(doc, 0, built, d.id);
    for (const patch of patches) {
      const trial = applyDrawingCommand(doc, { type: 'setDimension', dimensionId: d.id, patch });
      const whole = drawer.build(trial, 0);
      const want = drawer.clutterInfo(trial, 0, whole, true);
      expect(redraw(trial).info(), `${d.id} ${JSON.stringify(patch)}`).toEqual(want);
      expect(redraw(trial).hits()).toBe(drawer.arrowHitsView(whole, page(trial), d.id));
      if (want.score >= 100) seen.outside++;
      if (want.failed > 0) seen.failed++;
    }
  }
  expect(seen.outside).toBeGreaterThan(0);
  expect(seen.failed).toBeGreaterThan(0);
});
