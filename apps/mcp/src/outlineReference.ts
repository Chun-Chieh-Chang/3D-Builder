import { createHash, randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { writeFile, open, rename, rm, lstat } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { encodeShade, type ShadeRaster } from '@3db/drawing';
import { closeContour, contourLength, MAX_OUTLINE_COORDINATE, MAX_OUTLINE_SAMPLES, simplifyClosedContour, type Point2 } from '@3db/regen';

export interface RgbaImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface PixelCrop {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface OutlineCandidate {
  id: string;
  pixel: Point2[];
  model: Point2[] | null;
  bbox: { min: Point2; max: Point2 };
  pixelLength: number;
  pixelArea: number;
}

export interface PixelModelPoint {
  pixel: Point2;
  model: Point2;
}

export interface OutlineCalibration {
  scale: number;
  rotation: number;
  reflection: boolean;
  translation: Point2;
  maxResidual: number;
  correspondences: PixelModelPoint[];
}

export type OutlineReferenceStatus = 'needs_review' | 'confirmed';

export interface OutlineReference {
  version: 1;
  source: { sha256: string; width: number; height: number; name?: string };
  crop: PixelCrop | null;
  extraction: { threshold: number; invert: boolean; simplifyTolerance: number; minAreaPx: number; minPerimeterPx: number };
  candidates: OutlineCandidate[];
  calibration: OutlineCalibration | null;
  selectedCandidateIds: string[];
  status: OutlineReferenceStatus;
}

export interface OutlineExtractionOptions {
  crop?: PixelCrop;
  invert?: boolean;
  simplifyTolerance?: number;
  minAreaPx?: number;
  minPerimeterPx?: number;
  maxCandidates?: number;
  sourceName?: string;
}

const PNG_SIGNATURE = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PNG_BYTES = 64 * 1024 * 1024;
export const MAX_OUTLINE_REFERENCE_BYTES = 16 * 1024 * 1024;
export const MAX_OUTLINE_CANDIDATES = 64;
export const MAX_OUTLINE_CORRESPONDENCES = 64;
const MAX_CANDIDATE_POINTS = 1_000_000;
const MAX_PNG_PIXELS = 50_000_000;
const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

export function decodePng(bytes: Uint8Array): RgbaImage {
  if (bytes.length > MAX_PNG_BYTES) throw new Error('PNG file is too large');
  if (bytes.length < 33 || !PNG_SIGNATURE.every((value, i) => bytes[i] === value)) throw new Error('not a PNG file');
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  let palette: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  let ended = false;
  while (offset + 12 <= bytes.length) {
    const view = new DataView(bytes.buffer, bytes.byteOffset + offset);
    const length = view.getUint32(0);
    const type = String.fromCharCode(bytes[offset + 4]!, bytes[offset + 5]!, bytes[offset + 6]!, bytes[offset + 7]!);
    const start = offset + 8;
    const end = start + length;
    if (end + 4 > bytes.length) throw new Error('truncated PNG chunk');
    const data = bytes.subarray(start, end);
    if (type === 'IHDR') {
      if (length !== 13) throw new Error('invalid PNG IHDR');
      const header = new DataView(data.buffer, data.byteOffset, data.byteLength);
      width = header.getUint32(0);
      height = header.getUint32(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
      interlace = data[12]!;
    } else if (type === 'PLTE') palette = data.slice();
    else if (type === 'IDAT') idat.push(data.slice());
    else if (type === 'IEND') {
      ended = true;
      break;
    }
    offset = end + 4;
  }
  if (!ended || width <= 0 || height <= 0) throw new Error('incomplete PNG file');
  if (width * height > MAX_PNG_PIXELS) throw new Error('PNG dimensions are too large');
  if (bitDepth !== 8 || interlace !== 0) throw new Error('only non-interlaced 8-bit PNG input is supported');
  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : colorType === 6 ? 4 : 0;
  if (channels === 0) throw new Error(`unsupported PNG color type ${colorType}`);
  if (colorType === 3 && (!palette || palette.length % 3 !== 0)) throw new Error('indexed PNG has no valid palette');
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * height });
  if (raw.length !== (stride + 1) * height) throw new Error('invalid PNG pixel data length');
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = raw[row]!;
    if (filter > 4) throw new Error(`unsupported PNG row filter ${filter}`);
    for (let x = 0; x < stride; x++) {
      const value = raw[row + 1 + x]!;
      const left = x >= channels ? pixels[y * stride + x - channels]! : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
      const upperLeft = y > 0 && x >= channels ? pixels[(y - 1) * stride + x - channels]! : 0;
      const predictor = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? Math.floor((left + up) / 2) : paeth(left, up, upperLeft);
      pixels[y * stride + x] = (value + predictor) & 0xff;
    }
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const source = i * channels;
    const target = i * 4;
    if (colorType === 0) rgba.set([pixels[source]!, pixels[source]!, pixels[source]!, 255], target);
    else if (colorType === 2) rgba.set([pixels[source]!, pixels[source + 1]!, pixels[source + 2]!, 255], target);
    else if (colorType === 3) {
      const index = pixels[source]! * 3;
      if (index + 2 >= palette!.length) throw new Error('PNG palette index is out of range');
      rgba.set([palette![index]!, palette![index + 1]!, palette![index + 2]!, 255], target);
    } else if (colorType === 4) rgba.set([pixels[source]!, pixels[source]!, pixels[source]!, pixels[source + 1]!], target);
    else rgba.set(pixels.subarray(source, source + 4), target);
  }
  return { width, height, rgba };
}

