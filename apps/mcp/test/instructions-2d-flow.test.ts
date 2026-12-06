/**
 * The "Rebuilding a part from a 2D drawing" section of INSTRUCTIONS (outline acceptance P3) promises things about tools and their inputs. Each promise is
 * tied here to the code that keeps it, so that a renamed tool, a changed default or a new input format cannot leave the text saying something false
 * (AGENTS.md §4, 2026-10-19: a capability written in a help text must trace to a code path).
 */
import { describe, expect, it } from 'vitest';
import { INSTRUCTIONS } from '../src/reference';
import { OUTLINE_TOOLS } from '../src/outlineTools';
import { TOOLS } from '../src/server';

const section = INSTRUCTIONS.slice(INSTRUCTIONS.indexOf('Rebuilding a part from a 2D drawing'));
const tool = (name: string) => TOOLS.find((t) => t.name === name);
const props = (name: string): Record<string, any> => {
  const schema = tool(name)!.inputSchema as { properties?: Record<string, any>; anyOf?: { properties?: Record<string, any> }[] };
  return schema.properties ?? Object.assign({}, ...(schema.anyOf ?? []).map((s) => s.properties ?? {}));
};

describe('INSTRUCTIONS: rebuilding a part from a 2D drawing', () => {
  it('has the section, after the drawing section', () => {
    expect(INSTRUCTIONS.indexOf('Rebuilding a part from a 2D drawing')).toBeGreaterThan(INSTRUCTIONS.indexOf('Engineering drawings of the open part'));
    expect(section.length).toBeGreaterThan(200);
  });

  it('names only tools that exist', () => {
    const named = new Set(section.match(/\b(?:part|drawing|assembly)_[a-z0-9_]+\b/g));
    expect([...named].sort()).toEqual(['part_outline_reference', 'part_verify_against_2d', 'part_verify_outline']);
    for (const n of named) expect(tool(n), n).toBeTruthy();
  });

  it('describes the outline steps with the actions and inputs the tool takes', () => {
    const outline = JSON.stringify(tool('part_outline_reference')!.inputSchema);
    for (const action of ['extract', 'calibrate', 'confirm']) {
      expect(section).toContain(action);
      expect(outline, action).toContain(`"${action}"`);
    }
    // a mirrored view is declared with reflection, which calibrate takes; two point pairs is the smallest calibration the schema accepts
    expect(section).toContain('reflection: true');
    expect(Object.keys(props('part_outline_reference'))).toContain('reflection');
    expect(section).toContain('at least two pixel-to-model');
    expect(outline).toMatch(/"correspondences"[^]*?"minItems":2/);
    // verify takes a sidecar, the views listed and dir/up for another direction
    const verify = props('part_verify_outline');
    expect(Object.keys(verify)).toEqual(expect.arrayContaining(['referencePath', 'view', 'dir', 'up', 'tolerance']));
    for (const view of ['front', 'back', 'top', 'bottom', 'left', 'right', 'isometric']) {
      expect(section, view).toContain(view);
      expect(verify.view.enum, view).toContain(view);
    }
  });

  it('states the default tolerance the tool has', () => {
    expect(props('part_verify_outline').tolerance.default).toBe(0.5);
    expect(section).toContain('default 0.5 mm');
  });

  it('says the report fields that the report has', () => {
    for (const field of ['unmatchedReference', 'unmatchedActual', 'hausdorff']) expect(section).toContain(field);
    // the shared comparison type names them; read both the tool and the type source as the oracle
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('node:fs');
    const toolSource = fs.readFileSync(new URL('../src/outlineTools.ts', import.meta.url), 'utf8') as string;
    const compareSource = fs.readFileSync(new URL('../../../packages/regen/src/outlineCompare.ts', import.meta.url), 'utf8') as string;
    expect(toolSource).toContain('compareOutlineSets');
    for (const field of ['unmatchedReference', 'unmatchedActual', 'hausdorff: number', 'mismatchClusterCount']) expect(compareSource, field).toContain(field);
  });

  it('states every reference format the extract tool accepts', () => {
    expect(section).toContain('a PNG, JPEG or vector PDF in the workspace');
    const description = OUTLINE_TOOLS.find((t) => t.name === 'part_outline_reference')!.description;
    for (const format of ['PNG', 'JPEG', 'vector PDF']) expect(description, format).toContain(format);
  });

  it('keeps the two checks apart in the tool text too', () => {
    expect(tool('part_verify_against_2d')!.description).toContain('part_verify_outline');
  });
});
