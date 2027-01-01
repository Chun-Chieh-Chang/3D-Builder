// The mechanical mates other than the gear (ADR 0341), made and moved the way a person does: the elements are clicked in the view, the value is typed in the
// PropertyManager, the parts are dragged with the mouse. What a mate has to do is worked out here from its definition, not read from the solver. (The gear: manual-asm-flexible.js.)
//
//   await __mechMates.hinge();
//   await __mechMates.slot();
//   await __mechMates.screwRight();
//   await __mechMates.screwLeft();
//   await __mechMates.rack();
//   await __mechMates.universal();
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2, { store } = H;
const model = await import(`${root}packages/model/src/index.ts`);
const io = await import(`${root}packages/io/src/index.ts`);
const M = (window.__mechMates = {});

// ---------------------------------------------------------------- the parts: drawn on the top plane, so (x, y) of a drawing is (x, −y) in x and z, and y is up
const top = { kind: 'datum', name: 'plane:top' };
const rect = (x, y, w, h) => {
  const c = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  return {
    entities: [...c.map(([px, py], i) => ({ id: `p${i}`, type: 'point', x: px, y: py })), ...[0, 1, 2, 3].map((i) => ({ id: `l${i}`, type: 'line', p1: `p${i}`, p2: `p${(i + 1) % 4}` }))],
    constraints: c.map((_, i) => ({ id: `f${i}`, type: 'fix', point: `p${i}` })),
  };
};
const circle = (x, y, r) => ({ entities: [{ id: 'kc', type: 'point', x, y }, { id: 'k', type: 'circle', center: 'kc', radius: r }], constraints: [{ id: 'kf', type: 'fix', point: 'kc' }, { id: 'kr', type: 'radius', circle: 'k', value: String(r) }] });
/** A solid of that height over the first outline, with the other outlines cut through it: its faces are e:cap:start, e:cap:end, e:side:s.s*, x0:side:h0.h0*, x1:… */
const part = (height, outline, ...cuts) => {
  // every id of a part is its own: those of a sketch get its name in front
  const own = (id, x) => Object.fromEntries(Object.entries(x).map(([key, v]) => [key, ['id', 'p1', 'p2', 'center', 'point', 'circle'].includes(key) ? `${id}${v}` : v]));
  const sketch = (id, g) => ({ id, type: 'sketch', name: `草圖 ${id}`, suppressed: false, plane: top, entities: g.entities.map((x) => own(id, x)), constraints: g.constraints.map((x) => own(id, x)) });
  const extrude = (id, s, op, dir1) => ({ id, type: 'extrude', name: `伸長 ${id}`, suppressed: false, sketch: s, op, dir1 });
  const features = [sketch('s', outline), extrude('e', 's', 'boss', { type: 'blind', depth: String(height) })];
  // a cut on a datum plane goes into the material when it is reversed
  cuts.forEach((g, i) => features.push(sketch(`h${i}`, g), extrude(`x${i}`, `h${i}`, 'cut', { type: 'throughAll', reverse: true })));
  return features.reduce((doc, feature, index) => model.applyCommand(doc, { type: 'insertFeature', feature, index }), model.createEmptyPart());
};
const THICK = 10;
const HOLE = [30, 20]; // x and y in the drawing of the base
const SLOT = { from: 70, to: 100, y: 30 };
const LEAF_HOLE = [10, 15];
const PARTS = {
  base: () => part(THICK, rect(0, 0, 120, 60), circle(...HOLE, 5), rect(SLOT.from, SLOT.y - 5, SLOT.to - SLOT.from, 10), circle(SLOT.from, SLOT.y, 5), circle(SLOT.to, SLOT.y, 5)),
  pin: () => part(30, circle(0, 0, 5)),
  leaf: () => part(6, rect(0, 0, 50, 30), circle(...LEAF_HOLE, 5)),
  rack: () => part(10, rect(0, 0, 80, 10)),
  pinion: () => part(10, circle(0, 0, 10)),
};
const BASE_TOP = 'e:cap:end';
const THE_HOLE = 'x0:side:h0.h0k';
const SLOT_ENDS = ['x2:side:h2.h2k', 'x3:side:h3.h3k'];
const ROUND = 'e:side:s.sk';
const BOTTOM = 'e:cap:start';