export function cropImage(image: RgbaImage, crop: PixelCrop): RgbaImage {
  for (const [name, value] of Object.entries(crop)) if (!Number.isInteger(value) || value < 0) throw new Error(`crop ${name} must be a non-negative integer`);
  if (crop.width <= 0 || crop.height <= 0 || crop.x + crop.width > image.width || crop.y + crop.height > image.height) throw new Error('crop is outside the image');
  const rgba = new Uint8ClampedArray(crop.width * crop.height * 4);
  for (let y = 0; y < crop.height; y++) {
    const source = ((crop.y + y) * image.width + crop.x) * 4;
    rgba.set(image.rgba.subarray(source, source + crop.width * 4), y * crop.width * 4);
  }
  return { width: crop.width, height: crop.height, rgba };
}

function otsuThreshold(histogram: number[], total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * histogram[i]!;
  let background = 0;
  let foreground = 0;
  let backgroundSum = 0;
  let best = -1;
  let threshold = 128;
  for (let i = 0; i < 256; i++) {
    background += histogram[i]!;
    if (background === 0) continue;
    foreground = total - background;
    if (foreground === 0) break;
    backgroundSum += i * histogram[i]!;
    const meanBackground = backgroundSum / background;
    const meanForeground = (sum - backgroundSum) / foreground;
    const between = background * foreground * (meanBackground - meanForeground) ** 2;
    if (between > best) {
      best = between;
      threshold = i;
    }
  }
  return threshold;
}

function polygonArea(points: readonly Point2[]): number {
  let area = 0;
  for (let i = 1; i < points.length; i++) area += points[i - 1]![0] * points[i]![1] - points[i]![0] * points[i - 1]![1];
  return Math.abs(area / 2);
}

function polygonBounds(points: readonly Point2[]): { min: Point2; max: Point2 } {
  const min: Point2 = [Infinity, Infinity];
  const max: Point2 = [-Infinity, -Infinity];
  for (const [x, y] of points) {
    min[0] = Math.min(min[0], x);
    min[1] = Math.min(min[1], y);
    max[0] = Math.max(max[0], x);
    max[1] = Math.max(max[1], y);
  }
  return { min, max };
}

const NEIGHBORS: readonly Point2[] = [[-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1]];

