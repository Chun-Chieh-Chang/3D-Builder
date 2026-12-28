// ADR 0324 slice 3b in the real interface: making references to other parts while editing a part in place in an assembly.
// Builds an assembly of a plate (edited), a pin and a second copy of the plate, then checks the whole life of an external
// reference: converting an element of the pin, atomic undo/redo, reusing one entry per other part, saving and reopening the
// part on its own, and aligning a sketch plane to another part's face. Run in a freshly loaded app page
// (http://127.0.0.1:5391, viewport 1280×720):
//
//   await __contextRefs.run();

const here = new URL(import.meta.url).pathname;
const root = here.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const model = await import(`${root}packages/model/src/index.ts`);
const io = await import(`${root}packages/io/src/index.ts`);
const T = (window.__contextRefs = {});

const PLATE = '定位板.3dbx';
const PIN = '削邊銷.3dbx';
const ASM = 'context-refs.3dba';
const S = Math.SQRT1_2;
const OWN_AT = { position: [30, -20, 5], rotation: [0, 0, S, S] };
const PIN_AT = { position: [10, -75, 40], rotation: [S, 0, 0, S] };
const TWIN_AT = { position: [60, 40, -40], rotation: [0, 0, 0, 1] };

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turn = ([x, y, z, w], v) => {
  const t1 = cross([x, y, z], v).map((c) => 2 * c);
  const t2 = cross([x, y, z], t1);
  return v.map((c, k) => c + w * t1[k] + t2[k]);
};
const inOwn = (at, p) => {
  const world = turn(at.rotation, p).map((c, k) => c + at.position[k]);
  const [x, y, z, w] = OWN_AT.rotation;
  return turn([-x, -y, -z, w], world.map((c, k) => c - OWN_AT.position[k]));
};
const hint = () => document.querySelector('[data-context-part]');
const move = async ([x, y], shiftKey = false) => {
  H.canvas().dispatchEvent(new PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true, pointerId: 1, buttons: 0, shiftKey }));
  await H.wait(30);
};
const click = async ([x, y], shiftKey = false) => {
  await move([x, y], shiftKey);
  for (const type of ['pointerdown', 'pointerup']) H.canvas().dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0, buttons: type === 'pointerdown' ? 1 : 0, shiftKey }));
  H.canvas().dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true, shiftKey }));
  await H.wait(80);
};
const buildOf = (path) => H.asm().builds.get(H.asm().files.get(path).key);
const edgesOnScreen = (path, at) => {
  const { edgePoints: p, edgeRanges: r } = buildOf(path).mesh;
  const out = [];
  for (let k = 0; k < r.length; k += 3) {
    const points = [];
    for (let i = r[k]; i < r[k] + r[k + 1] - 1; i++) {
      const [a, b] = [i, i + 1].map((n) => store.viewer.screenPoint(inOwn(at, [p[3 * n], p[3 * n + 1], p[3 * n + 2]])));
      const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4));
      for (let s = 0; s <= steps; s++) points.push([a[0] + ((b[0] - a[0]) * s) / steps, a[1] + ((b[1] - a[1]) * s) / steps]);
    }
    out.push({ index: r[k + 2], points });
  }
  return out;
};
const clearEdges = (id) => {
  const rect = H.rect();
  const far = (a, b, d) => Math.hypot(a[0] - b[0], a[1] - b[1]) > d;
  const all = [...edgesOnScreen(PIN, PIN_AT).map((e) => ({ ...e, part: 'pin1' })), ...edgesOnScreen(PLATE, TWIN_AT).map((e) => ({ ...e, part: 'plate2' }))];
  const corners = [[PIN, PIN_AT], [PLATE, TWIN_AT]].flatMap(([path, at]) => {
    const v = buildOf(path).vertexPoints;
    return Array.from({ length: v.length / 3 }, (_, i) => store.viewer.screenPoint(inOwn(at, [v[3 * i], v[3 * i + 1], v[3 * i + 2]])));
  });
  return all.filter((e) => e.part === id).flatMap((e) => {
    const p = e.points.find(
      (p) =>
        p[0] > rect.left + 60 && p[0] < rect.right - 160 && p[1] > rect.top + 100 && p[1] < rect.bottom - 60 &&
        corners.every((c) => far(p, c, 12)) &&
        all.every((o) => o === e || o.points.every((q) => far(p, q, 8))) &&
        Object.values(store.viewer.elementsAt(...p)).every((i) => i < 0),
    );
    return p ? [{ p, index: e.index }] : [];
  });
};
/** Clicks edges of the pin until one converts, waiting for the asynchronous answer. Returns the accepted edge, its pick, and the notice. */
const convertOnePinEdge = async (skip = new Set()) => {
  for (const e of clearEdges('pin1')) {
    if (skip.has(e.index)) continue;
    store.set({ notice: null, contextPick: null });
    await click(e.p);
    await H.waitFor(() => !!store.getState().contextPick || !!store.getState().notice, 10000, 'the conversion to be answered');
    if (store.getState().contextPick) {
      skip.add(e.index);
      return { edge: e, pick: store.getState().contextPick, notice: store.getState().notice };
    }
    skip.add(e.index);
  }
  throw new Error('no convertible edge of the pin was found: ' + JSON.stringify(store.getState().notice));
};
const frame = async (list) => {
  const points = list.flatMap(([path, at]) => {
    const v = buildOf(path).vertexPoints;
    return Array.from({ length: v.length / 3 }, (_, i) => inOwn(at, [v[3 * i], v[3 * i + 1], v[3 * i + 2]]));
  });
  const side = (of) => [0, 1, 2].map((k) => of(...points.map((p) => p[k])));
  store.viewer.fitBox(side(Math.min), side(Math.max));
  await H.wait(100);
  const xs = points.map((p) => store.viewer.screenPoint(p));
  const spread = (k) => Math.max(...xs.map((p) => p[k])) - Math.min(...xs.map((p) => p[k]));
  store.viewer.zoom(Math.min((H.rect().width - 260) / spread(0), (H.rect().height - 190) / spread(1)));
  await H.wait(150);
};

