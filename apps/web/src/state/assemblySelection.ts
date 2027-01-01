import type { Id } from '@3db/model';

/** A component inside a sub-assembly: the sub-assembly's component and the way down to it. */
export interface InnerPick {
  component: Id;
  path: Id[];
}

/** What is chosen in an assembly: whole components, and components inside sub-assemblies. Nothing is in it twice: not a part together with the sub-assembly it is in. */
export interface AssemblySelection {
  components: Id[];
  inner: InnerPick[];
}

/** Whether `a` is `b`, or something `b` is inside of. */
const covers = (a: InnerPick, b: InnerPick) => a.component === b.component && a.path.length <= b.path.length && a.path.every((id, i) => id === b.path[i]);

/** Whether that component is marked as chosen: itself, or through a sub-assembly it is in. */
export const isChosen = (s: AssemblySelection, pick: InnerPick): boolean => s.components.includes(pick.component) || s.inner.some((x) => covers(x, pick));

/**
 * Ctrl-click on a component inside a sub-assembly. What is marked as chosen is let go (with the sub-assembly it was chosen through, as that is one thing); what is
 * not is added, in place of anything chosen inside it.
 */
export function toggleInner(s: AssemblySelection, pick: InnerPick): AssemblySelection {
  if (isChosen(s, pick)) return { components: s.components.filter((id) => id !== pick.component), inner: s.inner.filter((x) => !covers(x, pick)) };
  return { components: s.components, inner: [...s.inner.filter((x) => !covers(pick, x)), pick] };
}

/** Adds what a box took to what is chosen, each only when it is not chosen yet; a whole component goes in place of anything chosen inside it. */
export function addToSelection(s: AssemblySelection, more: AssemblySelection): AssemblySelection {
  const whole = more.components.reduce((at, id) => (at.components.includes(id) ? at : toggleComponent(at, id)), s);
  return more.inner.reduce((at, pick) => (isChosen(at, pick) ? at : toggleInner(at, pick)), whole);
}

/** Ctrl-click on a whole component: let go when it is chosen, else added in place of anything chosen inside it. */
export function toggleComponent(s: AssemblySelection, id: Id): AssemblySelection {
  if (s.components.includes(id)) return { components: s.components.filter((x) => x !== id), inner: s.inner };
  return { components: [...s.components, id], inner: s.inner.filter((x) => x.component !== id) };
}

/** A part of the assembly as it is chosen: its component, the way down to it, and whether it is seen. */
interface SelectableLeaf {
  top: Id;
  path: readonly Id[];
  hidden: boolean;
}

/**
 * What a box took turned over (Ctrl, as SolidWorks does): chosen parts in it are let go and the others are chosen. `components` are whole ones, `taken` the parts
 * inside sub-assemblies; `leaves` is every part, so that a sub-assembly chosen as a whole is left with the parts the box did not take, and one that ends up with
 * all of them is chosen as a whole again (not when one of them is hidden and was not chosen: nothing unseen is chosen by a box).
 */
export function invertInSelection(s: AssemblySelection, components: readonly Id[], taken: readonly SelectableLeaf[], leaves: readonly SelectableLeaf[]): AssemblySelection {
  const touched = new Set(taken.map((l) => l.top));
  const pick = (l: SelectableLeaf): InnerPick => ({ component: l.top, path: [...l.path] });
  const key = (l: SelectableLeaf) => JSON.stringify([l.top, ...l.path]);
  const inBox = new Set(taken.map(key));
  let next: AssemblySelection = components.filter((id) => !touched.has(id)).reduce(toggleComponent, s);
  for (const top of touched) {
    const mine = leaves.filter((l) => l.top === top);
    const now = mine.filter((l) => isChosen(s, pick(l)) !== inBox.has(key(l)));
    next = { components: next.components.filter((id) => id !== top), inner: next.inner.filter((p) => p.component !== top) };
    next = now.length === mine.length ? { components: [...next.components, top], inner: next.inner } : { components: next.components, inner: [...next.inner, ...now.map(pick)] };
  }
  return next;
}

/** The rows from one to the other, both included, whichever comes first (Shift-click in the FeatureManager); just `to` when `from` is not listed. */
export function rangeOf(rows: readonly InnerPick[], from: InnerPick | null, to: InnerPick): AssemblySelection {
  const at = (p: InnerPick | null) => (p ? rows.findIndex((r) => r.component === p.component && r.path.length === p.path.length && covers(r, p)) : -1);
  const [a, b] = [at(from), at(to)];
  const picks = a < 0 || b < 0 ? [to] : rows.slice(Math.min(a, b), Math.max(a, b) + 1);
  return addToSelection({ components: [], inner: [] }, { components: picks.filter((p) => p.path.length === 0).map((p) => p.component), inner: picks.filter((p) => p.path.length > 0) });
}