function luminanceAt(rgba: Uint8ClampedArray, offset: number): number {
  const alpha = rgba[offset + 3]! / 255;
  const luminance = 0.2126 * rgba[offset]! + 0.7152 * rgba[offset + 1]! + 0.0722 * rgba[offset + 2]!;
  return Math.round(luminance * alpha + 255 * (1 - alpha));
}

function traceOuterBoundary(mask: Uint8Array, width: number, height: number, start: Point2, maxSteps: number): Point2[] | null {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
  let current = start;
  let backtrack: Point2 = [start[0] - 1, start[1]];
  const contour: Point2[] = [];
  for (let steps = 0; steps < maxSteps; steps++) {
    if (contour.length >= MAX_OUTLINE_SAMPLES) return null;
    contour.push([...current]);
    const dx = backtrack[0] - current[0];
    const dy = backtrack[1] - current[1];
    let direction = NEIGHBORS.findIndex((n) => n[0] === dx && n[1] === dy);
    if (direction < 0) direction = 0;
    let next: Point2 | null = null;
    for (let step = 1; step <= 8; step++) {
      const n = NEIGHBORS[(direction + step) % 8]!;
      const candidate: Point2 = [current[0] + n[0], current[1] + n[1]];
      if (at(candidate[0], candidate[1])) {
        next = candidate;
        break;
      }
    }
    if (!next) break;
    if (next[0] === start[0] && next[1] === start[1] && contour.length >= 3) {
      contour.push([...start]);
      return contour;
    }
    backtrack = current;
    current = next;
  }
  return [];
}

function candidatesFromMask(mask: Uint8Array, width: number, height: number, options: Required<Omit<OutlineExtractionOptions, 'crop' | 'sourceName'>>, crop: PixelCrop | null): OutlineCandidate[] {
  const seen = new Uint8Array(mask.length);
  const stack: number[] = [];
  const components: { area: number; start: number }[] = [];
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1 || seen[start] === 1) continue;
    stack.push(start);
    seen[start] = 1;
    let area = 0;
    while (stack.length) {
      const index = stack.pop()!;
      const x = index % width;
      const y = Math.floor(index / width);
      area++;
      for (const [dx, dy] of NEIGHBORS) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (mask[next] === 1 && seen[next] === 0) { seen[next] = 1; stack.push(next); }
      }
    }
    if (area >= options.minAreaPx) components.push({ area, start });
  }
  const candidates: OutlineCandidate[] = [];
  for (const component of components.sort((a, b) => b.area - a.area || a.start - b.start).slice(0, options.maxCandidates)) {
    const topLeft = component.start;
    const raw = traceOuterBoundary(mask, width, height, [topLeft % width, Math.floor(topLeft / width)], Math.min(component.area * 8, MAX_OUTLINE_SAMPLES + 1));
    if (raw === null) throw new Error('outline candidate point budget exceeded');
    if (raw.length < 4) continue;
    const pixelLength = contourLength(raw);
    if (pixelLength < options.minPerimeterPx) continue;
    const local = simplifyClosedContour(raw, options.simplifyTolerance, MAX_OUTLINE_SAMPLES);
    const distinct = new Set(local.slice(0, -1).map(([x, y]) => `${x},${y}`));
    if (distinct.size < 3) continue;
    const simplifiedLength = contourLength(local);
    const simplifiedArea = polygonArea(local);
    if (simplifiedLength <= 0 || simplifiedArea <= 0 || simplifiedLength < options.minPerimeterPx || simplifiedArea < options.minAreaPx) continue;
    const pixel = local.map(([x, y]) => [x + (crop?.x ?? 0), y + (crop?.y ?? 0)] as Point2);
    candidates.push({ id: `candidate-${candidates.length + 1}`, pixel, model: null, bbox: polygonBounds(pixel), pixelLength: simplifiedLength, pixelArea: simplifiedArea });
  }
  return candidates;
}

