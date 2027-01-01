import { t } from '@3db/i18n';
import { applyCommand, createEmptyPart, type Command, type Feature, type PartDoc, type Ref, type SketchFeature } from '@3db/model';

/**
 * The small-bore connectors of ISO 80369-7:2021 (Luer), ADR 0334. `C.1` to `C.6` are the reference connectors of Annex C (gauges a connector is tested
 * with, at the nominal sizes of their figures); `B.1` … `B.6` are connectors for a product, every size in the middle of what Annex B allows or well inside it.
 *
 * All are made by the same few features along one axis: y = 0 is the plane the connector stands on, its free end (the tip, or the mouth) is at y = e. What
 * is below the plane is the product's own. The features refer to the sketch plane, the base plane and the origin through a `LuerPlace`, so the same list
 * stands on the origin of a new part or on a face of one that exists.
 */
export type LuerId = 'C.1' | 'C.2' | 'C.3' | 'C.4' | 'C.5' | 'C.6' | 'B.1' | 'B.2' | 'B.3' | 'B.5' | 'B.6';
type Shape = 'maleSlip' | 'femaleSlip' | 'maleLock' | 'femaleLugs' | 'femaleThread';

/** A size the standard sets: its value here and the least and greatest it allows (mm or degrees; absent where the standard gives none). */
export interface LuerSize {
  value: number;
  min?: number;
  max?: number;
}
export interface LuerConnector {
  shape: Shape;
  /** The letters are those of Annex B; the same letter is used for the same size of a reference connector. */
  sizes: Readonly<Record<string, LuerSize>>;
  /** Sizes the standard leaves open: the bore and what is below the connector. */
  free: Readonly<Record<string, number>>;
}

/** value with its deviations, as the figures of Annex C write it */
const dev = (value: number, lower: number, upper: number): LuerSize => ({ value, min: +(value + lower).toFixed(6), max: +(value + upper).toFixed(6) });
/** value and its limits, as the tables of Annex B do */
const lim = (value: number, min?: number, max?: number): LuerSize => ({ value, ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) });

// Annex C: a taper of 0.06 : 1 through the diameter at 0.75 mm from the free end
const maleTaper = { d: dev(4.021, -0.004, 0.001), r: lim(0.5, 0, 0.5) };
const femaleTaper = { D: dev(4.247, -0.004, 0.001), R: lim(0.5, 0, 0.5) };
// Annex B, rigid material, which is inside what is allowed for semi-rigid material too
const maleProduct = { d: lim(4.0025, 3.97, 4.035), e: lim(9, 7.5, 10.5), r: lim(0.3, 0, 0.5) };
const femaleProduct = { D: lim(4.2475, 4.225, 4.27), e: lim(9, 7.5, 10.5), R: lim(0.3, 0, 0.5) };

