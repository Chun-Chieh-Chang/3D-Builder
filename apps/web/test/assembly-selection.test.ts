import { describe, expect, it } from 'vitest';
import { addToSelection, isChosen, toggleComponent, toggleInner, type AssemblySelection, type InnerPick } from '../src/state/assemblySelection';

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