async function overlayPng(image: RgbaImage, candidates: readonly OutlineCandidate[], selectedIds: readonly string[]): Promise<Uint8Array> {
  const rgba = new Uint8ClampedArray(image.rgba);
  const plot = (x: number, y: number, color: [number, number, number, number]) => {
    if (x < 0 || y < 0 || x >= image.width || y >= image.height) return;
    const i = (y * image.width + x) * 4;
    rgba.set(color, i);
  };
  const line = (a: Point2, b: Point2, color: [number, number, number, number]) => {
    let x = Math.round(a[0]);
    let y = Math.round(a[1]);
    const x1 = Math.round(b[0]);
    const y1 = Math.round(b[1]);
    const dx = Math.abs(x1 - x);
    const sx = x < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y);
    const sy = y < y1 ? 1 : -1;
    let error = dx + dy;
    for (;;) {
      plot(x, y, color);
      if (x === x1 && y === y1) break;
      const e2 = 2 * error;
      if (e2 >= dy) {
        error += dy;
        x += sx;
      }
      if (e2 <= dx) {
        error += dx;
        y += sy;
      }
    }
  };
  for (const candidate of candidates) {
    const color: [number, number, number, number] = selectedIds.includes(candidate.id) ? [255, 0, 0, 255] : [255, 200, 0, 255];
    for (let i = 1; i < candidate.pixel.length; i++) line(candidate.pixel[i - 1]!, candidate.pixel[i]!, color);
  }
  const depth = new Float32Array(image.width * image.height);
  depth.fill(-Infinity);
  const raster: ShadeRaster = { width: image.width, height: image.height, px: 1, box: { min: [0, 0], max: [image.width, image.height] }, rgba, depth };
  return (await encodeShade(raster)).png;
}

export async function renderOutlineOverlay(reference: OutlineReference, bytes: Uint8Array): Promise<Uint8Array> {
  const source = decodePng(bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== reference.source.sha256 || source.width !== reference.source.width || source.height !== reference.source.height) {
    throw new Error('the PNG does not match the outline reference source');
  }
  return overlayPng(source, reference.candidates, reference.selectedCandidateIds);
}

export async function extractOutlineReference(bytes: Uint8Array, options: OutlineExtractionOptions = {}): Promise<{ reference: OutlineReference; overlayPng: Uint8Array }> {
  const source = decodePng(bytes);
  const cropped = options.crop ? cropImage(source, options.crop) : source;
  const histogram = new Array<number>(256).fill(0);
  for (let i = 0; i < cropped.rgba.length; i += 4) {
    const luminance = luminanceAt(cropped.rgba, i);
    histogram[luminance] = histogram[luminance]! + 1;
  }
  const threshold = otsuThreshold(histogram, cropped.width * cropped.height);
  const darkCount = histogram.slice(0, threshold + 1).reduce((sum, count) => sum + count, 0);
  const total = cropped.width * cropped.height;
  const invert = options.invert ?? darkCount > total / 2;
  const mask = new Uint8Array(cropped.width * cropped.height);
  for (let i = 0; i < mask.length; i++) {
    const luminance = luminanceAt(cropped.rgba, i * 4);
    mask[i] = (invert ? luminance > threshold : luminance <= threshold) ? 1 : 0;
  }
  const extraction = {
    threshold,
    invert,
    simplifyTolerance: options.simplifyTolerance ?? 1,
    minAreaPx: options.minAreaPx ?? 32,
    minPerimeterPx: options.minPerimeterPx ?? 24,
  };
  const maxCandidates = options.maxCandidates ?? 12;
  for (const value of [extraction.simplifyTolerance, extraction.minAreaPx, extraction.minPerimeterPx, maxCandidates]) {
    if (!(Number.isFinite(value) && value >= 0)) throw new Error('outline extraction options must be finite and non-negative');
  }
  if (extraction.minAreaPx <= 0 || extraction.minPerimeterPx <= 0 || maxCandidates <= 0) throw new Error('area, perimeter and candidate limits must be positive');
  if (!Number.isInteger(maxCandidates)) throw new Error('candidate limit must be an integer');
  if (maxCandidates > MAX_OUTLINE_CANDIDATES) throw new Error(`candidate limit must be at most ${MAX_OUTLINE_CANDIDATES}`);
  const candidates = candidatesFromMask(mask, cropped.width, cropped.height, { ...extraction, maxCandidates }, options.crop ?? null);
  const reference: OutlineReference = {
    version: 1,
    source: { sha256: createHash('sha256').update(bytes).digest('hex'), width: source.width, height: source.height, ...(options.sourceName ? { name: options.sourceName } : {}) },
    crop: options.crop ?? null,
    extraction,
    candidates,
    calibration: null,
    selectedCandidateIds: [],
    status: 'needs_review',
  };
  return { reference, overlayPng: await overlayPng(source, candidates, []) };
}

