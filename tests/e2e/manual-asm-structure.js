// Changing what an assembly is made of (ADR 0340): a sub-assembly dissolved, parts moved out of one and into it (its file written with the assembly, not before),
// another file for the chosen components only, copies with their mates, and a part inside a sub-assembly edited in place.
//   await __asmStructure.run();   // -> { name, steps: [{ name, pass }], pass }
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase3-subassembly.js?` + Date.now());
const H = window.__ui2, { store } = H;
const M = (window.__asmStructure = {});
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

const io = await import(`${root}packages/io/src/index.ts`);
const model = await import(`${root}packages/model/src/index.ts`);
const SUB = '組件/定位組.3dba';
const key = async (k) => { window.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); await H.wait(150); };
const onDisk = async () => (await io.readDocumentFile(await H.readAt(SUB))).doc;
const settled = () => H.waitFor(() => H.asm().solution && !store.assembly.solvePending && [...H.asm().files.values()].every((f) => f.status === 'ok'), 20000, 'the assembly to settle');
/** Every part by its file and where it is. */
const places = (only = () => true) => store.assembly.leaves().filter(only).map((l) => `${l.file} ${l.pose.position.map((v) => (Math.round(v * 1e4) / 1e4 + 0).toFixed(3)).join()}`).sort();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const broken = () => [...H.asm().solution.mates].filter(([, m]) => m.status !== 'ok').map(([id, m]) => `${id} ${m.status}`);
const choose = async (id, action) => {
  row2(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 150, clientY: 300 }));
  await H.wait(150);
  for (const a of [action].flat()) {
    const li = document.querySelector(`.context-menu li[data-action="${a}"]`);
    if (!li) throw new Error(`no ${a} in ${[...document.querySelectorAll('.context-menu li')].map((x) => x.textContent)}`);
    await click(li);
  }
};
const pressIn = async (selector) => { const el = document.querySelector(selector); if (!el) throw new Error(`no ${selector}`); await click(el); };
const save = async () => { await store.save(); await H.wait(300); };
const notice = () => store.getState().notice?.text ?? '';

M.run = async () => {
  let start, text;
  await step('1 dissolved: the parts and the mates are in this assembly, nothing moves, the file is as it was, one undo gives it back', async () => {
    H.ready();
    await window.__sub.open();
    await settled();
    start = places();
    text = JSON.stringify(await onDisk());
    await choose('s1', 'dissolve-sub-assembly');
    await settled();
    const r = { n: H.asm().doc.components.length, moved: !same(places(), start), broken: broken(), mates: H.asm().doc.mates.length, notice: notice(), chosen: rows().split(',').length };
    store.assembly.undo();
    await settled();
    return { ...r, back: H.asm().doc.components.length, pass: r.n === 4 && !r.moved && r.broken.length === 0 && r.mates === 9 && r.chosen === 3 && H.asm().doc.components.length === 2 && same(places(), start) && JSON.stringify(await onDisk()) === text };
  });
  await step('2 moved out: it says which file changes and how many uses; cancelled nothing changes; done, the part stays and the other use loses it', async () => {
    await expand('s0');
    await choose('s0/pa', 'move-out');
    const said = document.querySelector('[data-restructure="out"]')?.textContent ?? '';
    await window.__shot?.('asks');
    await pressIn('[data-action="cancel-restructure"]');
    const untouched = H.asm().doc.components.length === 2 && !H.asm().dirty;
    await choose('s0/pa', 'move-out');
    await pressIn('[data-action="confirm-restructure"]');
    await settled();
    const mine = (l) => l.top !== 's1';
    const now = { n: H.asm().doc.components.length, all: places().length, broken: broken(), dirty: H.asm().dirty, disk: (await onDisk()).components.length };
    const kept = places(mine);
    return { said, untouched, now, kept, pass: said.includes(SUB) && said.includes('2 次') && untouched && now.n === 3 && now.all === 5 && kept.length === 3 && kept.every((p) => start.includes(p)) && now.broken.length === 0 && now.dirty && now.disk === 3 };
  });
  await step('3 saving writes both files; undone and saved again, both are as they were', async () => {
    await save();
    const written = (await onDisk()).components.length;
    const clean = !H.asm().dirty;
    store.assembly.undo();
    await settled();
    const back = { all: same(places(), start), dirty: H.asm().dirty };
    await save();
    const doc = await onDisk();
    store.assembly.redo();
    await settled();
    const again = H.asm().doc.components.length;
    return { written, clean, back, again, pass: written === 2 && clean && back.all && back.dirty && JSON.stringify(doc) === text && again === 3 && places().length === 5 };
  });
  await step('4 moved into the sub-assembly again: every part is back, the mates with it; saved and opened again it is the same', async () => {
    const pin = H.asm().doc.components.find((c) => c.id !== 's0' && c.id !== 's1').id;
    await choose(pin, ['move-into', 'move-into-s0']);
    await pressIn('[data-action="confirm-restructure"]');
    await settled();
    const now = { n: H.asm().doc.components.length, parts: places().length, s0: places((l) => l.top === 's0'), broken: broken(), mates: H.asm().doc.mates.length };
    await save();
    await H.open('夾具.3dba');
    await settled();
    const s0 = places((l) => l.top === 's0');
    return { now, s0, pass: now.n === 2 && now.parts === 6 && now.mates === 3 && now.broken.length === 0 && now.s0.every((p) => start.includes(p)) && same(s0, now.s0) && broken().length === 0 && (await onDisk()).mates.length === 6 };
  });
  await step('5 a file changed by something else meanwhile is not written over, and the assembly is not saved without it', async () => {
    const before = await H.readAt('夾具.3dba');
    await expand('s0');
    await choose('s0/pb', 'move-out');
    await pressIn('[data-action="confirm-restructure"]');
    await settled();
    const other = { ...(await onDisk()), properties: { note: 'changed elsewhere' } };
    await H.wait(20);
    await H.writeAt(SUB, await io.writeAssemblyFile(other));
    await save();
    const said = notice();
    const held = same([...before], [...(await H.readAt('夾具.3dba'))]) && (await onDisk()).properties.note === 'changed elsewhere';
    store.assembly.undo();
    await settled();
    return { said, held, dirty: H.asm().dirty, pass: said.includes('沒有儲存') && held && !H.asm().dirty };
  });
  await step('6 another file for the chosen one only', async () => {
    await window.__sub.open();
    await settled();
    await H.writeAt('組件/另一組.3dba', await H.readAt(SUB));
    H.next.open = '組件/另一組.3dba';
    await choose('s1', 'replace-components');
    await H.waitFor(() => H.asm().doc.files.length === 2, 8000, 'the other file').catch(() => {});
    await settled();
    const paths = H.asm().doc.components.map((c) => store.assembly.componentPath(c.id));
    const r = { paths, broken: broken(), same: same(places(), start), notice: notice() };
    store.assembly.undo();
    await settled();
    return { ...r, pass: same(paths, [SUB, '組件/另一組.3dba']) && r.broken.length === 0 && r.same };
  });
  await step('7 copied with its mates: the other hole picked for one of them, and the copy goes there', async () => {
    store.assembly.dissolve('s0');
    await settled();
    const pins = H.asm().doc.components.filter((c) => store.assembly.componentPath(c.id)?.includes('削邊銷')).map((c) => c.id);
    const plate = H.asm().doc.components.find((c) => store.assembly.componentPath(c.id)?.includes('定位板')).id;
    const round = H.asm().doc.mates.find((m) => m.type === 'concentric' && m.b.component === pins[0]);
    const target = { component: 's1', path: ['p1'], ref: round.a.ref };
    store.assembly.select(pins[0]);
    await H.wait(150);
    await choose(pins[0], 'copy-with-mates');
    const offered = [...document.querySelectorAll('[data-copy-mate]')].length;
    await pressIn(`[data-copy-mate="${round.id}"] [data-action="pickCopyMate"]`);
    store.assembly.pickElement({ component: plate, ref: { kind: 'datum', name: 'plane:top' } });
    await H.wait(150);
    const refused = !!H.asm().copy.picking && notice().includes('同一類');
    store.assembly.pickElement(target);
    await H.wait(150);
    await window.__shot?.('the panel');
    await pressIn('[data-action="applyCopyMates"]');
    await settled();
    const made = H.asm().doc.components.at(-1);
    const at = store.assembly.poseOf(made.id).position, was = store.assembly.poseOf(pins[0]).position;
    return { offered, refused, at, was, broken: broken(), pass: offered === 3 && refused && !H.asm().copy && Math.abs(at[0] - was[0] - 120) < 1e-4 && Math.abs(at[1] - was[1]) < 1e-4 && broken().length === 0 && !made.fixed };
  });
  await step('8 Esc leaves the panel, and the keys of the assembly do nothing meanwhile', async () => {
    const n = H.asm().doc.components.length;
    await choose('s1', 'copy-with-mates');
    await key('Delete');
    const open = !!H.asm().copy && !H.asm().confirmDelete;
    await key('Escape');
    return { open, pass: open && !H.asm().copy && H.asm().doc.components.length === n };
  });
  await step('9 a part inside a sub-assembly edited here: the assembly stays, the others are shown round it, and both uses follow the change', async () => {
    while (H.asm().dirty && H.asm().canUndo) store.assembly.undo(); // nothing to be asked about
    await settled();
    await window.__sub.open();
    await settled();
    await expand('s1');
    await choose('s1/pa', 'edit-inner');
    await H.waitFor(() => store.getState().editingPart && store.getState().result?.mesh, 20000, 'the part to edit');
    const edit = store.getState().editingPart;
    const others = store.contextParts();
    const asm = store.getState().active;
    const own = store.assembly.settledLeaves().find((l) => l.id === 's1/pa');
    const plate = store.assembly.settledLeaves().find((l) => l.id === 's1/p1');
    const want = model.relativePose(own.pose, plate.pose).position;
    const got = others.find((p) => p.id === 's1/p1')?.pose.position ?? [];
    const keys = store.assembly.leaves().filter((l) => l.file.includes('削邊銷')).map((l) => l.key);
    const doc = store.getState().doc;
    const sketch = doc.features.find((f) => f.type === 'sketch' && f.constraints.some((c) => c.value !== undefined));
    store.execute({ type: 'renameFeature', featureId: sketch.id, name: 'changed in place' });
    await store.save();
    await H.wait(300);
    await window.__shot?.('edited in place');
    store.finishPartEdit();
    await H.waitFor(() => !store.getState().editingPart, 10000, 'the assembly again');
    await settled();
    const after = store.assembly.leaves().filter((l) => l.file.includes('削邊銷')).map((l) => l.key);
    return { edit, asm, n: others.length, problems: [...new Set(others.map((p) => p.problem))], want, got, pass: edit.componentId === 's1' && edit.inner.join() === 'pa' && asm === 'assembly' && others.length === 5 && others.every((p) => p.problem === 'samePart' || p.problem === 'editedInside') && want.every((v, i) => Math.abs(v - got[i]) < 1e-9) && after.length === 4 && after.every((k) => !keys.includes(k)) && same(places(), start) };
  });
  return { name: 'asm-structure', steps, pass: steps.every((s) => s.pass) };
};
