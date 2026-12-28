// A mate that contradicts others says which and by how much (ADR 0325): in the mate PropertyManager, on the tree's row and in 「錯誤為何？」.
//   await __mateConflict.run();
const root = new URL(import.meta.url).pathname.replace(/tests\/e2e\/[^/]*$/, '');
await import(`${root}tests/e2e/phase2-assembly.js?` + Date.now());
const H = window.__ui2;
const { store } = H;
window.__mateConflict = {
  run: async () => {
    H.ready();
    await H.project({ 'plate.3dbx': `${H.GOLDEN}locating-plate.3dbx` });
    await H.action('檔案', '新組合件');
    if (store.getState().folderRequest) await H.modalButton('選擇資料夾…');
    const first = await H.insert('plate.3dbx');
    const second = await H.insert('plate.3dbx', [0.75, 0.3]);
    await H.loaded();
    const a = store.assembly;
    const plane = (component, name) => ({ component, ref: { kind: 'datum', name } });
    const state = () => a.getState();
    const conflict = (id) => state().solution?.mates.get(id);
    a.execute({ type: 'insertMates', mates: [
      { id: 'mate1', name: '右面貼齊', type: 'coincident', a: plane(first.id, 'plane:right'), b: plane(second.id, 'plane:right'), align: 'aligned' },
      { id: 'mate2', name: '頂面貼齊', type: 'coincident', a: plane(first.id, 'plane:top'), b: plane(second.id, 'plane:top'), align: 'aligned' },
    ] });
    await H.waitFor(() => conflict('mate2')?.status === 'ok', 10000, 'the first two mates');

    // while it is being defined: the panel says so before the mate is added
    a.startMate();
    a.pickElement(plane(first.id, 'plane:right'));
    a.pickElement(plane(second.id, 'plane:right'));
    a.setMateType('distance');
    a.setMateOptions({ value: '48.6415', align: 'aligned', flip: false });
    await H.waitFor(() => conflict('preview')?.with, 10000, 'the preview to be explained');
    await H.wait(100);
    const words = '與「右面貼齊」矛盾，差 48.6415 mm：組合件過多定義';
    const panel = document.querySelector('.property-manager').textContent;
    H.check(panel.includes(words), `the panel names the mate and the distance: ${panel}`);
    H.check(!panel.includes('頂面貼齊」矛盾'), 'not the mate that has nothing to do with it');
    a.cancelMate();

    // added all the same (as an old file has it): the tree's row and the dialog
    a.execute({ type: 'insertMates', mates: [{ id: 'mate3', name: '距離1', type: 'distance', a: plane(first.id, 'plane:right'), b: plane(second.id, 'plane:right'), align: 'aligned', value: '48.6415' }] });
    await H.waitFor(() => conflict('mate3')?.with, 10000, 'the conflict to be explained');
    await H.wait(100);
    const row = document.querySelector('[data-mate-row="mate3"]');
    H.check(row.classList.contains('error') && row.title === words, `the row says it: ${row.title}`);
    store.showWhatsWrong(true);
    await H.wait(150);
    const dialog = document.querySelector('.modal .whats-wrong').textContent;
    H.check(dialog === `距離1${words}`, `the dialog says it: ${dialog}`);
    return { pass: true, dialog };
  },
};