// ---------------------------------------------------------------- the assemblies
const UP = [0, 1, 0];
const STILL = [0, 0, 0, 1];
const turn = (axis, angle) => [...axis.map((v) => v * Math.sin(angle / 2)), Math.cos(angle / 2)];
const at = (position, rotation = STILL) => ({ position, rotation });
/** Opens an assembly of these components [id, part, placement, fixed] with these mates [type, [component, face], [component, face], align]. */
const open = async (components, mates = []) => {
  H.ready();
  await H.project({});
  for (const name of new Set(components.map((c) => c[1]))) await H.writeAt(`${name}.3dbx`, await io.writePartFile(PARTS[name]()));
  let doc = model.createEmptyAssembly();
  const files = new Map();
  for (const [id, name, placement, fixed = false] of components) {
    const known = files.get(name);
    const file = known ?? { id: `file${files.size + 1}`, count: 0 };
    files.set(name, file);
    file.count++;
    doc = model.applyAssemblyCommand(doc, { type: 'insertComponent', ...(known ? {} : { file: { id: file.id, path: `${name}.3dbx` } }), component: { id, file: file.id, instance: file.count, fixed, placement } });
  }
  const side = ([component, name]) => ({ component, ref: { kind: 'face', name } });
  mates.forEach(([type, a, b, align], i) => (doc = model.applyAssemblyCommand(doc, { type: 'insertMate', mate: { id: `mate${i + 1}`, name: `結合${i + 1}`, type, a: side(a), b: side(b), align, suppressed: false } })));
  await H.writeAt('機構.3dba', await io.writeAssemblyFile(doc));
  await H.open('機構.3dba');
  await settled();
  held();
  await H.hud('等角');
  await H.hud('全部顯示');
};
const settled = () => H.waitFor(() => H.asm().solution && !store.assembly.solvePending && !H.asm().drag, 15000, 'the mates to settle');
/** Every mate of the assembly holds. */
const held = () => {
  const bad = [...H.asm().solution.mates].filter(([, m]) => m.status !== 'ok').map(([id, m]) => `${id} ${m.status} ${m.message ?? ''}`);
  H.check(bad.length === 0, `every mate holds: ${bad.join('; ')}`);
};

// ---------------------------------------------------------------- the PropertyManager
const shot = (name) => window.__shot?.(name);
const panel = (selector) => document.querySelector(`.property-manager ${selector}`);
/** 「結合」, the mate's button, then each element clicked in the view. */
const begin = async (type, elements) => {
  await H.action('組合件', '結合');
  panel(`[data-mate="${type}"]`).click();
  await H.wait(150);
  const boxes = document.querySelectorAll('.property-manager .selection-box li.empty').length;
  H.check(boxes === elements.length, `${type} asks for ${elements.length} elements: ${boxes}`);
  for (const [component, kind, name] of elements) await H.pickOn(component, kind, name);
  await previewed(type);
};
const previewed = async (what) => {
  await H.waitFor(() => H.asm().solution?.mates.get('preview')?.status === 'ok' && !store.assembly.solvePending, 10000, `the preview of ${what}: ${H.asm().solution?.mates.get('preview')?.message ?? ''}`);
  await H.wait(100);
};
const tick = async (label) => {
  const row = [...document.querySelectorAll('.property-manager label.checkbox')].find((l) => l.textContent === label);
  H.check(row, `the box ${label}`);
  row.querySelector('input').click();
  await H.wait(150);
  await previewed(label);
};
/** ✓, then ✕: the PropertyManager stays open for the next mate. */
const accept = async (type) => {
  await shot(`${type} panel`);
  await H.mateOk();
  if (H.asm().mate) panel('.pm-cancel').click();
  await H.waitFor(() => !H.asm().mate, 5000, 'the PropertyManager to close');
  await settled();
  const mate = H.asm().doc.mates.at(-1);
  H.check(mate.type === type, `a ${type} mate is added: ${mate.type}`);
  held();
  return mate;
};
const dof = (id) => H.asm().solution.components.get(id)?.dof;

