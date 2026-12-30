/**
 * Which command a key press runs (apps/web/src/shortcuts.ts). Ctrl+Shift+S used to run Save and write over the file, because a shortcut without Shift
 * also took the press with it (found on the installed v0.22.0, 2026-12-30).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conflictWith, effective, formatEvent, matchesShortcut, type Overrides } from '../../apps/web/src/shortcuts';

type Mods = Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>>;
const press = (key: string, mods: Mods = {}) => ({ key, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods });

/** The commands with a default shortcut, read from the registry's source (the registry itself needs the store and the page). */
const DEFAULTS = readFileSync(new URL('../../apps/web/src/actions.ts', import.meta.url), 'utf8')
  .split('\n')
  .flatMap((line) => {
    const m = /^\s*\{ id: '([^']+)'.*?\bshortcut: '([^']+)'/.exec(line);
    return m ? [{ id: m[1]!, shortcut: m[2]! }] : [];
  });
const runs = (e: ReturnType<typeof press>, mine: Overrides = {}, actions: { id: string; shortcut?: string }[] = DEFAULTS) =>
  actions.filter((a) => matchesShortcut(e, effective(a.id, a.shortcut, mine) ?? '')).map((a) => a.id);

describe('the shortcuts of the commands', () => {
  it('Ctrl+S saves and Ctrl+Shift+S saves as, each alone, also with caps lock and with the Mac key', () => {
    expect(runs(press('s', { ctrlKey: true }))).toEqual(['save']);
    expect(runs(press('S', { ctrlKey: true }))).toEqual(['save']); // caps lock
    expect(runs(press('S', { ctrlKey: true, shiftKey: true }))).toEqual(['save-as']);
    expect(runs(press('s', { ctrlKey: true, shiftKey: true }))).toEqual(['save-as']); // caps lock and Shift
    expect(runs(press('s', { metaKey: true, shiftKey: true }))).toEqual(['save-as']);
  });

  it('every default shortcut runs its own command and no other', () => {
    expect(DEFAULTS.length).toBeGreaterThan(10);
    for (const a of DEFAULTS) {
      const parts = a.shortcut.split('+');
      const key = parts.pop()!;
      expect(runs(press(key, { ctrlKey: parts.includes('Ctrl'), altKey: parts.includes('Alt'), shiftKey: parts.includes('Shift') })), a.shortcut).toEqual([a.id]);
    }
  });

  it('with Save As given no shortcut, Ctrl+Shift+S does nothing: it does not fall back to Save', () => {
    expect(runs(press('S', { ctrlKey: true, shiftKey: true }), { 'save-as': '' })).toEqual([]);
  });

  it('a combination the user chose is not taken by the one without Shift', () => {
    const actions = [...DEFAULTS, { id: 'mine' }];
    for (const [key, mods] of [['O', { ctrlKey: true, shiftKey: true }], ['F', { shiftKey: true }]] as const) {
      const combo = formatEvent(press(key, mods))!;
      expect(conflictWith(combo, 'mine', actions, {}), combo).toBeNull(); // the dialog accepts it
      expect(runs(press(key, mods), { mine: combo }, actions), combo).toEqual(['mine']);
    }
  });

  it('a digit typed with Shift, as some keyboards need, still makes its shortcut', () => {
    expect(runs(press('1', { ctrlKey: true, shiftKey: true }))).toEqual(['view-front']);
    expect(runs(press('1', { ctrlKey: true }))).toEqual(['view-front']);
  });
});
