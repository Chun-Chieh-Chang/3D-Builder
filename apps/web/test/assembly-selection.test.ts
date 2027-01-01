import { describe, expect, it } from 'vitest';
import { addToSelection, invertInSelection, isChosen, rangeOf, toggleComponent, toggleInner, type AssemblySelection, type InnerPick } from '../src/state/assemblySelection';

const at = (id: string): InnerPick => ({ component: id.split('/')[0]!, path: id.split('/').slice(1) });
const inner = (s: AssemblySelection) => s.inner.map((p) => [p.component, ...p.path].join('/'));
const ctrl = (ids: string[], from: AssemblySelection = { components: [], inner: [] }) => ids.reduce((s, id) => (id.includes('/') ? toggleInner(s, at(id)) : toggleComponent(s, id)), from);

describe('Ctrl-click in an assembly', () => {
  it('gathers parts of several sub-assemblies and whole components; once more lets one go', () => {
    const s = ctrl(['a/pin', 'b/pin', 'foot']);
    expect([s.components, inner(s)]).toEqual([['foot'], ['a/pin', 'b/pin']]);
    expect(inner(ctrl(['a/pin'], s))).toEqual(['b/pin']);
    expect(ctrl(['foot'], s).components).toEqual([]);
  });

  it('a part and the sub-assembly it is in are not chosen together', () => {
    expect(ctrl(['a/box/pin', 'b/pin', 'a'])).toEqual({ components: ['a'], inner: [at('b/pin')] });
    expect(inner(ctrl(['a/box/pin', 'a/box']))).toEqual(['a/box']);
    expect(ctrl(['a', 'foot', 'a/pin'])).toEqual({ components: ['foot'], inner: [] });
    expect(inner(ctrl(['a/box', 'a/lid', 'a/box/pin']))).toEqual(['a/lid']);
  });

  it('a box only adds: what is chosen stays, and a whole sub-assembly takes the place of its parts', () => {
    const s = ctrl(['a/pin', 'foot']);
    const box = (components: string[], parts: string[]) => addToSelection(s, { components, inner: parts.map(at) });
    expect(box(['foot'], ['a/pin', 'b/pin'])).toEqual({ components: ['foot'], inner: [at('a/pin'), at('b/pin')] });
    expect(box(['a'], ['b/pin'])).toEqual({ components: ['foot', 'a'], inner: [at('b/pin')] });
    expect(addToSelection(ctrl(['a']), { components: [], inner: [at('a/pin')] })).toEqual({ components: ['a'], inner: [] });
  });

  const LEAVES = ['a/box/pin', 'a/box/nut', 'a/lid', 'b/pin', 'b/lid', 'foot'].map((id) => ({ top: id.split('/')[0]!, path: id.split('/').slice(1), hidden: false }));
  const leafId = (l: (typeof LEAVES)[number]) => [l.top, ...l.path].join('/');
  const chosenLeaves = (s: AssemblySelection) => LEAVES.filter((l) => isChosen(s, { component: l.top, path: l.path })).map(leafId);
  const invert = (s: AssemblySelection, ids: string[]) => invertInSelection(s, ids.filter((id) => !id.includes('/')), LEAVES.filter((l) => l.path.length && ids.includes(leafId(l))), LEAVES);

  it('Ctrl with a box turns over exactly the parts in it', () => {
    expect(invert(ctrl(['a']), ['a/lid'])).toEqual({ components: [], inner: [at('a/box/pin'), at('a/box/nut')] });
    expect(invert(ctrl(['a/lid']), ['a/box/pin', 'a/box/nut'])).toEqual({ components: ['a'], inner: [] });
    expect(invert(ctrl(['foot', 'b/pin']), ['foot', 'b/pin', 'b/lid'])).toEqual({ components: [], inner: [at('b/lid')] });
    let seed = 5;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const ids = ['a', 'b', 'foot', 'a/box', 'a/box/pin', 'a/lid', 'b/pin', 'b/lid'];
    for (let k = 0; k < 300; k++) {
      const s = ctrl(Array.from({ length: random(6) }, () => ids[random(ids.length)]!));
      const box = LEAVES.map(leafId).filter(() => random(2));
      const was = new Set(chosenLeaves(s));
      const now = chosenLeaves(invert(s, box));
      expect(now).toEqual(LEAVES.map(leafId).filter((id) => was.has(id) !== box.includes(id)));
      expect(chosenLeaves(invert(invert(s, box), box))).toEqual([...was]);
    }
  });

  it('Shift takes the rows between, either way round; a sub-assembly whose own row is in it is one thing', () => {
    const rows = ['a', 'a/box', 'a/box/pin', 'a/lid', 'b', 'foot'].map(at);
    expect(rangeOf(rows, at('a/box/pin'), at('b'))).toEqual({ components: ['b'], inner: [at('a/box/pin'), at('a/lid')] });
    expect(rangeOf(rows, at('b'), at('a/box/pin'))).toEqual(rangeOf(rows, at('a/box/pin'), at('b')));
    expect(rangeOf(rows, at('a'), at('foot'))).toEqual({ components: ['a', 'b', 'foot'], inner: [] });
    expect(rangeOf(rows, at('a/box'), at('a/lid'))).toEqual({ components: [], inner: [at('a/box'), at('a/lid')] });
    expect(rangeOf(rows, at('gone'), at('foot'))).toEqual({ components: ['foot'], inner: [] });
    expect(rangeOf(rows, null, at('a/lid'))).toEqual({ components: [], inner: [at('a/lid')] });
  });

  it('300 random runs: each click turns over what it is on, and nothing is chosen twice', () => {
    let seed = 11;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const ids = ['a', 'b', 'foot', 'a/box', 'a/box/pin', 'a/box/nut', 'a/lid', 'b/box', 'b/box/pin', 'b/lid'];
    const chosen = (s: AssemblySelection, id: string) => (id.includes('/') ? isChosen(s, at(id)) : s.components.includes(id));
    for (let k = 0; k < 300; k++) {
      let s: AssemblySelection = { components: [], inner: [] };
      for (let n = 0; n < 12; n++) {
        const id = ids[random(ids.length)]!;
        const was = chosen(s, id);
        s = ctrl([id], s);
        expect(chosen(s, id)).toBe(!was);
        const all = [...s.components, ...inner(s)];
        for (const x of all) for (const y of all) if (x !== y) expect(x === y || x.startsWith(`${y}/`)).toBe(false);
      }
    }
  });
});