// ---------------------------------------------------------------- the mouse, and what it did
const pose = (id) => structuredClone(store.assembly.poseOf(id));
/** A place on the screen where the component is in front, a few pixels all round. */
const over = (id) => {
  const r = H.rect();
  for (let y = r.top + 60; y < r.bottom - 60; y += 3) for (let x = r.left + 20; x < r.right - 20; x += 3) {
    const on = (dx, dy) => store.viewer.pickInstance(x + dx, y + dy) === id;
    if (document.elementFromPoint(x, y) === H.canvas() && on(0, 0) && on(3, 0) && on(-3, 0) && on(0, 3) && on(0, -3)) return { x, y };
  }
  throw new Error(`${id} is nowhere in front`);
};
/** Drags the component by pixels: the left button moves it, the right one turns it. */
const drag = async (id, dx, dy, button = 'left') => {
  const from = over(id);
  await H.drag(H.line(from, { x: from.x + dx, y: from.y + dy }), button);
  await settled();
  held();
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const rotate = ([x, y, z, w], v) => { const t = cross([x, y, z], v).map((c) => 2 * c); const u = cross([x, y, z], t); return v.map((c, i) => c + w * t[i] + u[i]); };
const place = (p, v) => rotate(p.rotation, v).map((c, i) => c + p.position[i]);
const distance = (a, b) => Math.hypot(...a.map((v, i) => v - b[i]));
/** How far something turned about a fixed axis (radians, within half a turn); it must have turned about nothing else. */
const turned = (from, to, axis = UP) => {
  const [a, b] = [from.rotation, to.rotation];
  const inv = [-a[0], -a[1], -a[2], a[3]];
  const v = cross(b, inv).map((c, i) => c + b[3] * inv[i] + inv[3] * b[i]);
  const w = b[3] * inv[3] - b[0] * inv[0] - b[1] * inv[1] - b[2] * inv[2];
  const along = v.reduce((s, c, i) => s + c * axis[i], 0);
  H.check(Math.hypot(...v.map((c, i) => c - along * axis[i])) < 1e-6, `it turns about its axis only: ${v}`);
  const angle = 2 * Math.atan2(along, w);
  return angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));
};
const close = (a, b, eps, what) => H.check(Math.abs(a - b) <= eps, `${what}: ${a}, expected ${b}`);

// ---------------------------------------------------------------- the mates
const holeAxis = [HOLE[0], -HOLE[1]]; // x and z

M.hinge = async () => {
  await open([['base', 'base', at([0, 0, 0]), true], ['leaf', 'leaf', at([5, 32, -28], turn([0.6, 0, 0.8], 0.25))]]);
  await begin('hinge', [['base', 'face', THE_HOLE], ['leaf', 'face', THE_HOLE], ['base', 'face', BASE_TOP], ['leaf', 'face', BOTTOM]]);
  await accept('hinge');
  // the middle of the leaf's hole, at its underside, sits on the middle of the base's, at its top
  const off = () => distance(place(pose('leaf'), [LEAF_HOLE[0], 0, -LEAF_HOLE[1]]), [holeAxis[0], THICK, holeAxis[1]]);
  H.check(off() < 1e-5, `the leaf sits on the hinge: ${off()} mm off`);
  H.check(dof('leaf') === 1, `only the turn is left: ${dof('leaf')}`);
  const before = pose('leaf');
  await drag('leaf', 45, 0, 'right');
  const angle = turned(before, pose('leaf'));
  H.check(Math.abs(angle) > 0.1, `the right button turns it: ${angle}`);
  H.check(off() < 1e-5, `it stays on the hinge as it turns: ${off()} mm off`);
  // pulled up, it cannot come off
  await drag('leaf', 0, -90);
  turned(before, pose('leaf'));
  H.check(off() < 1e-5, `it does not lift off: ${off()} mm off`);
  await shot('hinge');
  return { pass: true, angle };
};

