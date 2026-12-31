/**
 * The columns of the parts list and the hole table hold what is written in them. The widths came from an estimate (0.62 of the height a character) that is less than
 * a digit takes, so "KQ2S06-M5N" ran over its column's line into the quantity 1 and read "KQ2S06-M5N1", which is another part.
 * The expected widths are added up here by hand from the Helvetica AFM (1/1000 em, capitals 718), not asked of the program.
 */
import { describe, expect, it } from 'vitest';
import type { BomRow } from '@3db/model';
import { bomColumns, bomTableItems, bomTableSize, holeTableItems, type HoleRow, type PlacedView, type SceneItem } from '@3db/drawing';

const HEIGHT = 3.5;
const mm = (thousandths: number) => (thousandths / 718) * HEIGHT;
/** K Q 2 S 0 6 - M 5 N */
const KQ2S06_M5N = mm(667 + 778 + 556 + 667 + 556 + 556 + 333 + 833 + 556 + 722);
/** S 1 5 - 1 3 */
const S15_13 = mm(667 + 556 + 556 + 333 + 556 + 556);
/** - 1 2 3 4 . 5 6 */
const MINUS_1234_56 = mm(333 + 4 * 556 + 278 + 2 * 556);

const sheet = { size: 'A3', orientation: 'landscape', scale: [1, 1], projection: 'third' } as const;
const textAt = (items: readonly SceneItem[], text: string) => {
  const found = items.filter((i) => i.kind === 'text' && i.text === text);
  expect(found, text).toHaveLength(1);
  return (found[0] as { at: [number, number] }).at;
};
/** The x of the lines between the columns, left to right. */
const columnLines = (items: readonly SceneItem[]) =>
  items.flatMap((i) => (i.kind === 'polyline' && !i.closed && i.points.length === 4 && i.points[0] === i.points[2] ? [i.points[0]!] : [])).sort((a, b) => a - b);
/** The room left between the end of a text and the next line of the table. */
const roomAfter = (items: readonly SceneItem[], text: string, width: number) => {
  const [x] = textAt(items, text);
  const next = columnLines(items).find((l) => l > x);
  expect(next, `a line right of ${text}`).toBeDefined();
  return next! - (x + width);
};

describe('the columns of the parts list', () => {
  const rows = [
    { item: '1', name: '接口芯', path: 'a.3dbx', mirrored: false, qty: 2, partNo: 'S15-13', vendor: '自製' },
    { item: '2', name: '快速接頭', path: 'b.3dbx', mirrored: false, qty: 1, partNo: 'P25', vendor: 'KQ2S06-M5N' },
  ] as BomRow[];

  it('a model number and a part number end before the line, as far from it as they start', () => {
    const items = bomTableItems({ id: 'tbl1', kind: 'bom', view: 'view1' }, rows, sheet);
    expect(roomAfter(items, 'KQ2S06-M5N', KQ2S06_M5N)).toBeCloseTo(2, 6);
    expect(roomAfter(items, 'S15-13', S15_13)).toBeCloseTo(2, 6);
  });

  it('a column of short texts keeps its least width', () => {
    const { widths } = bomTableSize(rows);
    expect(widths).toHaveLength(bomColumns(rows).length);
    expect(widths.at(-1)).toBe(14);
  });
});

describe('the columns of the hole table', () => {
  it('a long coordinate ends before the line', () => {
    const placed: PlacedView = { id: 'view1', at: [100, 100], scale: 1, w: 50, h: 50, centre: [0, 0] };
    const rows: HoleRow[] = [{ tag: 'A1', x: -1234.56, y: 20, size: 'Ø5', centre: [0, 0], radius: 2.5 }];
    const items = holeTableItems({ id: 'tbl1', kind: 'holes', view: 'view1' }, rows, placed, sheet);
    expect(roomAfter(items, '-1234.56', MINUS_1234_56)).toBeCloseTo(2, 6);
  });
});
