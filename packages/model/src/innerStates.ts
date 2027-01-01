import type { SourceTree } from './assemblyTree';
import type { Id } from './ids';
import type { AssemblyDoc, InnerState } from './schema';

type SubTree = Extract<SourceTree, { kind: 'assembly' }>;

/** A path to a component inside a sub-assembly: the sub-assembly's component and at least one below it. */
export const innerPathOk = (path: unknown): path is Id[] => Array.isArray(path) && path.length >= 2 && path.every((id) => typeof id === 'string' && id !== '');

/** One text for a path: ids may hold any character, so they are not just joined. */
export const innerPathKey = (path: readonly Id[]): string => JSON.stringify(path);

/** `tree` with the component at `path` (inside it) as `state` says; the tree itself when nothing there changes. */
function withState(tree: SourceTree, path: readonly Id[], state: InnerState): SourceTree {
  if (tree.kind !== 'assembly') return tree; // the file is a part now: what was said of something inside it has nothing to apply to
  const [id, ...rest] = path as [Id, ...Id[]];
  const at = tree.doc.components.findIndex((c) => c.id === id);
  if (at < 0) return tree;
  if (rest.length > 0) {
    const child = tree.children[id];
    const next = child && withState(child, rest, state);
    if (!next || next === child) return tree;
    return { ...tree, children: { ...tree.children, [id]: next } };
  }
  const own = tree.doc.components[at]!;
  const hidden = state.hidden ?? !!own.hidden;
  const suppressed = state.suppressed ?? !!own.suppressed;
  const transparent = state.transparent ?? !!own.transparent;
  if (hidden === !!own.hidden && suppressed === !!own.suppressed && transparent === !!own.transparent) return tree;
  const { hidden: _h, suppressed: _s, transparent: _t, ...plain } = own;
  const components = tree.doc.components.map((c, i) => (i === at ? { ...plain, ...(hidden ? { hidden } : {}), ...(suppressed ? { suppressed } : {}), ...(transparent ? { transparent } : {}) } : c));
  const leftOut = new Set(tree.leftOut);
  if (suppressed && !own.suppressed) leftOut.add(id);
  else if (!suppressed) leftOut.delete(id);
  const { leftOut: _l, ...base } = tree;
  return { ...base, doc: { ...tree.doc, components }, ...(leftOut.size > 0 ? { leftOut: [...leftOut] } : {}) };
}

/** What is suppressed in a sub-assembly, down through it. */
const contents = (tree: SubTree): unknown[] =>
  tree.doc.components.flatMap((c): unknown[] => {
    if (c.suppressed) return [[c.id]];
    const child = tree.children[c.id];
    const below = child?.kind === 'assembly' ? contents(child) : [];
    return below.length > 0 ? [[c.id, below]] : [];
  });
/** Tells apart the uses of one sub-assembly file that are made of different parts: they are not one item of a list, nor one product. What is only hidden is still there. */
export const treeVariant = (tree: SourceTree): string => (tree.kind === 'assembly' ? JSON.stringify(contents(tree)) : '');

/**
 * What each component of an assembly is, with what the assembly says of the components inside its sub-assemblies (`innerStates`) put into the sub-assemblies'
 * documents. Everything that walks the trees (solving, drawing, the parts list, STEP) then sees the flags where it looks for them. What a sub-assembly's own
 * file says of the ones inside it comes first, and the assembly above has the last word. Nothing is copied where nothing changes.
 */
export function withInnerStates(doc: Pick<AssemblyDoc, 'innerStates'>, trees: Readonly<Record<Id, SourceTree>>): Record<Id, SourceTree> {
  const out: Record<Id, SourceTree> = {};
  for (const [id, tree] of Object.entries(trees)) {
    if (tree.kind !== 'assembly') {
      out[id] = tree;
      continue;
    }
    const children = withInnerStates(tree.doc, tree.children);
    out[id] = Object.keys(children).some((k) => children[k] !== tree.children[k]) ? { ...tree, children } : tree;
  }
  for (const s of doc.innerStates ?? []) {
    const [id, ...rest] = s.path as [Id, ...Id[]];
    const tree = out[id];
    if (tree && rest.length > 0) out[id] = withState(tree, rest, s);
  }
  return out;
}