export const LUER_CONNECTORS: Readonly<Record<LuerId, LuerConnector>> = {
  'C.1': {
    shape: 'femaleLugs',
    sizes: { ...femaleTaper, e: lim(7.5, 7.5), J: dev(6.73, -0.01, 0), H: dev(7.83, -0.005, 0), N: dev(1.2, -0.1, 0), S: dev(25, 0, 2), A: dev(25, -5, 5), X: dev(3.5, -0.025, 0), k: lim(0.175, 0.15, 0.2) },
    free: { f: 2, b: 2.5, w: 6.73 },
  },
  'C.2': { shape: 'maleSlip', sizes: { ...maleTaper, e: lim(10.5, 10.5) }, free: { f: 2, b: 2, w: 6 } },
  'C.3': {
    shape: 'femaleLugs',
    sizes: { ...femaleTaper, e: lim(7.5, 7.5), J: dev(6.25, 0, 0.01), H: dev(7.73, 0, 0.005), N: dev(1.2, -0.1, 0), S: dev(30, -2, 0), A: dev(25, -5, 5), X: dev(2.71, 0, 0.025), k: lim(0.175, 0.15, 0.2) },
    free: { f: 2, b: 2.5, w: 6.25 },
  },
  'C.4': {
    shape: 'maleLock',
    sizes: { ...maleTaper, e: dev(7.5, -0.01, 0.1), c: dev(2.1, 0, 0.05), h: dev(7.9, 0, 0.05), j: dev(7, 0, 0.005), n: dev(1, -0.1, 0), t: dev(3.2, -0.05, 0), s: dev(25, 0, 2), a: dev(25, 0, 5) },
    free: { f: 2, b: 4, w: 12 },
  },
  'C.5': { shape: 'femaleSlip', sizes: { ...femaleTaper, e: lim(10.5, 10.5) }, free: { J: 6, f: 1.5, b: 2, w: 6 } },
  'C.6': {
    shape: 'maleLock',
    sizes: { ...maleTaper, e: dev(7.5, -0.01, 0.1), c: dev(2.1, 0, 0.05), h: dev(8, -0.025, 0.025), j: dev(7.2, -0.005, 0), n: dev(1, -0.1, 0), t: dev(3.2, -0.05, 0), s: dev(30, -2, 0), a: dev(30, -5, 0) },
    free: { f: 2, b: 4, w: 12 },
  },
  'B.1': { shape: 'maleSlip', sizes: { ...maleProduct, f: lim(2, undefined, 2.9) }, free: { b: 3, w: 8 } },
  'B.2': { shape: 'femaleSlip', sizes: { ...femaleProduct, J: lim(6.2, 6, 6.73) }, free: { f: 2, b: 3, w: 8 } },
  'B.3': {
    shape: 'maleLock',
    sizes: { ...maleProduct, f: lim(2, undefined, 2.9), c: lim(2.2, 2.1), h: lim(8, 7.9, 8.1), j: lim(7, 6.8, 7.2), n: lim(0.9, undefined, 1), t: lim(3.15, undefined, 3.2), s: lim(27.5, 25, 30), a: lim(27.5, 25), w: lim(10.2, 8.8, 11.5) },
    free: { b: 3 },
  },
  'B.5': {
    shape: 'femaleThread',
    sizes: { ...femaleProduct, J: lim(6.12, 5.515, 6.73), H: lim(7.78, 7.73, 7.83), N: lim(1.1, undefined, 1.2), S: lim(27.5, 25, 30), A: lim(25, 0), Q: lim(0.2, undefined, 0.3) },
    free: { f: 2, lt: 5.5, b: 3, w: 8 },
  },
  'B.6': {
    shape: 'femaleLugs',
    sizes: { ...femaleProduct, J: lim(6.12, 5.515, 6.73), H: lim(7.78, 7.73, 7.83), N: lim(1.1, undefined, 1.2), S: lim(27.5, 25, 30), A: lim(25, 0), X: lim(3.1, 2.71, 3.5) },
    free: { f: 2, k: 0.1, b: 3, w: 8 },
  },
};
export const LUER_IDS = Object.keys(LUER_CONNECTORS) as LuerId[];
/** The connectors by what they are for, as a list shows them. */
export const LUER_GROUPS: readonly { title: 'luer.group.product' | 'luer.group.reference'; ids: readonly LuerId[] }[] = [
  { title: 'luer.group.product', ids: LUER_IDS.filter((id) => id.startsWith('B')) },
  { title: 'luer.group.reference', ids: LUER_IDS.filter((id) => id.startsWith('C')) },
];
/** 「B.3 公鎖緊接頭（固定環）」 */
export const luerLabel = (id: LuerId): string => `${id} ${t(`luer.kind.${id.replace('.', '') as 'B1'}`)}`;
/** What it is for, and what of it may be changed. */
export const luerUse = (id: LuerId): string => t(id.startsWith('B') ? 'luer.use.product' : `luer.use.${id.replace('.', '') as 'C1'}`);
export const isLuerId = (id: string): id is LuerId => Object.hasOwn(LUER_CONNECTORS, id);

