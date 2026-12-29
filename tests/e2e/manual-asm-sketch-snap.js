// ADR 0330 in the real interface: while a part is edited in place, the drawing tools snap to the corners and hole centers of the other parts of the
// assembly, and a click there makes an external reference. A cover (edited), a base with a hole turned a quarter under it, and a second copy of the cover.
// Every place is worked out here from the drawing of the base and its placement, and the hole that is cut is read from the centre of mass the kernel
// measured. Run in a freshly loaded app page (http://127.0.0.1:5391, viewport 1280×720):
//
//   await __sketchSnap.run();

const here = new URL(import.meta.url).pathname;
const root = here.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const model = await import(`${root}packages/model/src/index.ts`);
const io = await import(`${root}packages/io/src/index.ts`);
const T = (window.__sketchSnap = {});

const COVER = 'cover.3dbx';
const BASE = 'base.3dbx';
const ASM = 'sketch-snap.3dba';
const S = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const Q = Math.SQRT1_2;
/** The base turned a quarter about z: its (a, b) is at (X − b, Y + a) of the cover. */
const baseAt = (x, y) => ({ position: [x, y, -20], rotation: [0, 0, Q, Q] });
const [X, Y] = [55, -5];
const onCover = ([a, b], [x, y] = [X, Y]) => [x - b, y + a];

const front = { kind: 'datum', name: 'plane:front' };
const end = { kind: 'face', name: 'e:cap:end' };
const rect = (w, h) => {
  const c = [[0, 0], [w, 0], [w, h], [0, h]];
  return {
    entities: [...c.map(([x, y], i) => ({ id: `p${i}`, type: 'point', x, y })), ...[0, 1, 2, 3].map((i) => ({ id: `l${i}`, type: 'line', p1: `p${i}`, p2: `p${(i + 1) % 4}` }))],
    constraints: c.map((_, i) => ({ id: `f${i}`, type: 'fix', point: `p${i}` })),
  };
};
const circle = (x, y, r) => ({ entities: [{ id: 'kc', type: 'point', x, y }, { id: 'k', type: 'circle', center: 'kc', radius: r }], constraints: [{ id: 'kf', type: 'fix', point: 'kc' }, { id: 'kr', type: 'radius', circle: 'k', value: String(r) }] });
const sketch = (id, plane, g) => ({ id, type: 'sketch', name: id === 'h' ? '草圖孔' : '草圖外形', suppressed: false, plane, ...g });
const extrude = (id, s, op, dir1) => ({ id, type: 'extrude', name: id === 'e' ? '板' : '孔', suppressed: false, sketch: s, op, dir1 });
const plate = (w, h, d, x, y, r) =>
  [sketch('s', front, rect(w, h)), extrude('e', 's', 'boss', { type: 'blind', depth: String(d) }), sketch('h', end, circle(x, y, r)), extrude('x', 'h', 'cut', { type: 'throughAll' })].reduce(
    (doc, feature, index) => model.applyCommand(doc, { type: 'insertFeature', feature, index }),
    model.createEmptyPart(),
  );

const st = () => store.getState();
const edited = () => st().doc.features.find((f) => f.id === 'h');
const outside = () => edited().entities.filter((e) => e.ref?.external);
const refs = () => st().doc.externalRefs ?? [];
const view = () => store.sketcher.getView();
const screen = ([x, y]) => {
  const f = store.frameOf(edited());
  return store.viewer.screenPoint([0, 1, 2].map((k) => f.origin[k] + f.xDir[k] * x + f.yDir[k] * y));
};
const send = (type, [x, y], more = {}) => H.canvas().dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerdown' ? 1 : 0, ...more }));
/** The cursor 3 pixels beside a place of the sketch: near enough to snap, and not on it. */
const beside = (p) => screen(p).map((v) => v + 3);
const move = async (p, more) => {
  send('pointermove', beside(p), more);
  await H.wait(30);
};
const click = async (p, more) => {
  await move(p, more);
  send('pointerdown', beside(p), more);
  send('pointerup', beside(p), more);
  await H.wait(80);
};
const near = (a, b, tol = 1e-6) => Math.hypot(a[0] - b[0], a[1] - b[1]) < tol;
/** Where the second hole of the cover is, from volume and centre of mass (in the plane): the plate and its own hole are known. */
const cutAt = ({ volume, center }, r) => {
  const own = Math.PI * 16 * 10;
  const cut = 18000 - own - volume;
  H.check(Math.abs(cut - Math.PI * r * r * 10) < 1e-3, `one more hole of radius ${r} is cut: ${cut}`);
  return [(18000 * 30 - own * 20 - volume * center[0]) / cut, (18000 * 15 - own * 15 - volume * center[1]) / cut];
};

