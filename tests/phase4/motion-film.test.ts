// The film of a motion study (ADR 0313): which solved frame each picture shows, and the MP4 file, read back box by box.
import { expect, it, vi } from 'vitest';
import { writeMp4, type Mp4Sample } from '@3db/io';
import { filmFrames, filmSeconds, nearestFrame } from '../../apps/web/src/motion/frames';
import { colourOf, filmPictures, toI420 } from '../../apps/web/src/motion/picture';

const avcC = Uint8Array.of(1, 0x64, 0, 0x1f, 0xff, 0xe1, 0, 2, 0x67, 0x64, 1, 0, 1, 0x68);
const rnd = (() => { let s = 313; return () => ((s = (s * 1103515245 + 12345) % 2147483648) / 2147483648); })();
interface Box { type: string; at: number; end: number; body: number }
const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const out: Box[] = [];
  for (let at = from; at < to; ) {
    const size = view(b).getUint32(at);
    expect(size).toBeGreaterThanOrEqual(8);
    out.push({ type: String.fromCharCode(...b.subarray(at + 4, at + 8)), at, end: at + size, body: at + 8 });
    at += size;
    expect(at).toBeLessThanOrEqual(to);
  }
  return out;
}
const find = (b: Uint8Array, path: string): Box => path.split('/').reduce<Box>((p, type) => boxes(b, p.body, p.end).find((x) => x.type === type)!, { type: '', at: 0, body: 0, end: b.length });
const film = (n: number, keyEvery = 30): Mp4Sample[] => Array.from({ length: n }, (_, i) => ({ key: i % keyEvery === 0, data: Uint8Array.from({ length: 1 + Math.floor(rnd() * 400) }, () => Math.floor(rnd() * 256)) }));

it('100 random films: every picture is where the index says, byte for byte, and the times add up', () => {
  for (let k = 0; k < 100; k++) {
    const samples = film(1 + Math.floor(rnd() * 200), 1 + Math.floor(rnd() * 60)), fps = [24, 30, 60, 1 + Math.floor(rnd() * 120)][k % 4]!;
    const width = 2 * (1 + Math.floor(rnd() * 1900)), height = 2 * (1 + Math.floor(rnd() * 1000));
    const b = writeMp4({ width, height, fps, avcC, samples }), v = view(b);
    expect(boxes(b, 0, b.length).map((x) => x.type)).toEqual(['ftyp', 'moov', 'mdat']);
    const S = 'moov/trak/mdia/minf/stbl/';
    const sizes = find(b, `${S}stsz`).body, count = v.getUint32(sizes + 8);
    expect(count).toBe(samples.length);
    let at = v.getUint32(find(b, `${S}stco`).body + 8);
    expect(at).toBe(find(b, 'mdat').body);
    samples.forEach((s, i) => { const n = v.getUint32(sizes + 12 + 4 * i); expect(Buffer.compare(b.subarray(at, at + n), s.data)).toBe(0); at += n; });
    expect(at).toBe(b.length);
    const keys = find(b, `${S}stss`).body;
    expect(Array.from({ length: v.getUint32(keys + 4) }, (_, i) => v.getUint32(keys + 8 + 4 * i))).toEqual(samples.flatMap((s, i) => (s.key ? [i + 1] : [])));
    const times = find(b, `${S}stts`).body, media = find(b, 'moov/trak/mdia/mdhd').body, movie = find(b, 'moov/mvhd').body, track = find(b, 'moov/trak/tkhd').body;
    expect(v.getUint32(times + 8) * v.getUint32(times + 12) / v.getUint32(media + 12)).toBe(samples.length / fps);
    expect(v.getUint32(media + 16) / v.getUint32(media + 12)).toBe(samples.length / fps);
    expect(v.getUint32(movie + 16) / v.getUint32(movie + 12)).toBe(samples.length / fps);
    expect(v.getUint32(track + 20) / v.getUint32(movie + 12)).toBe(samples.length / fps);
    expect([v.getUint32(track + 76) / 65536, v.getUint32(track + 80) / 65536]).toEqual([width, height]);
    const chunk = find(b, `${S}stsc`).body;
    expect([4, 8, 12, 16].map((o) => v.getUint32(chunk + o))).toEqual([1, 1, samples.length, 1]);
  }
});

