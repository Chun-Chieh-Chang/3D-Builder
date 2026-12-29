// The sheet tabs under a drawing, worked with the real mouse (the browser's own input, `window.__input` of verify:ui; not `.click()`, which goes to the element
// whatever holds the pointer): a press on a tab was taken by the sheet behind it, so the tabs did nothing and the right button opened the sheet's menu.
//   await __sheetTabs.run();   // -> { pass, steps: [{ name, pass }] }
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(root + 'tests/e2e/phase2-assembly.js?' + Date.now());
const H = window.__ui2, { store } = H;
const s = () => store.getState().drw, d = () => store.drawingStore, on = (i) => s().doc.pages[i];
const must = (ok, text) => { if (!ok) throw new Error(text); };
const notice = () => store.getState().notice?.text ?? '';
const $ = (q) => document.querySelector(q);
const tab = (i) => $(`[data-sheet-tab-index="${i}"]`);
const middle = (el) => { must(el, 'nothing to point at'); const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
const mouse = (type, [x, y], button = 'none', clickCount = 0) => ['dispatchMouseEvent', { type, x, y, button, buttons: type === 'mouseReleased' ? 0 : { none: 0, left: 1, right: 2 }[button], clickCount }];
const press = async (at, button = 'left', times = 1) => {
  const events = [mouse('mouseMoved', at)];
  for (let i = 1; i <= times; i++) events.push(mouse('mousePressed', at, button, i), mouse('mouseReleased', at, button, i));
  await window.__input(events); await H.wait(200);
};
const typed = async (text) => {
  const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 };
  await window.__input([['insertText', { text }], ['dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key }], ['dispatchKeyEvent', { type: 'keyUp', ...key }]]); await H.wait(200);
};
const lined = () => s().doc.pages.every((p) => p.views.every((v) => s().lines.get(v.id)));
/** Where the middle of a view of the page shown is in the window. */
const viewAt = (id) => {
  const { at } = d().scene().placed.get(id), svg = $('.drawing-paper svg'), r = svg.getBoundingClientRect(), { size, orientation } = on(s().activePageIndex).sheet;
  must(size === 'A3' && orientation !== 'portrait', `the sheet is ${size} ${orientation}`);
  return [r.left + (at[0] / 420) * r.width, r.top + ((297 - at[1]) / 297) * r.height];
};

window.__sheetTabs = { run: async () => {
  const steps = [];
  const step = async (name, fn) => { await fn(); steps.push({ name, pass: true }); await window.__shot?.(name); };
  let loose, section;
  try {
    must(window.__input, 'this script needs the real mouse: run it with npm run verify:ui');
    await step('1 a drawing of two sheets, the second with a view and a section of it', async () => {
      H.ready(); await H.project({ 'plate.3dbx': H.GOLDEN + 'locating-plate.3dbx' }); await H.open('plate.3dbx');
      await H.waitFor(() => store.getState().result?.mesh && !store.getState().rebuilding, 20000, 'the plate');
      await H.newDrawing(['top']); await H.waitFor(() => on(0).views.length === 1 && lined(), 30000, 'the view'); await d().fitSettled?.();
      loose = on(0).views[0].id; const source = on(0).views[0].source;
      d().addPage(); const view = d().placeModelView(source, 'top', [120, 150]); must(view, notice()); d().setTool(null);
      await H.waitFor(lined, 30000, 'the second view');
      const box = s().lines.get(view).box, mid = (box.min[1] + box.max[1]) / 2;
      d().addSection(view, [[box.min[0] - 5, mid], [box.max[0] + 5, mid]]); section = on(1).views.find((v) => v.kind === 'section')?.id; must(section, notice());
      d().setActivePage(0); d().setTitle('drawingNo', 'T-1'); d().clearSelection(); await H.waitFor(lined, 30000, 'every view'); await H.wait(200);
    });
    await step('2 the left button shows the sheet of the tab, and its section is there', async () => {
      await press(middle(tab(1))); must(s().activePageIndex === 1, `sheet ${s().activePageIndex + 1} is shown`);
      must(s().lines.get(section) && d().scene().placed.has(section), 'the section has no lines');
      await press(middle(tab(0))); must(s().activePageIndex === 0, 'back to the first');
    });
    await step('3 two clicks name it, and two in the name being typed do not start over', async () => {
      await press(middle(tab(1)), 'left', 2); const field = () => $('.drawing-sheet-tab input'); must(field() && document.activeElement === field(), 'no field to type in');
      await window.__input([['insertText', { text: 'typed' }]]); await press(middle(field()), 'left', 2); must(field()?.value === 'typed', `the field has ${field()?.value}`);
      await typed('Section'); must(!field() && on(1).name === 'Section', `named ${on(1).name}`);
    });
    await step('4 the right button opens the menu of the tab, not of the sheet; a press elsewhere closes it, and its lines work', async () => {
      const menus = () => document.querySelectorAll('.context-menu').length, own = () => $('[data-sheet-context-menu]');
      await press(middle(tab(0)), 'right'); must(own() && menus() === 1, `${menus()} menus, the tab's: ${!!own()}`);
      await press(middle(tab(1))); must(!own() && s().activePageIndex === 1, 'a press on a tab closes it');
      await press(middle(tab(0)), 'right'); const r = $('.drawing-viewport').getBoundingClientRect(); await press([r.left + 15, r.bottom - 60]); must(!own(), 'a press on the sheet closes it');
      await press(middle(tab(0)), 'right'); await press(middle(own().querySelector('[data-action="renameSheet"]'))); must(!own() && $('.drawing-sheet-tab input'), 'rename'); await typed('Plate'); must(on(0).name === 'Plate', `named ${on(0).name}`);
    });
    await step('5 + adds a sheet and shows it; the menu deletes it', async () => {
      await press(middle($('[data-action="addSheet"]'))); must(s().doc.pages.length === 3 && s().activePageIndex === 2, `${s().doc.pages.length} sheets, ${s().activePageIndex + 1} shown`);
      await press(middle(tab(2)), 'right'); await press(middle($('[data-action="deleteSheet"]'))); must(s().doc.pages.length === 2, 'deleted');
    });
    await step('6 a view dragged onto a tab still goes to that sheet, and the tabs work after it', async () => {
      await press(middle(tab(0))); const from = viewAt(loose), to = middle(tab(1)), between = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      await window.__input([mouse('mouseMoved', from), mouse('mousePressed', from, 'left', 1), mouse('mouseMoved', between, 'left')]); await H.wait(100);
      await window.__input([mouse('mouseMoved', to, 'left')]); await H.wait(100); await window.__input([mouse('mouseReleased', to, 'left', 1)]); await H.wait(300);
      must(on(1).views.some((v) => v.id === loose) && on(0).views.length === 0 && s().activePageIndex === 1, `on sheet 2: ${on(1).views.map((v) => v.id)}, sheet ${s().activePageIndex + 1} shown: ${notice()}`);
      await press(middle(tab(0))); must(s().activePageIndex === 0, 'the tab after the drag');
      d().undo(); await H.wait(150); must(on(0).views.length === 1, 'one undo brings it back');
    });
    return { pass: true, steps };
  } catch (e) {
    await window.__shot?.('failed'); steps.push({ name: `failed: ${e?.message ?? e}`, pass: false });
    return { pass: false, steps };
  }
} };
