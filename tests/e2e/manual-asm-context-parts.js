// ADR 0324 slice 3a in the real interface: a plate edited in place in an assembly of two plates and a pin. The other parts are shown see-through where the
// mates put them (worked out here from the placements, not read from the page), their edges and faces are picked with 「轉換實體引用」, and nothing of the
// part or the assembly changes. Run it in a freshly loaded app page (http://127.0.0.1:5391, viewport 1280×720):
//
//   await __contextParts.run();

const here = new URL(import.meta.url).pathname;
const root = here.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const model = await import(`${root}packages/model/src/index.ts`);
const io = await import(`${root}packages/io/src/index.ts`);
const T = (window.__contextParts = {});

const PLATE = '定位板.3dbx';
const PIN = '削邊銷.3dbx';
const S = Math.SQRT1_2;
const OWN_AT = { position: [30, -20, 5], rotation: [0, 0, S, S] }; // the plate being edited: a quarter turn about z
const PIN_AT = { position: [10, -75, 40], rotation: [S, 0, 0, S] }; // a quarter turn about x
const TWIN_AT = { position: [60, 40, -40], rotation: [0, 0, 0, 1] };

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turn = ([x, y, z, w], v) => {
  const t1 = cross([x, y, z], v).map((c) => 2 * c);
  const t2 = cross([x, y, z], t1);
  return v.map((c, k) => c + w * t1[k] + t2[k]);
};
/** A point of a part placed at `at`, in the coordinates of the plate being edited. */
const inOwn = (at, p) => {
  const world = turn(at.rotation, p).map((c, k) => c + at.position[k]);
  const [x, y, z, w] = OWN_AT.rotation;
  return turn([-x, -y, -z, w], world.map((c, k) => c - OWN_AT.position[k]));
};
const chip = () => document.querySelector('.view-options [data-action="show-other-parts"]');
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
/** Points along each edge of a part, on the screen. */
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

