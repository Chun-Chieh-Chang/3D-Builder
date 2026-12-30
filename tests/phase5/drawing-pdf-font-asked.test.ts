/** Reading a system font makes the browser ask for permission. It is read only when a PDF is written that needs it, not when a drawing is opened (2026-12-30). */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEmptyDrawing } from '@3db/model';
import { needsPdfFont, readPdf, type Scene } from '@3db/drawing';
import { testFont } from '../support/testFont';
import type { DrawingHost } from '../../apps/web/src/state/drawing';

const downloads: Uint8Array[] = [];
vi.mock('../../apps/web/src/files', async (original) => ({
  ...(await original<typeof import('../../apps/web/src/files')>()),
  download: (_name: string, bytes: Uint8Array) => void downloads.push(bytes),
}));
const { DrawingStore } = await import('../../apps/web/src/state/drawing');
const { fontManager } = await import('../../apps/web/src/fonts/fontManager');

const asked = vi.fn();
const said: string[] = [];
beforeEach(() => {
  asked.mockReset().mockImplementation(async () => [{ fullName: 'Microsoft JhengHei', family: 'Microsoft JhengHei', blob: async () => new Blob([testFont('定位板圖ABC?').bytes as BlobPart]) }]);
  vi.stubGlobal('window', Object.assign(Object.create(globalThis), { queryLocalFonts: asked }));
  fontManager.clear();
  Object.assign(fontManager, { localFontsQueried: false, localFontList: null });
  downloads.length = said.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};
/** A drawing with this name in its title block. */
function open(text: string) {
  const doc = createEmptyDrawing();
  const host = { api: {}, changed: () => {}, notify: (t: string) => said.push(t), projectFolder: async () => null } as unknown as DrawingHost;
  const store = new DrawingStore(host, { doc, handle: null, fileName: 'A.3dbd', folder: '', untitled: 'A', project: null } as never);
  store.setTitle('drawingName', text);
  return store;
}
const scene = (...texts: string[]) => ({ items: texts.map((text) => ({ kind: 'text', text })) }) as unknown as Scene;

it('opening a drawing and choosing one of the fonts ask nothing; the PDF does, once, and is written in the font', async () => {
  const store = open('定位板');
  await flush();
  await store.selectPdfFont('sans');
  await flush();
  expect(asked).not.toHaveBeenCalled();
  await store.exportPdf();
  expect(asked).toHaveBeenCalledTimes(1);
  expect(readPdf(downloads[0]!).pages[0]!.texts).toContainEqual(expect.objectContaining({ text: '定位板', font: 'F2' }));
  await store.exportPdf();
  expect(asked).toHaveBeenCalledTimes(1);
  expect(downloads).toHaveLength(2);
});

it('refused, the PDF is still written and says what it could not write', async () => {
  asked.mockRejectedValue(new Error('denied'));
  vi.stubGlobal('process', { ...process, platform: 'linux' });
  vi.stubGlobal('fetch', async () => ({ ok: false }));
  const store = open('定位板');
  await store.exportPdf();
  expect(downloads).toHaveLength(1);
  expect(said.some((s) => s.includes('定'))).toBe(true);
});

it('only text Helvetica cannot write needs a font', () => {
  expect(needsPdfFont([scene('4×R10', 'Ø10 ±0.1', '45°', ''), scene('Ø5 ↧12 ⌴Ø9 ⌵')])).toBe(false);
  expect(needsPdfFont([scene('A'), scene('板厚')])).toBe(true);
  expect(needsPdfFont([])).toBe(false);
});