/** What the connector stands on: where its profile sketch lies and how the plane it stands on is seen. */
export interface LuerPlace {
  /** The plane through the axis, with the origin and axes that put the axis on the sketch's y. */
  side: Pick<SketchFeature, 'plane' | 'attach'>;
  /** The plane the connector stands on, its normal towards the free end. */
  base: Ref;
  /** How a sketch on a plane parallel to `base` is turned: its origin on the axis, its x that of `side`. Absent when the plane has them so already. */
  end?: SketchFeature['attach'];
}
/** On the origin of a new part, standing on the top plane. */
export const LUER_ORIGIN: LuerPlace = { side: { plane: { kind: 'datum', name: 'plane:front' } }, base: { kind: 'datum', name: 'plane:top' } };

export interface LuerBuild {
  variables: { id: string; name: string; expr: string }[];
  features: Feature[];
}
export interface LuerOptions {
  /** Starts every id and variable name, so that a second connector is not the first again. */
  prefix?: string;
  place?: LuerPlace;
  /** The body below the plane (a new part). Without it `bore` is how deep the bore goes on below the plane, 0 for not at all. */
  ownBase?: boolean;
  bore?: number;
  /** The name of a feature, made free in the part it goes into. */
  nameOf?: (name: string) => string;
}

interface Pt {
  /** expressions of the distance from the axis and from the plane, as positive numbers, and where the point is */
  x: string;
  y: string;
  at: [number, number];
}

/** The limits of a size in words, for the note on the feature that has it: 「Ø7 (7 ~ 7.005)」. */
function limits(key: string, s: LuerSize): string {
  const range = s.min !== undefined && s.max !== undefined ? `${s.min} ~ ${s.max}` : s.min !== undefined ? `≥ ${s.min}` : s.max !== undefined ? `≤ ${s.max}` : '';
  return `${key} = ${s.value}${range ? ` (${range})` : ''}`;
}

