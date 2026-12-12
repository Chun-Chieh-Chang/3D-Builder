/**
 * ADR 0288: the options hold a general tolerance that an automatic drawing writes in its title block. Typed into a controlled input, the value is parsed on every
 * keystroke, so it is kept as typed: a trim in the parse would eat the space between "ISO" and "2768-m" as it is typed.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_OPTIONS, GENERAL_TOLERANCE_MAX, parseOptions } from '../../apps/web/src/options';

describe('the general tolerance option', () => {
  it('is blank at first, and a stored value that is not text is blank', () => {
    expect(DEFAULT_OPTIONS.drawingGeneralTolerance).toBe('');
    expect(parseOptions({}).drawingGeneralTolerance).toBe('');
    for (const bad of [1, null, {}, ['ISO'], true]) expect(parseOptions({ drawingGeneralTolerance: bad }).drawingGeneralTolerance).toBe('');
  });

  it('keeps the text as typed, spaces included, so it can be typed word by word', () => {
    let value = '';
    for (const typed of ['I', 'IS', 'ISO', 'ISO ', 'ISO 2', 'ISO 2768-m']) {
      value = parseOptions({ drawingGeneralTolerance: typed }).drawingGeneralTolerance;
      expect(value).toBe(typed);
    }
    expect(value).toBe('ISO 2768-m');
  });

  it('is cut to what the title block cell is asked to hold', () => {
    const long = 'x'.repeat(GENERAL_TOLERANCE_MAX + 20);
    expect(parseOptions({ drawingGeneralTolerance: long }).drawingGeneralTolerance).toHaveLength(GENERAL_TOLERANCE_MAX);
  });
});
