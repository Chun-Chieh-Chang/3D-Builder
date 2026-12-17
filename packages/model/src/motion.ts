import { t } from '@3db/i18n';
import { evalAngle, evalLength } from './expr';
import type { AssemblyDoc, Mate, MotionStudy } from './schema';

/**
 * Motion studies (ADR 0301): the rules a study's values must meet, shared by the command layer (here) and the solver's sweep (`@3db/assembly`),
 * so that both refuse the same things with the same words (AGENTS §2.1: an unusable value is refused and said why, never rounded or clamped).
 */

/** The mate types a study can drive (ADR 0301 §3.1). */
export const MOTION_DRIVER_TYPES: readonly Mate['type'][] = ['distance', 'angle'];

/**
 * How far from 0° and 180° an angle mate may be driven (ADR 0301 §3.2, §3.3): the angle mate compares cosines, whose slope is zero there, so the
 * solver cannot tell which way to turn. Radians.
 */
export const ANGLE_DRIVER_MARGIN = Math.PI / 180;

const deg = (r: number) => `${+((r * 180) / Math.PI).toFixed(6)}°`;
const mm = (v: number) => `${+v.toFixed(6)} mm`;

/**
 * Why a driver cannot go from `from` to `to`, or null when it can. Values in internal units: mm for a distance, radians for an angle; `min`, `max`
 * are the mate's limits (C15.9) in the same units, when it has them.
 */
export function motionRangeProblem(type: Mate['type'], from: number, to: number, min?: number, max?: number): string | null {
  if (!MOTION_DRIVER_TYPES.includes(type)) return t('motion.badDriverType', { type });
  if (!Number.isFinite(from) || !Number.isFinite(to)) return t('motion.notFinite');
  if (from === to) return t('motion.sameEnds');
  const show = type === 'angle' ? deg : mm;
  if (type === 'distance' && (from < 0 || to < 0)) return t('motion.negativeDistance');
  if (type === 'angle') {
    const lo = ANGLE_DRIVER_MARGIN;
    const hi = Math.PI - ANGLE_DRIVER_MARGIN;
    if ([from, to].some((v) => v < lo || v > hi)) return t('motion.angleRange', { lo: deg(lo), hi: deg(hi) });
  }
  if ((min !== undefined && Math.min(from, to) < min) || (max !== undefined && Math.max(from, to) > max)) {
    return t('motion.outsideLimits', { min: min === undefined ? '−∞' : show(min), max: max === undefined ? '∞' : show(max) });
  }
  return null;
}

/** A study's values in internal units (mm or radians), read with its driver's units; throws an `ExprError` for an expression that does not read. */
export function motionValues(study: MotionStudy, mate: Mate): { from: number; to: number; min?: number; max?: number } {
  const read = mate.type === 'angle' ? evalAngle : evalLength;
  return {
    from: read(study.from),
    to: read(study.to),
    ...(mate.min !== undefined ? { min: read(mate.min) } : {}),
    ...(mate.max !== undefined ? { max: read(mate.max) } : {}),
  };
}

/** The mate a study drives, or why it has none to drive (deleted, suppressed, of another type). */
export function motionDriver(doc: AssemblyDoc, study: MotionStudy): Mate | string {
  const mate = doc.mates.find((m) => m.id === study.driver.mate);
  if (!mate) return t('motion.mateNotFound', { id: study.driver.mate });
  if (mate.suppressed) return t('motion.mateSuppressed', { name: mate.name });
  if (!MOTION_DRIVER_TYPES.includes(mate.type)) return t('motion.badDriverType', { type: mate.type });
  return mate;
}

/** Why a study cannot be in the assembly as it is, or null. Expression errors are reported with their own message. */
export function motionProblem(doc: AssemblyDoc, study: MotionStudy): string | null {
  if (!study.name.trim()) return t('motion.nameEmpty');
  if (study.driver?.kind !== 'mate') return t('motion.badDriver');
  const mate = motionDriver(doc, study);
  if (typeof mate === 'string') return mate;
  let v: ReturnType<typeof motionValues>;
  try {
    v = motionValues(study, mate);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  return motionRangeProblem(mate.type, v.from, v.to, v.min, v.max);
}
