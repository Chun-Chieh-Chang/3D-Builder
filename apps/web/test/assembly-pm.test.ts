import { describe, expect, it } from 'vitest';
import type { Mate, MateType, Pose } from '@3db/model';
import { componentDefinition, componentMates, componentPose } from '../src/state/assemblyPm';

/**
 * The assembly PropertyManager's two groups (ADR 0326): the definition state of a component and the mates
 * that hold it. Both are read from what the solver says — never invented — so the mapping is what is
 * tested here; the real thing is measured in the browser (tests/e2e/manual-asm-selection.js).
 */

const mate = (id: string, a: string | null, b: string | null, extra: Partial<Mate> = {}): Mate => ({
  id,
  name: `結合${id}`,
  type: 'coincident' as MateType,
  a: { component: a, ref: { kind: 'datum', name: '右基準面' } },
  b: { component: b, ref: { kind: 'datum', name: '右基準面' } },
  suppressed: false,
  ...extra,
});

describe('a component’s definition state', () => {
  it('says what the solver says, with the freedoms left', () => {
    expect(componentDefinition({ status: 'fixed', dof: 0 }, { fixed: true, suppressed: false })).toEqual({ state: 'fixed', dof: 0 });
    expect(componentDefinition({ status: 'under', dof: 3 }, { fixed: false, suppressed: false })).toEqual({ state: 'under', dof: 3 });
    expect(componentDefinition({ status: 'full', dof: 0 }, { fixed: false, suppressed: false })).toEqual({ state: 'full', dof: 0 });
    expect(componentDefinition({ status: 'over', dof: 0 }, { fixed: false, suppressed: false })).toEqual({ state: 'over', dof: 0 });
  });

  it('a suppressed component is out of the assembly and so has no state to show', () => {
    expect(componentDefinition(undefined, { fixed: false, suppressed: true })).toEqual({ state: 'suppressed', dof: null });
    // even if a stale result says something, the suppression is the document's word
    expect(componentDefinition({ status: 'under', dof: 3 }, { fixed: false, suppressed: true })).toEqual({ state: 'suppressed', dof: null });
  });

  it('with no solution there is nothing to count: a fixed one is fixed, a floating one is not yet defined', () => {
    expect(componentDefinition(undefined, { fixed: true, suppressed: false })).toEqual({ state: 'fixed', dof: null });
    expect(componentDefinition(undefined, { fixed: false, suppressed: false })).toEqual({ state: 'unsolved', dof: null });
  });
});

describe('a component’s pose', () => {
  const placement: Pose = { position: [1, 2, 3], rotation: [0, 0, 0, 1] };

  it('takes the solved pose when there is one, and the placement when there is not', () => {
    expect(componentPose(new Map(), { id: 'c1', placement })).toEqual({ position: [1, 2, 3], rotation: [0, 0, 0, 1], solved: false });
    const solved: Pose = { position: [10, 0, -5], rotation: [0, 0.7071, 0, 0.7071] };
    expect(componentPose(new Map([['c1', solved]]), { id: 'c1', placement })).toEqual({
      position: [10, 0, -5],
      rotation: [0, 0.7071, 0, 0.7071],
      solved: true,
    });
  });

  it('a solved pose of another component is not this one’s', () => {
    const other: Pose = { position: [9, 9, 9], rotation: [0, 0, 0, 1] };
    expect(componentPose(new Map([['c2', other]]), { id: 'c1', placement })).toEqual({
      position: [1, 2, 3],
      rotation: [0, 0, 0, 1],
      solved: false,
    });
  });
});

describe('the mates that hold a component', () => {
  const mates = [
    mate('m1', 'c1', 'c2'),
    mate('m2', 'c2', 'c3'),
    mate('m3', 'c3', 'c4'),
    // a mate of an element inside the sub-assembly c2: it names c2 (a component of this assembly) with the
    // path inside it, and the assembly's own datum on the other side — an id of the sub-assembly's file is
    // never a component of this one
    mate('m4', 'c2', null, {
      a: { component: 'c2', path: ['inner'], ref: { kind: 'datum', name: '右基準面' } },
    }),
  ];

  it('lists the mates that name it on either side, and only those', () => {
    const facts = componentMates(mates, 'c2', new Map());
    // m4 names the sub-assembly c2 (with the path inside it): it holds c2, so it is one of its mates
    expect(facts.map((f) => f.id)).toEqual(['m1', 'm2', 'm4']);
    expect(facts.map((f) => f.name)).toEqual(['結合m1', '結合m2', '結合m4']);
    expect(facts.map((f) => f.type)).toEqual(['coincident', 'coincident', 'coincident']);
  });

  it('a component no mate names has none; an id inside a sub-assembly is not a component of this assembly', () => {
    expect(componentMates(mates, 'c4', new Map()).map((f) => f.id)).toEqual(['m3']);
    expect(componentMates(mates, 'inner', new Map())).toEqual([]);
    expect(componentMates(mates, 'nobody', new Map())).toEqual([]);
  });

  it('says how each mate is holding', () => {
    const states = new Map([
      ['m1', { status: 'ok' as const }],
      ['m2', { status: 'conflict' as const, residual: 0.5 }],
    ]);
    const facts = componentMates(mates, 'c2', states);
    expect(facts.map((f) => f.state)).toEqual(['ok', 'conflict', 'unsolved']);
    expect(facts[0]!.problem).toBeUndefined();
    expect(facts[1]!.problem).toBeUndefined(); // the panel words a conflict itself
  });

  it('keeps the reason when the solver gives one', () => {
    const states = new Map([
      ['m1', { status: 'unsupported' as const, message: '重合不適用於面與面' }],
      ['m2', { status: 'missing' as const, message: '結合參考的零組件不存在' }],
    ]);
    const facts = componentMates(mates, 'c2', states);
    expect(facts[0]!.state).toBe('unsupported');
    expect(facts[0]!.problem).toBe('重合不適用於面與面');
    expect(facts[1]!.state).toBe('missing');
    expect(facts[1]!.problem).toBe('結合參考的零組件不存在');
  });

  it('a mate suppressed in the document is out of the solve, and one with no result is not solved yet', () => {
    const suppressed = componentMates([mate('m1', 'c1', 'c2', { suppressed: true })], 'c2', new Map([['m1', { status: 'ok' as const }]]));
    expect(suppressed[0]!.state).toBe('suppressed');
    const unsolved = componentMates(mates, 'c2', undefined);
    expect(unsolved.map((f) => f.state)).toEqual(['unsolved', 'unsolved', 'unsolved']);
  });
});
