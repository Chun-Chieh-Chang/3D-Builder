// ADR 0324 slice 4 in the real interface: the list of external references of a part, a file that is not found, 「鎖住」, 「改接」 and 「斷開」.
// A cover with a hole that follows the hole of another part is opened, saved, left without the other file, given it back, locked, relinked (tried first,
// refused, applied with a lost line, undone), broken and joined again; then the same part in an assembly. The hole's place is read from the centre of mass
// the kernel measured, not from the document. Run in a freshly loaded app page (http://127.0.0.1:5391, viewport 1280×720):
//
//   await __externalRefs.run();

const here = new URL(import.meta.url).pathname;
const root = here.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
const model = await import(`${root}packages/model/src/index.ts`);
const io = await import(`${root}packages/io/src/index.ts`);
const T = (window.__externalRefs = {});

const HOLE = '{e:cap:end|x:side:h.k}';
const COVER = 'cover.3dbx';
const BASE = 'base.3dbx';
const S = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };
const front = { kind: 'datum', name: 'plane:front' };
const rect = (w, h) => {
  const c = [[0, 0], [w, 0], [w, h], [0, h]];
  return {
    entities: [...c.map(([x, y], i) => ({ id: `p${i}`, type: 'point', x, y })), ...[0, 1, 2, 3].map((i) => ({ id: `l${i}`, type: 'line', p1: `p${i}`, p2: `p${(i + 1) % 4}` }))],
    constraints: c.map((_, i) => ({ id: `f${i}`, type: 'fix', point: `p${i}` })),
  };
};
const circle = (x, y, r, ref) => ({ entities: [{ id: 'kc', type: 'point', x, y }, { id: 'k', type: 'circle', center: 'kc', radius: r, ...(ref ? { ref } : {}) }], constraints: ref ? [] : [{ id: 'kf', type: 'fix', point: 'kc' }, { id: 'kr', type: 'radius', circle: 'k', value: String(r) }] });
const part = (...features) => features.reduce((doc, feature, index) => model.applyCommand(doc, { type: 'insertFeature', feature, index }), model.createEmptyPart());
const sketch = (id, plane, g) => ({ id, type: 'sketch', name: id === 'h' ? '草圖孔' : '草圖外形', suppressed: false, plane, ...g });
const extrude = (id, s, op, dir1) => ({ id, type: 'extrude', name: id === 'e' ? '板' : '孔', suppressed: false, sketch: s, op, dir1 });
const end = { kind: 'face', name: 'e:cap:end' };
/** The other part: a 40 × 30 × 12 plate with a hole of radius 4 at (x, 15); without one when x is null. */
const base = (x) => part(sketch('s', front, rect(40, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '12' }), ...(x === null ? [] : [sketch('h', end, circle(x, 15, 4)), extrude('x', 'h', 'cut', { type: 'throughAll' })]));
/** The cover: 60 × 30 × 10, its hole taken from the other part. */
const cover = (path = BASE, owner) => ({
  ...part(sketch('s', front, rect(60, 30)), extrude('e', 's', 'boss', { type: 'blind', depth: '10' }), sketch('h', end, circle(20, 15, 4, { kind: 'edge', name: HOLE, external: 'x1' })), extrude('x', 'h', 'cut', { type: 'throughAll' })),
  externalRefs: [{ id: 'x1', path, pose: S, ...(owner ? { owner } : {}) }],
});
const write = async (path, doc) => H.writeAt(path, await io.writePartFile(doc));
const saved = async (path = COVER) => (await io.readPartFile(await H.readAt(path))).doc;

const st = () => store.getState();
const $ = (s) => document.querySelector(s);
const press = async (s, what = s) => {
  const b = await H.waitFor(() => $(s), 8000, what);
  H.check(!b.disabled, `${what} can be pressed`);
  b.click();
  await H.wait(60);
};
const row = () => $('[data-action="externalRefs"]');
const item = () => $('[data-external="x1"]');
const state = () => item()?.dataset.state;
/** Where the hole is, from the measured centre of mass: V·cx = 18000·30 − Vhole·x. */
const holeAt = () => {
  const { volume, center } = st().result.mass;
  const v = 18000 - volume;
  H.check(Math.abs(v - Math.PI * 160) < 1e-6, `the hole has its size: ${v}`);
  return (18000 * 30 - volume * center[0]) / v;
};
const holeIs = async (x, what) => {
  await H.settle();
  const at = holeAt();
  H.check(Math.abs(at - x) < 1e-6, `${what}: the hole is at ${x}, not ${at}`);
};
const target = async (file) => {
  await press('[data-action="externalRelink"]', '改接…');
  await press(`[data-target="${file}"]:not([data-component])`, file);
  return H.waitFor(() => $('[data-trial]'), 20000, `the trial of ${file}`);
};
const undo = async () => {
  store.undo();
  await H.settle();
};

