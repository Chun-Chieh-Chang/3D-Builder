// Ctrl+S while the keyboard is in a field of a panel, and 「固定」 of a mated component; both found on the installed v0.22.0 (2026-12-30). Ctrl+S in a
// field saved nothing and said nothing; fixing a pin seated in its hole threw it back to where it was before it was mated.
//
// await __saveFromField.run();
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const model = await import(`${root}packages/model/src/index.ts`);
const io = await import(`${root}packages/io/src/index.ts`);

const PLATE = 'plate.3dbx';
const PIN = 'pin.3dbx';
/** A key press on what has the keyboard, as the browser sends it. */
const press = (init) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
};
const save = () => press({ key: 's', code: 'KeyS', ctrlKey: true });
const type = (input, value) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const field = (name) => H.waitFor(() => document.querySelector(`[data-field="${name}"]`), 5000, `the field ${name}`);
const style = (doc) => H.page(doc).sheet.dimStyle ?? {};
const saved = async (path) => (await io.readAnyDocumentFile(await H.readAt(path))).doc;
const written = (what) => H.waitFor(() => !H.drw().dirty, 5000, what);
const near = (a, b, tol) => a.position.every((v, i) => Math.abs(v - b.position[i]) < tol) && a.rotation.every((v, i) => Math.abs(v - b.rotation[i]) < tol);

window.__saveFromField = {
  run: async () => {
    H.ready();
    await H.project({ [PLATE]: `${H.GOLDEN}locating-plate.3dbx`, [PIN]: `${H.GOLDEN}diamond-pin.3dbx` });
    const at = (position, rotation = model.IDENTITY_ROTATION) => ({ position, rotation });
    const face = (component, name) => ({ component, ref: { kind: 'face', name } });
    let doc = model.createEmptyAssembly();
    for (const command of [
      { type: 'insertComponent', file: { id: 'f1', path: PLATE }, component: { id: 'plate', file: 'f1', instance: 1, fixed: true, placement: at([0, 0, 0]) } },
      { type: 'insertComponent', file: { id: 'f2', path: PIN }, component: { id: 'pin', file: 'f2', instance: 1, fixed: false, placement: at([-30, 40, 12], model.axisAngle([0.6, 0, 0.8], 0.4)) } },
      { type: 'insertMate', mate: { id: 'hole', name: 'hole', type: 'concentric', align: 'aligned', suppressed: false, a: face('plate', 'cut1:side:sketch2.ci6'), b: face('pin', 'revolve1:side:sketch1.l3#1') } },
      { type: 'insertMate', mate: { id: 'seat', name: 'seat', type: 'coincident', align: 'antiAligned', suppressed: false, a: face('plate', 'extrude1:cap:end'), b: face('pin', 'revolve1:side:sketch1.l4') } },
    ]) doc = model.applyAssemblyCommand(doc, command);
    await H.writeAt('jig.3dba', await io.writeAssemblyFile(doc));

    // ---- 「固定」 by the command of the ribbon
    await H.open('jig.3dba');
    const mates = () => [...H.asm().solution.mates.values()].map((m) => m.status).join();
    const pin = () => H.asm().solution.poses.get('pin');
    H.check(mates() === 'ok,ok', `the pin is seated: ${mates()}`);
    const shown = pin();
    H.check(!near(shown, H.asm().doc.components[1].placement, 5), 'and the file holds another place for it, from before it was mated');
    store.assembly.select('pin');
    await H.wait(100);
    const { action } = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => n.includes('/src/actions.ts')));
    H.check(action('fix-component').enabled(store.getState()), '「固定」 can be used');
    action('fix-component').run();
    await H.loaded();
    H.check(H.asm().doc.components[1].fixed && near(pin(), shown, 1e-6), `the fixed pin stays where it was: ${JSON.stringify([pin(), shown])}`);
    H.check(mates() === 'ok,ok', `and its mates hold: ${mates()}`);
    if (window.__shot) await window.__shot('fixed-pin');
    H.check(press({ key: 'z', ctrlKey: true }), 'Ctrl+Z is taken');
    await H.loaded();
    H.check(!H.asm().doc.components[1].fixed && JSON.stringify(H.asm().doc.components[1].placement) === JSON.stringify(doc.components[1].placement), 'one undo puts back both the flag and the place');
    action('fix-component').run();
    await H.loaded();
    await H.save('jig.3dba');
    await H.open('jig.3dba');
    H.check(near(pin(), shown, 1e-6) && mates() === 'ok,ok', 'saved and opened again it is still there');

    // ---- Ctrl+S in the fields of a drawing's panel
    await H.open(PLATE);
    await H.newDrawing();
    await H.waitFor(() => H.page()?.views.length === 3, 30000, 'the three views');
    await H.save('plate.3dbd');
    const box = await field('dimStyleTrailingZeros');
    box.focus();
    const zeros = !box.checked;
    box.click();
    await H.waitFor(() => H.drw().dirty, 5000, 'the change');
    H.check(document.activeElement === box, 'the check box has the keyboard');
    H.check(save(), 'Ctrl+S in a check box is taken');
    await written('Ctrl+S in a check box to save');
    H.check(style(await saved('plate.3dbd')).trailingZeros === zeros, 'the file has the check box as it was set');

    const text = await field('dimStyleText');
    text.focus();
    type(text, '4.5');
    H.check(!H.drw().dirty, 'what is typed is not in the drawing yet');
    H.check(save(), 'Ctrl+S in a text box is taken');
    await H.waitFor(async () => style(H.drw().doc).text === 4.5, 5000, 'the typed value');
    await written('Ctrl+S in a text box to save');
    H.check(style(await saved('plate.3dbd')).text === 4.5, 'the file has the value that was being typed');
    H.check(document.activeElement === text, 'and the keyboard is back in the box');

    // a value the drawing refuses: the file stays as it was, and the reason stays on the screen
    const bytes = (await H.readAt('plate.3dbd')).join();
    type(text, '9999');
    save();
    await H.wait(600);
    H.check((await H.readAt('plate.3dbd')).join() === bytes, 'nothing is written over a refused value');
    H.check(store.getState().notice?.kind === 'error', `and it is said: ${store.getState().notice?.text}`);

    // the other keys are still the field's own
    const before = JSON.stringify(H.drw().doc);
    text.focus();
    for (const init of [{ key: 's' }, { key: 'Delete' }, { key: 's', ctrlKey: true, altKey: true }]) H.check(!press(init), `${JSON.stringify(init)} is left to the field`);
    H.check(JSON.stringify(H.drw().doc) === before, 'and changes nothing');
    return { ok: true };
  },
};
