// A part inside a sub-assembly chosen in the FeatureManager (ADR 0047): its row and that part alone are marked, no command works on the whole sub-assembly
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
    return { labels, chosen, alone, pass: labels.length === 2 && labels[1].includes('定位組<1>') && chosen === 's0/pa' && alone };
  });
  await step('4 ... and the sub-assembly it is in', async () => {
    await click((await menu('s0/pa'))[1]);
    await H.waitFor(() => H.asm()?.doc.components.some((c) => c.id === 'pa'), 15000, 'the sub-assembly');
    const name = H.asm().fileName;
    await back();
    return { name, pass: name === '定位組.3dba' };
  });
  return { name: 'inner-part-select', steps, pass: steps.every((s) => s.pass) };
};
