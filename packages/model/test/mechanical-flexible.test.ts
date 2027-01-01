import { describe, expect, it } from 'vitest';
import { applyAssemblyCommand, ASSEMBLY_SCHEMA_VERSION, createEmptyAssembly, IDENTITY_ROTATION, parseAssembly, serializeAssembly, type AssemblyDoc, type Mate, type MateRef, type Pose } from '../src/index';

// What a document takes of the mechanical mates (ADR 0341) and of flexible sub-assemblies (ADR 0342).
const at = (x: number): Pose => ({ position: [x, 0, 0], rotation: [...IDENTITY_ROTATION] });
const face = (component: string, name: string): MateRef => ({ component, ref: { kind: 'face', name } });

function jig(): AssemblyDoc {
  let doc = createEmptyAssembly();
  doc = applyAssemblyCommand(doc, { type: 'insertComponent', file: { id: 'f1', path: 'a.3dbx' }, component: { id: 'a', file: 'f1', instance: 1, fixed: true, placement: at(0) } });
  doc = applyAssemblyCommand(doc, { type: 'insertComponent', file: { id: 'f2', path: 'b.3dbx' }, component: { id: 'b', file: 'f2', instance: 1, fixed: false, placement: at(50) } });
  return applyAssemblyCommand(doc, { type: 'insertComponent', file: { id: 'f3', path: 's.3dba' }, component: { id: 's', file: 'f3', instance: 1, fixed: false, placement: at(90) } });
}
const mate = (m: Partial<Mate>): Mate => ({ id: 'm1', name: 'm1', type: 'gear', a: face('a', 'x'), b: face('b', 'y'), suppressed: false, ...m });
const put = (m: Partial<Mate>) => applyAssemblyCommand(jig(), { type: 'insertMate', mate: mate(m) });
const again = (doc: AssemblyDoc) => parseAssembly(serializeAssembly(doc));

describe('mechanical mates in a document', () => {
  const good: [string, Partial<Mate>][] = [
    ['gear', { ratio: ['20', '2*20'], relative: at(50), flip: true }],
    ['rack', { type: 'rack', value: 'pi*20', relative: at(50) }],
    ['screw', { type: 'screw', value: '1.5', relative: at(50) }],
    ['hinge', { type: 'hinge', more: [face('a', 'top'), face('b', 'under')] }],
    ['slot', { type: 'slot', more: [face('a', 'end2')], centered: true }],
    ['universal', { type: 'universal', relative: at(50) }],
  ];
  it.each(good)('%s is kept, and read back the same', (_, m) => {
    const doc = put(m);
    expect(doc.mates).toHaveLength(1);
    expect(again(doc).mates).toEqual(doc.mates);
  });

  const bad: [string, Partial<Mate>][] = [
    ['a gear without a ratio', { relative: at(50) }],
    ['no teeth', { ratio: ['0', '10'], relative: at(50) }],
    ['negative teeth', { ratio: ['-5', '10'], relative: at(50) }],
    ['teeth that are no number', { ratio: ['abc', '10'], relative: at(50) }],
    ['a gear that does not say how it stood', { ratio: ['1', '1'] }],
    ['a screw without a lead', { type: 'screw', relative: at(50) }],
    ['a screw with no advance', { type: 'screw', value: '0', relative: at(50) }],
    ['a rack going back', { type: 'rack', value: '-3', relative: at(50) }],
    ['a hinge without its faces', { type: 'hinge' }],
    ['a hinge with its faces the wrong way round', { type: 'hinge', more: [face('b', 'under'), face('a', 'top')] }],
    ['a slot whose ends are on two components', { type: 'slot', more: [face('b', 'end2')] }],
    ['a ratio on another mate', { type: 'hinge', more: [face('a', 'top'), face('b', 'under')], ratio: ['1', '2'] }],
    ['centered on another mate', { type: 'universal', relative: at(50), centered: true }],
  ];
  it.each(bad)('%s is refused', (_, m) => {
    expect(() => put(m)).toThrow();
  });
});

describe('a flexible sub-assembly in a document', () => {
  it('only a sub-assembly can be flexible; its places are kept, and gone when it is rigid again', () => {
    const doc = jig();
    expect(() => applyAssemblyCommand(doc, { type: 'setFlexible', componentIds: ['b'], value: true })).toThrow();
    const inner = [{ path: ['p'], placement: at(3) }];
    expect(() => applyAssemblyCommand(doc, { type: 'setPlacements', placements: [{ componentId: 's', placement: at(90), inner }] })).toThrow();
    const flexible = applyAssemblyCommand(doc, { type: 'setFlexible', componentIds: ['s'], value: true });
    const placed = applyAssemblyCommand(flexible, { type: 'setPlacements', placements: [{ componentId: 's', placement: at(91), inner }] });
    expect(again(placed).components.find((c) => c.id === 's')!.flexible).toEqual(inner);
    expect(applyAssemblyCommand(placed, { type: 'setFlexible', componentIds: ['s'], value: true })).toEqual(placed); // again changes nothing
    expect(applyAssemblyCommand(placed, { type: 'setFlexible', componentIds: ['s'], value: false }).components.find((c) => c.id === 's')).not.toHaveProperty('flexible');
  });

  it('is written with a format older programs refuse rather than read wrong', () => {
    expect(ASSEMBLY_SCHEMA_VERSION).toBeGreaterThanOrEqual(12);
    expect(JSON.parse(serializeAssembly(jig())).schemaVersion).toBe(ASSEMBLY_SCHEMA_VERSION);
  });
});
