// The two feature panels the PropertyManager had no body for: the refold (which unfold it takes back) and the
// derived body (the master's file, and the body in it). ADR 0327.
//
//   await import('/@fs/<checkout>/tests/e2e/manual-feature-panels.js?' + Date.now());   // in a freshly loaded page
//   await __manualFeaturePanels.run();   // -> { name, steps: [{ name, pass }], pass }
//
// Not a Vitest test: it runs in the app's page (`npm run verify:ui` does it).

const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const io = await import(`${root}packages/io/src/index.ts`);
const B = await import(`${root}tests/phase1/builders.ts`);
const M = (window.__manualFeaturePanels = {});

const state = () => store.getState();
const must = (ok, why) => {
  if (!ok) throw new Error(why);
};
/** The properties page of the sidebar, after the tree row of a feature was clicked. */
const propertiesOf = async (name) => {
  const row = [...document.querySelectorAll('.feature-tree .tree-row')].find((r) => H.rowName(r) === name);
  must(row, `no ${name} row in the tree`);
  row.click();
  await H.wait(200);
  [...document.querySelectorAll('.left-panel .sw-tabs [role="tab"]')][1].click();
  await H.wait(250);
  const panel = document.querySelector('.sw-pane:not([hidden]) [data-selection-panel]');
  must(panel, 'the selection panel is not the page shown');
  return panel;
};

M.run = async () => {
  H.ready();
  await H.project({});
  // A part with one plain body, plus a derived body whose master is not there: the panel says what the
  // document knows, and the rebuild says the master is missing.
  const doc = B.build(
    B.sketch('s', B.front, B.rectangle('r', 0, 0, 40, 30)),
    B.extrude('e1', 's', 'boss', { type: 'blind', depth: '10' }),
    { id: 'db1', type: 'derivedBody', name: '衍生本體', suppressed: false, source: '主模型.3dbx', body: 'b1' },
  );
  await H.writeAt('本體面板.3dbx', await io.writePartFile(doc));
  await H.open('本體面板.3dbx');
  await H.waitFor(() => state().result?.mesh, 20000, 'the part');

  const derived = await propertiesOf('衍生本體');
  const source = derived.querySelector('[data-field="source"]')?.textContent ?? '';
  const body = derived.querySelector('[data-field="body"]')?.textContent ?? '';
  const hasPanel = !!derived.querySelector('[data-derived-body-panel]');
  must(hasPanel, 'the derived body panel');
  must(source === '主模型.3dbx', `the master file: ${source}`);
  must(body === 'b1', `the body in the master: ${body}`);
  await window.__shot?.('derived-body-panel');

  // The refold: the unfold it takes back, by name, and the bends that unfold had opened.
  const unfold = { id: 'u1', type: 'sheetUnfold', name: '展開加工', suppressed: false, bends: undefined };
  const refold = { id: 'r1', type: 'sheetRefold', name: '摺回', suppressed: false, unfold: 'u1' };
  must(store.execute({ type: 'insertFeature', feature: unfold, index: state().doc.features.length }), 'insert the unfold');
  must(store.execute({ type: 'insertFeature', feature: refold, index: state().doc.features.length }), 'insert the refold');
  await H.waitFor(() => state().doc.features.some((f) => f.type === 'sheetRefold'), 10000, 'the refold');
  const refoldPanel = await propertiesOf('摺回');
  const unfolded = refoldPanel.querySelector('[data-field="unfold"]')?.textContent ?? '';
  const bends = refoldPanel.querySelector('[data-field="bends"]')?.textContent ?? '';
  const refoldHasPanel = !!refoldPanel.querySelector('[data-sheet-refold-panel]');
  must(refoldHasPanel, 'the refold panel');
  must(unfolded === '展開加工', `the unfold the refold takes back: ${unfolded}`);
  must(bends === '全部折彎', `the bends it opened: ${bends}`);
  await window.__shot?.('sheet-refold-panel');

  return { name: 'manual-feature-panels', pass: true, steps: [{ name: 'derived body and refold panels', pass: true }], source, body, unfolded, bends };
};
