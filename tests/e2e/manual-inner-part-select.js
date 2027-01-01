// A part inside a sub-assembly chosen in the FeatureManager or in the view (ADR 0047): its row and that part alone are marked, no command works on the whole sub-assembly
// instead, and its right-click menu opens the part or the sub-assembly it is in, with the way back.
//   await __innerPart.run();   // -> { name, steps: [{ name, pass }], pass }
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase3-subassembly.js?` + Date.now());
const H = window.__ui2, { store } = H;
const M = (window.__innerPart = {});
const steps = [];
const step = async (name, fn) => {
  let r;
  try { r = await fn(); } catch (e) { r = { pass: false, error: String(e?.message ?? e) }; }
  await window.__shot?.(name);
  steps.push({ name, pass: r?.pass === true, detail: r?.pass === true ? undefined : r });
};
const color = (i) => i.body.material.color.getHex();
/** What a part is drawn in with nothing chosen (the stylesheet decides it). */
let plain = null;
/** The instances drawn in another color than that: what the user sees as chosen. */
const marked = () => [...store.viewer.instances].filter(([, i]) => color(i) !== plain).map(([k]) => k).sort().join();
const row = (id) => document.querySelector(`[data-inner-component="${id}"]`);
const rows = () => [...document.querySelectorAll('.feature-tree .tree-row.selected')].map((r) => r.dataset.innerComponent ?? r.dataset.componentRow).join();
const expand = async (id) => { if (!row(`${id}/p1`)) document.querySelector(`[data-twisty="${id}"]`).click(); await H.wait(150); };
const click = async (el) => { el.click(); await H.wait(150); };
const menu = async (id) => { row(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 150, clientY: 300 })); await H.wait(150); return [...document.querySelectorAll('[data-inner-menu] li[data-action]')]; };
const back = async () => {
  await H.waitFor(() => document.querySelector('[data-action="returnBack"]'), 10000, 'the way back');
  await click(document.querySelector('[data-action="returnBack"]'));
  await H.waitFor(() => H.asm()?.doc.components.some((c) => c.id === 's1') && H.asm().solution && store.viewer.instances.size === 6, 20000, 'the assembly again');
  await expand('s0');
};

const mouse = (type, x, y, extra = {}) => H.canvas().dispatchEvent(new (type === 'click' || type === 'contextmenu' ? MouseEvent : PointerEvent)(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, button: 0, buttons: 0, ...extra }));
const press = async (x, y, extra = {}) => { mouse('pointerdown', x, y, { buttons: 1, ...extra }); mouse('pointerup', x, y, extra); mouse('click', x, y, extra); await H.wait(150); };
const empty = () => { const r = H.rect(); return [r.left + 20, r.top + r.height * 0.6]; };
/** A place on the screen where that part is in front: found by asking the viewer what is there. */
const over = (key) => {
  const r = H.rect();
  for (let y = r.top + 60; y < r.bottom - 60; y += 4) for (let x = r.left + 20; x < r.right - 20; x += 4) {
    const at = (dx, dy) => store.viewer.componentHit(x + dx, y + dy)?.face?.key === key;
    if (document.elementFromPoint(x, y) === H.canvas() && at(0, 0) && at(3, 0) && at(-3, 0) && at(0, 3) && at(0, -3)) return [x, y];
  }
  throw new Error(`${key} is nowhere in front`);
};

M.run = async () => {
  await step('1 a click marks the row and that part alone', async () => {
    H.ready();
    await window.__sub.open();
    await expand('s0');
    await expand('s1');
    const before = new Set([...store.viewer.instances.values()].map(color));
    if (before.size !== 1) return { before: [...before], pass: false };
    [plain] = before;
    await click(row('s0/pa'));
    const one = { rows: rows(), marked: marked() };
    await click(row('s1/pa')); // the same part file, in the other use of the sub-assembly
    const other = { rows: rows(), marked: marked() };
    return { one, other, pass: one.rows === 's0/pa' && one.marked === 's0/pa' && other.rows === 's1/pa' && other.marked === 's1/pa' };
  });
  await step('2 Delete does nothing to the sub-assembly; Esc clears; the sub-assembly row still marks all of it', async () => {
    await click(row('s0/pa'));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await H.wait(150);
    const kept = H.asm().doc.components.length === 2 && !H.asm().confirmDelete;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await H.wait(150);
    const cleared = rows() === '' && marked() === '';
    await click(row('s0/pa'));
    await click(document.querySelector('[data-component-row="s1"]'));
    const whole = marked();
    return { kept, cleared, whole, rows: rows(), pass: kept && cleared && rows() === 's1' && whole === 's1/p1,s1/pa,s1/pb' };
  });
  await step('3 the right-click menu opens the part, and the way back returns', async () => {
    const items = await menu('s0/pa');
    const labels = items.map((b) => b.textContent);
    const chosen = rows();
    await click(items[0]);
    await H.waitFor(() => store.getState().active === 'part' && store.getState().fileName === '削邊銷.3dbx', 15000, 'the part');
    const alone = store.getState().editingPart === null;
    await back();
    return { labels, chosen, alone, pass: labels.at(-1).includes('選取次組合件「定位組<1>」') && labels[1].includes('定位組<1>') && chosen === 's0/pa' && alone };
  });
  await step('4 ... and the sub-assembly it is in', async () => {
    await click((await menu('s0/pa'))[1]);
    await H.waitFor(() => H.asm()?.doc.components.some((c) => c.id === 'pa'), 15000, 'the sub-assembly');
    const name = H.asm().fileName;
    await back();
    return { name, pass: name === '定位組.3dba' };
  });
  await step('5 in the view: the pointer lights one part, a click chooses it and opens the tree to its row; Ctrl-click lets it go', async () => {
    document.querySelector('[data-twisty="s0"]').click(); // closed: the click has to open it
    store.assembly.select(null);
    await H.wait(150);
    const [x, y] = over('s0/pa');
    mouse('pointermove', x, y);
    await H.wait(100);
    const hover = marked();
    const hint = document.querySelector('.pick-hint')?.textContent ?? '';
    await press(x, y);
    mouse('pointermove', ...empty());
    await H.wait(150);
    const clicked = { rows: rows(), marked: marked() };
    await press(x, y, { ctrlKey: true });
    mouse('pointermove', ...empty());
    await H.wait(150);
    const ctrl = { rows: rows(), marked: marked() };
    return { hover, hint, clicked, ctrl, pass: hover === 's0/pa' && hint.includes('削邊銷<1>') && clicked.rows === 's0/pa' && clicked.marked === 's0/pa' && ctrl.rows === '' && ctrl.marked === '' };
  });
  await step('6 in the view: the right-click menu of the part selects the sub-assembly; right-clicked again, that has its own menu', async () => {
    store.assembly.select(null);
    await H.wait(100);
    const [x, y] = over('s0/pa');
    const right = async () => { mouse('contextmenu', x, y, { button: 2 }); await H.wait(150); };
    await right();
    const chosen = rows();
    const pick = document.querySelector('[data-inner-menu] [data-action="select-sub-assembly"]');
    await click(pick);
    const whole = rows();
    await right();
    const menuOf = document.querySelector('[data-component-menu]')?.dataset.componentMenu;
    const hide = !!document.querySelector('[data-component-menu] [data-action="hide-component"]');
    window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    return { chosen, whole, menuOf, hide, pass: chosen === 's0/pa' && whole === 's0' && menuOf === 's0' && hide };
  });
  await step('7 a drag on the part still takes the whole sub-assembly; 移動零組件 picks whole components', async () => {
    store.assembly.select(null);
    store.assembly.setFixed(['s0'], false);
    await H.wait(1200);
    const [x, y] = over('s0/pa');
    const started = [];
    const start = store.assembly.startDrag;
    store.assembly.startDrag = (key) => { started.push(key); return false; };
    mouse('pointerdown', x, y, { buttons: 1 });
    mouse('pointermove', x + 12, y, { buttons: 1 });
    mouse('pointerup', x + 12, y);
    store.assembly.startDrag = start;
    await H.wait(150);
    store.assembly.startMove('move');
    await H.wait(200);
    await press(...over('s0/pa'));
    const moving = H.asm().selected;
    store.assembly.closeMove();
    store.assembly.undo(); // as it was opened, so the next step is not asked to save it
    await H.wait(300);
    return { started, moving, pass: started.join() === 's0' && moving === 's0' };
  });
  await step('8 a part inside one sub-assembly hidden and suppressed from here: only there, undone in one step, its file as it was', async () => {
    await window.__sub.open();
    await expand('s0');
    const file = async () => [...(await H.readAt('組件/定位組.3dba'))].join();
    const before = await file();
    const drawn = () => [...store.viewer.instances.keys()].sort().join();
    const pose = (id) => store.assembly.leaves().find((l) => l.id === id)?.pose.position.map((v) => v.toFixed(6)).join();
    const all = drawn();
    await click(row('s0/pa').querySelector('[data-eye]'));
    const hidden = drawn();
    const faded = row('s0/pa').className.includes('hidden-component');
    const listed = () => store.assembly.bom().flat.map((r) => `${r.name}:${r.qty}`).sort().join();
    const countHidden = listed();
    await click(document.querySelector('[data-action="show-hidden-components"]'));
    const shown = drawn();
    const pin = pose('s0/pb');
    await click((await menu('s0/p1')).find((b) => b.dataset.action === 'suppress-inner'));
    await H.waitFor(() => [...H.asm().solution.mates.values()].every((m) => m.status === 'suppressed'), 8000, 'its mates suppressed with it');
    const out = { drawn: drawn(), bom: listed(), pin: pose('s0/pb'), struck: row('s0/p1').className.includes('suppressed') };
    await H.save('夾具.3dba');
    const { buildAssemblySource } = await import('/src/state/assemblySource.ts');
    const say = (x) => String(x);
    const source = await buildAssemblySource(store.api, store.project, '夾具.3dba', { cycle: say, missing: say, notAssembly: say });
    const inDrawing = source.status === 'ok' && source.assembly.trees.s0.doc.components.filter((c) => c.suppressed).map((c) => c.id).join();
    const same = (await file()) === before;
    store.assembly.undo();
    await H.waitFor(() => [...H.asm().solution.mates.values()].every((m) => m.status === 'ok'), 8000, 'the mates again');
    return {
      all, hidden, faded, countHidden, shown, out, pin, inDrawing, status: source.status, same, undone: drawn(),
      pass: hidden === all.replace('s0/pa,', '') && faded && countHidden === ['定位板:2', '削邊銷:4'].sort().join() && shown === all && out.drawn === all.replace('s0/p1,', '') && out.bom === ['定位板:1', '削邊銷:4'].sort().join() && out.pin === pin && out.struck && inDrawing === 'p1' && same && drawn() === all,
    };
  });
  await step('9 Ctrl gathers parts of both sub-assemblies, in the view and the tree, with a whole one; the menu hides them all in one step; Delete does nothing', async () => {
    store.assembly.select(null);
    await expand('s0');
    await expand('s1');
    const ctrlRow = async (el) => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true })); await H.wait(150); };
    const drawn = () => [...store.viewer.instances.keys()].sort().join();
    const all = drawn();
    await press(...over('s0/pa'));
    await press(...over('s1/pa'), { ctrlKey: true });
    mouse('pointermove', ...empty());
    await H.wait(150);
    const view = { rows: rows(), marked: marked() };
    await ctrlRow(row('s0/pb'));
    await ctrlRow(row('s1/pa'));
    const tree = { rows: rows(), marked: marked() };
    await ctrlRow(document.querySelector('[data-component-row="s1"]'));
    const mixed = { rows: rows(), marked: marked() };
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await H.wait(150);
    const kept = H.asm().doc.components.length === 2 && !H.asm().confirmDelete;
    // the menu of the whole one in it is theirs as well, and keeps them
    const s1 = document.querySelector('[data-component-row="s1"]');
    s1.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 150, clientY: 300 }));
    await H.wait(150);
    const ofWhole = [...document.querySelectorAll('[data-component-menu] li[data-action]')].map((b) => b.dataset.action).join();
    window.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await H.wait(100);
    const items = await menu('s0/pa');
    const labels = items.map((b) => b.textContent);
    await click(items.find((b) => b.dataset.action === 'hide-selected'));
    const hidden = { drawn: drawn(), rows: rows() };
    store.assembly.undo();
    await H.wait(200);
    const undone = drawn();
    return {
      view, tree, mixed, kept, ofWhole, labels, hidden, undone,
      pass: view.rows === 's0/pa,s1/pa' && view.marked === 's0/pa,s1/pa' && tree.rows === 's0/pa,s0/pb' && tree.marked === 's0/pa,s0/pb'
        && mixed.rows === 's0/pa,s0/pb,s1' && mixed.marked === 's0/pa,s0/pb,s1/p1,s1/pa,s1/pb' && kept && ofWhole.startsWith('hide-selected,transparent-selected,suppress-selected,') && !ofWhole.includes('delete')
        && labels[0].includes('3') && hidden.drawn === 's0/p1' && hidden.rows === mixed.rows && undone === all,
    };
  });
  await step('10 a box: left to right takes the parts inside it, right to left the ones it touches; a whole sub-assembly is one component; Ctrl adds', async () => {
    store.assembly.select(null);
    await H.wait(150);
    const { transformPoint } = await import(`${root}packages/model/src/index.ts`);
    // where each part is on the screen, from its own mesh and place
    const spots = new Map(store.assembly.leaves().map((l) => {
      const p = store.assembly.buildOfLeaf(l).mesh.positions, out = [];
      for (let i = 0; i < p.length; i += 3) out.push(store.viewer.screenPoint(transformPoint(l.pose, p.slice(i, i + 3))));
      return [l.id, out];
    }));
    const bounds = (ids, by = 3) => { const q = ids.flatMap((id) => spots.get(id)); const [x, y] = [0, 1].map((k) => q.map((v) => v[k])); return [Math.min(...x) - by, Math.min(...y) - by, Math.max(...x) + by, Math.max(...y) + by]; };
    const inside = ([x0, y0, x1, y1]) => [...spots].filter(([, q]) => q.every(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1)).map(([id]) => id).sort().join();
    const drag = async ([x0, y0, x1, y1], back, extra = {}) => {
      const [from, to] = back ? [[x1, y1], [x0, y0]] : [[x0, y0], [x1, y1]];
      mouse('pointerdown', ...from, { buttons: 1, ...extra });
      mouse('pointermove', ...to, { buttons: 1, ...extra });
      mouse('pointerup', ...to, extra);
      await H.wait(150);
      return { rows: rows(), marked: marked(), selected: H.asm().selected };
    };
    const pin = bounds(['s0/pa']);
    const expected = inside(pin);
    const one = await drag(pin, false);
    const around = bounds(['s0/p1', 's0/pa', 's0/pb']);
    const taken = inside(around); // on the screen a part of the other one can be in the box too
    const whole = await drag(around, false);
    const all = await drag(bounds([...spots.keys()]), false);
    // right to left over the head of the pin: it and what is behind it, without all of the sub-assembly
    const [hx, hy] = over('s0/pa');
    store.assembly.select(null);
    const small = [hx - 3, hy - 3, hx + 3, hy + 3];
    // (a press on a part drags it, so such a small box is asked of the viewer and not dragged)
    const ask = (back) => store.viewer.elementsInBox(...(back ? [[small[2], small[3]], [small[0], small[1]]] : [[small[0], small[1]], [small[2], small[3]]]));
    const none = ask(false);
    const touched = ask(true);
    store.assembly.selectBox(touched.components, touched.parts);
    await H.wait(150);
    const crossing = { rows: rows(), marked: marked() };
    await click(row('s1/pa'));
    const added = await drag(pin, false, { ctrlKey: true });
    // with a part of it hidden, the sub-assembly is not taken as a whole: the hidden part is not chosen unseen
    store.assembly.setInnerState('s0', ['pb'], 'hidden', true);
    await H.wait(200);
    const two = bounds(['s0/p1', 's0/pa']);
    const inTwo = inside(two).replace('s0/pb,', '');
    const seen = await drag(two, false);
    store.assembly.undo();
    await H.wait(200);
    return {
      expected, one, taken, whole, all, none: none.parts, touched: [touched.components, touched.parts], crossing, added, inTwo, seen,
      pass: expected === 's0/pa' && one.rows === 's0/pa' && one.marked === 's0/pa' && one.selected === null
        && whole.rows.split(',')[0] === 's0' && whole.marked === taken && all.rows === 's0,s1' && none.parts.length + none.components.length === 0
        && touched.parts.includes('s0/pa') && !touched.components.includes('s0') && crossing.rows === touched.parts.slice().sort().join() && crossing.marked === crossing.rows
        && added.rows === 's0/pa,s1/pa' && inTwo.startsWith('s0/p1,s0/pa') && seen.rows === inTwo && seen.marked === inTwo,
    };
  });
  return { name: 'inner-part-select', steps, pass: steps.every((s) => s.pass) };
};
