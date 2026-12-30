// Ctrl+Shift+S asks where to save and leaves the file that is open as it was; Ctrl+S writes to that file and asks nothing. Until 2026-12-30
// Ctrl+Shift+S wrote over the open file. The native dialog is replaced; the files are real ones in the browser's own storage.
//
// await __saveAsShortcut.run();
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const B = await import(`${root}tests/phase1/builders.ts`);
const io = await import(`${root}packages/io/src/index.ts`);

const press = (shiftKey) => {
  const e = new KeyboardEvent('keydown', { key: shiftKey ? 'S' : 's', code: 'KeyS', ctrlKey: true, shiftKey, bubbles: true, cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};
const until = async (fn, what) => {
  for (let i = 0; i < 200; i++) {
    if (await fn()) return;
    await H.wait(25);
  }
  throw new Error(`timed out waiting for ${what}`);
};
const bytesOf = async (handle) => new Uint8Array(await (await handle.getFile()).arrayBuffer());
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

window.__saveAsShortcut = {
  run: async () => {
    H.ready();
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('save-as-shortcut', { create: true });
    const original = await dir.getFileHandle('original.3dbx', { create: true });
    const copy = await dir.getFileHandle('copy.3dbx', { create: true });
    const w = await original.createWritable();
    await w.write(await io.writePartFile(B.build(B.sketch('s', B.front, B.rectangle('r', 0, 0, 30, 20)), B.extrude('e', 's', 'boss', { type: 'blind', depth: '10' }))));
    await w.close();
    const pickOpen = window.showOpenFilePicker;
    const pickSave = window.showSaveFilePicker;
    let asked = 0;
    let answer = null;
    window.showOpenFilePicker = async () => [original];
    window.showSaveFilePicker = async () => {
      asked++;
      if (!answer) throw new DOMException('cancelled', 'AbortError');
      return answer;
    };
    try {
      await store.open();
      await until(() => store.getState().fileName === 'original.3dbx' && store.getState().doc.features.length === 2, 'the part to open');
      const before = await bytesOf(original);
      store.execute({ type: 'renameFeature', featureId: 'e', name: 'renamed' });
      await until(() => store.getState().dirty, 'the change');

      H.check(press(true), 'the program takes Ctrl+Shift+S');
      await until(() => asked === 1, 'the Save As dialog');
      await H.wait(500); // long enough for a write to the open file, had there been one
      H.check(same(await bytesOf(original), before), 'cancelling Save As leaves the open file as it was');
      H.check(store.getState().dirty, 'and the change is still not saved');

      answer = copy;
      press(true);
      await until(() => !store.getState().dirty && store.getState().fileName === 'copy.3dbx', 'the copy to be saved');
      H.check(asked === 2, `Save As asked each time: ${asked}`);
      H.check(same(await bytesOf(original), before), 'saving the copy leaves the first file as it was');
      const saved = await bytesOf(copy);
      H.check(saved.length > 0 && !same(saved, before), 'the copy holds the change');

      store.execute({ type: 'renameFeature', featureId: 'e', name: 'again' });
      await until(() => store.getState().dirty, 'the second change');
      H.check(press(false), 'the program takes Ctrl+S');
      await until(() => !store.getState().dirty, 'Ctrl+S to save');
      H.check(asked === 2, 'Ctrl+S asks nothing');
      H.check(!same(await bytesOf(copy), saved), 'Ctrl+S writes to the file that is open');
      return { asked };
    } finally {
      window.showOpenFilePicker = pickOpen;
      window.showSaveFilePicker = pickSave;
    }
  },
};
