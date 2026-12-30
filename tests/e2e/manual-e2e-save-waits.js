// H.save, which most scripts save with, comes back only when the file is written: also for a document with no changes, which is "not dirty" before the
// write has begun. Coming back early let the next step open the file while the browser was swapping it in ("A requested file or directory could not be
// found…", manual-grid-visibility, 2026-12-30). The write is made slow here, so the check does not depend on how busy the computer is.
//
// await __saveWaits.run();
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const B = await import(`${root}tests/phase1/builders.ts`);
const io = await import(`${root}packages/io/src/index.ts`);
const PART = 'saved.3dbx';

window.__saveWaits = {
  run: async () => {
    H.ready();
    await H.project({});
    await H.writeAt(PART, await io.writePartFile(B.build(B.sketch('s', B.front, B.rectangle('r', 0, 0, 30, 20)), B.extrude('e', 's', 'boss', { type: 'blind', depth: '10' }))));
    await H.open(PART);
    const stream = FileSystemWritableFileStream.prototype;
    const close = stream.close;
    let written = 0;
    stream.close = async function () {
      await H.wait(600);
      await close.call(this);
      written++;
    };
    try {
      for (let i = 1; i <= 3; i++) {
        H.check(!store.getState().dirty, 'nothing is changed, so "not dirty" says nothing about the write');
        await H.save(PART);
        H.check(written === i, `the file is written when H.save comes back: ${written} of ${i}`);
        await H.open(PART);
      }
    } finally {
      stream.close = close;
    }
    return { written };
  },
};