M.slot = async () => {
  await open([['base', 'base', at([0, 0, 0]), true], ['pin', 'pin', at([82, 14, -12], turn([1, 0, 0], 0.15))]]);
  await begin('slot', [['base', 'face', SLOT_ENDS[0]], ['base', 'face', SLOT_ENDS[1]], ['pin', 'face', ROUND]]);
  const middle = (SLOT.from + SLOT.to) / 2;
  const onLine = (what) => {
    const p = pose('pin');
    const up = rotate(p.rotation, UP);
    H.check(Math.hypot(up[0], up[2]) < 1e-5, `${what}: the pin stands along the slot's ends: ${up}`);
    close(p.position[2], -SLOT.y, 1e-4, `${what}: the pin is on the line of the slot`);
    return p.position[0];
  };
  const loose = onLine('preview');
  H.check(Math.abs(loose - middle) > 0.5, `not in the middle on its own: ${loose}`);
  await tick('在狹槽中央');
  close(onLine('centered'), middle, 1e-4, 'centered, the pin is in the middle');
  await tick('在狹槽中央');
  await accept('slot');
  H.check(dof('pin') === 3, `it slides, turns and goes up and down: ${dof('pin')}`);
  // pulled far past each end, seen from above (x is to the right)
  await H.hud('上視');
  await H.hud('全部顯示');
  const px = H.worldToClient([SLOT.to + 15, 0, 0]).x - H.worldToClient([middle, 0, 0]).x;
  const ends = [];
  for (const way of [1, -1]) {
    const height = pose('pin').position[1];
    for (let k = 0; k < 2; k++) await drag('pin', Math.round(way * px * 1.5), 0);
    close(pose('pin').position[1], height, 0.1, 'pulled past the end, it does not run off along the line of sight');
    ends.push(onLine(way > 0 ? 'right' : 'left'));
  }
  close(ends[0], SLOT.to, 1e-3, 'it stops at the right end');
  close(ends[1], SLOT.from, 1e-3, 'it stops at the left end');
  await drag('pin', Math.round(px * 0.5), 0);
  const inside = onLine('between');
  H.check(inside > SLOT.from + 2 && inside < SLOT.to - 2, `it can stand anywhere between: ${inside}`);
  await shot('slot');
  return { pass: true, loose, ends, inside };
};

const screw = async (hand) => {
  const LEAD = 40;
  await open([['base', 'base', at([0, 0, 0]), true], ['pin', 'pin', at([36, 3, -26])]]);
  await begin('screw', [['base', 'face', THE_HOLE], ['pin', 'face', ROUND]]);
  await H.mateValue(String(LEAD));
  await previewed('the lead');
  if (hand === 'left') await tick('左旋');
  const mate = await accept('screw');
  H.check(mate.value === String(LEAD) && !!mate.flip === (hand === 'left'), `the typed lead and the hand are kept: ${JSON.stringify(mate)}`);
  H.check(dof('pin') === 1, `one freedom, along and round together: ${dof('pin')}`);
  const onAxis = () => close(Math.hypot(pose('pin').position[0] - holeAxis[0], pose('pin').position[2] - holeAxis[1]), 0, 1e-5, 'the pin is on the axis of the hole');
  onAxis();
  // a right-handed thread goes along its axis a lead for a turn that way round
  const sense = hand === 'right' ? 1 : -1;
  const moves = [];
  for (const [dx, dy, button] of [[0, -25, 'left'], [40, 0, 'right']]) {
    const before = pose('pin');
    await drag('pin', dx, dy, button);
    const after = pose('pin');
    const [rise, angle] = [after.position[1] - before.position[1], turned(before, after)];
    H.check(Math.abs(rise) > 1 && Math.abs(rise) < LEAD / 2, `the ${button} button moves it, less than half a turn: ${rise} mm`);
    close(rise, (sense * LEAD * angle) / (2 * Math.PI), 1e-4, `${hand}-handed, by the ${button} button: it goes a lead for a turn`);
    onAxis();
    moves.push({ button, rise, angle });
  }
  H.check(moves[0].rise > 0, `pulled up, it goes up: ${moves[0].rise}`);
  await shot(`screw ${hand}`);
  return { pass: true, moves };
};
M.screwRight = () => screw('right');
M.screwLeft = () => screw('left');