export function calibrateOutlineReference(reference: OutlineReference, correspondences: readonly PixelModelPoint[], reflection = false): OutlineReference {
  if (reference.status === 'confirmed') throw new Error('a confirmed outline reference cannot be recalibrated');
  if (correspondences.length < 2) throw new Error('at least two pixel/model correspondences are required');
  if (correspondences.length > MAX_OUTLINE_CORRESPONDENCES) throw new Error(`at most ${MAX_OUTLINE_CORRESPONDENCES} pixel/model correspondences are supported`);
  for (const pair of correspondences) {
    if (![...pair.pixel, ...pair.model].every((value) => Number.isFinite(value) && Math.abs(value) <= MAX_OUTLINE_COORDINATE)) throw new Error(`correspondence coordinates must be finite and within ±${MAX_OUTLINE_COORDINATE}`);
    if (pair.pixel[0] < 0 || pair.pixel[1] < 0 || pair.pixel[0] >= reference.source.width || pair.pixel[1] >= reference.source.height) throw new Error('pixel correspondences must lie within the source image');
  }
  const centroid = (values: readonly Point2[]): Point2 => [values.reduce((n, p) => n + p[0], 0) / values.length, values.reduce((n, p) => n + p[1], 0) / values.length];
  const pixels = correspondences.map((p) => [p.pixel[0], -p.pixel[1]] as Point2);
  const models = correspondences.map((p) => p.model);
  const pc = centroid(pixels);
  const mc = centroid(models);
  let dot = 0;
  let cross = 0;
  let norm = 0;
  let modelNorm = 0;
  for (let i = 0; i < pixels.length; i++) {
    const ux = pixels[i]![0] - pc[0];
    const uy = pixels[i]![1] - pc[1];
    const vx = models[i]![0] - mc[0];
    const vy = models[i]![1] - mc[1];
    if (reflection) {
      dot += ux * vx - uy * vy;
      cross += uy * vx + ux * vy;
    } else {
      dot += ux * vx + uy * vy;
      cross += ux * vy - uy * vx;
    }
    norm += ux * ux + uy * uy;
    modelNorm += vx * vx + vy * vy;
  }
  if (!(norm > 0)) throw new Error('pixel correspondences must not all coincide');
  if (!(modelNorm > 0)) throw new Error('model correspondences must not all coincide');
  const a = dot / norm;
  const b = cross / norm;
  const scale = Math.hypot(a, b);
  if (!(Number.isFinite(scale) && scale > 0)) throw new Error('calibration scale must be finite and positive');
  const transform = (p: Point2): Point2 => {
    const x = p[0] - pc[0];
    const y = -p[1] - pc[1];
    return reflection ? [mc[0] + a * x + b * y, mc[1] + b * x - a * y] : [mc[0] + a * x - b * y, mc[1] + b * x + a * y];
  };
  const residuals = correspondences.map((pair) => {
    const p = transform(pair.pixel);
    return Math.hypot(p[0] - pair.model[0], p[1] - pair.model[1]);
  });
  const calibration: OutlineCalibration = {
    scale,
    rotation: Math.atan2(b, a),
    reflection,
    translation: reflection ? [mc[0] - a * pc[0] - b * pc[1], mc[1] - b * pc[0] + a * pc[1]] : [mc[0] - a * pc[0] + b * pc[1], mc[1] - b * pc[0] - a * pc[1]],
    maxResidual: residuals.reduce((max, value) => Math.max(max, value), 0),
    correspondences: correspondences.map((p) => ({ pixel: [...p.pixel], model: [...p.model] })),
  };
  return { ...reference, calibration, candidates: reference.candidates.map((candidate) => ({ ...candidate, model: candidate.pixel.map(transform) })) };
}

