// Flexible sub-assemblies (ADR 0342) and mechanical mates (ADR 0341) the way a person uses them: the component's menu, the mouse in the view, the PropertyManager.
//   await __asmFlexible.run();   // -> { name, steps: [{ name, pass }], pass }
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase3-subassembly.js?` + Date.now());
const H = window.__ui2, { store } = H;
const M = (window.__asmFlexible = {});
const io = await import(`${root}packages/io/src/index.ts`);
const model = await import(`${root}packages/model/src/index.ts`);
const steps = [];
const step = async (name, fn) => {
  let r;
  try { r = await fn(); } catch (e) { r = { pass: false, error: String(e?.message ?? e) }; }
  await window.__shot?.(name);
  steps.push({ name, pass: r?.pass === true, detail: r?.pass === true ? undefined : r });
};
const SUB = '組件/定位組.3dba';
const settled = () => H.waitFor(() => H.asm().solution && !store.assembly.solvePending && !H.asm().drag && [...H.asm().files.values()].every((f) => f.status === 'ok'), 20000, 'the assembly to settle');
const pose = (id) => store.assembly.leaves().find((l) => l.id === id).pose;
const all = () => Object.fromEntries(store.assembly.leaves().map((l) => [l.id, [...l.pose.position, ...l.pose.rotation]]));
/** The parts that are not where they were. */
const moved = (a, b) => Object.keys(a).filter((k) => a[k].some((v, i) => Math.abs(v - b[k][i]) > 1e-5)).sort().join();
const broken = () => [...H.asm().solution.mates].filter(([, m]) => m.status !== 'ok').map(([id, m]) => `${id} ${m.status}`);
const rowOf = (id) => document.querySelector(`[data-component-row="${id}"]`);
const menu = async (id) => {
  rowOf(id).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 150, clientY: 300 }));
  await H.wait(150);
  return [...document.querySelectorAll('.context-menu li[data-action]')];
};
const choose = async (id, action) => {
  const li = (await menu(id)).find((x) => x.dataset.action === action);
  if (!li) throw new Error(`no ${action}`);
  li.click();
  await H.wait(200);
};
const mouse = (type, x, y, extra = {}) => H.canvas().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, button: 0, buttons: 0, ...extra }));
/** A place on the screen where that part is in front. */
const over = (key) => {
  const r = H.rect();
  for (let y = r.top + 60; y < r.bottom - 60; y += 3) for (let x = r.left + 20; x < r.right - 20; x += 3) {
    const at = (dx, dy) => store.viewer.componentHit(x + dx, y + dy)?.face?.key === key;
    if (document.elementFromPoint(x, y) === H.canvas() && at(0, 0) && at(2, 0) && at(-2, 0) && at(0, 2) && at(0, -2)) return [x, y];
  }
  throw new Error(`${key} is nowhere in front`);
};
/** Presses on the part and pulls it by (dx, dy) pixels; what it did while held, then lets go. */
const pull = async (key, dx, dy) => {
  const [x, y] = over(key);
  mouse('pointerdown', x, y, { buttons: 1 });
  for (let i = 1; i <= 8; i++) { mouse('pointermove', x + (dx * i) / 8, y + (dy * i) / 8, { buttons: 1 }); await H.wait(60); }
  const held = !!H.asm().drag;
  await window.__shot?.('held');
  mouse('pointerup', x + dx, y + dy);
  await H.wait(200);
  await settled();
  return held;
};
const notice = () => store.getState().notice?.text ?? '';
/** How far something has turned about y (the axis of the pins) since `from` (degrees). */
const turned = (from, to) => { const r = model.relativePose({ position: [0, 0, 0], rotation: from }, { position: [0, 0, 0], rotation: to }).rotation; const d = (2 * Math.atan2(r[1], r[3]) * 180) / Math.PI; return d - 360 * Math.round(d / 360); };
const near = (a, b, eps) => Math.abs(a - b) <= eps;

M.run = async () => {
  let start, flexed;
  await step('1 a pin that is free in the file does not move on its own while the sub-assembly is rigid', async () => {
    H.ready();
    await window.__sub.open();
    await settled();
    const doc = (await io.readDocumentFile(await H.readAt(SUB))).doc;
    await H.writeAt(SUB, await io.writeAssemblyFile({ ...doc, mates: doc.mates.filter((m) => m.id !== 'mate2') })); // 'pa' can slide in its hole
    await H.open('夾具.3dba');
    await settled();
    await H.hud('等角');
    await H.hud('全部顯示');
    await H.wait(300);
    start = all();
    const held = await pull('s1/pa', 0, -60);
    return { held, moved: moved(start, all()), notice: notice(), pass: !held && moved(start, all()) === '' };
  });
  await step('2 made flexible from its menu: nothing moves, the tree says so, a part has no such entry', async () => {
    await choose('s1', 'make-flexible');
    await settled();
    const row = rowOf('s1').textContent;
    const offers = (await menu('s1')).map((x) => x.dataset.action);
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    await H.wait(100);
    return { row, moved: moved(start, all()), broken: broken(), notice: notice(), pass: moved(start, all()) === '' && broken().length === 0 && row.includes('彈性') && row.includes('(-)') && offers.includes('make-rigid') && !offers.includes('make-flexible') && !H.asm().doc.components[0].flexible };
  });
  await step('3 the pin pulled with the mouse slides in its hole; nothing else moves, in this use or the other', async () => {
    const held = await pull('s1/pa', 0, -60);
    flexed = all();
    const d = flexed['s1/pa'].map((v, i) => v - start['s1/pa'][i]);
    const r = { held, moved: moved(start, flexed), d, broken: broken(), stored: H.asm().doc.components[1].flexible?.length };
    store.assembly.undo();
    await settled();
    const back = moved(start, all());
    store.assembly.redo();
    await settled();
    return { ...r, back, again: moved(flexed, all()), pass: held && r.moved === 's1/pa' && Math.abs(d[1]) > 1 && Math.hypot(d[0], d[2]) < 1e-5 && r.broken.length === 0 && back === '' && moved(flexed, all()) === '' };
  });
  await step('4 saved and opened again the pin is where it was left, and the sub-assembly file has not changed', async () => {
    const before = JSON.stringify([...(await H.readAt(SUB))]);
    await store.save();
    await H.wait(300);
    await H.open('夾具.3dba');
    await settled();
    return { moved: moved(flexed, all()), pass: moved(flexed, all()) === '' && JSON.stringify([...(await H.readAt(SUB))]) === before && !!H.asm().doc.components[1].flexible };
  });
  await step('5 made rigid again the pin is back where the file has it', async () => {
    await choose('s1', 'make-rigid');
    await settled();
    return { moved: moved(start, all()), pass: moved(start, all()) === '' && !rowOf('s1').textContent.includes('彈性') };
  });
  await step('6 a gear mate between two pins from the PropertyManager: the ratio is offered, and changed to 1 : 2', async () => {
    const doc = (await io.readDocumentFile(await H.readAt(SUB))).doc;
    const keep = ['mate1', 'mate4', 'mate5']; // the pins turn in their holes
    const seat = { ...doc.mates.find((m) => m.id === 'mate5'), id: 'mate2', name: '結合2' };
    seat.b = { ...seat.b, component: 'pa' };
    await H.writeAt('組件/齒輪組.3dba', await io.writeAssemblyFile({ ...doc, mates: [...doc.mates.filter((m) => keep.includes(m.id)), seat] }));
    await store.save();
    await H.wait(300);
    await H.open('組件/齒輪組.3dba');
    await settled();
    await H.hud('等角');
    await H.hud('全部顯示');
    await H.action('組合件', '結合');
    document.querySelector('[data-mate="gear"]').click();
    await H.wait(150);
    await window.__shot?.('the gear panel empty');
    const shank = doc.mates.find((m) => m.id === 'mate1').b.ref;
    for (const component of ['pa', 'pb']) { store.assembly.pickElement({ component, ref: shank }); await H.wait(150); }
    await H.waitFor(() => H.asm().solution?.mates.get('preview')?.status === 'ok', 8000, 'the gear preview');
    const offered = [...H.asm().mate.ratio];
    store.assembly.setMateOptions({ ratio: ['1', '2'] });
    await H.waitFor(() => H.asm().solution?.mates.get('preview')?.status === 'ok', 8000, 'the preview again');
    await H.wait(200);
    await window.__shot?.('the gear panel');
    document.querySelector('.property-manager .pm-ok').click();
    await H.wait(200);
    await settled();
    const mate = H.asm().doc.mates.at(-1);
    return { offered, mate, broken: broken(), pass: offered[0] === offered[1] && mate.type === 'gear' && mate.ratio.join() === '1,2' && !!mate.relative && broken().length === 0 };
  });
  await step('7 one pin turned, the other turns the other way by the ratio', async () => {
    store.assembly.cancelMate(); // the panel stays open for the next mate
    await settled();
    const before = all();
    const [x, y] = over('pa');
    await H.drag(H.line({ x, y }, { x: x + 40, y }), 'right'); // the right button turns
    await settled();
    const after = all();
    const a = turned(before.pa.slice(3), after.pa.slice(3)), b = turned(before.pb.slice(3), after.pb.slice(3));
    // the ratio is teeth 1 : teeth 2 = 1 : 2, so the second turns half as far
    return { dof: ['pa', 'pb'].map((id) => H.asm().solution.components.get(id)?.dof), said: notice(), open: !!H.asm().mate, at: [x, y], a, b, moved: moved(before, after), pass: Math.abs(a) > 2 && near(b, -a / 2, 1e-3) && moved(before, after) === 'pa,pb' && broken().length === 0 };
  });
  return { name: 'asm-flexible', steps, pass: steps.every((s) => s.pass) };
};