it('the picture format carries the size, the decoder configuration and the colours', () => {
  const read = (colour?: { primaries: number; transfer: number; matrix: number; fullRange: boolean }) => {
    const b = writeMp4({ width: 1280, height: 720, fps: 30, avcC, samples: film(3), ...(colour ? { colour } : {}) });
    const d = find(b, 'moov/trak/mdia/minf/stbl/stsd'), [avc1] = boxes(b, d.body + 8, d.end);
    expect(avc1!.type).toBe('avc1');
    expect([view(b).getUint16(avc1!.body + 24), view(b).getUint16(avc1!.body + 26)]).toEqual([1280, 720]);
    return boxes(b, avc1!.body + 78, avc1!.end).map((x) => [x.type, [...b.subarray(x.body, x.end)]] as const);
  };
  expect(read()).toEqual([['avcC', [...avcC]]]);
  expect(read({ primaries: 1, transfer: 13, matrix: 6, fullRange: true })).toEqual([['avcC', [...avcC]], ['colr', [0x6e, 0x63, 0x6c, 0x78, 0, 1, 0, 13, 0, 6, 0x80]]]);
  expect(read({ primaries: 1, transfer: 1, matrix: 1, fullRange: false })[1]![1].at(-1)).toBe(0);
});

it('refuses what would not play', () => {
  const ok = { width: 1280, height: 720, fps: 30, avcC, samples: film(2) };
  for (const bad of [{ width: 0 }, { width: NaN }, { height: 720.5 }, { height: 70000 }, { fps: 29.97 }, { fps: -30 }, { fps: Infinity }]) expect(() => writeMp4({ ...ok, ...bad }), JSON.stringify(bad)).toThrow(RangeError);
  expect(() => writeMp4({ ...ok, samples: [] })).toThrow();
  expect(() => writeMp4({ ...ok, samples: film(3).slice(1) })).toThrow();
  expect(() => writeMp4({ ...ok, avcC: new Uint8Array(0) })).toThrow();
});

it('200 random studies: the film starts on the first frame, ends on the last, and goes at even steps of the driver', () => {
  for (let k = 0; k < 200; k++) {
    const down = rnd() < 0.5, values = [rnd() * 100 - 50];
    for (let i = 0, n = 1 + Math.floor(rnd() * 300); i < n; i++) values.push(values.at(-1)! + (down ? -1 : 1) * (0.01 + rnd() * (rnd() < 0.1 ? 5 : 0.5)));
    const seconds = 1 + rnd() * 5, fps = rnd() < 0.5 ? 30 : 60, there = filmFrames(values, seconds, fps, false);
    expect(there).toHaveLength(Math.round(seconds * fps));
    expect([there[0], there.at(-1)]).toEqual([0, values.length - 1]);
    const widest = Math.max(...values.slice(1).map((v, i) => Math.abs(v - values[i]!)));
    there.forEach((f, i) => {
      if (i) expect(f).toBeGreaterThanOrEqual(there[i - 1]!);
      expect(Math.abs(values[f]! - (values[0]! + (values.at(-1)! - values[0]!) * i / (there.length - 1)))).toBeLessThanOrEqual(widest / 2 + 1e-9);
    });
    const both = filmFrames(values, seconds, fps, true);
    expect(both).toHaveLength(2 * there.length - 1);
    expect(both).toEqual([...both].reverse());
    expect(both.slice(0, there.length)).toEqual(there);
  }
  expect(() => filmFrames([1], 4, 30, false)).toThrow();
  expect(nearestFrame([0, 1, 5], 2.9)).toBe(1); expect(nearestFrame([5, 1, 0], 4)).toBe(0);
});

it('a length outside 1 to 60 seconds is refused, not changed', () => {
  expect(['1', '60', ' 2.5 ', '1e1'].map(filmSeconds)).toEqual([1, 60, 2.5, 10]);
  for (const bad of ['', ' ', '0', '-4', '0.99', '60.1', 'NaN', 'Infinity', '4s', '四']) expect(filmSeconds(bad), bad).toBeNull();
});

/** One colour over a picture of 4 x 2. */
const flat = (rgb: readonly number[]) => Uint8ClampedArray.from({ length: 32 }, (_, i) => (i % 4 === 3 ? 255 : rgb[i % 4]!));

it('the pictures are BT.709 in the limited range: the values of the colour bars of ITU-R BT.709', () => {
  for (const [rgb, y, u, v] of [[[0, 0, 0], 16, 128, 128], [[255, 255, 255], 235, 128, 128], [[255, 0, 0], 63, 102, 240], [[0, 255, 0], 173, 42, 26], [[0, 0, 255], 32, 240, 118], [[255, 255, 0], 219, 16, 138]] as const) {
    expect([...toI420(flat(rgb), 4, 2)], String(rgb)).toEqual([...Array<number>(8).fill(y), u, u, v, v]);
  }
});