T.run = async () => {
  H.ready();
  store.setOptions({ showOtherParts: true });
  await H.project({ [PLATE]: `${H.GOLDEN}locating-plate.3dbx`, [PIN]: `${H.GOLDEN}diamond-pin.3dbx` });
  let doc = model.createEmptyAssembly();
  const put = (file, component) => (doc = model.applyAssemblyCommand(doc, { type: 'insertComponent', ...(file ? { file } : {}), component: { fixed: true, ...component } }));
  put({ id: 'f1', path: PLATE }, { id: 'plate', file: 'f1', instance: 1, placement: OWN_AT });
  put({ id: 'f2', path: PIN }, { id: 'pin1', file: 'f2', instance: 1, placement: PIN_AT });
  put(null, { id: 'plate2', file: 'f1', instance: 2, placement: TWIN_AT });
  await H.writeAt(ASM, await io.writeAssemblyFile(doc));
  await H.open(ASM);
  await H.waitFor(() => store.viewer.instances.size === 3, 20000, 'three components in the view');

  await H.menu('定位板<1>', '開啟零件');
  await H.waitFor(() => store.getState().editingPart, 10000, 'the part in place');
  await H.settle();
  const before = JSON.stringify(store.getState().doc);
  await H.menu('草圖2', '編輯草圖');
  await H.waitFor(() => store.getState().editing?.kind === 'sketch', 5000, 'the sketch');
  await H.waitFor(() => store.viewer?.context.size === 2, 10000, 'the other parts');
  store.sketcher.setTool('convert');
  await H.wait(200);
  store.viewer.setView('iso');
  await frame([[PIN, PIN_AT]]);

  // 1. Convert Entities of a pin edge: one external reference with the mates' relative pose, one sketch entity that follows it
  const edgeNames = buildOf(PIN).edgeNames;
  const sketchFrame = store.frameOf(store.getState().doc.features.find((f) => f.type === 'sketch' && f.name === '草圖2'));
  const skipped = new Set();
  const first = await convertOnePinEdge(skipped);
  const xref = store.getState().doc.externalRefs?.find((x) => x.path === PIN);
  H.check(!!xref, `an external reference was made: ${JSON.stringify(store.getState().doc.externalRefs)}`);
  H.check(xref.owner?.assembly === ASM && xref.owner?.component === 'plate' && xref.owner?.otherComponent === 'pin1', `the owning assembly and components are recorded: ${JSON.stringify(xref.owner)}`);
  const truthPose = model.relativePose(OWN_AT, PIN_AT);
  H.check(xref.pose.position.every((v, i) => Math.abs(v - truthPose.position[i]) < 1e-9) && xref.pose.rotation.every((v, i) => Math.abs(v - truthPose.rotation[i]) < 1e-9), `the relative pose is the mates': ${JSON.stringify(xref.pose)}`);
  const sketch2 = () => store.getState().doc.features.find((f) => f.type === 'sketch' && f.name === '草圖2');
  H.check(first.pick.ref.name === edgeNames[first.edge.index], `the pick named the converted edge: ${JSON.stringify(first.pick)}`);
  const converted = sketch2()?.entities.find((e) => e.ref?.external === xref.id && e.ref.name === edgeNames[first.edge.index]);
  H.check(!!converted, 'the converted edge follows the external reference');
  // its coordinates are the projection of that exact edge at the mates' relative pose, worked out here independently
  {
    const frame = sketchFrame;
    const { edgePoints: p, edgeRanges: r } = buildOf(PIN).mesh;
    const at = Array.from({ length: r.length }, (_, k) => k).find((k) => k % 3 === 2 && r[k] === first.edge.index);
    const pts = Array.from({ length: r[at - 1] }, (_, i) => [p[3 * (r[at - 2] + i)], p[3 * (r[at - 2] + i) + 1], p[3 * (r[at - 2] + i) + 2]]);
    const intoSketch = (q) => {
      const own = inOwn(PIN_AT, q).map((v, i) => v - frame.origin[i]);
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      return [dot(own, frame.xDir), dot(own, frame.yDir)];
    };
    const expected = pts.map(intoSketch);
    const point = (id) => sketch2().entities.find((e) => e.id === id);
    const close = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-6);
    if (converted.type === 'line') {
      const actual = [point(converted.p1), point(converted.p2)].map((e) => [e.x, e.y]);
      H.check((close(actual[0], expected[0]) && close(actual[1], expected[1])) || (close(actual[0], expected[1]) && close(actual[1], expected[0])), `the converted line is projected at the mates' pose: actual=${JSON.stringify(actual)} expected=${JSON.stringify(expected)}`);
    } else if (converted.type === 'circle') {
      const c = point(converted.center);
      const worst = Math.max(...expected.map(([u, v]) => Math.abs(Math.hypot(u - c.x, v - c.y) - converted.radius)));
      H.check(worst < 1e-6, `the converted circle is projected at the mates' pose: worst=${worst} center=${JSON.stringify([c.x, c.y])} r=${converted.radius}`);
    }
  }
  await H.settle();
  H.check(store.viewer.body, 'the part still rebuilds with the external reference');
  H.check(hint()?.textContent.includes(edgeNames[first.edge.index]), 'the element stays marked and named');
  await move([H.rect().left + 5, H.rect().bottom - 5]);

  // 2. Undo removes the sketch entity and the external reference together; redo brings them back
  store.undo();
  await H.settle();
  H.check(!store.getState().doc.externalRefs?.length, `undo takes the external reference back: ${JSON.stringify(store.getState().doc.externalRefs)}`);
  H.check(!sketch2()?.entities.some((e) => e.ref?.external === xref.id), 'undo takes the converted entity back');
  store.redo();
  await H.settle();
  H.check(store.getState().doc.externalRefs?.length === 1 && sketch2()?.entities.some((e) => e.ref?.external === xref.id), 'redo restores both');

  // 3. A second element of the same pin reuses the one external reference entry
  const second = await convertOnePinEdge(skipped);
  H.check(store.getState().doc.externalRefs?.length === 1, `one entry per other part: ${JSON.stringify(store.getState().doc.externalRefs)}`);
  H.check(sketch2()?.entities.filter((e) => e.ref?.external === xref.id).length >= 2, `both converted entities refer to it: ${JSON.stringify(sketch2()?.entities.map((e) => e.ref))}`);
  H.check(second.pick.ref.name === edgeNames[second.edge.index], 'the second pick names its edge');

  // 4. Save the part and reopen it on its own: the external reference survives and rebuilds from the other part's file
  document.querySelector('.property-manager .pm-ok').click(); // leave the sketch
  await H.waitFor(() => !store.getState().editing, 5000, 'the sketch to close');
  await H.settle();
  H.check(store.getState().dirty, `the part is dirty before save: ${JSON.stringify({ fileName: store.getState().fileName, editingPart: store.getState().editingPart, notice: store.getState().notice })}`);
  await H.action('檔案', '儲存檔案');
  await H.waitFor(() => !store.getState().dirty, 10000, 'the part to save');
  const savedBytes = await H.readAt(PLATE);
  H.check(savedBytes.length > 0, `the saved part file is not empty: dialogs=${JSON.stringify(H.dialogs)} opfs=${JSON.stringify(await Array.fromAsync(H.root.keys()))}`);
  const saved = await io.readPartFile(savedBytes);
  H.check(saved.doc.externalRefs?.length === 1 && saved.doc.externalRefs[0].path === PIN, `the saved file has the external reference: ${JSON.stringify(saved.doc.externalRefs)}`);
  document.querySelector('[data-action="finishPartEdit"]').click();
  await H.waitFor(() => !store.getState().editingPart, 10000, 'the assembly back');
  await H.loaded();
  H.check(!H.asm().dirty, 'the assembly was not changed');
  await H.open(PLATE);
  await H.settle();
  H.check(store.getState().doc.externalRefs?.length === 1, 'the external reference is still there after reopening the part');
  H.check(store.getState().doc.features.some((f) => f.name === '草圖2' && f.entities.some((e) => e.ref?.external === xref.id)), 'the converted entity is still there');
  H.check(store.viewer.body, 'the standalone part rebuilds with the other part as a source');
  H.check(!store.getState().rebuilding, 'and settles without an error');

  // 5. Edit Sketch Plane on a plane face of another part: the plane refers to the other part through an external reference
  await H.open(ASM);
  await H.loaded();
  await H.menu('定位板<1>', '開啟零件');
  await H.waitFor(() => store.getState().editingPart, 10000, 'the part in place again');
  await H.settle();
  await H.menu('草圖2', '編輯草圖基準面');
  await H.waitFor(() => store.getState().editing?.kind === 'sketchPlane' && store.viewer?.context.size === 2, 10000, 'the sketch plane being edited');
  await frame([[PIN, PIN_AT]]);
  const rect = H.rect();
  // find one place where a planar face of the pin is clear of its edges and of the edited part, then click just that once
  const faces = buildOf(PIN).faceFingerprints;
  let planeAt = null;
  for (let y = rect.top + 100; y < rect.bottom - 60 && !planeAt; y += 4) for (let x = rect.left + 60; x < rect.right - 160 && !planeAt; x += 4) {
    const el = store.viewer.pickContextElement(x, y);
    if (el?.key !== 'pin1' || el.kind !== 'face' || faces[el.index]?.type !== 'plane') continue;
    // a few pixels away in every direction must still be the same face
    const around = [[-6, 0], [6, 0], [0, -6], [0, 6]].map(([dx, dy]) => store.viewer.pickContextElement(x + dx, y + dy));
    if (around.every((o) => o?.key === 'pin1' && o.kind === 'face' && o.index === el.index)) planeAt = [x, y];
  }
  H.check(!!planeAt, 'a planar face of the pin is in the clear');
  store.set({ notice: null, contextPick: null });
  await click(planeAt);
  await H.waitFor(() => !!store.getState().contextPick || !!store.getState().notice, 10000, 'the plane reference to be answered');
  const planePicked = store.getState().contextPick;
  H.check(!!planePicked, 'a planar face of the pin becomes the sketch plane: ' + JSON.stringify(store.getState().notice));
  const planeRef = store.getState().doc.externalRefs?.find((x) => x.path === PIN);
  H.check(!!planeRef && planeRef.path === PIN, `the plane's external reference is in the part: ${JSON.stringify(store.getState().doc.externalRefs)}`);
  const planeSketch = store.getState().doc.features.find((f) => f.type === 'sketch' && f.name === '草圖2');
  H.check(planeSketch?.plane?.external === planeRef.id, `the sketch plane follows it: ${JSON.stringify(planeSketch?.plane)}`);
  await H.settle();
  H.check(store.viewer.body, 'the part rebuilds on the external plane');
  store.cancelEdit();
  await H.waitFor(() => !store.getState().editing, 5000, 'the plane edit to close');
  H.check(!store.getState().dirty && !H.asm().dirty, 'cancel takes the plane reference back');

  return { firstEdge: edgeNames[first.edge.index], secondEdge: edgeNames[second.edge.index], planeFace: planePicked.ref.name };
};
