import { describe, expect, it } from 'vitest';
import {
  applyDrawingCommand,
  axesOf,
  axesToOrientation,
  canRotateView,
  dragOrientation,
  rollOrientation,
  sheetUp,
  rightOf,
  createEmptyDrawing,
  orientationAxes,
  parseDrawing,
  serializeDrawing,
  viewVectors,
} from '@3db/model';

const dimetric = { azimuth: 20.7, elevation: 19.471, roll: 0 };
const trimetric = { azimuth: 30, elevation: 25, roll: 0 };

describe('custom 3D view orientation (方案 A)', () => {
  it('orientationAxes matches standard isometric and round-trips through axesToOrientation', () => {
    const isoDeg = (Math.asin(1 / Math.sqrt(3)) * 180) / Math.PI;
    const ax = orientationAxes({ azimuth: 45, elevation: isoDeg, roll: 0 });
    const std = viewVectors('isometric');
    const norm = Math.hypot(...std.dir);
    expect(ax.dir[0]).toBeCloseTo(std.dir[0] / norm, 9);
    expect(ax.dir[1]).toBeCloseTo(std.dir[1] / norm, 9);
    expect(ax.dir[2]).toBeCloseTo(std.dir[2] / norm, 9);

    const cases = [
      { azimuth: 45, elevation: 35.3, roll: 0 },
      { azimuth: -120, elevation: 25, roll: 15 },
      { azimuth: 165, elevation: -30, roll: -45 },
      dimetric,
      trimetric,
    ];
    for (const c of cases) {
      const back = axesToOrientation(orientationAxes(c));
      expect(back.azimuth).toBeCloseTo(c.azimuth, 0);
      expect(back.elevation).toBeCloseTo(c.elevation, 0);
      expect(back.roll ?? 0).toBeCloseTo(c.roll ?? 0, 0);
    }
  });

  it('applies custom orientation to both ModelDrawingView and corner ProjectedDrawingView, serializes and resets', () => {
    let doc = createEmptyDrawing('ISO');
    doc = applyDrawingCommand(doc, {
      type: 'insertViews',
      views: [
        { id: 'v_front', name: '前視', source: 'part.3dbx', direction: 'front' },
        { id: 'v_iso_model', name: '等角', source: 'part.3dbx', direction: 'isometric' },
        { id: 'v_iso_proj', kind: 'projected', name: '等角投影', parent: 'v_front', side: 'upRight', at: [300, 180] },
      ],
    });

    const custom = { azimuth: -60, elevation: 22.5, roll: 12 };
    doc = applyDrawingCommand(doc, { type: 'setView', viewId: 'v_iso_model', patch: { orientation: custom } });
    doc = applyDrawingCommand(doc, { type: 'setView', viewId: 'v_iso_proj', patch: { orientation: trimetric } });

    const pg = doc.pages[0]!;
    const expectedCustom = orientationAxes(custom);
    const gotModel = axesOf(pg.views, pg.sheet.projection, pg.views[1]!)!;
    expect(gotModel.dir[0]).toBeCloseTo(expectedCustom.dir[0], 9);
    expect(gotModel.dir[1]).toBeCloseTo(expectedCustom.dir[1], 9);
    expect(gotModel.dir[2]).toBeCloseTo(expectedCustom.dir[2], 9);
    expect(gotModel.up[0]).toBeCloseTo(expectedCustom.up[0], 9);

    const expectedTri = orientationAxes(trimetric);
    const gotProj = axesOf(pg.views, pg.sheet.projection, pg.views[2]!)!;
    expect(gotProj.dir[0]).toBeCloseTo(expectedTri.dir[0], 9);
    expect(gotProj.dir[1]).toBeCloseTo(expectedTri.dir[1], 9);
    expect(gotProj.dir[2]).toBeCloseTo(expectedTri.dir[2], 9);

    // Serialize / parse round-trip
    const parsed = parseDrawing(serializeDrawing(doc));
    const parsedProj = parsed.pages[0]!.views.find((v) => v.id === 'v_iso_proj');
    expect(parsedProj && parsedProj.kind === 'projected' ? parsedProj.orientation : null).toEqual(trimetric);

    // Reset with null restores default corner isometric
    const reset = applyDrawingCommand(doc, { type: 'setView', viewId: 'v_iso_proj', patch: { orientation: null } });
    const resetProj = reset.pages[0]!.views.find((v) => v.id === 'v_iso_proj')!;
    const stdIso = viewVectors('isometric');
    const resetAxes = axesOf(reset.pages[0]!.views, reset.pages[0]!.sheet.projection, resetProj)!;
    const n = Math.hypot(...stdIso.dir);
    expect(resetAxes.dir[0]).toBeCloseTo(stdIso.dir[0] / n, 6);
    expect(resetAxes.dir[1]).toBeCloseTo(stdIso.dir[1] / n, 6);
    expect(resetAxes.dir[2]).toBeCloseTo(stdIso.dir[2] / n, 6);
  });

  it('rejects invalid angles and rejects orientation on disallowed view kinds', () => {
    let doc = createEmptyDrawing('ISO');
    doc = applyDrawingCommand(doc, {
      type: 'insertViews',
      views: [
        { id: 'v_front', name: '前視', source: 'part.3dbx', direction: 'front' },
        { id: 'v_flat', name: '展開', source: 'part.3dbx', direction: 'flat' },
        { id: 'v_right', kind: 'projected', name: '右視', parent: 'v_front', side: 'right' },
        { id: 'v_detail', kind: 'detail', name: '局部 B', parent: 'v_front', centre: [0, 0], radius: 5, label: 'B' },
      ],
    });

    expect(() => applyDrawingCommand(doc, { type: 'setView', viewId: 'v_front', patch: { orientation: { azimuth: Number.NaN, elevation: 30 } } })).toThrow();
    expect(() => applyDrawingCommand(doc, { type: 'setView', viewId: 'v_front', patch: { orientation: { azimuth: 45, elevation: 90 } } })).toThrow();
    expect(() => applyDrawingCommand(doc, { type: 'setView', viewId: 'v_front', patch: { orientation: { azimuth: 45, elevation: -90 } } })).toThrow();
    expect(() => applyDrawingCommand(doc, { type: 'setView', viewId: 'v_front', patch: { orientation: { azimuth: 45, elevation: 30, roll: Number.POSITIVE_INFINITY } } })).toThrow();
    expect(() => applyDrawingCommand(doc, { type: 'setView', viewId: 'v_flat', patch: { orientation: { azimuth: 45, elevation: 30 } } })).toThrow();
    expect(() => applyDrawingCommand(doc, { type: 'setView', viewId: 'v_right', patch: { orientation: { azimuth: 45, elevation: 30 } } })).toThrow();
    expect(() => applyDrawingCommand(doc, { type: 'setView', viewId: 'v_detail', patch: { orientation: { azimuth: 45, elevation: 30 } } })).toThrow();
  });
});

