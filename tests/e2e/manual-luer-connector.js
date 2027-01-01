// ADR 0334: the connectors of ISO 80369-7 through the three ways in: an empty part, a part that has a body, and the standard parts library of an assembly.
// await __luerConnector.run();
const here = import.meta.url.slice(0, import.meta.url.lastIndexOf('/') + 1);
await import(here + 'manual-support.js?' + Date.now());
await import(here + 'phase2-assembly.js?' + Date.now());
const A = window.__ui2;
const S = window.__man, { H, store } = S;
const state = () => store.getState();
const pick = async (label, value) => {
  const row = await H.waitFor(() => [...document.querySelectorAll('.modal .pm-row, .property-manager .pm-row')].find((r) => r.querySelector('span')?.textContent === label), 5000, `the row ${label}`);
  const select = row.querySelector('select');
  if (![...select.options].some((o) => o.value === value)) throw new Error(`${label} has no ${value}`);
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, value);
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await H.wait(100);
};
window.__luerConnector = {
  run: async () => {
    S.steps.length = 0;
    await S.step('1 an empty part begins from the male lock connector B.3, and one undo empties it', async () => {
      await S.fresh();
      await H.action('特徵', 'ISO 80369-7 接頭');
      await pick('接頭', 'B.3');
      await S.shot('begin-dialog');
      await S.modalButton('用這個接頭開始');
      await H.waitFor(() => state().result && state().doc.features.some((f) => f.type === 'thread'), 20000, 'the connector');
      await H.settle();
      await S.iso();
      await S.shot('begun');
      const names = state().doc.variables.map((v) => v.name);
      const failed = S.failed(), volume = state().result.mass.volume, closed = !S.modal();
      store.undo();
      await H.settle();
      const empty = state().doc.features.length === 0 && state().doc.variables.length === 0 && !state().result.mesh;
      return { pass: failed.length === 0 && volume > 100 && names.includes('luer_d') && closed && empty, failed, volume, empty };
    });
    let before, volume;
    await S.step('2 a block: with nothing selected the command says what to select', async () => {
      await S.box(30, 20, 10);
      before = state().doc.features.length;
      volume = S.volume();
      store.selectFace(null);
      await H.action('特徵', 'ISO 80369-7 接頭');
      const text = S.modal().innerText;
      const button = [...S.modal().querySelectorAll('button')].find((b) => b.textContent === '加入接頭');
      const pass = text.includes('先在模型上選一個平面') && button.disabled;
      await S.shot('nothing-selected');
      await S.modalButton('取消');
      return { pass: pass && state().doc.features.length === before, text };
    });
    const top = () => S.planeFace(1, 10);
    const choose = () => {
      const { i } = top();
      store.selectFace({ kind: 'face', name: state().result.faceNames[i], fingerprint: state().result.faceFingerprints[i] });
    };
    await S.step('3 a bad depth is refused in the dialog', async () => {
      choose();
      await H.action('特徵', 'ISO 80369-7 接頭');
      const input = await H.waitFor(() => S.modal()?.querySelector('input'), 5000, 'the depth');
      const button = () => [...S.modal().querySelectorAll('button')].find((b) => b.textContent === '加入接頭');
      const answers = [];
      for (const bad of ['-1', 'abc', '']) {
        await S.type(input, bad, { enter: false });
        answers.push(button().disabled && S.modal().innerText.includes('孔深必須是'));
      }
      await S.type(input, '10', { enter: false });
      return { pass: answers.every(Boolean) && !button().disabled, answers };
    });
    await S.step('4 the lug connector B.6 stands on the face, bored through the block', async () => {
      await pick('接頭', 'B.6');
      await S.shot('add-dialog');
      await S.modalButton('加入接頭');
      await H.waitFor(() => state().doc.features.length > before, 10000, 'the features');
      await H.settle();
      await S.iso();
      const end = Math.max(...S.faceCentres().filter((f) => f.type === 'plane').map((f) => f.center[1]));
      return { pass: S.failed().length === 0 && Math.abs(end - 19) < 1e-4 && state().result.bodies.length === 1, failed: S.failed(), end, bodies: state().result.bodies?.length };
    });
    await S.step('5 a variable changes it, and one undo takes all of it back', async () => {
      const e = state().doc.variables.find((v) => v.name === 'luer_e');
      store.execute({ type: 'setVariable', id: e.id, expr: '10' });
      await H.settle();
      const end = Math.max(...S.faceCentres().filter((f) => f.type === 'plane').map((f) => f.center[1]));
      store.undo();
      store.undo();
      await H.settle();
      return { pass: Math.abs(end - 20) < 1e-4 && state().doc.features.length === before && S.near(S.volume(), volume, 1e-9) && state().doc.variables.length === 0, end };
    });
    await S.step('6 the standard parts library of an assembly makes C.1 and places it', async () => {
      await S.fresh();
      await A.project({});
      await A.action('檔案', '新組合件');
      await H.wait(300);
      if (state().folderRequest) await A.modalButton('選擇資料夾…');
      await H.waitFor(() => state().asm?.insert?.files, 10000, 'the insert panel');
      await pick('種類', 'luer');
      await pick('規格', 'C.1');
      await S.shot('library');
      [...S.pm().querySelectorAll('button')].find((b) => b.textContent === '做出並選取').click();
      await H.waitFor(() => { const a = state().asm; return a.insert?.chosen && a.files.get(a.insert.chosen)?.status === 'ok'; }, 30000, 'the connector');
      const path = state().asm.insert.chosen;
      S.pm().querySelector('.pm-ok').click();
      await H.waitFor(() => state().asm.doc.components.length === 1, 5000, 'the component');
      await A.loaded();
      await S.shot('placed');
      return { pass: path === '標準件/ISO 80369-7 C.1.3dbx', path };
    });
    return S.result('luer-connector');
  },
};
