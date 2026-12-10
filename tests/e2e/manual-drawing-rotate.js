// ADR 0280: turning an axonometric view by hand. A chosen isometric view has a handle at its upper right corner; dragged, the view is previewed from the
// part's mesh without a projection, and when it is let go the exact lines are asked for once and the turn is one step of undo. Shift turns it in the sheet.
// The right-click menu takes the turn back. The orthographic views and a locked view have no handle, and the properties panel no longer has the angle
// controls. Replayed in the app's page (http://127.0.0.1:5391, 1280×720; `npm run verify:ui` does it). Not a Vitest test.
//
//   await import('/@fs/<checkout>/tests/e2e/manual-drawing-rotate.js?' + Date.now());   // in a freshly loaded page
//   await __manualDrawingRotate.run();   // -> { name, steps: [{ name, pass }], pass }

const here = new URL(import.meta.url).pathname;
const root = here.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const M = (window.__manualDrawingRotate = {});

const steps = [];
const step = async (name, fn) => {
  let r;
  try {
    r = await fn();
  } catch (e) {
    r = { pass: false, error: String(e?.message ?? e) };
  }
  await window.__shot?.(name);
  steps.push({ name, pass: r?.pass === true, detail: r?.pass === true ? undefined : r });
  return r;
};
const drw = () => store.getState().drw;
const page = () => H.page(drw()?.doc);
const d = () => store.drawingStore;
const placed = (id) => d().scene().placed.get(id);
const view = (id) => page().views.find((v) => v.id === id);
const canvas = () => document.querySelector('[data-drawing-canvas]');
const handle = () => document.querySelector('[data-rotate-handle]');
const preview = () => document.querySelector('[data-rotate-preview]');
const toClient = ([x, y]) => {
  const r = document.querySelector('[data-svg] svg').getBoundingClientRect();
  return [r.left + (x / 420) * r.width, r.top + ((297 - y) / 297) * r.height];
};
const send = (target, type, [clientX, clientY], init = {}) => {
  target.dispatchEvent(new PointerEvent(type, { clientX, clientY, bubbles: true, cancelable: true, pointerId: 53, button: 0, buttons: type === 'pointerup' ? 0 : 1, ...init }));
};
const click = async (at) => {
  const c = toClient(at);
  send(canvas(), 'pointerdown', c);
  await H.wait(60);
  send(canvas(), 'pointerup', c);
  await H.wait(200);
};
const middleOf = (el) => {
  const r = el.getBoundingClientRect();
  return [r.left + r.width / 2, r.top + r.height / 2];
};
/** Takes hold of the handle and moves the pointer by (dx, dy) screen px in steps; the pointer is still down when it returns. */
const take = async (dx, dy, init = {}) => {
  const from = middleOf(handle());
  send(handle(), 'pointerdown', from, init);
  await H.wait(60);
  for (let i = 1; i <= 8; i++) {
    send(canvas(), 'pointermove', [from[0] + (dx * i) / 8, from[1] + (dy * i) / 8], init);
    await H.wait(30);
  }
  return [from[0] + dx, from[1] + dy];
};
const letGo = async (at) => {
  send(canvas(), 'pointerup', at);
  await H.wait(300);
};
const painted = (el) => {
  const data = el.getContext('2d').getImageData(0, 0, el.width, el.height).data;
  let n = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i]) n++;
  return n;
};
const near = (a, b) => Math.abs(a - b) <= 0.15;
const size = (id) => {
  const box = drw().lines.get(id)?.box;
  return box ? [box.max[0] - box.min[0], box.max[1] - box.min[1]] : null;
};
const settled = async (id) => H.waitFor(() => !preview() && !drw().computing && drw().lines.get(id), 30000, 'the lines of the turned view');

