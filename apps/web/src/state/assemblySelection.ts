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
