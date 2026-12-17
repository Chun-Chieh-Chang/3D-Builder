import type { Translation } from '../index';

/** motion: motion studies of an assembly (ADR 0301). */
export const motion: Translation = {
  'motion.nameEmpty': 'A motion study needs a name',
  'motion.idInUse': 'ID already in use: {id}',
  'motion.notFound': 'Motion study not found: {id}',
  'motion.badDriver': 'The motion study has no valid driver',
  'motion.mateNotFound': 'Driving mate not found: {id}',
  'motion.mateSuppressed': 'The driving mate "{name}" is suppressed',
  'motion.badDriverType': 'Only distance and angle mates can drive a motion (this mate is {type})',
  'motion.notFinite': 'The start and end values must be finite numbers',
  'motion.sameEnds': 'The start and end values are the same: there is no motion',
  'motion.negativeDistance': 'The start and end of a distance cannot be negative',
  'motion.angleRange': 'An angle mate can only be driven between {lo} and {hi}; to turn through 0° or 180°, use a turn driver',
  'motion.outsideLimits': 'The start and end values must lie within the limits of the driving mate ({min} to {max})',
  'motion.suppressed': 'The motion study "{name}" is suppressed',
  'motion.startUnsolvable': 'The assembly cannot be put together at the start value: {message}',
  'motion.stopUnsolvable': 'The assembly cannot be put together past the driver value {value}',
  'motion.stopBranch': 'Near the driver value {value} the mechanism changes to another way of going together',
  'motion.mateConflict': 'the mate does not hold (residual {residual})',
  'motion.viewName': 'Motion{n}',
} as const;
