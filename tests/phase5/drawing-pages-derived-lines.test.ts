/**
 * A drawing with derived views on more than one page: each view's part is found from the whole drawing, whatever page is shown. It was looked for among the views
 * of the page shown only, so the projected and section views of every other page had no lines, and 「匯出 PDF」, which puts out every page, left them out.
 * The worker is a stand-in that answers with lines told apart by the direction asked for; the store, the layout and the PDF are the program's own. The same with the
 * real kernel: tests/e2e/manual-drawing-second-page.js, step 6.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmptyDrawing, viewVectors, type DrawingDoc, type DrawingView } from '@3db/model';
import type { ViewLines } from '@3db/drawing';
import type { DrawingHost } from '../../apps/web/src/state/drawing';

/** What the source is read as: a part, or an assembly of one part. */
const source = vi.hoisted(() => ({ assembly: false }));
const downloads = vi.hoisted(() => [] as { name: string; bytes: Uint8Array }[]);

vi.mock('../../apps/web/src/state/partSource', () => ({
  buildSource: vi.fn(async () => ({
    status: 'ok',
    key: 'plate#1',
    stamps: new Map(),
    ...(source.assembly
      ? {
          assembly: {
            doc: { components: [], patterns: [], mirrors: [] },
            trees: {},
            solution: { poses: new Map(), inner: new Map() },
            parts: new Map(),
          },
        }
      : {}),
  })),
}));
vi.mock('../../apps/web/src/files', async (original) => ({
  ...(await original<typeof import('../../apps/web/src/files')>()),
  download: (name: string, bytes: Uint8Array) => void downloads.push({ name, bytes }),
}));
vi.mock('../../apps/web/src/fonts/fontManager', () => ({ fontManager: { resolveFont: async () => null } }));

const { DrawingStore } = await import('../../apps/web/src/state/drawing');

const BOX: ViewLines['box'] = { min: [0, 0], max: [40, 30] };
/** The front view is one stroke; a view cut or looked at from the side has another, of a slope nothing else on the sheet has (17 in 40): what the PDF is searched for. */
const FRONT: ViewLines = { visible: [[0, 0, 40, 30]], hidden: [], box: BOX };
const ASIDE: ViewLines = { visible: [[0, 0, 40, 30], [0, 10, 40, 27]], hidden: [], box: BOX };

const api = {
  drawingViews: async (reqs: { axes: unknown; cut?: unknown }[]) =>
    reqs.map((r) => ({ lines: r.cut || JSON.stringify(r.axes) !== JSON.stringify(viewVectors('front')) ? ASIDE : FRONT })),
  drawingFeatures: async (reqs: unknown[]) => reqs.map(() => ({ features: [] })),
  drawingElements: async (reqs: unknown[]) => reqs.map(() => ({ elements: [] })),
  drawingAssemblyEdges: async (reqs: unknown[]) => reqs.map(() => ({ features: [], edges: { edges: [], vertices: [] } })),
} as unknown as DrawingHost['api'];

const model = (id: string, at: [number, number]): DrawingView => ({ id, name: id, source: '板.3dbx', direction: 'front', at });

/** Page 1: a model view and one projected from it. Page 2: a model view, a section of it, and a detail of the section (a parent of a parent). */
function twoPages(): DrawingDoc {
  const doc = createEmptyDrawing();
  const first = doc.pages[0]!;
  return {
    ...doc,
    pages: [
      { ...first, views: [model('m1', [100, 150]), { id: 'p1', name: 'p1', kind: 'projected', parent: 'm1', side: 'right' }] },
      {
        ...first,
        id: 'page2',
        views: [
          model('m2', [100, 150]),
          { id: 's2', name: 's2', kind: 'section', parent: 'm2', line: [[20, -5], [20, 35]], label: 'A' },
          { id: 'd2', name: 'd2', kind: 'detail', parent: 's2', centre: [20, 15], radius: 8, label: 'B' },
        ],
      },
    ],
  };
}