export function confirmOutlineReference(reference: OutlineReference, candidateIds: string | readonly string[]): OutlineReference {
  const validated = parseOutlineReference(JSON.stringify(reference));
  if (!validated.calibration) throw new Error('calibrate the outline reference before confirming it');
  const selected = typeof candidateIds === 'string' ? [candidateIds] : [...new Set(candidateIds)];
  if (selected.length === 0) throw new Error('confirm at least one outline candidate');
  for (const id of selected) if (!validated.candidates.some((candidate) => candidate.id === id)) throw new Error(`unknown outline candidate ${id}`);
  return { ...validated, selectedCandidateIds: selected, status: 'confirmed' };
}

type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject => typeof value === 'object' && value !== null && !Array.isArray(value);
const isPair = (value: unknown): value is Point2 => Array.isArray(value) && value.length === 2 && value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= MAX_OUTLINE_COORDINATE);
const isContour = (value: unknown): value is Point2[] => {
  if (!Array.isArray(value) || value.length < 4 || !value.every(isPair)) return false;
  const first = value[0]!;
  const last = value[value.length - 1]!;
  return first[0] === last[0] && first[1] === last[1] && new Set(value.slice(0, -1).map(([x, y]) => `${x},${y}`)).size >= 3;
};
const isBounds = (value: unknown): value is { min: Point2; max: Point2 } => isObject(value) && isPair(value.min) && isPair(value.max) && value.min[0] <= value.max[0] && value.min[1] <= value.max[1];
const closeNumber = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
const closePoint = (a: Point2, b: Point2): boolean => closeNumber(a[0], b[0]) && closeNumber(a[1], b[1]);

