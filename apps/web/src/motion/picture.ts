import type { Mp4Track } from '@3db/io';

/**
 * The colours of a film (ADR 0313 §2.8): BT.709 in the limited range, which is what a player takes an HD film for when nothing tells it. The encoder is given
 * pictures already in it. Handed the canvas itself, it makes full-range ones, and an encoder of the operating system may leave that out of the H.264 stream:
 * a browser then decodes them as BT.601, whatever the file says.
 */
export const FILM_COLOUR = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: false } as const satisfies VideoColorSpaceInit;

const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6 };
const TRANSFER: Record<string, number> = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 };
const MATRIX: Record<string, number> = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };
/** What the file says of its colours: what the encoder says it made, or else what it was given. */
export function colourOf(c: VideoColorSpaceInit | undefined): NonNullable<Mp4Track['colour']> {
  const [primaries, transfer, matrix] = [PRIMARIES[c?.primaries ?? ''], TRANSFER[c?.transfer ?? ''], MATRIX[c?.matrix ?? '']];
  if (primaries === undefined || transfer === undefined || matrix === undefined || typeof c?.fullRange !== 'boolean') return colourOf(FILM_COLOUR);
  return { primaries, transfer, matrix, fullRange: c.fullRange };
}

/** Opaque RGBA pixels as I420 (a plane of Y, then U and V for every 2 x 2 pixels) in BT.709, limited range: Y 16..235, U and V 16..240. */
export function toI420(rgba: ArrayLike<number>, width: number, height: number): Uint8Array<ArrayBuffer> {
  if (![width, height].every((n) => Number.isInteger(n) && n > 0 && n % 2 === 0) || rgba.length !== width * height * 4) throw new RangeError(`Invalid picture: ${width} x ${height}, ${rgba.length} values`);
  const size = width * height, out = new Uint8Array(size * 1.5), row = width * 4;
  for (let k = 0, i = 0; k < size; k++, i += 4) out[k] = 16.5 + (0.2126 * rgba[i]! + 0.7152 * rgba[i + 1]! + 0.0722 * rgba[i + 2]!) * (219 / 255);
  for (let y = 0, u = size, v = size * 1.25; y < height; y += 2) {
    for (let x = 0, i = y * row; x < width; x += 2, i += 8) {
      const r = rgba[i]! + rgba[i + 4]! + rgba[i + row]! + rgba[i + row + 4]!;
      const g = rgba[i + 1]! + rgba[i + 5]! + rgba[i + row + 1]! + rgba[i + row + 5]!;
      const b = rgba[i + 2]! + rgba[i + 6]! + rgba[i + row + 2]! + rgba[i + row + 6]!;
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b; // of four pixels, as r, g and b
      out[u++] = 128.5 + ((b - luma) / 1.8556) * (224 / 1020);
      out[v++] = 128.5 + ((r - luma) / 1.5748) * (224 / 1020);
    }
  }
  return out;
}

/** Makes the encoder's pictures out of a canvas of `width` x `height` pixels. */
export function filmPictures(width: number, height: number): (canvas: HTMLCanvasElement, time: { timestamp: number; duration: number }) => VideoFrame {
  const flat = new OffscreenCanvas(width, height).getContext('2d', { alpha: false, willReadFrequently: true });
  if (!flat) throw new Error('No 2D canvas');
  return (canvas, time) => {
    flat.drawImage(canvas, 0, 0);
    return new VideoFrame(toI420(flat.getImageData(0, 0, width, height).data, width, height), { format: 'I420', codedWidth: width, codedHeight: height, colorSpace: FILM_COLOUR, ...time });
  };
}
