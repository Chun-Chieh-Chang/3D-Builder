// Hiding the sidebar and the top menu (ADR 0336) in a part, a sketch, an assembly and a drawing: the room the graphics area gets, the drawers at the edges, the
// right-click menus, and the sidebar that comes back for a session whose fields are only there.
//   await __hiddenPanes.run();   // -> { name, steps: [{ name, pass }], pass }
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(root + 'tests/e2e/phase2-assembly.js?' + Date.now());
const H = window.__ui2, { store } = H;
const M = (window.__hiddenPanes = {});
const steps = [];
const step = async (name, fn) => {
  let r;
  try { r = await fn(); } catch (e) { r = { pass: false, error: String(e?.message ?? e) }; }
  await window.__shot?.(name);
  steps.push({ name, pass: r?.pass === true, detail: r?.pass === true ? undefined : r });
};
const $ = (q) => document.querySelector(q);
const box = (q) => $(q).getBoundingClientRect();
const seen = (q) => !!$(q) && $(q).getClientRects().length > 0;
const SIDE = '.workspace > .left-panel', BAR = '.command-bar-top', PALETTE = '.workspace > .task-pane';
const press = async (id) => { $(`[data-pane="${id}"]`).click(); await H.wait(150); };
const key = async (k, extra = {}) => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...extra })); await H.wait(150); };
/** The mouse moved there, over whatever is there. */
const move = (x, y, buttons = 0) => (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: x, clientY: y, buttons, pointerType: 'mouse' }));
const moved = async (x, y, buttons = 0, wait = 650) => { move(x, y, buttons); await H.wait(wait); };
const middle = () => { const r = box('.workspace'); return [r.left + r.width / 2, r.top + r.height * 0.6]; };
const fills = () => { const v = box('.viewport'); return Math.abs(v.left) < 1 && Math.abs(v.right - innerWidth) < 1 && Math.abs(v.top) < 1 && Math.abs(v.bottom - box('.status-bar').top) < 1; };
const reset = () => { if (!seen(SIDE)) $('[data-pane="toggle-sidebar"]').click(); if (!seen(BAR)) $('[data-pane="toggle-top-menu"]').click(); };
/** Each edge's drawer opens under the mouse without changing the graphics area, and closes behind it. */
const drawer = async (q, x, y) => {
  const before = JSON.stringify(box('.viewport'));
  await moved(x, y);
  const open = seen(q), same = JSON.stringify(box('.viewport')) === before;
  const b = box(q);
  await moved(b.left + b.width / 2, b.top + Math.min(b.height / 2, 60));
  const stays = seen(q);
  await moved(...middle());
  return { open, same, stays, closed: !seen(q), pass: open && same && stays && !seen(q) };
};

