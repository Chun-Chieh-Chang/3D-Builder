import { mirrorKey, normalizePath, relativePose, type Id, type Leaf, type Pose } from '@3db/model';

/**
 * Why an element of another part cannot be referenced (ADR 0324 §5, "not in the first version"): the same part file (it would refer to itself),
 * a part inside a sub-assembly, a copy a pattern or mirror makes, or a file that is not a native part.
 */
export type ContextProblem = 'samePart' | 'subAssembly' | 'derived' | 'notNative';

/** A part shown round the one being edited in its assembly. */
export interface ContextPart {
  /** The leaf's id. */
  id: string;
  /** The component of the assembly it belongs to, and the way inside it (a part of a sub-assembly). */
  component: Id;
  path: Id[];
  /** The key of its build. */
  key: string;
  /** Its file in the project folder, when known (what an external reference points to by a relative path). */
  file?: string;
  /** Where it is in the edited part's coordinates. */
  pose: Pose;
  problem: ContextProblem | null;
}

/** The parts to show round the component being edited, from every part of the assembly at its solved place. Hidden ones are left out. */
export function contextPartsOf(leaves: readonly Leaf[], edited: Id): ContextPart[] {
  const own = leaves.find((l) => l.top === edited && l.path.length === 0 && !l.instanceOf);
  if (!own) return [];
  const sameFile = (l: Leaf) => (l.file && own.file ? normalizePath(l.file) === normalizePath(own.file) : l.key === own.key || l.key === mirrorKey(own.key));
  return leaves.flatMap((l) => {
    if (l === own || l.hidden) return [];
    const problem: ContextProblem | null = sameFile(l) ? 'samePart' : l.instanceOf ? 'derived' : l.path.length > 0 ? 'subAssembly' : !/\.3dbx$/i.test(l.file ?? '') ? 'notNative' : null;
    return [{ id: l.id, component: l.top, path: l.path, key: l.key, ...(l.file ? { file: l.file } : {}), pose: relativePose(own.pose, l.pose), problem }];
  });
}