export function buildLuer(id: LuerId, options: LuerOptions = {}): LuerBuild {
  const { shape, sizes, free } = LUER_CONNECTORS[id];
  const { prefix = 'luer', place = LUER_ORIGIN, ownBase = true, bore = 0, nameOf = (n: string) => n } = options;
  const val: Record<string, number> = { taper: 0.06 };
  for (const [k, s] of Object.entries(sizes)) val[k] = s.value;
  Object.assign(val, free);
  if (shape === 'maleLock' || shape === 'femaleThread') val.p = 2.5;
  if (!ownBase) {
    delete val.b;
    if (shape !== 'maleLock') delete val.w;
    if (bore > 0) val.b = bore;
  }
  const v = (key: string) => `${prefix}_${key}`;
  const V = (key: string) => val[key]!;
  const tan = (key: string) => Math.tan((V(key) * Math.PI) / 180);
  const features: Feature[] = [];
  const note = (...keys: string[]) => {
    const text = keys.filter((k) => sizes[k]).map((k) => limits(k, sizes[k]!)).join('; ');
    return { comment: `ISO 80369-7:2021 ${id}${text ? ` — ${text}` : ''}` };
  };
  const add = (f: Feature) => features.push({ ...f, name: nameOf(f.name), folder: `ISO 80369-7 ${id}` } as Feature);

  /** A closed profile with every point held by expressions, and a centre line up the axis. */
  const profile = (sid: string, name: string, points: Pt[], lines: string[], on: Pick<SketchFeature, 'plane' | 'attach'> = place.side, centre = true): SketchFeature => {
    // every id of a part is unique: those of a sketch start with the sketch's
    const own = (x: string) => `${sid}_${x}`;
    const entities: SketchFeature['entities'] = points.map((p, i) => ({ id: own(`q${i}`), type: 'point', x: p.at[0], y: p.at[1] }));
    // without a centre line the sketch is the two rectangles beside the lugs: each closes on its own first point
    const loop = centre ? points.length : 4;
    lines.forEach((l, i) => {
      const first = i - (i % loop);
      entities.push({ id: own(l), type: 'line', p1: own(`q${i}`), p2: own(`q${first + ((i + 1) % loop)}`) });
    });
    const constraints: SketchFeature['constraints'] = points.flatMap((p, i): SketchFeature['constraints'] => {
      const q = own(`q${i}`);
      if (p.at[0] === 0 && p.at[1] === 0) return [{ id: `${q}o`, type: 'coincident' as const, a: q, b: '@origin' }];
      return [
        p.at[0] === 0 ? { id: `${q}x`, type: 'vertical' as const, a: q, b: '@origin' } : { id: `${q}x`, type: 'distanceX' as const, a: '@origin', b: q, value: p.x },
        p.at[1] === 0 ? { id: `${q}y`, type: 'horizontal' as const, a: q, b: '@origin' } : { id: `${q}y`, type: 'distanceY' as const, a: '@origin', b: q, value: p.y },
      ];
    });
    if (centre) {
      entities.push({ id: own('c0'), type: 'point', x: 0, y: 0 }, { id: own('c1'), type: 'point', x: 0, y: V('e') }, { id: own('axis'), type: 'line', p1: own('c0'), p2: own('c1'), construction: true });
      constraints.push({ id: own('c0o'), type: 'coincident', a: own('c0'), b: '@origin' }, { id: own('c1x'), type: 'vertical', a: own('c1'), b: '@origin' }, { id: own('c1y'), type: 'distanceY', a: '@origin', b: own('c1'), value: v('e') });
    }
    return { id: sid, type: 'sketch', name, suppressed: false, ...on, entities, constraints };
  };
  const revolve = (fid: string, name: string, op: 'boss' | 'cut', points: Pt[], lines: string[], sizeNote: { comment: string }) => {
    add(profile(`${prefix}_sk_${fid}`, t('luer.sketchOf', { name }), points, lines));
    add({ id: `${prefix}_${fid}`, type: 'revolve', name, suppressed: false, sketch: `${prefix}_sk_${fid}`, axis: `${prefix}_sk_${fid}_axis`, op, dir1: { type: 'blind', angle: '360' }, ...sizeNote });
  };
  const side = (fid: string, line: string) => `${prefix}_${fid}:side:${prefix}_sk_${fid}.${prefix}_sk_${fid}_${line}`;
  const fillet = (fid: string, name: string, radius: string, edge: string, sizeNote: { comment: string }) =>
    add({ id: `${prefix}_${fid}`, type: 'fillet', name, suppressed: false, radius, edges: [{ kind: 'edge', name: edge }], ...sizeNote });

  /** half the diameter of a taper `from` mm from the free end; the diameter at 0.75 mm is the variable `key`, a male taper grows from there, a female one closes */
  const taperAt = (key: string, grows: 1 | -1, from: string, at: number): [string, number] => [
    `(${v(key)}${grows > 0 ? '+' : '-'}${v('taper')}*(${from}-0.75))/2`,
    (V(key) + grows * V('taper') * (at - 0.75)) / 2,
  ];
  const origin: Pt = { x: '0', y: '0', at: [0, 0] };
  const e = v('e');
  const E = V('e');

  if (ownBase)
    revolve('base', t('luer.base'), 'boss', [origin, { x: `${v('w')}/2`, y: '0', at: [V('w') / 2, 0] }, { x: `${v('w')}/2`, y: v('b'), at: [V('w') / 2, -V('b')] }, { x: '0', y: v('b'), at: [0, -V('b')] }], ['seat', 'outer', 'back', 'axisEdge'], { comment: t('luer.baseNote') });

  const male = shape === 'maleSlip' || shape === 'maleLock';
  if (male) {
    const [rb, RB] = taperAt('d', 1, e, E);
    const [rt, RT] = taperAt('d', 1, '0', 0);
    revolve('cone', t('luer.cone'), 'boss', [origin, { x: rb, y: '0', at: [RB, 0] }, { x: rt, y: e, at: [RT, E] }, { x: '0', y: e, at: [0, E] }], ['seat', 'taper', 'tip', 'axisEdge'], note('d', 'e'));
    fillet('tipRound', t('luer.tipRound'), v('r'), `{${side('cone', 'taper')}|${side('cone', 'tip')}}`, note('r'));
    if (shape === 'maleLock') {
      // the collar is bored to the thread's root and the two teeth are added, cut off square by the collar's face and by the floor
      const top = `${e}-${v('c')}`;
      const TOP = E - V('c');
      revolve('collar', t('luer.collar'), 'boss', [
        { x: `${v('h')}/2`, y: '0', at: [V('h') / 2, 0] }, { x: `${v('w')}/2`, y: '0', at: [V('w') / 2, 0] },
        { x: `${v('w')}/2`, y: top, at: [V('w') / 2, TOP] }, { x: `${v('h')}/2`, y: top, at: [V('h') / 2, TOP] },
      ], ['seat', 'outer', 'face', 'root'], note('c', 'h', 'w'));
      const deep = `(${v('h')}-${v('j')})/2`;
      const DEEP = (V('h') - V('j')) / 2;
      // rooted 0.2 mm inside the collar, so that the tooth and the wall are one body
      const R = V('h') / 2;
      const pts: Pt[] = [
        { x: `${v('h')}/2+0.2`, y: top, at: [R + 0.2, TOP] },
        { x: `${v('h')}/2`, y: top, at: [R, TOP] },
        { x: `${v('j')}/2`, y: `${top}-${deep}*tan(${v('a')}*1deg)`, at: [V('j') / 2, TOP - DEEP * tan('a')] },
        { x: `${v('j')}/2`, y: `${top}-${v('n')}+${deep}*tan(${v('s')}*1deg)`, at: [V('j') / 2, TOP - V('n') + DEEP * tan('s')] },
        { x: `${v('h')}/2`, y: `${top}-${v('n')}`, at: [R, TOP - V('n')] },
        { x: `${v('h')}/2+0.2`, y: `${top}-${v('n')}`, at: [R + 0.2, TOP - V('n')] },
      ];
      add(profile(`${prefix}_sk_thread`, t('luer.sketchOf', { name: t('luer.thread') }), pts, ['rootTop', 'freeFlank', 'crest', 'loadFlank', 'rootBottom', 'rootEdge']));
      add({
        id: `${prefix}_thread`, type: 'thread', name: t('luer.thread'), suppressed: false, sketch: `${prefix}_sk_thread`, axis: `${prefix}_sk_thread_axis`, op: 'boss', pitch: v('p'), starts: '2', hand: 'right', length: top, reverse: true,
        // turned so that the profile on the sketch plane ends t from the tip, as the figure's section shows it
        phase: `360*(${v('t')}-${v('c')}-${v('n')})/(2*${v('p')})`, ...note('j', 'n', 't', 's', 'a'),
      } as Feature);
    }
  } else {
    const J = V('J') / 2;
    if (shape === 'femaleLugs') {
      // the lugs first, as a ring cut to their width, so that nothing but the lugs is cut; the hub then joins them
      const rise = `(${v('H')}-${v('J')})/2`;
      const RISE = (V('H') - V('J')) / 2;
      // Annex B measures N at Ø6.73, the figures of Annex C at the hub
      const atHub = id === 'B.6' ? `${v('N')}+(6.73-${v('J')})/2*tan(${v('S')}*1deg)` : v('N');
      const AT = id === 'B.6' ? V('N') + ((6.73 - V('J')) / 2) * tan('S') : V('N');
      revolve('lugs', t('luer.lugs'), 'boss', [
        { x: `${v('J')}/2`, y: e, at: [J, E] },
        { x: `${v('H')}/2`, y: `${e}-${rise}*tan(${v('A')}*1deg)`, at: [V('H') / 2, E - RISE * tan('A')] },
        { x: `${v('H')}/2`, y: `${e}-(${atHub})+${rise}*tan(${v('S')}*1deg)`, at: [V('H') / 2, E - AT + RISE * tan('S')] },
        { x: `${v('J')}/2`, y: `${e}-(${atHub})`, at: [J, E - AT] },
      ], ['freeFlank', 'crest', 'loadFlank', 'inner'], note('H', 'N', 'S', 'A'));
      add({ id: `${prefix}_face`, type: 'refPlane', name: t('luer.facePlane'), suppressed: false, def: { mode: 'offset', plane: place.base, distance: e } });
      const k = `${v('H')}/2+0.5`;
      const K = V('H') / 2 + 0.5;
      const half = `${v('X')}/2`;
      const rect = (s: 1 | -1): Pt[] => [
        { x: k, y: half, at: [-K, (s * V('X')) / 2] }, { x: k, y: half, at: [K, (s * V('X')) / 2] }, { x: k, y: k, at: [K, s * K] }, { x: k, y: k, at: [-K, s * K] },
      ];
      add(profile(`${prefix}_sk_sides`, t('luer.sketchOf', { name: t('luer.lugSides') }), [...rect(1), ...rect(-1)], ['sideA', 'a1', 'a2', 'a3', 'sideB', 'b1', 'b2', 'b3'], { plane: { kind: 'datum', name: `${prefix}_face` }, ...(place.end ? { attach: place.end } : {}) }, false));
      add({ id: `${prefix}_sides`, type: 'extrude', name: t('luer.lugSides'), suppressed: false, sketch: `${prefix}_sk_sides`, op: 'cut', dir1: { type: 'blind', depth: atHub }, ...note('X') });
      // every outer edge of the two lugs, while they are bodies of their own: with the hub joined on, its rim runs into their edges and the rounds fail
      const [free, crest, loaded] = ['freeFlank', 'crest', 'loadFlank'].map((l) => side('lugs', l)) as [string, string, string];
      const edgesOf = (i: number) => {
        const pairs = [[crest, free], [crest, loaded], ...['sideA', 'sideB'].flatMap((l) => [free, crest, loaded].map((f) => [f, side('sides', l)]))];
        return pairs.map((pair): Ref => ({ kind: 'edge', name: `{${pair.map((f) => `${f}#${i}`).sort().join('|')}}` }));
      };
      add({ id: `${prefix}_lugRound`, type: 'fillet', name: t('luer.lugRound'), suppressed: false, radius: v('k'), edges: [...edgesOf(1), ...edgesOf(2)], ...note('k') });
    }
    revolve('hub', t('luer.hub'), 'boss', [origin, { x: `${v('J')}/2`, y: '0', at: [J, 0] }, { x: `${v('J')}/2`, y: e, at: [J, E] }, { x: '0', y: e, at: [0, E] }], ['seat', 'outer', 'face', 'axisEdge'], note('J', 'e'));
    if (shape === 'femaleThread') {
      const top = `${e}-${v('Q')}`;
      const TOP = E - V('Q');
      const out = `(${v('H')}-6.73)/2`;
      const OUT = (V('H') - 6.73) / 2;
      const inw = `(6.73-${v('J')})/2+0.2`;
      const IN = (6.73 - V('J')) / 2 + 0.2;
      // the flanks run on 0.2 mm into the hub, so that the tooth and the hub are one body
      const free = (d: string) => `${top}-(${inw}${d})*tan(${v('A')}*1deg)`;
      const load = (d: string) => `${top}-(${inw})*tan(${v('A')}*1deg)-${v('N')}${d}`;
      const mid = TOP - IN * tan('A');
      const pts: Pt[] = [
        { x: `${v('J')}/2-0.2`, y: top, at: [J - 0.2, TOP] },
        { x: `${v('H')}/2`, y: free(`+${out}`), at: [V('H') / 2, mid - OUT * tan('A')] },
        { x: `${v('H')}/2`, y: load(`+${out}*tan(${v('S')}*1deg)`), at: [V('H') / 2, mid - V('N') + OUT * tan('S')] },
        { x: `${v('J')}/2-0.2`, y: load(`-(${inw})*tan(${v('S')}*1deg)`), at: [J - 0.2, mid - V('N') - IN * tan('S')] },
      ];
      add(profile(`${prefix}_sk_thread`, t('luer.sketchOf', { name: t('luer.thread') }), pts, ['freeFlank', 'crest', 'loadFlank', 'rootEdge']));
      add({ id: `${prefix}_thread`, type: 'thread', name: t('luer.thread'), suppressed: false, sketch: `${prefix}_sk_thread`, axis: `${prefix}_sk_thread_axis`, op: 'boss', pitch: v('p'), starts: '2', hand: 'right', length: v('lt'), reverse: true, ...note('H', 'N', 'S', 'A', 'Q') });
    }
  }

  // the way through: a female taper with the bore below it, or the bore of a male one
  const deep = val.b !== undefined;
  if (male) {
    const low: [string, number] = deep ? [v('b'), -V('b')] : ['0', 0];
    revolve('bore', t('luer.bore'), 'cut', [{ x: '0', y: e, at: [0, E] }, { x: `${v('f')}/2`, y: e, at: [V('f') / 2, E] }, { x: `${v('f')}/2`, y: low[0], at: [V('f') / 2, low[1]] }, { x: '0', y: low[0], at: [0, low[1]] }], ['mouth', 'wall', 'end', 'axisEdge'], note('f'));
  } else {
    const [rm, RM] = taperAt('D', -1, '0', 0);
    const [rf, RF] = taperAt('D', -1, e, E);
    const below: Pt[] = deep ? [{ x: `${v('f')}/2`, y: '0', at: [V('f') / 2, 0] }, { x: `${v('f')}/2`, y: v('b'), at: [V('f') / 2, -V('b')] }, { x: '0', y: v('b'), at: [0, -V('b')] }] : [origin];
    if (!deep) delete val.f;
    revolve('bore', t('luer.cavity'), 'cut', [{ x: '0', y: e, at: [0, E] }, { x: rm, y: e, at: [RM, E] }, { x: rf, y: '0', at: [RF, 0] }, ...below], ['mouth', 'taper', 'floor', ...(deep ? ['wall', 'end'] : []), 'axisEdge'], note('D', 'e'));
    fillet('mouthRound', t('luer.mouthRound'), v('R'), `{${side('bore', 'taper')}|${side('hub', 'face')}}`, note('R'));
  }
  return { variables: Object.entries(val).map(([key, value]) => ({ id: `var_${v(key)}`, name: v(key), expr: String(value) })), features };
}

/** Where a connector goes on a part that exists. */
export interface LuerTarget {
  /** A planar face of the model, with the fingerprint a picked face has. */
  face: Ref;
  /** A circular edge (its centre) or a vertex of that face; absent is the middle of the face. */
  at?: Ref;
  /** How deep the bore goes on into the part (mm); 0 stops it at the face. */
  bore?: number;
}

/** Why a target cannot be used, or null when it can. */
export function luerTargetProblem(target: LuerTarget): string | null {
  const plane = target.face.fingerprint;
  if (target.face.kind !== 'face' || plane?.type !== 'plane' || !plane.dir) return t('luer.needsFace');
  const { at, bore = 0 } = target;
  if (!(Number.isFinite(bore) && bore >= 0)) return t('luer.badBore');
  if (!at) return null;
  const place = at.fingerprint;
  if (!place || !(at.kind === 'vertex' || (at.kind === 'edge' && place.type === 'circle'))) return t('luer.needsCentre');
  // the connector stands on the face, so its centre has to lie in it
  const off = plane.dir.reduce((sum, n, i) => sum + n * (place.center[i]! - plane.center[i]!), 0);
  return Math.abs(off) > 1e-4 ? t('luer.centreOffFace') : null;
}

/** A prefix for ids and variables, and names of features, that the part does not use yet. */
function freeNames(doc: PartDoc): { prefix: string; nameOf: (name: string) => string } {
  const used = new Set([...doc.variables.flatMap((v) => [v.id, v.name]), ...doc.features.map((f) => f.id)]);
  let prefix = 'luer';
  for (let n = 2; [...used].some((u) => u.startsWith(`${prefix}_`) || u.startsWith(`var_${prefix}_`)); n++) prefix = `luer${n}`;
  const names = new Set(doc.features.map((f) => f.name));
  const nameOf = (name: string): string => {
    let free = name;
    for (let n = 2; names.has(free); n++) free = `${name} ${n}`;
    names.add(free);
    return free;
  };
  return { prefix, nameOf };
}

/**
 * The commands that add a connector to a part, standing on a face. It follows the model: a point is taken from it, an axis where the face meets a default
 * plane, a plane square to that through the point (so it holds the axis of the connector), and the axis where the two planes meet. With that last one as x,
 * taken face first, y of the profile sketches is the normal of the face: y = s × (f × s) = f.
 */
export function insertLuer(doc: PartDoc, id: LuerId, target: LuerTarget): Command[] {
  const problem = luerTargetProblem(target);
  if (problem) throw new Error(problem);
  const { prefix, nameOf } = freeNames(doc);
  const { face, at, bore = 0 } = target;
  const n = face.fingerprint!.dir!;
  // the default plane most nearly square to the face
  const planes = [['plane:right', Math.abs(n[0])], ['plane:top', Math.abs(n[1])], ['plane:front', Math.abs(n[2])]] as [string, number][];
  const square = planes.reduce((a, b) => (b[1] < a[1] - 1e-9 ? b : a))[0];
  const own = (x: string): Ref => ({ kind: 'datum', name: `${prefix}_${x}` });
  const folder = `ISO 80369-7 ${id}`;
  const point: Ref = at?.kind === 'vertex' ? at : own('centre');
  const datums: Feature[] = [
    ...(at?.kind === 'vertex' ? [] : [{ id: `${prefix}_centre`, type: 'refPoint' as const, name: nameOf(t('luer.centre')), suppressed: false, folder, def: { mode: 'center' as const, element: at ?? face } }]),
    { id: `${prefix}_across`, type: 'refAxis', name: nameOf(t('luer.across')), suppressed: false, folder, def: { mode: 'planes', plane: face, plane2: { kind: 'datum', name: square } } },
    { id: `${prefix}_section`, type: 'refPlane', name: nameOf(t('luer.section')), suppressed: false, folder, def: { mode: 'perpendicular', axis: own('across'), point } },
    { id: `${prefix}_x`, type: 'refAxis', name: nameOf(t('luer.xAxis')), suppressed: false, folder, def: { mode: 'planes', plane: face, plane2: own('section') } },
  ];
  const turned = { origin: point, x: own('x') };
  const made = buildLuer(id, { prefix, ownBase: false, bore, nameOf, place: { side: { plane: own('section'), attach: turned }, base: face, end: turned } });
  const start = doc.rollbackIndex ?? doc.features.length;
  return [
    ...made.variables.map((variable): Command => ({ type: 'addVariable', variable })),
    ...[...datums, ...made.features].map((feature, i): Command => ({ type: 'insertFeature', feature, index: start + i })),
    // what only places the connector is not in the way; the tree shows it again
    { type: 'setVisibility', keys: datums.map((f) => f.id), value: false },
  ];
}

/**
 * The commands that begin a part from a connector: the connector on the origin and a body below it to go on from. For a part without a body; what it may
 * have already (variables, sketches, planes) stays as it is.
 */
export function startLuer(doc: PartDoc, id: LuerId): Command[] {
  const made = buildLuer(id, { ...freeNames(doc), ownBase: true });
  const start = doc.rollbackIndex ?? doc.features.length;
  return [
    ...made.variables.map((variable): Command => ({ type: 'addVariable', variable })),
    ...made.features.map((feature, i): Command => ({ type: 'insertFeature', feature, index: start + i })),
    ...(doc.properties['Standard'] === undefined ? [{ type: 'setProperty', name: 'Standard', value: `ISO 80369-7:2021 ${id}` } satisfies Command] : []),
  ];
}

/** A new part begun from a connector. */
export function luerPartDoc(id: LuerId): PartDoc {
  const doc = createEmptyPart();
  return startLuer(doc, id).reduce(applyCommand, doc);
}
