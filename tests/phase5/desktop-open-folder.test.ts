import { afterEach, describe, expect, it, vi } from 'vitest';

type Listener = (e: { data: unknown; additionalObjects?: unknown[] }) => void;

/** A stand-in for WebView2 and the shell: `reply` says what the shell answers to a message. */
function shell(reply: (objects: unknown[] | null) => { ok: boolean; objects?: unknown[] } | null) {
  const listeners = new Set<Listener>();
  const answer = (message: string, objects: unknown[] | null) => {
    const r = reply(objects);
    const id = Number(message.slice('3db-folder:'.length));
    if (r) queueMicrotask(() => listeners.forEach((l) => l({ data: { threeDbFolder: id, ok: r.ok }, additionalObjects: r.objects })));
  };
  const webview = {
    postMessage: (m: string) => answer(m, null),
    postMessageWithAdditionalObjects: (m: string, o: unknown[]) => answer(m, o),
    addEventListener: (_: string, l: Listener) => void listeners.add(l),
    removeEventListener: (_: string, l: Listener) => void listeners.delete(l),
  };
  vi.stubGlobal('window', { __TAURI_INTERNALS__: {}, chrome: { webview } });
  return listeners;
}

const load = () => import('../../apps/web/src/desktopFiles');
const file = {} as File;
const handle = { kind: 'file' } as FileSystemFileHandle;
const folder = { kind: 'directory' } as FileSystemDirectoryHandle;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.useRealTimers();
});

describe('the folder of a file opened in the desktop version (ADR 0277)', () => {
  it('is not asked for in a browser', async () => {
    vi.stubGlobal('window', {});
    const d = await load();
    expect(await d.desktopFolders()).toBe(false);
    expect(await d.openWithFolder(file)).toBeNull();
  });

  it('comes with the file, and serves while the references stay inside it', async () => {
    const listeners = shell((o) => ({ ok: true, objects: o ? [folder, handle] : [] }));
    const d = await load();
    expect(await d.desktopFolders()).toBe(true);
    expect(await d.openWithFolder(file)).toEqual({ handle, folder });
    expect(listeners.size).toBe(0);
    expect(d.ownFolder(handle, ['銷.3dbx', '零件/板.3dbx', '零件/../板.3dbx', '..板.3dbx'])).toBe(folder);
    expect(d.ownFolder(handle, ['銷.3dbx', '../板.3dbx'])).toBeNull();
    expect(d.ownFolder(handle, ['零件/../../板.3dbx'])).toBeNull();
    expect(d.ownFolder({ kind: 'file' } as FileSystemFileHandle, [])).toBeNull();
  });

  it('is null when the shell refuses', async () => {
    shell((o) => ({ ok: o === null }));
    const d = await load();
    expect(await d.openWithFolder(file)).toBeNull();
  });

  it('gives up on a shell that does not answer', async () => {
    vi.useFakeTimers();
    const listeners = shell(() => null);
    const d = await load();
    const supported = d.desktopFolders();
    await vi.advanceTimersByTimeAsync(1000);
    expect(await supported).toBe(false);
    expect(listeners.size).toBe(0);
  });

  it('asks only for the documents that refer to files or are referred to', async () => {
    const { usesFolder } = await load();
    expect(['a.3dbx', 'a.3DBA', 'a.3dbd'].every(usesFolder)).toBe(true);
    expect(['a.step', 'a.3dbp', 'a.3dbx.txt'].some(usesFolder)).toBe(false);
  });
});