T.run = async () => {
  H.ready();
  await H.project({});
  await write(BASE, base(20));
  await write('base2.3dbx', base(33));
  await write('nohole.3dbx', base(null));
  await write('loop.3dbx', cover(COVER));
  await write(COVER, cover());

  // 1. opened on its own, before any project folder is known: it says so where the list is, and does not ask by itself
  await H.open('nohole.3dbx');
  H.check(!row(), 'a part that takes nothing from another has no such line');
  await H.open(COVER);
  H.check(!$('.modal'), 'no question comes up by itself');
  H.check(row()?.textContent.includes('外部參照 (1)'), `the line at the top of the tree: ${row()?.textContent}`);
  await H.shot?.('external-no-folder');
  row().click();
  await H.waitFor(() => item(), 3000, 'the list');
  H.check(state() === 'missing', `without a folder it cannot be read: ${state()}`);
  await press('[data-action="externalFolder"]', '選擇專案資料夾…');
  await H.modalButton('選擇資料夾…');
  await H.waitFor(() => state() === 'following', 20000, 'the other part to be read');
  await holeIs(20, 'read from the other part');
  H.check(!$('[data-external-status]'), 'nothing is wrong now');
  H.check(!st().dirty, 'reading it makes nothing dirty');
  await press('[data-feature="h"]', 'the sketch that uses it');
  H.check(st().selected === 'h', 'a click on the use selects the sketch');

  // 2. a save keeps the last lines; without the other file the shape stays, and three places say which file is missing
  store.execute({ type: 'renameFeature', featureId: 'e', name: '蓋板' });
  await H.save(COVER);
  H.check((await saved()).externalRefs[0].lastGeometry?.['h:k']?.c?.[0] === 20, `the last lines are in the file: ${JSON.stringify((await saved()).externalRefs)}`);
  await H.root.removeEntry(BASE);
  await H.open('nohole.3dbx');
  await H.open(COVER);
  H.check(!$('.modal'), 'a missing file does not stop the opening');
  await holeIs(20, 'the last lines');
  H.check($('.external-refs.warning') && row().textContent.includes('讀不到'), `the line warns: ${row().textContent}`);
  H.check($('[data-external-status]')?.textContent.includes(BASE), `the status bar names the file: ${$('.status-bar').textContent}`);
  H.check(st().result.features.find((f) => f.id === 'h').warnings?.some((w) => w.includes(BASE)), 'and so does the sketch');
  H.check([...document.querySelectorAll('.feature-tree .tree-row')].some((r) => r.textContent.includes('草圖孔') && r.querySelector('.status-warning')), 'the sketch is marked in the tree');
  $('[data-external-status]').click();
  await H.waitFor(() => item(), 3000, 'the list, from the status bar');
  H.check(item().textContent.includes('不是最新'), `it says the lines are not the latest: ${item().textContent}`);

  // 3. the file is back, with its hole elsewhere
  await write(BASE, base(25));
  await press('[data-action="externalReread"]', '重新讀取');
  await holeIs(25, 'read again');
  H.check(state() === 'following' && !$('[data-external-status]'), 'the warning is gone');

  // 4. locked: it stays as it is, also in the file; unlocked: it is up to date
  await press('[data-action="externalLock"]', '鎖住');
  await H.waitFor(() => state() === 'locked', 5000, 'the lock');
  await write(BASE, base(30));
  await press('[data-action="externalReread"]', '重新讀取');
  await holeIs(25, 'locked');
  await H.save(COVER);
  await H.open('nohole.3dbx');
  await H.open(COVER);
  await holeIs(25, 'locked, opened again');
  row().click();
  await H.waitFor(() => state() === 'locked', 3000, 'the lock in the file');
  await press('[data-action="externalUnlock"]', '解鎖');
  await holeIs(30, 'unlocked');
  await undo();
  H.check(state() === 'locked', 'undo locks it again');
  await holeIs(25, 'locked again');
  store.redo();
  await holeIs(30, 'redo');

  // 5. relinking is tried first; nothing changes until it is applied
  const before = JSON.stringify(st().doc);
  let trial = await target('base2.3dbx');
  H.check(trial.dataset.trial === 'found' && trial.textContent.includes('1 處全部對得上'), `all found: ${trial.textContent}`);
  H.check(JSON.stringify(st().doc) === before, 'the trial changes nothing');
  await holeIs(30, 'while it is tried');
  await press('[data-action="externalCancel"]', '取消');
  await press('[data-target="loop.3dbx"]', 'a part that refers back');
  trial = await H.waitFor(() => $('[data-trial]'), 20000, 'the refusal');
  H.check(trial.dataset.trial === 'refused' && !$('[data-action="externalApply"]'), `a part that refers back is refused: ${trial.textContent}`);
  await press('[data-action="externalCancel"]', '取消');
  await press('[data-target="nohole.3dbx"]', 'a part without the hole');
  trial = await H.waitFor(() => $('[data-trial="lost"]'), 20000, 'the lost line');
  H.check(trial.textContent.includes('1 處對不上') && trial.textContent.includes('草圖孔') && trial.textContent.includes('仍然改接'), `what is lost is listed: ${trial.textContent}`);
  await H.shot?.('external-lost');
  await press('[data-action="externalApply"]', '仍然改接');
  await H.settle();
  H.check(st().result.features.find((f) => f.id === 'h').status === 'error', 'the sketch is marked as an error');
  await undo();
  H.check(JSON.stringify(st().doc) === before, 'undo takes the relink back');
  await holeIs(30, 'after undo');
  await target('base2.3dbx');
  await press('[data-action="externalApply"]', '改接');
  await holeIs(33, 'relinked');
  H.check(st().doc.externalRefs[0].path === 'base2.3dbx', 'the new file is named');

  // 6. broken: the same shape that needs no other file; undo joins it again
  await press('[data-action="externalBreak"]', '斷開');
  await H.waitFor(() => !row(), 5000, 'the line to go');
  await holeIs(33, 'broken');
  H.check(st().result.features.every((f) => f.status === 'ok' && !f.warnings?.length), 'no error or warning');
  H.check(st().result.features.find((f) => f.id === 'h').sketch.status === 'fully', 'the sketch is fully defined');
  await undo();
  H.check(!!row(), 'undo joins it again');
  store.redo();
  await H.settle();
  await H.save(COVER);
  await H.root.removeEntry('base2.3dbx');
  await H.open('nohole.3dbx');
  await H.open(COVER);
  await holeIs(33, 'broken, opened again without the other file');
  H.check(!row() && !$('[data-external-status]'), 'nothing is said of another file');

  // 7. in an assembly: a component whose other part is missing warns; edited in place it can be pointed at another part of the assembly, where that one is
  const ASM = 'external.3dba';
  await write('gone.3dbx', base(20));
  await write(BASE, base(12));
  const owner = { assembly: ASM, component: 'cover', otherComponent: 'old' };
  await write(COVER, { ...cover('gone.3dbx', owner), externalRefs: [{ id: 'x1', path: 'gone.3dbx', pose: S, owner, lastGeometry: { 'h:k': { kind: 'circle', c: [20, 15], r: 4 } } }] });
  await H.root.removeEntry('gone.3dbx');
  let asm = model.createEmptyAssembly();
  const put = (file, component) => (asm = model.applyAssemblyCommand(asm, { type: 'insertComponent', file, component: { fixed: true, instance: 1, ...component } }));
  put({ id: 'f1', path: COVER }, { id: 'cover', file: 'f1', placement: S });
  put({ id: 'f2', path: BASE }, { id: 'base', file: 'f2', placement: { position: [30, 0, -12], rotation: [0, 0, 0, 1] } });
  await H.writeAt(ASM, await io.writeAssemblyFile(asm));
  await H.open(ASM);
  const key = H.asm().files.get(COVER).key;
  H.check(H.asm().builds.get(key).problems.some((p) => p.includes('gone.3dbx')), `the component says which file: ${JSON.stringify(H.asm().builds.get(key).problems)}`);
  await H.menu('cover<1>', '開啟零件');
  await H.waitFor(() => st().editingPart, 10000, 'the part in place');
  await H.settle();
  H.check($('[data-external-status]')?.textContent.includes('gone.3dbx'), 'the status bar says it while the part is edited in place');
  row().click();
  await press('[data-action="externalRelink"]', '改接…');
  await press('[data-component="base"]', 'the other part of the assembly');
  trial = await H.waitFor(() => $('[data-trial]'), 20000, 'the trial');
  H.check(trial.dataset.trial === 'found', `found in the assembly's part: ${trial.textContent}`);
  await H.shot?.('external-assembly');
  await press('[data-action="externalApply"]', '改接');
  await holeIs(42, 'where the assembly has the other part (30 + 12)');
  H.check(st().doc.externalRefs[0].owner.otherComponent === 'base', `the assembly's component is recorded: ${JSON.stringify(st().doc.externalRefs[0])}`);
  // a locked part gives no new lines: said, and nothing is added
  await press('[data-action="externalLock"]', '鎖住');
  await H.waitFor(() => state() === 'locked', 5000, 'the lock');
  await H.menu('草圖孔', '編輯草圖');
  await H.waitFor(() => st().editing?.kind === 'sketch' && store.viewer?.context.size === 1, 10000, 'the sketch and the other part');
  store.sketcher.setTool('convert');
  const locked = JSON.stringify(st().doc);
  store.set({ notice: null });
  store.pickContext('base', 'edge', 0);
  await H.waitFor(() => st().notice?.kind === 'error', 5000, 'the refusal');
  H.check(st().notice.text.includes(BASE) && JSON.stringify(st().doc) === locked, `a locked part is refused: ${st().notice.text}`);
  $('.property-manager .pm-ok').click();
  await H.waitFor(() => !st().editing, 5000, 'the sketch to close');
  await H.settle();
  await H.save(COVER);
  const last = (await saved()).externalRefs[0];
  H.check(last.locked && Math.abs(last.lastGeometry['h:k'].c[0] - 42) < 1e-9, `the lock and its lines are saved: ${JSON.stringify(last)}`);
  $('[data-action="finishPartEdit"]').click();
  await H.waitFor(() => !st().editingPart, 10000, 'the assembly back');
  await H.loaded();
  H.check(H.asm().builds.get(H.asm().files.get(COVER).key).problems.length === 0, 'the component has no warning now');
  return { ok: true };
};