describe('turning an axonometric view by hand (ADR 0280)', () => {
  it('offers it on the isometric views and on views that already have angles, and on no other', () => {
    let doc = createEmptyDrawing('ISO');
    doc = applyDrawingCommand(doc, {
      type: 'insertViews',
      views: [
        { id: 'front', name: 'f', source: 'part.3dbx', direction: 'front' },
        { id: 'iso', name: 'i', source: 'part.3dbx', direction: 'isometric' },
        { id: 'turnedTop', name: 't', source: 'part.3dbx', direction: 'top', orientation: trimetric },
        { id: 'flat', name: 'x', source: 'part.3dbx', direction: 'flat' },
        { id: 'corner', kind: 'projected', name: 'c', parent: 'front', side: 'upRight', at: [300, 180] },
        { id: 'side', kind: 'projected', name: 's', parent: 'front', side: 'right' },
        { id: 'detail', kind: 'detail', name: 'd', parent: 'iso', centre: [0, 0], radius: 5, label: 'B' },
      ],
    });
    const yes = doc.pages[0]!.views.filter(canRotateView).map((v) => v.id);
    expect(yes).toEqual(['iso', 'turnedTop', 'corner']);
  });

  it('turns the part the way the pointer goes, as the 3D view does', () => {
    const start = { azimuth: 45, elevation: 35.3, roll: 0 };
    // to the right: the front of the part swings right, so what was at the middle of the view is now right of it
    const middle = orientationAxes(start).dir.map((x) => -x);
    const right = rightOf(orientationAxes(dragOrientation(start, 40, 0)));
    expect(middle[0]! * right[0] + middle[1]! * right[1] + middle[2]! * right[2]).toBeGreaterThan(0.1);
    // down: the part tips towards the viewer from the top, so what was at the middle is now below it
    const up = sheetUp(orientationAxes(dragOrientation(start, 0, 40)));
    expect(middle[0]! * up[0] + middle[1]! * up[1] + middle[2]! * up[2]).toBeLessThan(-0.1);
    expect(dragOrientation(start, 40, -10)).toEqual({ azimuth: 25, elevation: 30.3, roll: 0 });
  });

  it('keeps the angles in range however far the pointer goes', () => {
    const start = { azimuth: 170, elevation: 80, roll: 170 };
    expect(dragOrientation(start, -60, 1000)).toEqual({ azimuth: -160, elevation: 89.9, roll: 170 });
    expect(dragOrientation(start, 0, -1000).elevation).toBe(-89.9);
    expect(rollOrientation(start, 30)).toEqual({ azimuth: 170, elevation: 80, roll: -160 });
    expect(rollOrientation({ azimuth: 0, elevation: 0 }, -725).roll).toBe(-5);
  });

  it('turns the view in the sheet counter-clockwise for a positive angle', () => {
    const start = { azimuth: 45, elevation: 35.3, roll: 0 };
    const up = sheetUp(orientationAxes(start));
    const turned = orientationAxes(rollOrientation(start, 90));
    const x = rightOf(turned);
    const y = sheetUp(turned);
    // what pointed up now points left
    expect(up[0] * x[0] + up[1] * x[1] + up[2] * x[2]).toBeCloseTo(-1, 6);
    expect(up[0] * y[0] + up[1] * y[1] + up[2] * y[2]).toBeCloseTo(0, 6);
  });
});