M.run = async () => {
  let iso, front;
  const calls = [];
  /** How long a projection is held back, ms: as a part whose hidden-line removal is slow. */
  let hold = 0;

  await step('1 an isometric view chosen has the turn handle; the panel keeps the scale and has no angle controls', async () => {
    H.ready();
    await H.project({ '定位板.3dbx': `${H.GOLDEN}locating-plate.3dbx` });
    await H.open('定位板.3dbx');
    await H.waitFor(() => store.getState().result?.mesh, 20000, 'the part');
    await H.newDrawing();
    await H.waitFor(() => drw() && page()?.views.length === 3 && [...drw().lines.values()].filter(Boolean).length === 3, 30000, 'the three views');
    front = page().views.find((v) => v.direction === 'front').id;
    iso = d().placeModelView(view(front).source, 'isometric', [330, 215]);
    d().setTool(null);
    await H.waitFor(() => drw().lines.get(iso) && !drw().computing, 30000, 'the isometric');
    await H.wait(300);
    const real = d().host.api;
    d().host.api = new Proxy({}, { get: (_, key) => async (...args) => {
      calls.push(key);
      if (key === 'drawingViews') await H.wait(hold);
      return real[key](...args);
    } });
    await click(placed(front).at);
    const noneOnFront = !handle();
    await click(placed(iso).at);
    const offered = !!handle();
    const panel = document.querySelector('[data-drawing-panel]');
    const gone = !panel.querySelector('[data-section="viewOrientation"], [data-field="viewAzimuth"], [data-preset-orientation], input[type="range"]');
    const scale = !!panel.querySelector('[data-field="viewScale"]');
    return { pass: noneOnFront && offered && gone && scale && drw().selected === iso, noneOnFront, offered, gone, scale };
  });

  await step('2 a press on the handle that goes nowhere changes nothing', async () => {
    const before = d().history.doc;
    const at = await take(0, 0);
    await letGo(at);
    return { pass: d().history.doc === before && view(iso).orientation === undefined && !preview() };
  });

  let wasSize;
  await step('3 dragged: a painted preview follows the pointer, the document and the projection wait', async () => {
    wasSize = size(iso);
    calls.length = 0;
    const at = await take(80, 30);
    await H.waitFor(() => preview() && preview().width > 1 && painted(preview()) > 500, 10000, 'the preview');
    const first = preview().dataset.drawn;
    send(canvas(), 'pointermove', [at[0] + 40, at[1]]);
    await H.wait(120);
    const followed = preview().dataset.drawn !== first;
    const readout = document.querySelector('[data-rotate-readout]')?.textContent ?? '';
    const waiting = view(iso).orientation === undefined && !calls.includes('drawingViews');
    await window.__shot?.('3 mid-drag');
    send(canvas(), 'pointermove', at);
    await H.wait(60);
    M.at = at;
    return { pass: followed && waiting && readout.includes('°'), followed, waiting, readout, calls };
  });

  let turnedTo;
  await step('4 let go: the angles are those of the pointer’s travel, the exact lines are asked for once, and the preview gives way to them', async () => {
    hold = 1500;
    await letGo(M.at);
    turnedTo = view(iso).orientation;
    // the projection has not come: the preview stays rather than the lines of the old direction
    const stays = !!preview() && painted(preview()) > 500;
    await settled(iso);
    hold = 0;
    const asked = calls.filter((c) => c === 'drawingViews').length;
    const now = size(iso);
    const changed = Math.hypot(now[0] - wasSize[0], now[1] - wasSize[1]) > 0.5;
    // from the standard isometric (45°, 35.3°): 80 px right and 30 px down at half a degree a pixel
    const right = near(turnedTo?.azimuth, 5) && near(turnedTo?.elevation, 50.3) && near(turnedTo?.roll ?? 0, 0);
    return { pass: right && stays && asked === 1 && changed, turnedTo, stays, asked, changed };
  });

  await step('5 one turn is one step of undo, and redo puts it back', async () => {
    d().undo();
    await H.wait(200);
    const back = view(iso)?.orientation === undefined && !!view(iso);
    d().redo();
    await H.wait(200);
    await settled(iso);
    return { pass: back && JSON.stringify(view(iso).orientation) === JSON.stringify(turnedTo), back };
  });

  await step('6 Shift and the handle turn it in the sheet only', async () => {
    d().select(iso);
    await H.wait(150);
    const at = await take(-60, 60, { shiftKey: true });
    await letGo(at);
    await settled(iso);
    const now = view(iso).orientation;
    return { pass: now.azimuth === turnedTo.azimuth && now.elevation === turnedTo.elevation && Math.abs(now.roll) > 5, now };
  });

  await step('7 the right-click menu takes the turn back, in one step of undo; a view not turned is not offered it', async () => {
    const menu = async (id) => {
      d().clearSelection();
      const c = toClient(placed(id).at);
      send(canvas(), 'pointerdown', c, { button: 2, buttons: 2 });
      send(canvas(), 'pointerup', c, { button: 2 });
      await H.waitFor(() => document.querySelector(`[data-view-menu="${id}"]`), 5000, 'the menu');
      return document.querySelector('[data-view-menu] [data-action="menuResetOrientation"]');
    };
    const none = !(await menu(front));
    window.dispatchEvent(new PointerEvent('pointerdown'));
    await H.wait(150);
    const item = await menu(iso);
    const offered = !!item;
    const had = JSON.stringify(view(iso).orientation);
    item?.click();
    await H.wait(200);
    const reset = view(iso).orientation === undefined;
    d().undo();
    await H.wait(200);
    return { pass: none && offered && reset && JSON.stringify(view(iso).orientation) === had, none, offered, reset };
  });

  await step('8 a locked isometric has no handle', async () => {
    d().select(iso);
    await H.wait(150);
    const before = !!handle();
    d().lockView(iso);
    await H.wait(200);
    const locked = !handle();
    d().unlockView(iso);
    await H.wait(200);
    return { pass: before && locked && !!handle(), before, locked };
  });

  return { name: 'drawing-rotate', steps, pass: steps.every((s) => s.pass) };
};
