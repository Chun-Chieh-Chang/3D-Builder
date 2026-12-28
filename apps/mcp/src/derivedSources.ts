/**
 * Workspace-sandboxed loader for other part files a part uses (`derivedBody` masters, C7.5, and external part references, ADR 0324) in headless MCP sessions.
 * Resolves relative paths from each part's own directory, enforces the workspace sandbox via `inside` + `realpath`,
 * handles multi-level chains, and guards cycles so `Regenerator.derivedBody` reports `regen.derivedCycle`.
 */
import { readFile, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, posix, resolve } from 'node:path';
import { createEmptyPart, liveExternalRefPaths, validExternalRefPath, type PartDoc } from '@3db/model';
import { readPartFile } from '@3db/io';
import type { SourcePart, SourceProvider } from '@3db/regen';
import { AgentError } from '@3db/autodraw';

export interface SerializedDerivedSource {
  ref: string;
  key: string;
  doc: PartDoc;
  blobs: [string, Uint8Array][];
  sources?: SerializedDerivedSource[];
}

const MAX_DERIVED_DEPTH = 16;

/** Whether the part needs other part files to be rebuilt: a derived body's master, or a part its sketches refer to (ADR 0324). */
export function needsSources(doc: PartDoc): boolean {
  return derivedRefsOf(doc).length > 0;
}

/** Whether only references use this file. One that cannot be read is no reason to refuse the part: the last lines stand in, with a warning (ADR 0324, A4). */
const onlyReferred = (doc: PartDoc, ref: string): boolean => !doc.features.some((f) => f.type === 'derivedBody' && f.source === ref);

function derivedRefsOf(doc: PartDoc): string[] {
  return [...new Set([
    ...doc.features.flatMap((f) => (f.type === 'derivedBody' ? [f.source] : [])),
    ...liveExternalRefPaths(doc).filter(validExternalRefPath),
  ])];
}

/**
 * Loads all derived-body master files referenced by `doc` from disk, strictly inside the workspace sandbox.
 * Missing files (ENOENT) are omitted so `Regenerator` reports `regen.derivedSourceMissing`; paths escaping the
 * workspace or non-`.3dbx` references throw `AgentError` immediately. An external reference that leaves the workspace is not read, as if missing.
 */
export async function loadDerivedSourcesTree(
  doc: PartDoc,
  docFullPath: string,
  inside: (path: string) => Promise<string>,
  visiting = new Set<string>(),
  depth = 0,
): Promise<SerializedDerivedSource[]> {
  const refs = derivedRefsOf(doc);
  if (refs.length === 0) return [];
  if (depth >= MAX_DERIVED_DEPTH) {
    throw new AgentError(`derived part chain exceeds maximum depth (${MAX_DERIVED_DEPTH})`);
  }

  const canonicalDoc = await realpath(docFullPath).catch(() => resolve(docFullPath));
  const nextVisiting = new Set(visiting);
  nextVisiting.add(canonicalDoc);
  const baseDir = dirname(docFullPath);
  const out: SerializedDerivedSource[] = [];

  for (const ref of refs) {
    if (typeof ref !== 'string' || ref.trim() === '' || isAbsolute(ref) || !ref.toLowerCase().endsWith('.3dbx')) {
      throw new AgentError(`derived source must be a workspace-relative .3dbx path, not ${JSON.stringify(ref)}`);
    }
    const candidate = resolve(baseDir, ref);
    try {
      await inside(candidate);
    } catch (e) {
      if (e instanceof AgentError && onlyReferred(doc, ref)) continue;
      throw e;
    }
    let real: string;
    try {
      real = await realpath(candidate);
    } catch (e) {
      if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') continue; // let Regenerator report missing source
      throw e;
    }
    try {
      await inside(real);
    } catch (e) {
      if (e instanceof AgentError && onlyReferred(doc, ref)) continue;
      throw e;
    }
    if (nextVisiting.has(real)) {
      // Cycle stub: Regenerator checks `this.trail.includes(src.key)` and reports `regen.derivedCycle`.
      out.push({ ref, key: real, doc: createEmptyPart(), blobs: [] });
      continue;
    }
    const bytes = new Uint8Array(await readFile(real));
    const parsed = await readPartFile(bytes);
    const children = await loadDerivedSourcesTree(parsed.doc, real, inside, nextVisiting, depth + 1);
    out.push({
      ref,
      key: real,
      doc: parsed.doc,
      blobs: [...parsed.blobs.entries()],
      ...(children.length > 0 ? { sources: children } : {}),
    });
  }
  return out;
}

/**
 * Loads derived-body master files via an async reader (used for Live Link where the open app supplies bytes by relative path).
 */
export async function loadDerivedSourcesTreeFromReader(
  doc: PartDoc,
  docRelPath: string,
  read: (relPath: string) => Promise<Uint8Array | null>,
  visiting = new Set<string>(),
  depth = 0,
): Promise<SerializedDerivedSource[]> {
  const refs = derivedRefsOf(doc);
  if (refs.length === 0) return [];
  if (depth >= MAX_DERIVED_DEPTH) {
    throw new AgentError(`derived part chain exceeds maximum depth (${MAX_DERIVED_DEPTH})`);
  }

  const normalizedDoc = posix.normalize(docRelPath.replaceAll('\\', '/'));
  const nextVisiting = new Set(visiting);
  nextVisiting.add(normalizedDoc);
  const baseDir = posix.dirname(normalizedDoc);
  const out: SerializedDerivedSource[] = [];

  for (const ref of refs) {
    if (typeof ref !== 'string' || ref.trim() === '' || ref.startsWith('/') || /^[a-zA-Z]:/.test(ref) || !ref.toLowerCase().endsWith('.3dbx')) {
      throw new AgentError(`derived source must be a relative .3dbx path, not ${JSON.stringify(ref)}`);
    }
    const joined = posix.normalize(baseDir === '.' ? ref.replaceAll('\\', '/') : posix.join(baseDir, ref.replaceAll('\\', '/')));
    if (joined.startsWith('..')) {
      if (onlyReferred(doc, ref)) continue;
      throw new AgentError(`derived source ${ref} escapes the project folder`);
    }
    if (nextVisiting.has(joined)) {
      out.push({ ref, key: joined, doc: createEmptyPart(), blobs: [] });
      continue;
    }
    const bytes = await read(joined);
    if (!bytes) continue;
    const parsed = await readPartFile(bytes);
    const children = await loadDerivedSourcesTreeFromReader(parsed.doc, joined, read, nextVisiting, depth + 1);
    out.push({
      ref,
      key: joined,
      doc: parsed.doc,
      blobs: [...parsed.blobs.entries()],
      ...(children.length > 0 ? { sources: children } : {}),
    });
  }
  return out;
}

/** Rebuilds a synchronous `SourceProvider` from a preloaded `SerializedDerivedSource[]` tree. */
export function buildSourceProvider(tree: SerializedDerivedSource[] | undefined): SourceProvider | undefined {
  if (!tree || tree.length === 0) return undefined;
  const map = new Map<string, SourcePart>();
  for (const node of tree) {
    const sources = buildSourceProvider(node.sources);
    map.set(node.ref, {
      key: node.key,
      doc: node.doc,
      blobs: new Map(node.blobs),
      ...(sources ? { sources } : {}),
    });
  }
  return { get: (ref) => map.get(ref) };
}