export function parseOutlineReference(text: string): OutlineReference {
  const value = JSON.parse(text) as unknown;
  if (!isObject(value) || value.version !== 1 || !isObject(value.source) || !isObject(value.extraction)) throw new Error('invalid outline reference');
  const source = value.source;
  if (typeof source.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(source.sha256) || !Number.isInteger(source.width) || !Number.isInteger(source.height) || (source.width as number) <= 0 || (source.height as number) <= 0) throw new Error('invalid outline reference source');
  if (source.name !== undefined && (typeof source.name !== 'string' || source.name.length === 0 || isAbsolute(source.name) || source.name.split(/[\\/]/).includes('..'))) throw new Error('invalid outline reference source name');
  if (value.crop !== null) {
    const crop = value.crop;
    if (!isObject(crop) || ![crop.x, crop.y, crop.width, crop.height].every((v) => Number.isInteger(v) && (v as number) >= 0)) throw new Error('invalid outline reference crop');
    if ((crop.width as number) <= 0 || (crop.height as number) <= 0 || (crop.x as number) + (crop.width as number) > (source.width as number) || (crop.y as number) + (crop.height as number) > (source.height as number)) throw new Error('invalid outline reference crop');
  }
  const extraction = value.extraction;
  if (!Number.isInteger(extraction.threshold) || (extraction.threshold as number) < 0 || (extraction.threshold as number) > 255 || typeof extraction.invert !== 'boolean') throw new Error('invalid outline reference extraction');
  for (const key of ['simplifyTolerance', 'minAreaPx', 'minPerimeterPx'] as const) {
    const n = extraction[key];
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || (key !== 'simplifyTolerance' && n === 0)) throw new Error('invalid outline reference extraction');
  }
  if (!Array.isArray(value.candidates)) throw new Error('invalid outline reference candidates');
  if (value.candidates.length > MAX_OUTLINE_CANDIDATES) throw new Error('too many outline candidates');
  const ids = new Set<string>();
  let candidatePoints = 0;
  for (const candidate of value.candidates) {
    if (!isObject(candidate) || typeof candidate.id !== 'string' || candidate.id.length === 0 || ids.has(candidate.id)) throw new Error('invalid outline candidate id');
    ids.add(candidate.id);
    if (!isContour(candidate.pixel) || candidate.pixel.some(([x, y]) => x < 0 || y < 0 || x > (source.width as number) - 1 || y > (source.height as number) - 1)) throw new Error('invalid outline candidate pixel contour');
    candidatePoints += candidate.pixel.length;
    if (candidatePoints > MAX_CANDIDATE_POINTS) throw new Error('too many outline candidate points');
    if (candidate.model !== null && !isContour(candidate.model)) throw new Error('invalid outline candidate model contour');
    if (!isBounds(candidate.bbox)) throw new Error('invalid outline candidate bounds');
    if (typeof candidate.pixelLength !== 'number' || !Number.isFinite(candidate.pixelLength) || candidate.pixelLength <= 0 || typeof candidate.pixelArea !== 'number' || !Number.isFinite(candidate.pixelArea) || candidate.pixelArea <= 0) throw new Error('invalid outline candidate measurements');
  }
  const candidates = value.candidates as unknown as OutlineCandidate[];
  if (value.calibration !== null) {
    const calibration = value.calibration;
    if (!isObject(calibration) || typeof calibration.scale !== 'number' || !Number.isFinite(calibration.scale) || calibration.scale <= 0 || calibration.scale > MAX_OUTLINE_COORDINATE || typeof calibration.rotation !== 'number' || !Number.isFinite(calibration.rotation) || typeof calibration.reflection !== 'boolean' || !isPair(calibration.translation) || typeof calibration.maxResidual !== 'number' || !Number.isFinite(calibration.maxResidual) || calibration.maxResidual < 0 || !Array.isArray(calibration.correspondences) || calibration.correspondences.length < 2 || calibration.correspondences.length > MAX_OUTLINE_CORRESPONDENCES) throw new Error('invalid outline calibration');
    const correspondences = calibration.correspondences as unknown as PixelModelPoint[];
    const translation = calibration.translation;
    for (const pair of correspondences) {
      if (!isObject(pair) || !isPair(pair.pixel) || !isPair(pair.model)) throw new Error('invalid outline calibration correspondences');
      if (pair.pixel[0] < 0 || pair.pixel[1] < 0 || pair.pixel[0] >= (source.width as number) || pair.pixel[1] >= (source.height as number)) throw new Error('outline calibration pixel is outside the source image');
    }
    const pc: Point2 = [0, 0];
    const mc: Point2 = [0, 0];
    for (const pair of correspondences) {
      pc[0] += pair.pixel[0];
      pc[1] -= pair.pixel[1];
      mc[0] += pair.model[0];
      mc[1] += pair.model[1];
    }
    pc[0] /= correspondences.length;
    pc[1] /= correspondences.length;
    mc[0] /= correspondences.length;
    mc[1] /= correspondences.length;
    const a = calibration.scale * Math.cos(calibration.rotation);
    const b = calibration.scale * Math.sin(calibration.rotation);
    const expectedTranslation: Point2 = calibration.reflection ? [mc[0] - a * pc[0] - b * pc[1], mc[1] - b * pc[0] + a * pc[1]] : [mc[0] - a * pc[0] + b * pc[1], mc[1] - b * pc[0] - a * pc[1]];
    if (!closePoint(expectedTranslation, calibration.translation)) throw new Error('inconsistent outline calibration translation');
    const transform = (p: Point2): Point2 => calibration.reflection ? [a * p[0] - b * p[1] + translation[0], b * p[0] + a * p[1] + translation[1]] : [a * p[0] + b * p[1] + translation[0], -b * p[0] - a * p[1] + translation[1]];
    let maxResidual = 0;
    for (const pair of correspondences) {
      const p = transform(pair.pixel);
      maxResidual = Math.max(maxResidual, Math.hypot(p[0] - pair.model[0], p[1] - pair.model[1]));
    }
    if (!closeNumber(maxResidual, calibration.maxResidual)) throw new Error('inconsistent outline calibration residual');
    for (const candidate of candidates) {
      if (!candidate.model || candidate.model.length !== candidate.pixel.length) throw new Error('calibrated outline candidate has no matching model contour');
      for (let i = 0; i < candidate.pixel.length; i++) if (!closePoint(transform(candidate.pixel[i]!), candidate.model[i]!)) throw new Error('inconsistent outline candidate model contour');
    }
  }
  if (value.status !== 'needs_review' && value.status !== 'confirmed') throw new Error('invalid outline reference status');
  if (!Array.isArray(value.selectedCandidateIds) || !value.selectedCandidateIds.every((id) => typeof id === 'string') || new Set(value.selectedCandidateIds).size !== value.selectedCandidateIds.length) throw new Error('invalid outline candidate selection');
  const selected = value.selectedCandidateIds as string[];
  for (const id of selected) if (!ids.has(id)) throw new Error('unknown selected outline candidate');
  if (value.status === 'confirmed') {
    if (value.calibration === null || selected.length === 0) throw new Error('confirmed outline reference is incomplete');
    for (const id of selected) if (!candidates.find((candidate) => candidate.id === id)?.model) throw new Error('confirmed outline candidate has no model contour');
  } else if (selected.length !== 0) throw new Error('unconfirmed outline reference cannot select candidates');
  return value as unknown as OutlineReference;
}

