/**
 * Random assemblies with one contradiction in a chain of parts (ADR 0325): the culprits and the gap are known from how each was made, and that the culprits are
 * right (they contradict, and each of them is needed) is checked by solving again without the explanation. Apart from `conflict-explained.test.ts` so that the two
 * run side by side.
 */
import { describe, expect, it } from 'vitest';
import { axisAngle, IDENTITY_ROTATION, type Pose, type Vec3 } from '@3db/model';
import { solve, type MateGeometry, type MateResult, type MateSpec, type MateType, type SolverBody } from '../src';
import { shuffled } from '../../../tests/support/shuffle';

const at = (position: Vec3, rotation = IDENTITY_ROTATION): Pose => ({ position, rotation: [...rotation] });
const plane = (origin: Vec3, normal: Vec3): MateGeometry => ({ kind: 'plane', origin, normal });
const mate = (id: string, type: MateType, a: [string, MateGeometry], b: [string, MateGeometry], extra: Partial<MateSpec> = {}): MateSpec => ({
  id, type, a: { body: a[0], geom: a[1] }, b: { body: b[0], geom: b[1] }, ...extra,
});
const X = plane([0, 0, 0], [1, 0, 0]);
const Y = plane([0, 0, 0], [0, 1, 0]);

describe('200 random assemblies with a contradiction', () => {
  it('the culprits contradict it, each of them is needed, and the gap is the one worked out', () => {
    let seed = 325;
    const random = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const between = (lo: number, hi: number) => lo + random() * (hi - lo);
    let chains = 0;
    let worst = 0;
    for (let n = 0; n < 200; n++) {
      // a chain of parts stepped along x, sideways mates that have nothing to do with it, and a last mate that asks for another total
      const count = 1 + Math.floor(random() * 5);
      const names = Array.from({ length: count }, (_, i) => `p${i}`);
      const bodies: SolverBody[] = [{ id: 'jig', fixed: true, pose: at([0, 0, 0]) }, ...names.map((id) => ({ id, fixed: false, pose: at([between(-50, 50), between(-50, 50), between(-50, 50)], axisAngle([0, 0, 1], between(-0.5, 0.5))), size: between(5, 80) }))];
      const steps = names.map(() => between(1, 40));
      const chain = names.map((id, i) => mate(`step${i}`, 'distance', [i ? names[i - 1]! : 'jig', X], [id, X], { value: steps[i]!, align: 'aligned' }));
      const beside = names.filter(() => random() < 0.6).map((id) => mate(`side-${id}`, 'coincident', ['jig', Y], [id, Y], { align: 'aligned' }));
      const mates = shuffled([...chain, ...beside], random);
      const total = steps.reduce((s, v) => s + v, 0);
      const off = between(0.01, 60);
      const last = mate('last', 'distance', ['jig', X], [names.at(-1)!, X], { value: total + off, align: 'aligned' });
      const r = solve(bodies, [...mates, last], { explain: true }).mates.get('last') as Extract<MateResult, { status: 'conflict' }>;
      expect(r.status).toBe('conflict');
      const label = `#${n}: ${count} parts, off by ${off}`;
      worst = Math.max(worst, Math.abs(r.gap!.mm / off - 1));
      expect.soft(r.with, label).toEqual(mates.filter((m) => m.id.startsWith('step')).map((m) => m.id));
      expect.soft(Math.abs(r.gap!.mm - off), label).toBeLessThan(1e-3 * off);
      const culprits = mates.filter((m) => r.with!.includes(m.id));
      const holds = (set: MateSpec[]) => [...solve(bodies, [...set, last]).mates.values()].every((m) => m.status === 'ok');
      expect(holds(culprits), label).toBe(false);
      for (const c of culprits) expect(holds(culprits.filter((x) => x !== c)), `${label} without ${c.id}`).toBe(true);
      if (culprits.length > 1) chains++;
    }
    console.log(`gap: at most ${worst.toExponential(1)} of itself off, ${chains} with more than one culprit`);
    expect(chains).toBeGreaterThan(100); // most of them do need more than one mate
  }, 60_000);
});