T.run = async () => {
  H.ready();
  store.setOptions({ showOtherParts: true, automaticRelations: true });
  await H.project({});
  await H.writeAt(COVER, await io.writePartFile(plate(60, 30, 10, 20, 15, 4)));
  await H.writeAt(BASE, await io.writePartFile(plate(40, 30, 12, 20, 15, 4)));
  let asm = model.createEmptyAssembly();
  const put = (file, component) => (asm = model.applyAssemblyCommand(asm, { type: 'insertComponent', ...(file ? { file } : {}), component: { fixed: true, ...component } }));
  put({ id: 'f1', path: COVER }, { id: 'cover', file: 'f1', instance: 1, placement: S });
  put({ id: 'f2', path: BASE }, { id: 'base', file: 'f2', instance: 1, placement: baseAt(X, Y) });
  put(null, { id: 'twin', file: 'f1', instance: 2, placement: { position: [70, 0, 0], rotation: S.rotation } });
  await H.writeAt(ASM, await io.writeAssemblyFile(asm));
  await H.open(ASM);
  await H.menu('cover<1>', '開啟零件');
  await H.waitFor(() => st().editingPart, 10000, 'the part in place');
  await H.settle();
  await H.menu('草圖孔', '編輯草圖');
  await H.waitFor(() => st().editing?.kind === 'sketch' && store.viewer?.context.size === 2, 10000, 'the sketch and the other parts');
  store.viewer.setView('front');
  await H.wait(100);
  store.viewer.fitBox([-5, -15, -20], [135, 45, 10]);
  store.viewer.zoom(2.6);
  await H.wait(200);
  const f = store.frameOf(edited());
  H.check(f.xDir[0] === 1 && f.yDir[1] === 1, `the sketch looks the way the cover was drawn: ${JSON.stringify(f)}`);
  // every solve from here on: the reference is recorded right after the entity, and the sketch must not fail in between
  const solves = [];
  let last = st().sketchSolve;
  const stop = store.subscribe(() => {
    const s = st().sketchSolve;
    if (s && s !== last) solves.push(`${s.status}${s.message ? ': ' + s.message : ''}`);
    last = s;
  });

  const center = onCover([20, 15]);
  const corner = onCover([40, 0]);
  // 1. a corner and the center are offered, named with their part; not the rim, nor the second copy of the part being edited
  store.sketcher.setTool('point');
  await H.waitFor(() => (send('pointermove', beside(corner)), view().inference === '其他零件的端點'), 10000, 'the corner of the base to be offered');
  H.check(near(view().snap.p, corner), `the corner is where the placement puts it: ${view().snap.p} / ${corner}`);
  H.check(view().hint.includes('base<1>'), `the hint names the part: ${view().hint}`);
  await window.__shot?.('sketch-snap-corner');
  await move(center);
  H.check(view().inference === '其他零件的圓心' && near(view().snap.p, center), `the center of its hole: ${view().inference} ${view().snap?.p}`);
  await window.__shot?.('sketch-snap-center');
  await move([center[0] + 4, center[1]]);
  H.check(view().snap?.kind !== 'model', `not the rim of the hole: ${JSON.stringify(view().snap)}`);
  for (const p of [[70 + 60, 0], [70 + 60, 30], [70 + 20, 15]]) {
    await move(p);
    H.check(view().snap?.kind !== 'model', `nothing of the second copy at ${p}: ${JSON.stringify(view().snap)}`);
  }

  // 2. no reference with Ctrl, with the select tool, or with the other parts hidden
  const clean = JSON.stringify(st().doc);
  store.sketcher.setTool('select');
  await click(corner);
  await click(center);
  H.check(JSON.stringify(st().doc) === clean, `the select tool changes nothing: ${JSON.stringify(edited().entities)}`);
  store.sketcher.setTool('point');
  await click(corner, { ctrlKey: true });
  H.check(outside().length === 0 && refs().length === 0 && edited().entities.length === 3, 'with Ctrl a plain point is made');
  store.undo();
  store.setOptions({ showOtherParts: false });
  await move(corner);
  H.check(view().snap?.kind !== 'model', 'hidden parts are not snapped to');
  store.setOptions({ showOtherParts: true });
  store.setOptions({ automaticRelations: false });
  await click(corner);
  const plain = edited().entities.at(-1);
  H.check(refs().length === 0 && outside().length === 0 && near([plain.x, plain.y], corner), `without automatic relations only the place is taken: ${JSON.stringify(plain)}`);
  store.undo();
  store.setOptions({ automaticRelations: true });
  await H.wait(100);
  H.check(JSON.stringify(st().doc) === clean, 'all of it undone');

  // 3. a click on the corner: one point and one external reference, with the relative pose, in one undo step
  store.set({ notice: null });
  await click(corner);
  H.check(refs().length === 1 && outside().length === 1, `one reference and one point: ${JSON.stringify([refs(), outside()])}`);
  const [ref] = refs();
  H.check(ref.path === BASE && ref.owner.assembly === ASM && ref.owner.component === 'cover' && ref.owner.otherComponent === 'base', `it records whose it is: ${JSON.stringify(ref)}`);
  const pose = baseAt(X, Y);
  H.check([...ref.pose.position, ...ref.pose.rotation].every((v, i) => Math.abs(v - [...pose.position, ...pose.rotation][i]) < 1e-9), `where the base is: ${JSON.stringify(ref.pose)}`);
  H.check(outside()[0].ref.external === ref.id && st().notice?.text.includes('base<1>'), `the point follows it, and it is said: ${st().notice?.text}`);
  store.undo();
  H.check(JSON.stringify(st().doc) === clean, 'one undo takes back both');
  store.redo();
  H.check(refs().length === 1 && outside().length === 1, 'redo brings back both');

  // 4. a circle round the center of the hole: the same reference is used
  store.sketcher.setTool('circle');
  await click(center);
  await click([center[0], center[1] + 6.5]);
  await H.wait(300);
  H.check(refs().length === 1 && outside().length === 2, `still one reference: ${JSON.stringify([refs(), outside()])}`);
  const mine = edited().entities.find((e) => e.type === 'circle' && !e.ref && e.id !== 'k');
  H.check(mine.center === outside().find((e) => e.type === 'circle').center, 'the circle shares the center of the hole');
  store.execute({ type: 'addSketchItems', featureId: 'h', entities: [], constraints: [{ id: 'mine:r', type: 'radius', circle: mine.id, value: '6' }] });
  await H.waitFor(() => st().sketchSolve?.status === 'fully', 5000, 'the sketch to be fully defined');
  await window.__shot?.('sketch-snap-circle');
  H.check(solves.length > 0 && !solves.some((s) => /^(failed|over)/.test(s)), `the sketch never failed on the way: ${solves.join(' | ')}`);
  stop();

  // 5. the finished part is cut there, and follows the base when that one moves in the assembly
  document.querySelector('.property-manager .pm-ok').click();
  await H.waitFor(() => !st().editing, 5000, 'the sketch to close');
  await H.settle();
  H.check(st().result.features.every((x) => x.status === 'ok' && !x.warnings?.length), `the part rebuilds: ${JSON.stringify(st().result.features)}`);
  const cut = cutAt(st().result.mass, 6);
  H.check(near(cut, center, 1e-5), `the hole is cut at ${cut}, the base has it at ${center}`);
  await H.save(COVER);
  document.querySelector('[data-action="finishPartEdit"]').click();
  await H.waitFor(() => !st().editingPart, 10000, 'the assembly back');
  await H.loaded();
  const moved = [X + 3, Y - 2];
  store.assembly.execute({ type: 'setPlacements', placements: [{ componentId: 'base', placement: baseAt(...moved) }] });
  const massNow = () => H.asm().builds.get(store.assembly.settledLeaves().find((l) => l.top === 'cover').key)?.mass;
  await H.waitFor(() => { const m = massNow(); return m && near(cutAt(m, 6), onCover([20, 15], moved), 1e-5); }, 20000, 'the hole of the cover to follow the base');
  const followed = cutAt(massNow(), 6);
  return { corner, center, cut, followed, solves: solves.length };
};