M.rack = async () => {
  const R = 10;
  await open(
    [['base', 'base', at([0, 0, 0]), true], ['rack', 'rack', at([8, THICK, 0])], ['pinion', 'pinion', at([holeAxis[0], THICK, holeAxis[1]])]],
    [
      ['coincident', ['base', BASE_TOP], ['rack', BOTTOM], 'antiAligned'],
      ['coincident', ['base', 'e:side:s.sl0'], ['rack', 'e:side:s.sl0'], 'aligned'],
      ['concentric', ['base', THE_HOLE], ['pinion', ROUND], 'aligned'],
      ['coincident', ['base', BASE_TOP], ['pinion', BOTTOM], 'antiAligned'],
    ],
  );
  H.check(dof('rack') === 1 && dof('pinion') === 1, 'the rack slides and the pinion turns, each on its own');
  const { edgeNames } = store.assembly.buildOf('rack');
  const along = edgeNames.find((name) => name.includes('e:cap:end') && name.includes('e:side:s.sl0')); // the upper front edge
  H.check(along, `an edge along the rack: ${edgeNames}`);
  const from = [pose('rack'), pose('pinion')];
  await begin('rack', [['rack', 'edge', along], ['pinion', 'face', ROUND]]);
  const offered = panel('.value-input input').value;
  H.check(offered === `pi*${2 * R}`, `a turn of the pinion is offered as the travel: ${offered}`);
  await accept('rack');
  H.check(distance(from[0].position, pose('rack').position) < 1e-5 && Math.abs(turned(from[1], pose('pinion'))) < 1e-6, 'nothing moves when the mate is added');
  // rolling: the rack is on the +z side of the pinion, which turning by θ about +y takes it r·θ along +x
  const moves = [];
  for (const [id, dx, button] of [['pinion', 60, 'right'], ['rack', 50, 'left'], ['rack', -90, 'left']]) {
    const before = [pose('rack'), pose('pinion')];
    await drag(id, dx, 0, button);
    const after = [pose('rack'), pose('pinion')];
    const d = after[0].position.map((v, i) => v - before[0].position[i]);
    H.check(Math.hypot(d[1], d[2]) < 1e-5 && Math.abs(turned(before[0], after[0])) < 1e-6, `the rack only slides: ${d}`);
    H.check(distance(before[1].position, after[1].position) < 1e-5, 'the pinion only turns');
    const angle = turned(before[1], after[1]);
    H.check(Math.abs(d[0]) > 1 && Math.abs(d[0]) < Math.PI * R, `dragging the ${id} moves the rack, less than half a turn: ${d[0]} mm`);
    close(d[0], R * angle, 1e-4, `dragging the ${id}: it rolls without slipping`);
    moves.push({ id, travel: d[0], angle });
  }
  H.check(moves[1].travel * moves[2].travel < 0, 'dragged the other way, it goes back');
  await shot('rack');
  return { pass: true, moves };
};

M.universal = async () => {
  const LEAN = Math.PI / 4;
  const seat = [holeAxis[0], THICK, holeAxis[1]];
  const leaning = at([70, 30, 0], turn([0, 0, 1], -LEAN));
  await open(
    [['base', 'base', at([0, 0, 0]), true], ['stand', 'base', leaning, true], ['in', 'pin', at(seat)], ['out', 'pin', at(place(leaning, seat), leaning.rotation)]],
    [['base', 'in'], ['stand', 'out']].flatMap(([stand, shaft]) => [
      ['concentric', [stand, THE_HOLE], [shaft, ROUND], 'aligned'],
      ['coincident', [stand, BASE_TOP], [shaft, BOTTOM], 'antiAligned'],
    ]),
  );
  H.check(dof('in') === 1 && dof('out') === 1, 'each shaft turns on its own');
  await begin('universal', [['in', 'face', ROUND], ['out', 'face', ROUND]]);
  await accept('universal');
  const start = { in: pose('in'), out: pose('out') };
  const axis = rotate(leaning.rotation, UP);
  // the law of a Hooke joint whose driving pin is square to the plane of the shafts at the start
  const law = (angle) => Math.atan2(Math.sin(angle) * Math.cos(LEAN), Math.cos(angle));
  const both = () => [turned(start.in, pose('in')), turned(start.out, pose('out'), axis)];
  const seen = [];
  for (const id of ['in', 'in', 'out']) {
    await drag(id, 50, 0, 'right');
    const [a, b] = both();
    close(b, law(a), 1e-5, `turned by the ${id === 'in' ? 'driving' : 'driven'} shaft, the other follows the law of the joint`);
    seen.push([a, b]);
  }
  H.check(seen.every(([a], i) => Math.abs(a - (seen[i - 1]?.[0] ?? 0)) > 0.05), `each drag turns it: ${JSON.stringify(seen)}`);
  H.check(Math.max(...seen.map(([a, b]) => Math.abs(a - b))) > 0.05, `the two do not turn alike, so the law is put to the test: ${JSON.stringify(seen)}`);
  await shot('universal');
  // saved and opened again: still a joint, and as it was left
  await store.save();
  await H.wait(300);
  await H.open('機構.3dba');
  await settled();
  held();
  const again = both();
  close(again[0], seen.at(-1)[0], 1e-6, 'opened again, the driving shaft is where it was');
  close(again[1], seen.at(-1)[1], 1e-6, 'opened again, the driven shaft is where it was');
  await H.hud('等角');
  await H.hud('全部顯示');
  await drag('in', -40, 0, 'right');
  const [a, b] = both();
  H.check(Math.abs(a - again[0]) > 0.05, 'it still turns');
  close(b, law(a), 1e-5, 'opened again, it still follows the law');
  return { pass: true, seen };
};