function open(doc: DrawingDoc) {
  const project = { kind: 'directory', name: 'proj' } as unknown as FileSystemDirectoryHandle;
  const host: DrawingHost = { api, changed: () => {}, notify: () => {}, projectFolder: async () => project };
  return new DrawingStore(host, { doc, handle: null, fileName: '圖.3dbd', folder: '', untitled: '圖', project });
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

/** The views without lines (a detail has none of its own: it is cut from its parent's). */
const without = (store: InstanceType<typeof DrawingStore>) => {
  const { doc, lines } = store.getState();
  return doc.pages.flatMap((p) => p.views).filter((v) => v.kind !== 'detail' && !lines.get(v.id)).map((v) => v.id);
};

/** How many strokes of the slope only the derived views have are in each page's content of a PDF. */
const derivedStrokes = (bytes: Uint8Array): number[] =>
  [...Buffer.from(bytes).toString('latin1').matchAll(/<< \/Length \d+ >>\nstream\n([\s\S]*?)\nendstream/g)].map(
    (page) =>
      [...page[1]!.matchAll(/(-?[\d.]+) (-?[\d.]+) m\s+(-?[\d.]+) (-?[\d.]+) l\b/g)].filter((m) => {
        const [x1, y1, x2, y2] = m.slice(1).map(Number) as [number, number, number, number];
        return Math.abs(x2 - x1) > 1 && Math.abs((y2 - y1) / (x2 - x1) - 17 / 40) < 1e-3;
      }).length,
  );

afterEach(() => {
  source.assembly = false;
  downloads.length = 0;
});

describe('the derived views of every page, whatever page is shown', () => {
  it('have their lines and features while the first page is shown', async () => {
    const store = open(twoPages());
    await flush();
    expect(store.getState().activePageIndex).toBe(0);
    expect(store.getState().lines.size).toBe(5);
    expect(without(store)).toEqual([]);
    expect([...store.getState().features.keys()].sort()).toEqual(['d2', 'm1', 'm2', 'p1', 's2']);
    expect(store.getState().problems.size).toBe(0);
  });

  it('keep them when the second page is shown, before and after the drawing is changed there', async () => {
    const store = open(twoPages());
    await flush();
    // showing a page asks for nothing: its views have to be known already
    store.setActivePage(1);
    await flush();
    expect(without(store)).toEqual([]);
    store.setTitle('drawingNo', 'D-1');
    await flush();
    expect(without(store)).toEqual([]);
    store.setActivePage(0);
    await flush();
    expect(without(store)).toEqual([]);
    expect([...store.getState().features.keys()].sort()).toEqual(['d2', 'm1', 'm2', 'p1', 's2']);
  });

  it('have them too when the parent is on another page', async () => {
    const store = open(twoPages());
    await flush();
    expect(store.execute({ type: 'moveViewToPage', viewId: 'p1', targetPageIndex: 1, at: [250, 150] })).toBe(true);
    await flush();
    for (const shown of [0, 1]) {
      store.setActivePage(shown);
      store.setTitle('drawingNo', `D-${shown}`);
      await flush();
      expect(without(store)).toEqual([]);
    }
  });

  it('are known to be of an assembly, on either page', async () => {
    source.assembly = true;
    const store = open(twoPages());
    await flush();
    for (const shown of [0, 1]) {
      store.setActivePage(shown);
      store.setTitle('drawingNo', `A-${shown}`);
      await flush();
      expect([...store.getState().boms.keys()].sort()).toEqual(['d2', 'm1', 'm2', 'p1', 's2']);
    }
  });

  it('open the part they show, from the other page', async () => {
    const store = open(twoPages());
    await flush();
    for (const shown of [0, 1]) {
      store.setActivePage(shown);
      for (const id of ['m1', 'p1', 'm2', 's2', 'd2']) expect(store.viewSourcePath(id), `${id} from page ${shown + 1}`).toBe('板.3dbx');
    }
  });

  it('are in the PDF on both pages, whichever is shown', async () => {
    const put = async (store: InstanceType<typeof DrawingStore>) => {
      downloads.length = 0;
      await store.exportPdf();
      expect(downloads).toHaveLength(1);
      return derivedStrokes(downloads[0]!.bytes);
    };
    // the model views alone have no such stroke: what is counted is the derived views
    const alone = open({ ...twoPages(), pages: twoPages().pages.map((p) => ({ ...p, views: p.views.slice(0, 1) })) });
    await flush();
    expect(await put(alone)).toEqual([0, 0]);

    const store = open(twoPages());
    await flush();
    for (const shown of [0, 1]) {
      store.setActivePage(shown);
      store.setTitle('drawingNo', String(shown));
      await flush();
      // page 1: the projected view; page 2: the section and the detail of it
      expect(await put(store), `page ${shown + 1} shown`).toEqual([1, 2]);
    }
  });
});
