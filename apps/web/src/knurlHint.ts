import { evalAngle, evalLength, evalNumber, Parameters, type KnurlFeature, type PartDoc } from '@3db/model';

/** Diamond knurls past 10 grooves/hand are already refused by `feature.knurlDiamondTooFine` (ADR 0271 §7). */
export const KNURL_DIAMOND_MAX_FOR_HINT = 10;
/**
 * The largest helix angle the kernel accepts (`Kernel.KNURL_MAX_ANGLE`, 45°): above it the rebuild is refused with
 * `feature.knurlBadAngle`. The advisory stays silent in that band, so it never promises an unblocked build on a knurl
 * that cannot be built at all — the same reason diamond knurls past 10 grooves/hand are skipped.
 */
export const KNURL_MAX_ANGLE_FOR_HINT = (45 * Math.PI) / 180;
/** Diamond crossing budget above which rebuild latency / heap growth warrant a non-blocking heads-up (ADR 0271 §8). */
export const KNURL_DIAMOND_WARN_CROSSINGS = 60;
/** Per-groove wrap threshold above which a diamond knurl becomes slow regardless of small crossing count. */
export const KNURL_DIAMOND_WARN_WRAPS = 0.75;
/** Helical groove-turn threshold above which a single-hand helical knurl becomes noticeably slower. */
export const KNURL_HELICAL_WARN_TURNS = 20;
/** Per-groove wrap threshold for long/shallow helical knurls. */
export const KNURL_HELICAL_WARN_WRAPS = 2;

export type KnurlSlowHint =
  | { kind: 'diamond'; wraps: number; crossings: number }
  | { kind: 'helical'; wraps: number; grooveTurns: number };

/**
 * Evaluates whether a knurl configuration is likely to trigger slow OCCT Boolean rebuilds or high WASM heap
 * usage (ADR 0271 §7–§8) and returns a non-blocking advisory payload for the UI, or `null` when fast/invalid.
 */
export function knurlSlowHint(
  f: Pick<KnurlFeature, 'pattern' | 'diameter' | 'length' | 'count' | 'angle'>,
  doc?: PartDoc,
): KnurlSlowHint | null {
  if (f.pattern === 'straight') return null;
  try {
    const env = doc ? new Parameters(doc) : undefined;
    const diameter = evalLength(f.diameter, env);
    const length = evalLength(f.length, env);
    const count = evalNumber(f.count, env);
    const angleRad = evalAngle(f.angle ?? '30', env);
    if (
      !(
        Number.isFinite(diameter) &&
        Number.isFinite(length) &&
        Number.isFinite(count) &&
        Number.isFinite(angleRad) &&
        diameter > 0 &&
        length > 0 &&
        count >= 3 &&
        angleRad > 0 &&
        angleRad <= KNURL_MAX_ANGLE_FOR_HINT
      )
    ) {
      return null;
    }
    const lead = Math.PI * diameter * Math.tan(angleRad);
    if (!(lead > 1e-9)) return null;
    const wraps = length / lead;
    if (f.pattern === 'diamond') {
      if (count > KNURL_DIAMOND_MAX_FOR_HINT) return null;
      const crossings = 2 * count * count * wraps;
      if (crossings >= KNURL_DIAMOND_WARN_CROSSINGS || wraps >= KNURL_DIAMOND_WARN_WRAPS) {
        return { kind: 'diamond', wraps, crossings: Math.round(crossings) };
      }
      return null;
    }
    const grooveTurns = count * wraps;
    if (grooveTurns >= KNURL_HELICAL_WARN_TURNS || wraps >= KNURL_HELICAL_WARN_WRAPS) {
      return { kind: 'helical', wraps, grooveTurns };
    }
    return null;
  } catch {
    return null;
  }
}