it('200 random colours come back through the BT.709 formulas of a player, each block its own', () => {
  const W = 8, H = 6, worst = { e: 0, wrong: 0 };
  for (let k = 0; k < 200; k++) {
    const colours = Array.from({ length: (W * H) / 4 }, () => [0, 1, 2].map(() => Math.floor(rnd() * 256)));
    const at = (x: number, y: number) => (y >> 1) * (W / 2) + (x >> 1), rgba = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rgba.set([...colours[at(x, y)]!, 255], 4 * (y * W + x));
    const p = toI420(rgba, W, H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const c = at(x, y), Y = ((p[y * W + x]! - 16) * 255) / 219, U = ((p[W * H + c]! - 128) * 255) / 224, V = ((p[W * H * 1.25 + c]! - 128) * 255) / 224;
      const shown = (kr: number, kb: number) => { const r = Y + 2 * (1 - kr) * V, b = Y + 2 * (1 - kb) * U; return Math.max(...[r, (Y - kr * r - kb * b) / (1 - kr - kb), b].map((s, i) => Math.abs(s - colours[c]![i]!))); };
      worst.e = Math.max(worst.e, shown(0.2126, 0.0722)); worst.wrong = Math.max(worst.wrong, shown(0.299, 0.114));
    }
  }
  expect(worst.e).toBeLessThan(2); // half a step of Y and of U or V: 0.58 + 0.57 * 1.86
  expect(worst.wrong).toBeGreaterThan(20); // BT.601, what the players took the films for: this check tells them apart
});

it('U and V are the mean of the four pixels, each of them counted', () => {
  const block = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [0, 0, 0]].flatMap((c) => [...c, 255]);
  const mean = [...toI420(Uint8Array.from(Array<number[]>(4).fill([63.75, 63.75, 63.75, 255]).flat()), 2, 2)].slice(4);
  expect(mean).toEqual([128, 128]);
  expect([...toI420(block, 2, 2)]).toEqual([63, 173, 32, 16, 128, 128]); // red + green + blue + black: grey
  expect([...toI420(block.map((x, i) => (i >= 12 && i < 14 ? 255 : x)), 2, 2)].slice(4)).toEqual([100, 131]); // the last one yellow
});

it('a picture that is not whole blocks, or not the size said, is refused', () => {
  for (const [w, h, n] of [[3, 2, 24], [4, 1, 16], [0, 2, 0], [NaN, 2, 32], [4, 2.5, 40], [4, 2, 31], [4, 2, 36]] as const) expect(() => toI420(new Uint8Array(n), w, h), `${w} x ${h}`).toThrow(RangeError);
});

it('the encoder is given those pictures with their colours said, never the canvas, and the file says the same', () => {
  const made: [unknown, VideoFrameBufferInit][] = [], drawn: unknown[] = [], canvas = {} as HTMLCanvasElement;
  vi.stubGlobal('VideoFrame', class { constructor(data: unknown, init: VideoFrameBufferInit) { made.push([data, init]); } });
  vi.stubGlobal('OffscreenCanvas', class { getContext() { return { drawImage: (c: unknown) => drawn.push(c), getImageData: () => ({ data: flat([136, 38, 34]) }) }; } });
  try { filmPictures(4, 2)(canvas, { timestamp: 33333, duration: 33333 }); } finally { vi.unstubAllGlobals(); }
  expect(drawn).toEqual([canvas]);
  expect(made).toEqual([[toI420(flat([136, 38, 34]), 4, 2), { format: 'I420', codedWidth: 4, codedHeight: 2, timestamp: 33333, duration: 33333, colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: false } }]]);
  const same = { primaries: 1, transfer: 13, matrix: 1, fullRange: false };
  expect(colourOf(made[0]![1].colorSpace)).toEqual(same);
  for (const unsaid of [undefined, {}, { primaries: 'bt709', transfer: 'bt709', matrix: null, fullRange: true }, { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709' }] as (VideoColorSpaceInit | undefined)[]) expect(colourOf(unsaid)).toEqual(same);
  expect(colourOf({ primaries: 'smpte170m', transfer: 'smpte170m', matrix: 'smpte170m', fullRange: true })).toEqual({ primaries: 6, transfer: 6, matrix: 6, fullRange: true }); // an encoder that converts is believed
});
