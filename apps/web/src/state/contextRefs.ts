import { dirName, externalRefPaths, isFilePath, joinPath, normalizePath, relativePath, validExternalRefPath, type ExternalPartRef, type Id, type PartDoc, type Pose } from '@3db/model';
import type { ContextPart } from './contextParts';

/**
 * The external-reference entry a click on another part of the assembly makes (ADR 0324 slice 3b).
 * `path` is relative to the part being edited; `pose` is the other part in its coordinates, the same
 * direction as `externalRefs[].pose`. An entry already established by the same assembly and components
 * is reused (the lock unit is the whole other part), with its pose refreshed.
 */
export function externalRefOf(args: {
  part: ContextPart;
  ownPath: string;
  owner?: ExternalPartRef['owner'];
  existing: readonly ExternalPartRef[];
  takeId: (prefix: string) => Id;
}): { ref: ExternalPartRef; isNew: boolean } | { error: 'path' } {
  const file = args.part.file;
  const rel = file && isFilePath(file) ? relativePath(dirName(args.ownPath), file) : '';
  if (!file || !validExternalRefPath(rel)) return { error: 'path' };
  const path = normalizePath(rel);
  const owner = args.owner;
  const found = owner && args.existing.find((x) => x.owner?.assembly === owner.assembly && x.owner?.component === owner.component && x.owner?.otherComponent === owner.otherComponent && normalizePath(x.path) === path);
  if (found) return { ref: { ...found, pose: args.part.pose }, isNew: false };
  return { ref: { id: args.takeId('xref'), path, pose: args.part.pose, ...(owner ? { owner } : {}) }, isNew: true };
}

export const samePose = (a: Pose, b: Pose): boolean => [...a.position, ...a.rotation].every((v, i) => Math.abs(v - [...b.position, ...b.rotation][i]!) <= 1e-9);

/** The ids of the external references a command's entities name (ADR 0330), each once. */
export function externalIdsIn(cmd: unknown): Id[] {
  const found = new Set<Id>();
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    for (const [k, v] of Object.entries(x)) if (k === 'external' && typeof v === 'string') found.add(v);
    else walk(v);
  };
  walk(cmd);
  return [...found];
}

/**
 * Whether `target` refers back to `own`, directly or through the external references and derived-body
 * masters it reads (ADR 0324 §3.5). The reader parses a `.3dbx` file from the project folder.
 */
export async function externalRefCycle(own: string, target: string, read: (path: string) => Promise<PartDoc | null>): Promise<boolean> {
  const start = normalizePath(own);
  const seen = new Set<string>();
  const walk = async (path: string, depth: number): Promise<boolean> => {
    const at = normalizePath(path);
    if (at === start) return true;
    if (seen.has(at) || depth > 8) return false;
    seen.add(at);
    let doc: PartDoc | null;
    try {
      doc = await read(at);
    } catch {
      return false;
    }
    if (!doc) return false;
    const from = dirName(at);
    const refs = [...externalRefPaths(doc).filter(validExternalRefPath), ...doc.features.flatMap((f) => (f.type === 'derivedBody' ? [f.source] : []))];
    for (const r of refs) if (await walk(joinPath(from, r), depth + 1)) return true;
    return false;
  };
  return walk(target, 0);
}
