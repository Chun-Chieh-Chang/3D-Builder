/**
 * P4: the reference side accepts JPEG rasters and vector PDF as well as PNG. The formats are decoded into the same
 * sidecar shape, so calibration, confirmation and the vector comparison are unchanged (and unweakened).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import jpeg from 'jpeg-js';
import {
  decodeJpeg,
  decodePng,
  extractOutlineReference,
  extractPdfOutlineReference,
  isJpegReference,
  isPdfReference,
} from '../src/outlineReference';

function rasterImage(width: number, height: number, left: number, top: number, right: number, bottom: number): Uint8Array {
  const rgba = new Uint8ClampedArray(width * height * 4).fill(255);
  for (let y = top; y < bottom; y++) for (let x = left; x < right; x++) {
    const border = x === left || x === right - 1 || y === top || y === bottom - 1;
    if (border) rgba.set([0, 0, 0, 255], (y * width + x) * 4);
  }
  return new Uint8Array(jpeg.encode({ data: rgba, width, height }, 95).data);
}

function vectorPdf(): Uint8Array {
  const content = '20 20 m 140 20 l 140 100 l 20 100 l h S\n';
  const pdf = `%PDF-1.4
1 0 obj
<< /Type /Catalog /Pages 2 0 R >>
endobj
2 0 obj
<< /Type /Pages /Kids [3 0 R] /Count 1 >>
endobj
3 0 obj
<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 120] /Contents 4 0 R /Resources << >> >>
endobj
4 0 obj
<< /Length ${Buffer.byteLength(content)} >>
stream
${content}endstream
endobj
trailer
<< /Root 1 0 R >>
%%EOF
`;
  return new Uint8Array(Buffer.from(pdf));
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

describe('P4 reference formats', () => {
  it('decodes JPEG into RGBA with the same pixel budget as PNG', () => {
    const bytes = rasterImage(160, 120, 20, 20, 140, 100);
    expect(isJpegReference(bytes)).toBe(true);
    const image = decodeJpeg(bytes);
    expect([image.width, image.height]).toEqual([160, 120]);
    // JPEG is lossy: the drawn line must still be near black, not an exact byte-for-byte copy.
    expect(Array.from(image.rgba.slice((20 * 160 + 20) * 4, (20 * 160 + 20) * 4 + 3)).every((v) => v < 16)).toBe(true);
    expect(Array.from(image.rgba.slice(0, 3)).every((v) => v > 240)).toBe(true);
    expect(() => decodeJpeg(new Uint8Array([1, 2, 3, 4]))).toThrow('not a JPEG');
  });

  it('extracts a JPEG candidate through the same sidecar as PNG', async () => {
    const bytes = rasterImage(160, 120, 20, 20, 140, 100);
    const { reference, overlayPng } = await extractOutlineReference(bytes, { sourceName: 'drawing.jpg' });
    expect(reference.source).toMatchObject({ sha256: sha256(bytes), width: 160, height: 120, name: 'drawing.jpg' });
    expect(reference.status).toBe('needs_review');
    expect(reference.candidates.length).toBeGreaterThanOrEqual(1);
    expect(reference.candidates[0]!.bbox.min[0]).toBeCloseTo(20, 0);
    expect(reference.candidates[0]!.bbox.min[1]).toBeCloseTo(20, 0);
    expect(reference.candidates[0]!.bbox.max[0]).toBeGreaterThan(135);
    expect(reference.candidates[0]!.bbox.max[1]).toBeGreaterThan(95);
    expect(reference.candidates[0]!.model).toBeNull();
    expect([decodePng(overlayPng).width, decodePng(overlayPng).height]).toEqual([160, 120]);
  });

  it('reads a closed PDF vector path without rasterising it', async () => {
    const bytes = vectorPdf();
    expect(isPdfReference(bytes)).toBe(true);
    const { reference, overlayPng } = await extractPdfOutlineReference(bytes, { sourceName: 'drawing.pdf' });
    expect(reference.source).toMatchObject({ sha256: sha256(bytes), width: 600, height: 360, name: 'drawing.pdf' });
    expect(reference.crop).toBeNull();
    expect(reference.candidates).toHaveLength(1);
    const candidate = reference.candidates[0]!;
    expect(candidate.bbox.min[0]).toBeCloseTo(60, 6);
    expect(candidate.bbox.min[1]).toBeCloseTo(60, 6);
    expect(candidate.bbox.max[0]).toBeCloseTo(420, 6);
    expect(candidate.bbox.max[1]).toBeCloseTo(300, 6);
    expect(candidate.model).toBeNull();
    expect([decodePng(overlayPng).width, decodePng(overlayPng).height]).toEqual([600, 360]);
  });

  it('does not silently accept an unsupported source or a raster-only option on a vector PDF', async () => {
    await expect(extractOutlineReference(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).rejects.toThrow('PNG or JPEG');
    await expect(extractOutlineReference(new Uint8Array([1, 2, 3, 4]))).rejects.toThrow('PNG or JPEG');
    await expect(extractPdfOutlineReference(rasterImage(160, 120, 20, 20, 140, 100))).rejects.toThrow('not a PDF');
    await expect(extractPdfOutlineReference(vectorPdf(), { crop: { x: 0, y: 0, width: 10, height: 10 } })).rejects.toThrow('cannot be cropped');
  });
});