export async function readOutlineReference(path: string): Promise<OutlineReference> {
  const file = await open(path, 'r');
  try {
    const buffer = Buffer.allocUnsafe(MAX_OUTLINE_REFERENCE_BYTES + 1);
    let length = 0;
    while (length <= MAX_OUTLINE_REFERENCE_BYTES) {
      const { bytesRead } = await file.read(buffer, length, MAX_OUTLINE_REFERENCE_BYTES + 1 - length, null);
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length > MAX_OUTLINE_REFERENCE_BYTES) throw new Error(`outline reference must be at most ${MAX_OUTLINE_REFERENCE_BYTES} bytes`);
    return parseOutlineReference(buffer.toString('utf8', 0, length));
  } finally {
    await file.close();
  }
}

async function assertWritableTarget(path: string): Promise<void> {
  try {
    if (!(await lstat(path)).isFile()) throw new Error('outline output target must be a regular file');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

export async function writeOutlineTextFile(path: string, text: string): Promise<void> {
  await assertWritableTarget(path);
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, text, 'utf8');
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function writeOutlineReference(path: string, reference: OutlineReference, overlay?: { path: string; png: Uint8Array }): Promise<void> {
  await assertWritableTarget(path);
  if (overlay) await assertWritableTarget(overlay.path);
  const staged: { temporary: string; target: string }[] = [];
  try {
    if (overlay) {
      const temporary = `${overlay.path}.${process.pid}.${randomUUID()}.tmp`;
      staged.push({ temporary, target: overlay.path });
      await writeFile(temporary, overlay.png);
    }
    const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
    staged.push({ temporary, target: path });
    await writeFile(temporary, `${JSON.stringify(reference, null, 2)}\n`, 'utf8');
    for (const file of staged) await rename(file.temporary, file.target);
  } finally {
    await Promise.all(staged.map((file) => rm(file.temporary, { force: true })));
  }
}

export function candidateModelContours(reference: OutlineReference): Point2[][] {
  if (reference.status !== 'confirmed' || reference.selectedCandidateIds.length === 0) throw new Error('outline reference is not confirmed');
  return reference.selectedCandidateIds.map((id) => {
    const candidate = reference.candidates.find((item) => item.id === id);
    if (!candidate?.model) throw new Error('confirmed outline candidate has no model contour');
    return closeContour(candidate.model);
  });
}
