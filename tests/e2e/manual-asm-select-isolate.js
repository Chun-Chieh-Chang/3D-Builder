// Gathering and showing components of an assembly the SolidWorks way (ADR 0339): Shift in the tree, Ctrl with a box, the ones behind, the ones of the same file,
// see-through parts inside a sub-assembly, and 「隔離」.
//   await __asmSelect.run();   // -> { name, steps: [{ name, pass }], pass }
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase3-subassembly.js?` + Date.now());
const H = window.__ui2, { store } = H;
const M = (window.__asmSelect = {});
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
const over = (key, behind = 1) => {
  const r = H.rect();
  for (let y = r.top + 60; y < r.bottom - 60; y += 4) for (let x = r.left + 20; x < r.right - 20; x += 4) {
    const at = (dx, dy) => store.viewer.componentHit(x + dx, y + dy)?.face?.key === key;
    if (document.elementFromPoint(x, y) === H.canvas() && at(0, 0) && at(3, 0) && at(-3, 0) && at(0, 3) && at(0, -3) && store.viewer.componentsAt(x, y).length >= behind) return [x, y];
  }
  throw new Error(`${key} is nowhere in front`);
};


const row2 = (id) => row(id) ?? document.querySelector(`[data-component-row="${id}"]`);
const tap = async (id, keys = {}) => { row2(id).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...keys })); await H.wait(150); };
const drawn = () => [...store.viewer.instances].filter(([, i]) => i.group.visible).map(([k]) => k).sort().join();
const ALL = 's0/p1,s0/pa,s0/pb,s1/p1,s1/pa,s1/pb';
const pressIn = async (selector) => { const el = document.querySelector(selector); if (!el) throw new Error(`no ${selector}`); await click(el); };
const key = async (k) => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await H.wait(150); };

M.run = async () => {
  await step('1 Shift in the tree takes the rows between, across sub-assemblies; Shift again from the same row; Ctrl+Shift adds', async () => {
    H.ready();
    await window.__sub.open();
    await expand('s0');
    await expand('s1');
    plain = color([...store.viewer.instances.values()][0]);
    const order = [...document.querySelectorAll('[data-inner-component], [data-component-row]')].map((r) => r.dataset.innerComponent ?? r.dataset.componentRow);
    const between = (a, b) => order.slice(order.indexOf(a), order.indexOf(b) + 1);
    const [first, last] = ['s0/pa', order.at(-1)];
    await tap(first);
    await tap(last, { shiftKey: true });
    const far = rows();
    const wanted = between(first, last).filter((id) => !id.startsWith('s1/')).join();
    const near = order[order.indexOf(first) + 1];
    await tap(near, { shiftKey: true });
    const shorter = rows();
    await tap('s1/p1', { ctrlKey: true });
    await tap('s1/pa', { shiftKey: true, ctrlKey: true });
    const added = rows();
    return { order, far, wanted, shorter, added, pass: far === wanted && wanted.includes('s1') && shorter === [first, near].join() && added === [...between(first, near), ...between('s1/p1', 's1/pa')].join() };
  });
  await step('2 Ctrl with a box turns over what is in it, Shift only adds', async () => {
    const v = store.viewer, r = H.rect();
    store.assembly.select(null);
    const box = async (keys) => {
      const a = [r.left + 4, r.top + r.height * 0.97], b = [r.right - 4, r.top + 4];
      mouse('pointerdown', ...a, { buttons: 1, ...keys });
      mouse('pointermove', ...b, { buttons: 1, ...keys });
      mouse('pointerup', ...b, keys);
      await H.wait(150);
    };
    v.fitAll();
    await H.wait(200);
    await tap('s0/pa');
    await box({ shiftKey: true });
    const shift = rows();
    await tap('s0/pa');
    await box({ ctrlKey: true });
    const ctrl = { rows: rows(), marked: marked() };
    return { shift, ctrl, pass: shift === 's0,s1' && ctrl.marked === ALL.replace('s0/pa,', '') && ctrl.rows.split(',').includes('s1') && !ctrl.rows.split(',').includes('s0/pa') };
  });
  await step('3 the right-click menu lists the components behind the one under the pointer, and chooses one of them', async () => {
    store.assembly.select(null);
    await H.wait(100);
    const [x, y] = over('s0/pa', 2);
    const under = store.viewer.componentsAt(x, y).map((f) => f.part ?? f.owner);
    mouse('contextmenu', x, y, { button: 2 });
    await H.wait(150);
    await pressIn('[data-inner-menu] [data-action="select-other"]');
    const lines = [...document.querySelectorAll('[data-inner-menu] li[data-action^="select-other-"]')];
    const names = lines.map((l) => l.textContent);
    if (under.length < 2) return { under, pass: false };
    await click(lines[1]);
    return { under, names, rows: rows(), pass: under[0] === 's0/pa' && names.length === under.length && names[0].includes('削邊銷<1>') && rows() === under[1] };
  });
  await step('4 選取相同: every use of the file, in both sub-assemblies, without the hidden ones', async () => {
    store.assembly.setInnerState('s1', ['pb'], 'hidden', true);
    await H.wait(200);
    await click((await menu('s0/pa')).find((b) => b.dataset.action === 'select-identical'));
    const same = rows();
    store.assembly.undo();
    await H.wait(200);
    return { same, pass: same === 's0/pa,s0/pb,s1/pa' };
  });
  await step('5 a part inside is made see-through alone, and back with one undo', async () => {
    await click((await menu('s0/p1')).find((b) => b.dataset.action === 'transparent-inner'));
    const see = [...store.viewer.instances].filter(([, i]) => i.body.material.transparent).map(([k]) => k).join();
    store.assembly.undo();
    await H.wait(200);
    const after = [...store.viewer.instances].filter(([, i]) => i.body.material.transparent).length;
    return { see, after, pass: see === 's0/p1' && after === 0 };
  });
  await step('6 隔離: only what is chosen is drawn and picked; the others see-through or as edges; the file is not changed; Esc twice ends it', async () => {
    const text = JSON.stringify(H.asm().doc);
    const spot = over('s0/p1');
    await tap('s0/pa');
    await tap('s1/p1', { ctrlKey: true });
    await click((await menu('s0/pa')).find((b) => b.dataset.action === 'isolate'));
    const only = drawn();
    const picked = store.viewer.componentsAt(...spot).map((f) => f.part ?? f.owner);
    await window.__shot?.('isolated');
    const select = document.querySelector('[data-field="isolate-others"]');
    const choose = async (v) => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, v); select.dispatchEvent(new Event('change', { bubbles: true })); await H.wait(200); };
    await choose('transparent');
    const see = [...store.viewer.instances].filter(([, i]) => i.body.material.transparent).map(([k]) => k).sort().join();
    await window.__shot?.('others see-through');
    await choose('wireframe');
    const edges = [...store.viewer.instances].filter(([, i]) => !i.body.material.colorWrite).map(([k]) => k).sort().join();
    await key('Escape');
    const still = !!H.asm().isolated && rows() === '';
    await key('Escape');
    const over4 = 's0/p1,s0/pb,s1/pa,s1/pb';
    return { only, picked, see, edges, still, end: drawn(), pass: only === 's0/pa,s1/p1' && !picked.includes('s0/p1') && see === over4 && edges === over4 && still && !H.asm().isolated && drawn() === ALL && JSON.stringify(H.asm().doc) === text && !document.querySelector('.isolate-bar') };
  });
  await step('7 what is hidden cannot be isolated, and it says so; an isolated component deleted ends it', async () => {
    store.assembly.setInnerState('s0', ['pa'], 'hidden', true);
    await H.wait(200);
    await tap('s0/pa');
    store.assembly.isolate();
    await H.wait(150);
    const refused = !H.asm().isolated && !!store.getState().notice?.text?.includes('隱藏');
    const notice = store.getState().notice;
    store.assembly.undo();
    await H.wait(200);
    await tap('s1');
    store.assembly.isolate();
    await H.wait(150);
    const whole = drawn();
    store.assembly.execute({ type: 'deleteComponents', componentIds: ['s1'] });
    await H.wait(300);
    const ended = !H.asm().isolated && drawn() === 's0/p1,s0/pa,s0/pb';
    store.assembly.undo();
    await H.wait(300);
    return { refused, notice, whole, ended, pass: refused && whole === 's1/p1,s1/pa,s1/pb' && ended && drawn() === ALL };
  });
  return { name: 'asm-select-isolate', steps, pass: steps.every((s) => s.pass) };
};