T.run = async () => {
  H.ready();
  store.setOptions({ showOtherParts: true });
  await H.project({ [PLATE]: `${H.GOLDEN}locating-plate.3dbx`, [PIN]: `${H.GOLDEN}diamond-pin.3dbx` });
  let doc = model.createEmptyAssembly();
  const put = (file, component) => (doc = model.applyAssemblyCommand(doc, { type: 'insertComponent', ...(file ? { file } : {}), component: { fixed: true, ...component } }));
  put({ id: 'f1', path: PLATE }, { id: 'plate', file: 'f1', instance: 1, placement: OWN_AT });
  put({ id: 'f2', path: PIN }, { id: 'pin1', file: 'f2', instance: 1, placement: PIN_AT });
  put(null, { id: 'plate2', file: 'f1', instance: 2, placement: TWIN_AT });
  await H.writeAt('context.3dba', await io.writeAssemblyFile(doc));
  await H.open('context.3dba');
  await H.waitFor(() => store.viewer.instances.size === 3, 20000, 'three components in the view');

  await H.menu('定位板<1>', '開啟零件');
  await H.waitFor(() => store.getState().editingPart, 10000, 'the part in place');
  await H.settle();
  const before = JSON.stringify(store.getState().doc);
  await H.menu('草圖2', '編輯草圖');
  await H.waitFor(() => store.getState().editing?.kind === 'sketch', 5000, 'the sketch');
  await H.waitFor(() => store.viewer?.context.size === 2, 10000, 'the other parts');

  // where they are: every corner of both, against the placements
  let worst = 0;
  for (const [id, path, at] of [['pin1', PIN, PIN_AT], ['plate2', PLATE, TWIN_AT]]) {
    const inst = store.viewer.context.get(id);
    const m = inst.group.matrixWorld.elements;
    const v = buildOf(path).vertexPoints;
    H.check(v.length > 0, `${id} has vertices`);
    for (let i = 0; i < v.length; i += 3) {
      const p = [v[i], v[i + 1], v[i + 2]];
      const truth = inOwn(at, p);
      const shown = [0, 1, 2].map((k) => m[k] * p[0] + m[4 + k] * p[1] + m[8 + k] * p[2] + m[12 + k]);
      worst = Math.max(worst, ...shown.map((c, k) => Math.abs(c - truth[k])));
    }
    H.check(inst.body.material.transparent && inst.body.material.opacity < 0.3 && !inst.body.material.depthWrite, `${id} is see-through`);
  }
  H.check(worst < 1e-9, `the other parts are where the assembly has them: ${worst}`);
  await H.waitFor(() => store.viewer.body, 10000, 'the plate before its holes');
  H.check(!store.viewer.body.material.transparent, 'the part being edited is solid');

  // seen, all of them, from the front corner
  store.viewer.setView('iso');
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
  await frame([[PLATE, OWN_AT], [PIN, PIN_AT], [PLATE, TWIN_AT]]);
  await H.wait(300);
  if (window.__shot) await window.__shot('context-shown');

  // with the select tool the sketch owns the pointer: nothing of the other parts is picked
  await move(edgesOnScreen(PIN, PIN_AT)[0].points[0]);
  H.check(!hint() && store.viewer.hoveredContext === null, 'not picked with the select tool');

  // 「轉換實體引用」: a place on each edge that no other edge or corner is near names that very edge
  store.sketcher.setTool('convert');
  await H.wait(200);
  const rect = H.rect();
  const far = (a, b, d) => Math.hypot(a[0] - b[0], a[1] - b[1]) > d;
  /** The edges of another part that have a place no other edge or corner is near and nothing of the edited part is at, with that place. */
  const clearEdges = (id) => {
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
  /** Each of them, hovered, names that very edge. */
  const hoverAll = async (id, path, label) => {
    const list = clearEdges(id);
    for (const { p, index } of list) {
      await move(p);
      const el = store.viewer.hoveredContext;
      const name = buildOf(path).edgeNames[index];
      H.check(el?.key === id && el.kind === 'edge' && el.index === index, `edge ${name} is the one hovered: ${JSON.stringify(el)}`);
      H.check(hint()?.textContent.includes(label) && hint().textContent.includes(name), `it is named: ${hint()?.textContent}`);
    }
    H.check(list.length >= 3, `edges of ${label} in the clear: ${list.length}`);
    return list;
  };
  const twins = await hoverAll('plate2', PLATE, '定位板<2>');

  // where the part being edited and another are over each other its own face comes first; Shift takes the other part's
  const both = [];
  for (let y = rect.top + 100; y < rect.bottom - 60; y += 6) for (let x = rect.left + 60; x < rect.right - 160; x += 6) {
    const own = store.viewer.elementsAt(x, y);
    if (own.vertex < 0 && own.edge < 0 && own.face >= 0 && store.viewer.pickContextElement(x, y)?.kind === 'face') both.push([x, y]);
  }
  H.check(both.length > 0, 'the plate and another part are over each other somewhere');
  await move(both[0]);
  H.check(store.viewer.hoveredContext === null && store.viewer.hoveredFace >= 0, 'the edited part comes first');
  await move(both[0], true);
  H.check(store.viewer.hoveredContext?.kind === 'face' && store.viewer.hoveredFace < 0, 'Shift: the other part');

  // the same over an edge of the edited part
  let overEdge = null;
  for (let y = rect.top + 100; y < rect.bottom - 60 && !overEdge; y += 3) for (let x = rect.left + 60; x < rect.right - 160 && !overEdge; x += 3) {
    if (store.viewer.elementsAt(x, y).edge >= 0 && store.viewer.pickContextElement(x, y)) overEdge = [x, y];
  }
  H.check(!!overEdge, 'an edge of the plate is over another part somewhere');
  await move(overEdge);
  H.check(store.viewer.hoveredContext === null && store.viewer.hovered >= 0, 'an edge of the edited part comes first');
  await move(overEdge, true);
  H.check(store.viewer.hoveredContext !== null && store.viewer.hovered < 0, 'Shift over it: the other part');

  // the pin, close by: picked
  await frame([[PIN, PIN_AT]]);
  const pins = await hoverAll('pin1', PIN, '削邊銷<1>');
  const names = buildOf(PIN).edgeNames;
  // some curved edges project to ellipses and cannot be converted; find one the sketch accepts
  let target = null;
  for (const e of pins) {
    store.set({ notice: null });
    await click(e.p);
    await H.waitFor(() => !!store.getState().contextPick || !!store.getState().notice, 10000, 'the conversion to be answered');
    if (store.getState().contextPick) {
      target = e;
      break;
    }
  }
  H.check(!!target, 'an edge of the pin converts: ' + JSON.stringify(store.getState().notice));
  const pick = store.getState().contextPick;
  H.check(pick?.ref.name === names[target.index] && pick.ref.kind === 'edge' && !!pick.ref.fingerprint, `picked: ${JSON.stringify(pick)}`);
  H.check(!!store.getState().notice, `the click is answered: ${JSON.stringify(store.getState().notice)}`);
  // slice 3b: the click makes an external reference in the part, with the other part's relative pose
  const xref = store.getState().doc.externalRefs?.find((x) => x.path === PIN);
  H.check(!!xref && xref.owner?.component === 'plate' && xref.owner?.otherComponent === 'pin1', `an external reference was made: ${JSON.stringify(store.getState().doc.externalRefs)}`);
  const truthPose = (() => { const rel = model.relativePose(OWN_AT, PIN_AT); return rel; })();
  H.check(xref.pose.position.every((v, i) => Math.abs(v - truthPose.position[i]) < 1e-9) && xref.pose.rotation.every((v, i) => Math.abs(v - truthPose.rotation[i]) < 1e-9), `the relative pose is the mates': ${JSON.stringify(xref.pose)}`);
  const sketch2 = store.getState().doc.features.find((f) => f.type === 'sketch' && f.name === '草圖2');
  H.check(sketch2?.entities.some((e) => e.ref?.external === xref.id && e.ref.name === names[target.index]), 'the converted edge follows the external reference');
  await move([rect.left + 5, rect.bottom - 5]);
  H.check(store.viewer.context.get('pin1').marks.children.length === 1 && hint()?.textContent.includes(names[target.index]), 'it stays marked and named');
  if (window.__shot) await window.__shot('context-picked');

  // the other plate is the same file as the part being edited: refused, and the pick before it stays
  await frame([[PLATE, OWN_AT], [PIN, PIN_AT], [PLATE, TWIN_AT]]);
  await click(clearEdges('plate2')[0].p);
  H.check(store.getState().notice?.kind === 'error' && store.getState().notice.text.includes('不能引用自己'), `refused: ${store.getState().notice?.text}`);
  H.check(store.getState().contextPick === pick, 'the pick is not replaced');

  // a pin standing on the face of the plate: the rim of its foot lies in that face, and is what is picked there; behind the plate it is hidden
  const foot = buildOf(PIN).mesh;
  const low = Math.min(...Array.from({ length: foot.edgePoints.length / 3 }, (_, i) => foot.edgePoints[3 * i + 1]));
  const top = Math.max(...Array.from({ length: buildOf(PLATE).vertexPoints.length / 3 }, (_, i) => buildOf(PLATE).vertexPoints[3 * i + 2]));
  const v = buildOf(PLATE).vertexPoints;
  const [cx, cy] = [0, 1].map((k) => { const c = Array.from({ length: v.length / 3 }, (_, i) => v[3 * i + k]); return (Math.min(...c) + Math.max(...c)) / 2; });
  const rims = [];
  for (let k = 0; k < foot.edgeRanges.length; k += 3) {
    const points = Array.from({ length: foot.edgeRanges[k + 1] }, (_, i) => foot.edgePoints.slice(3 * (foot.edgeRanges[k] + i), 3 * (foot.edgeRanges[k] + i) + 3));
    if (points.every((p) => Math.abs(p[1] - low) < 1e-6)) rims.push({ index: foot.edgeRanges[k + 2], points });
  }
  H.check(rims.length > 0, 'the pin has a foot');
  const place = store.viewer.context.get('pin1').part;
  /** The foot's points on the screen where only the face of the plate is, with the pin standing on it, or moved `back` mm straight away from the eye. */
  const camera = store.viewer.camera;
  const standing = async (back) => {
    const d = camera.getWorldDirection(camera.position.clone()).toArray().map((c) => c * back);
    const at = { position: [cx + d[0], cy + d[1], d[2] + top - low], rotation: [S, 0, 0, S] }; // the pin's y is the plate's z
    store.viewer.setContext([{ key: 'pin1', part: place, matrix: model.poseMatrix(at) }]);
    await H.wait(50);
    return rims.flatMap((e) => e.points.map((p) => ({ index: e.index, at: store.viewer.screenPoint([cx + p[0] + d[0], cy - p[2] + d[1], p[1] + d[2] + top - low]) }))).filter(({ at: q }) => {
      const own = store.viewer.elementsAt(...q);
      return own.face >= 0 && own.edge < 0 && own.vertex < 0;
    });
  };
  store.viewer.fitBox([cx - 15, cy - 15, top - 5], [cx + 15, cy + 15, top + 25]);
  store.viewer.zoom(2);
  await H.wait(150);
  const on = await standing(0);
  H.check(on.length > 4, `places of the rim over the face: ${on.length}`);
  let rim = 0;
  for (const { at } of on) {
    await move(at);
    const el = store.viewer.hoveredContext;
    H.check(el?.key === 'pin1' && el.kind !== 'face', `the rim on the face is picked: ${JSON.stringify(el)}`);
    if (el.kind === 'edge' && rims.some((e) => e.index === el.index)) rim++;
  }
  H.check(rim > 0, 'as the edge of the foot');
  // sunk until its end is flush with the face and seen straight on, the edges of that end are exactly as deep as the face, and nothing else of it can be picked
  const heights = Array.from({ length: foot.edgePoints.length / 3 }, (_, i) => foot.edgePoints[3 * i + 1]);
  const high = Math.max(...heights);
  const ends = [];
  for (let k = 0; k < foot.edgeRanges.length; k += 3) {
    const range = [foot.edgeRanges[k], foot.edgeRanges[k] + foot.edgeRanges[k + 1]];
    if (heights.slice(...range).every((y) => Math.abs(y - high) < 1e-6)) ends.push({ index: foot.edgeRanges[k + 2], at: Math.floor((range[0] + range[1] - 1) / 2) });
  }
  H.check(ends.length > 0, 'the pin has an end');
  store.viewer.setContext([{ key: 'pin1', part: place, matrix: model.poseMatrix({ position: [cx, cy, top - high], rotation: [S, 0, 0, S] }) }]);
  store.viewer.setView('front');
  store.viewer.fitBox([cx - 5, cy - 5, top - 5], [cx + 5, cy + 5, top + 5]);
  store.viewer.zoom(2);
  await H.wait(150);
  for (const e of ends) {
    // the middle of the edge: halfway between its two middle points when it is a straight one
    const n = foot.edgeRanges[3 * [...foot.edgeRanges].filter((_, i) => i % 3 === 2).indexOf(e.index) + 1];
    const pts = n === 2 ? [e.at, e.at + 1] : [e.at];
    const p = [0, 2].map((k) => pts.reduce((sum, i) => sum + foot.edgePoints[3 * i + k], 0) / pts.length);
    await move(store.viewer.screenPoint([cx + p[0], cy - p[1], top]));
    const el = store.viewer.hoveredContext;
    H.check(el?.kind === 'edge' && el.index === e.index, `the flush edge ${e.index} is picked: ${JSON.stringify(el)}`);
  }
  store.viewer.setView('iso');
  store.viewer.fitBox([cx - 15, cy - 15, top - 5], [cx + 15, cy + 15, top + 25]);
  store.viewer.zoom(2);
  await H.wait(150);
  const under = await standing(200);
  H.check(under.length > 0, 'the pin behind the plate is over its face too');
  for (const { at } of under) {
    await move(at);
    H.check(store.viewer.hoveredContext === null, `behind the plate it is not picked: ${JSON.stringify(store.viewer.hoveredContext)}`);
  }

  // off and on again, clicking where only an edge of another part is
  await frame([[PLATE, OWN_AT], [PIN, PIN_AT], [PLATE, TWIN_AT]]);
  const empty = clearEdges('plate2')[0].p;
  H.check(chip()?.getAttribute('aria-pressed') === 'true', 'the switch is on');
  chip().click();
  await H.wait(200);
  H.check(store.viewer.context.size === 0 && !store.getState().contextPick && !hint(), 'off: nothing of the other parts');
  await click(empty);
  H.check(!store.getState().contextPick, 'and nothing is picked');
  chip().click();
  await H.wait(200);
  H.check(store.viewer.context.size === 2, 'on again');

  // only the part changed, and the assembly was left alone
  H.check(store.getState().dirty && store.getState().doc.externalRefs?.length === 1, 'the reference is in the part, unsaved');
  H.check(!H.asm().dirty, 'the assembly is not changed');
  store.cancelEdit();
  await H.waitFor(() => !store.getState().editing, 5000, 'the sketch to close');
  await H.waitFor(() => store.viewer?.instances.size === 3, 10000, 'the assembly back in the view');
  H.check(JSON.stringify(store.getState().doc) === before && !store.getState().dirty, 'cancel takes the reference back');
  H.check(!chip(), 'the switch goes with the part');

  // the plane of a sketch: the other parts are picked for it too
  await H.menu('草圖2', '編輯草圖基準面');
  await H.waitFor(() => store.getState().editing?.kind === 'sketchPlane' && store.viewer?.context.size === 2, 10000, 'the plane of the sketch being edited');
  await frame([[PIN, PIN_AT]]);
  const planes = await hoverAll('pin1', PIN, '削邊銷<1>');
  store.cancelEdit();
  await H.waitFor(() => !store.getState().editing, 5000, 'the plane to close');
  H.check(JSON.stringify(store.getState().doc) === before && !H.asm().dirty, 'nothing is changed');
  return { worst, hovered: twins.length + pins.length + planes.length, rim, overlapping: both.length };
};