M.run = async () => {
  await step('1 a part: F9, F10 and the buttons hide and bring back each pane; the graphics area takes the room', async () => {
    H.ready();
    reset();
    await H.project({ '定位板.3dbx': `${H.GOLDEN}locating-plate.3dbx`, 'V型塊.3dbx': `${H.GOLDEN}v-block.3dbx` });
    await H.open('定位板.3dbx');
    await H.waitFor(() => store.getState().result?.mesh && !store.getState().rebuilding, 20000, 'the plate');
    const shown = seen(SIDE) && seen(BAR);
    await key('F9');
    const side = !seen(SIDE) && seen(BAR) && box('.viewport').left < 1;
    await key('F10', { shiftKey: true });
    const kept = seen(BAR);
    await key('F10');
    const both = !seen(BAR) && fills() && localStorage.getItem('3db.hiddenPanes') === 'sidebar,menu';
    await press('maximize-view');
    const back = seen(SIDE) && seen(BAR) && localStorage.getItem('3db.hiddenPanes') === null;
    await press('maximize-view');
    return { pass: shown && side && kept && both && back && fills(), shown, side, kept, both, back, view: box('.viewport') };
  });
  await step('2 the drawers: the sidebar at the left edge, the menu at the top edge; neither while a button is held', async () => {
    const left = await drawer(SIDE, 1, innerHeight / 2);
    const top = await drawer(BAR, innerWidth / 2, 1);
    await moved(1, innerHeight / 2, 1);
    await moved(innerWidth / 2, 1, 4);
    const dragging = !seen(SIDE) && !seen(BAR);
    await moved(...middle());
    return { pass: left.pass && top.pass && dragging, left, top, dragging };
  });
  await step('3 a drawer stays while a value is typed in it or its menu is open, and a press in the view closes it', async () => {
    await moved(1, innerHeight / 2);
    $(`${SIDE} input`).focus();
    await moved(...middle());
    const typing = seen(SIDE);
    $('.viewport-canvas').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 1, buttons: 4 }));
    await H.wait(100);
    const pressed = !seen(SIDE);
    window.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse', button: 1 }));
    await moved(innerWidth / 2, 1);
    $('[data-menu="file"] > .tab').click();
    await moved(...middle());
    const menuOpen = seen(BAR) && seen('[data-menu="file"] .menu-panel');
    await key('Escape');
    await moved(...middle().map((v) => v + 5));
    return { pass: typing && pressed && menuOpen && !seen(BAR), typing, pressed, menuOpen, barClosed: !seen(BAR) };
  });
  await step('4 the right-click menu of the view shows the sidebar, and hides it', async () => {
    const choose = async () => {
      const r = box('.viewport-canvas');
      $('canvas').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: r.right - 25, clientY: r.bottom - 50 }));
      const item = await H.waitFor(() => $('[data-graphics-menu] [data-action="toggle-sidebar"]'), 3000, 'the menu');
      const text = item.textContent;
      item.click();
      await H.wait(150);
      return text;
    };
    const a = await choose(), shown = seen(SIDE), b = await choose();
    return { pass: a === '顯示側邊欄' && shown && b === '隱藏側邊欄' && !seen(SIDE), a, shown, b };
  });
  await step('5 Ctrl+K finds commands while the menu is hidden', async () => {
    await key('k', { ctrlKey: true });
    const open = seen('.command-search');
    $('.command-search-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await H.wait(150);
    return { pass: open && !seen('.command-search') && !seen(BAR), open };
  });
  await step('6 a sketch: nothing comes back, and the corner of the view ends it', async () => {
    const id = store.getState().doc.features.find((f) => f.type === 'sketch').id;
    store.beginEdit(id);
    await H.waitFor(() => store.getState().editing?.kind === 'sketch', 5000, 'the sketch');
    await H.wait(200);
    const full = fills() && !seen(SIDE) && !seen(BAR), corner = seen('.confirm-corner .pm-cancel');
    $('.confirm-corner .pm-cancel').click();
    await H.waitFor(() => !store.getState().editing, 5000, 'the sketch to end');
    return { pass: full && corner, full, corner };
  });
  await step('7 an assembly: 結合 brings the sidebar back for as long as it is open', async () => {
    await press('toggle-top-menu');
    await H.action('檔案', '新組合件');
    if (store.getState().folderRequest) await H.modalButton('選擇資料夾…');
    await H.insert('定位板.3dbx');
    await H.insert('V型塊.3dbx', [0.5, 0.2]);
    await H.loaded();
    await H.wait(200);
    const before = !seen(SIDE);
    store.assembly.startMate();
    await H.wait(200);
    const during = seen(SIDE);
    store.assembly.cancelMate();
    await H.wait(200);
    const after = !seen(SIDE);
    await press('toggle-top-menu');
    return { pass: before && during && after && fills(), before, during, after, view: box('.viewport') };
  });
  await step('8 a drawing: both sides go, the fitted sheet fills the new room, the palette is the drawer at the right', async () => {
    reset();
    await H.wait(150);
    await H.action('檔案', '新零件'); // put the assembly away
    if ([...document.querySelectorAll('.modal button')].some((b) => b.textContent === '不儲存')) await H.modalButton('不儲存');
    await H.open('定位板.3dbx');
    await H.newDrawing(['top']);
    await H.waitFor(() => store.getState().drw.doc.pages[0].views.length === 1, 30000, 'the view');
    await H.wait(500);
    const paper = () => new DOMMatrix(getComputedStyle($('.drawing-stage')).transform).a;
    const had = seen(SIDE) && seen(PALETTE), small = paper();
    await press('maximize-view');
    await H.wait(200);
    const gone = !seen(SIDE) && !seen(PALETTE) && fills(), large = paper();
    const right = await drawer(PALETTE, innerWidth - 2, innerHeight / 2);
    const left = await drawer(SIDE, 1, innerHeight / 2);
    await press('maximize-view');
    return { pass: had && gone && large > small * 1.05 && right.pass && left.pass && seen(SIDE) && seen(PALETTE) && seen(BAR), had, gone, small, large, right, left };
  });
  reset();
  return { name: 'hidden panes', steps, pass: steps.every((s) => s.pass) };
};
