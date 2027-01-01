// The color of each part of an assembly (ADR 0335) in the real interface: a plate, two pins and a sub-assembly with a third pin. Run it in a freshly
// loaded app page (http://127.0.0.1:5391, viewport 1280×720):
//
//   await __partColors.run();

const here = new URL(import.meta.url).pathname;
const root = here.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const model = await import(`${root}packages/model/src/index.ts`);
const io = await import(`${root}packages/io/src/index.ts`);
const T = (window.__partColors = {});

const PLATE = '定位板.3dbx';
const PIN = '削邊銷.3dbx';
const colors = () => Object.fromEntries([...store.viewer.instances].map(([id, i]) => [id, `#${i.body.material.color.getHexString()}`]));
const row = (part) => document.querySelector(`[data-part-color="${part}"]`);
const at = (position) => ({ position, rotation: model.IDENTITY_ROTATION });
/** The picker as the browser drives it: `input` for every color passed over, `change` once when it is closed. */
const pick = async (part, value) => {
  const el = row(part).querySelector('input[type="color"]');
  const set = (v) => Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
  for (const v of ['#101010', '#808080', value]) {
    set(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await H.wait(30);
  }
  el.dispatchEvent(new Event('change', { bubbles: true }));
  await H.wait(200);
};
const close = async () => {
  store.openDialog(null);
  await H.wait(100);
};

T.run = async () => {
  H.ready();
  store.setOptions({ colorByPart: false });
  await H.project({ [PLATE]: `${H.GOLDEN}locating-plate.3dbx`, [PIN]: `${H.GOLDEN}diamond-pin.3dbx` });
  let sub = model.createEmptyAssembly();
  sub = model.applyAssemblyCommand(sub, { type: 'insertComponent', file: { id: 'f1', path: PIN }, component: { id: 'inner', file: 'f1', instance: 1, fixed: true, placement: at([0, 0, 0]) } });
  await H.writeAt('銷組.3dba', await io.writeAssemblyFile(sub));
  let doc = model.createEmptyAssembly();
  doc = model.applyAssemblyCommand(doc, { type: 'insertComponent', file: { id: 'f1', path: PLATE }, component: { id: 'plate', file: 'f1', instance: 1, fixed: true, placement: at([0, 0, 0]) } });
  doc = model.applyAssemblyCommand(doc, { type: 'insertComponent', file: { id: 'f2', path: PIN }, component: { id: 'pin1', file: 'f2', instance: 1, fixed: false, placement: at([-90, 40, 0]) } });
  doc = model.applyAssemblyCommand(doc, { type: 'insertComponent', component: { id: 'pin2', file: 'f2', instance: 2, fixed: false, placement: at([90, 40, 0]) } });
  doc = model.applyAssemblyCommand(doc, { type: 'insertComponent', file: { id: 'f3', path: '銷組.3dba' }, component: { id: 'sub', file: 'f3', instance: 1, fixed: false, placement: at([0, 80, 0]) } });
  await H.writeAt('partcolors.3dba', await io.writeAssemblyFile(doc));
  await H.open('partcolors.3dba');
  await H.waitFor(() => store.viewer.instances.size === 4, 20000, 'four parts in the view');
  store.viewer.fitAll();
  await H.wait(300);
  const grey = colors();
  H.check(new Set(Object.values(grey)).size === 1, `all one color at first: ${JSON.stringify(grey)}`);

  // from a component's right-click menu: the window opens on its part
  store.assembly.select('pin1');
  await H.wait(100);
  const r = document.querySelector('canvas').getBoundingClientRect();
  const tree = [...document.querySelectorAll('.tree-row')].find((x) => x.textContent.includes('削邊銷<1>'));
  tree.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 40 }));
  await H.wait(150);
  const entry = [...document.querySelectorAll('[data-component-menu="pin1"] li, [data-component-menu="pin1"] button')].find((x) => x.textContent.trim() === '外觀');
  H.check(!!entry, 'the component menu offers 外觀');
  entry.click();
  await H.wait(200);
  H.check(!!document.querySelector('.part-colors') && !!row(PLATE) && !!row(PIN), 'a row for each part file');
  H.check(row(PIN).classList.contains('selected') && !row(PLATE).classList.contains('selected'), 'the row of the chosen part is marked');
  H.check([...row(PIN).cells].some((c) => c.textContent === '3') && [...row(PLATE).cells].some((c) => c.textContent === '1'), 'three pins (one inside the sub-assembly), one plate');

  await pick(PIN, '#cc2200');
  await pick(PLATE, '#2255cc');
  H.check(H.asm().doc.partColors?.length === 2 && H.asm().dirty, 'both are in the assembly, to be saved');
  if (window.__shot) await window.__shot('part-colors-dialog');
  await close();
  store.assembly.select(null);
  await H.wait(150);
  const on = colors();
  const pins = Object.entries(on).filter(([id]) => id !== 'plate').map(([, c]) => c);
  H.check(pins.length === 3 && pins.every((c) => c === '#cc2200') && on.plate === '#2255cc', `every pin red, the plate blue: ${JSON.stringify(on)}`);
  if (window.__shot) await window.__shot('part-colors');

  // one undo step a color, though the picker passed over others
  store.undo();
  await H.wait(150);
  H.check(colors().plate === grey.plate && colors().pin1 === '#cc2200', 'one undo takes the plate color alone away');
  // 依零件配色 colors only what was not chosen
  store.setOptions({ colorByPart: true });
  await H.wait(150);
  H.check(colors().pin1 === '#cc2200' && colors().plate !== grey.plate, 'color by part leaves the chosen color');
  store.setOptions({ colorByPart: false });
  store.redo();
  await H.wait(150);
  H.check(colors().plate === '#2255cc', 'redo');

  const request = store.assembly.stepRequest();
  H.check(request.parts.length === 2 && request.parts.every((p) => p.color), `the export request has the colors: ${JSON.stringify(request.parts.map((p) => p.color))}`);
  const { text } = await store.api.exportAssemblyStep(request);
  const plain = (await store.api.exportAssemblyStep({ ...request, parts: request.parts.map(({ color, ...p }) => p) })).text;
  const count = (s) => (s.match(/COLOUR_RGB/g) ?? []).length;
  H.check(count(text) > 0 && text !== plain, `STEP has colors: ${count(plain)} → ${count(text)}`);
  const glb = await store.api.exportAssemblyMesh(request, 'x', 'glb');
  const bytes = new Uint8Array(glb.files[0].data);
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true))));
  H.check(json.materials.length === 2, `GLB: one material a part: ${json.materials.length}`);

  // saved into a subfolder (the paths are written from there) and opened again
  H.next.save = '組合件/partcolors2.3dba';
  H.check(await store.saveAs(), 'saved as another file');
  H.check(H.asm().doc.partColors.map((c) => c.path).join() === `../${PIN},../${PLATE}`, `the paths follow: ${JSON.stringify(H.asm().doc.partColors)}`);
  await H.open('組合件/partcolors2.3dba');
  await H.waitFor(() => store.viewer.instances.size === 4, 20000, 'opened again');
  await H.wait(200);
  H.check(JSON.stringify(colors()) === JSON.stringify(on), 'the colors are back from the file');

  store.openDialog('appearance');
  await H.wait(150);
  row(`../${PIN}`).querySelector('button').click();
  await H.wait(150);
  H.check(colors().pin1 === grey.pin1 && colors().plate === '#2255cc', '✕ takes one color away');
  [...document.querySelectorAll('.part-colors button')].find((b) => b.textContent === '移除全部顏色').click();
  await H.wait(150);
  H.check(JSON.stringify(colors()) === JSON.stringify(grey) && !('partColors' in H.asm().doc), 'all removed: as at first');
  await close();
  return { on };
};
