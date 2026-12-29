/**
 * `clutterAround` counts only what one dimension is in and adds it to what was counted once for the rest of the sheet. It must say exactly what counting the whole
 * sheet again says. Random crowded sheets: views, captions, notes, unowned lines, dimensions with arrows, leaders of two pieces and extension lines.
 */
import { describe, expect, it } from 'vitest';
import { clutterAround, clutterOf, overlappingDimensions, type SceneItem } from '@3db/drawing';

/** mulberry32: the same sheets every run. */
function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sheet(seed: number) {
  const r = random(seed);
  const size = 60 + r() * 120;
  const at = (): [number, number] => [r() * size, r() * size];
  const near = ([x, y]: [number, number], d: number): [number, number] => [x + (r() - 0.5) * d, y + (r() - 0.5) * d];
  const views = ['v1', 'v2', 'v3'];
  const items: SceneItem[] = [];
  for (const v of views) {
    const c = at();
    for (let i = 0; i < 6; i++) items.push({ kind: 'polyline', points: [...near(c, 40), ...near(c, 40), ...near(c, 40)], style: 'visible', owner: `view:${v}`, ...(r() < 0.3 ? { closed: true } : {}) });
    items.push({ kind: 'text', at: near(c, 60), text: 'FRONT', height: 5, anchor: 'center', owner: `caption:${v}` });
  }
  items.push({ kind: 'polyline', points: [...at(), ...at()], style: 'center' });
  for (let i = 0; i < 2; i++) {
    const p = at();
    items.push({ kind: 'text', at: p, text: 'NOTE 說明', height: 3.5, owner: `n${i}` }, { kind: 'polyline', points: [...p, ...at()], style: 'thin', owner: `n${i}` });
  }
  const viewOf = new Map<string, string>();
  const drawDimension = (id: string): SceneItem[] => {
    const tip = at(), bend = at(), end = near(bend, 20);
    return [
      { kind: 'polyline', points: [...tip, ...near(tip, 3), ...near(tip, 3)], style: 'thin', filled: true, group: id },
      { kind: 'polyline', points: [...tip, ...bend], style: 'thin', group: id },
      { kind: 'polyline', points: [...bend, ...end], style: 'thin', group: id }, // a shelf: it chains to the leader
      { kind: 'polyline', points: [...at(), ...at()], style: 'thin', group: id }, // an extension line
      { kind: 'text', at: end, text: r() < 0.1 ? ' ' : `Ø${Math.round(r() * 100)}`, height: 3.5, group: id, ...(r() < 0.3 ? { angle: 90 } : {}) },
    ];
  };
  const dims = Array.from({ length: 8 }, (_, i) => `d${i}`);
  const groups = dims.map((id) => {
    viewOf.set(id, views[Math.floor(r() * views.length)]!);
    return drawDimension(id);
  });
  return { items, groups, dims, viewOf, drawDimension };
}

describe('clutterAround', () => {
  it('says what clutterOf and overlappingDimensions say of the whole sheet, on 200 random sheets', () => {
    const seen = { crossings: 0, overlapping: 0, clean: 0 };
    for (let seed = 1; seed <= 200; seed++) {
      const { items, groups, dims, viewOf, drawDimension } = sheet(seed);
      const ids = new Set(dims);
      const slack = seed % 2 ? -0.6 : 0.3;
      const k = seed % dims.length;
      const before = [...items, ...groups.slice(0, k).flat()], after = groups.slice(k + 1).flat();
      const around = clutterAround([...before, ...after], slack, viewOf, ids);
      for (const own of [groups[k]!, drawDimension(dims[k]!), drawDimension(dims[k]!), []]) {
        const whole = [...before, ...own, ...after];
        const want = clutterOf(whole, slack, viewOf);
        const got = around(own);
        expect(got.count, `seed ${seed}`).toBe(want.count);
        expect([...got.groups].sort(), `seed ${seed}`).toEqual([...(want.groups ?? [])].sort());
        expect(got.overlapping, `seed ${seed}`).toBe(overlappingDimensions(whole, ids));
        if (want.crossings?.some((p) => p.split('|').includes(dims[k]!))) seen.crossings++;
        if (got.overlapping > 0) seen.overlapping++;
        if (!got.groups.has(dims[k]!)) seen.clean++;
      }
    }
    // the sheets really have what is counted, and some tries are clear of it
    expect(seen.crossings).toBeGreaterThan(100);
    expect(seen.overlapping).toBeGreaterThan(100);
    expect(seen.clean).toBeGreaterThan(10);
  });
});
