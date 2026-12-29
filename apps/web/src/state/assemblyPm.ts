import type { BodyResult, MateState } from '@3db/assembly';
import type { Id, Mate, Pose } from '@3db/model';

/**
 * What the assembly's PropertyManager says about a picked component (ADR 0326): how well the component is
 * defined and how many freedoms are left, and the mates that hold it. Every number comes from the solved
 * assembly (`AssemblyResult`), never from a guess: a component the solver left out has no state to show,
 * and the panel says so instead of inventing one.
 */

/** How well a component is defined, as the solver says it (A3.4). */
export type DefinitionState = 'fixed' | 'under' | 'full' | 'over' | 'suppressed' | 'unsolved';

/** What the panel shows about a component's definition. */
export interface ComponentDefinition {
  state: DefinitionState;
  /** The freedoms left, 0–6; null when there is no solution to count them from. */
  dof: number | null;
}

/**
 * A component's definition state. A suppressed component is left out of the assembly and so out of the
 * solve: it has no state to show. A component the solver has not reached (no solution yet, or a part that
 * could not be read) has none either, and the panel says 「尚未求解」 rather than a number.
 */
export function componentDefinition(body: BodyResult | undefined, component: { fixed?: boolean; suppressed?: boolean }): ComponentDefinition {
  if (component.suppressed) return { state: 'suppressed', dof: null };
  if (body) return { state: body.status, dof: body.dof };
  // Not solved: a fixed component is fixed by definition (it has no freedoms to solve for), a floating one is not yet defined.
  return component.fixed ? { state: 'fixed', dof: null } : { state: 'unsolved', dof: null };
}

/**
 * Where a component sits. The solved pose is where the mates put it; without a solve it is where the user
 * put it, and the panel says which of the two it is showing.
 */
export interface ComponentPose {
  position: [number, number, number];
  rotation: [number, number, number, number];
  /** True when this is where the mates put it; false when it is only where it was placed. */
  solved: boolean;
}

/** A component's pose: the solved one when there is one, the placement otherwise. */
export function componentPose(poses: ReadonlyMap<Id, Pose> | undefined, component: { id: Id; placement: Pose }): ComponentPose {
  const solved = poses?.get(component.id);
  const pose = solved ?? component.placement;
  return { position: [...pose.position], rotation: [...pose.rotation], solved: solved !== undefined };
}

/** How a mate is holding, as the solver says it. */
export type MateStateKind = 'ok' | 'conflict' | 'unsupported' | 'missing' | 'suppressed' | 'unsolved';

/** One mate of a component, as the panel lists it. */
export interface MateFact {
  id: Id;
  name: string;
  /** The mate's type, as the tree labels it. */
  type: Mate['type'];
  state: MateStateKind;
  /** Why it does not hold, when the solver says why (a conflict is worded by the panel itself). */
  problem?: string;
}

/**
 * The mates that hold a component: the ones that name it on either side. A mate inside a sub-assembly names
 * the sub-assembly (with the path inside it), so it is not one of this component's mates — the sub-assembly
 * moves as one body, and its own mates are solved in its own file.
 */
export function componentMates(mates: readonly Mate[], componentId: Id, states: ReadonlyMap<Id, MateState> | undefined): MateFact[] {
  return mates
    .filter((m) => m.a.component === componentId || m.b.component === componentId)
    .map((m) => {
      // A mate suppressed in the document is out of the solve whatever the solver says about it.
      if (m.suppressed) return { id: m.id, name: m.name, type: m.type, state: 'suppressed' as const };
      const solved = states?.get(m.id);
      if (!solved) return { id: m.id, name: m.name, type: m.type, state: 'unsolved' as const };
      if (solved.status === 'ok') return { id: m.id, name: m.name, type: m.type, state: 'ok' as const };
      if (solved.status === 'conflict') return { id: m.id, name: m.name, type: m.type, state: 'conflict' as const };
      if (solved.status === 'suppressed') return { id: m.id, name: m.name, type: m.type, state: 'suppressed' as const };
      // 'unsupported' and 'missing' carry the reason.
      return { id: m.id, name: m.name, type: m.type, state: solved.status, problem: solved.message };
    });
}
