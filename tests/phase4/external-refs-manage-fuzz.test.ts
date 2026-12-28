/**
 * ADR 0324 slice 4, random: 120 parts whose outline comes from another part of random size at a random place are locked, broken, left without their file, or
 * relinked. The truth is the formula of the outline's area, not another rebuild.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { applyCommand, externalUses, type PartDoc, type Pose } from '@3db/model';
import { externalLast, tryExternal, type RebuildResult } from '@3db/regen';
import { statuses } from '../phase1/builders';
import { BASE, baseDoc, kit, outlineCover, provider, savedAfter, XREF, xref, type Kit } from './external-refs-kit';

let k: Kit;
beforeAll(async () => {
  k = await kit();
});
afterAll(() => k.dispose());

it('120 random parts keep, follow or lose exactly what they should', () => {
  let seed = 20261228;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const size = () => {
    const w = 20 + rnd() * 60;
    const h = 20 + rnd() * 60;
    return { w, h, r: 0.5 + rnd() * 5, t: 2 + rnd() * 20, hx: 10 + rnd() * (w - 20) };
  };
  const volume = ({ w, h, r }: ReturnType<typeof size>, hole = true) => 10 * (w * h - (4 - Math.PI) * r * r - (hole ? Math.PI * 16 : 0));
  const measured = (r: RebuildResult) => k.kernel.massProps(r.body!.shape).volume;
  const done = { lock: 0, break: 0, missing: 0, relink: 0, lost: 0 };
  let worst = 0;
  const check = (r: RebuildResult, truth: number, what: string) => {
    expect(r.features.every((f) => f.status === 'ok'), `${what}: ${statuses(r).join(' ')}`).toBe(true);
    const off = Math.abs(measured(r) - truth) / truth;
    worst = Math.max(worst, off);
    expect(off, what).toBeLessThan(1e-9);
  };
  for (let n = 0; n < 120; n++) {
    const a = size();
    const b = size();
    const turn = rnd() * 2 * Math.PI;
    // in the sketch's plane: turned about its normal, and every other time turned over as well
    const [s, c] = [Math.sin(turn / 2), Math.cos(turn / 2)];
    const pose: Pose = { position: [rnd() * 200 - 100, rnd() * 200 - 100, rnd() * 200 - 100], rotation: n % 2 ? [c, s, 0, 0] : [0, 0, s, c] };
    const doc: PartDoc = outlineCover(k, baseDoc(a), xref({ pose }));
    const first = k.regen(provider({ [BASE]: baseDoc(a) })).rebuild(doc);
    check(first, volume(a), `#${n} as made`);
    const last = externalLast(first).get(XREF)!;
    const what = (['lock', 'break', 'missing', 'relink', 'lost'] as const)[n % 5]!;
    done[what]++;
    if (what === 'lock') {
      const locked = applyCommand(doc, { type: 'setExternalRefLock', id: XREF, locked: true, last });
      check(k.regen(provider({ [BASE]: baseDoc(b) })).rebuild(locked), volume(a), `#${n} locked`);
      check(k.regen(provider({ [BASE]: baseDoc(b) })).rebuild(applyCommand(locked, { type: 'setExternalRefLock', id: XREF, locked: false })), volume(b), `#${n} unlocked`);
    } else if (what === 'break') {
      const r = k.regen(provider({ [BASE]: baseDoc(b) })).rebuild(applyCommand(doc, { type: 'breakExternalRef', id: XREF, last }));
      check(r, volume(a), `#${n} broken`);
      const solved = r.sketches.get('o')!.solved;
      expect([solved.status, solved.redundant.length, solved.conflicting.length], `#${n}`).toEqual(['fully', 0, 0]);
    } else if (what === 'missing') {
      check(k.regen(provider({})).rebuild(savedAfter(doc, first)), volume(a), `#${n} missing`);
    } else {
      const other = baseDoc({ ...b, hole: what === 'relink' });
      const next = applyCommand(doc, { type: 'relinkExternalRef', id: XREF, path: 'o.3dbx' });
      const trial = tryExternal(k.regen(provider({ 'o.3dbx': other })), next, XREF, first.frames);
      expect(trial.total).toBe(externalUses(doc, XREF).length);
      expect(trial.lost.length, `#${n}`).toBe(what === 'relink' ? 0 : 1);
      const r = k.regen(provider({ 'o.3dbx': other })).rebuild(next);
      if (what === 'relink') check(r, volume(b), `#${n} relinked`);
      else expect(r.features[0]!.status).toBe('error');
    }
    k.dispose();
  }
  expect(Object.values(done).every((x) => x === 24)).toBe(true);
  console.log(`external references managed: ${JSON.stringify(done)}, worst relative volume error ${worst.toExponential(1)}`);
}, 120_000);
