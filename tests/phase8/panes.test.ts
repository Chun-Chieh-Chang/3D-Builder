/**
 * Hiding the sidebar and the top menu (ADR 0336): what each button does to what is on the screen, what is kept in the browser, and that F10 is not taken
 * from the keyboard's right click. The drawers and the real layout are replayed in tests/e2e/manual-hidden-panes.js.
 */
import { describe, expect, it } from 'vitest';
import { loadPanes, maximized, sidebarShown, withMaximizeToggled, withMenuToggled, withSidebarToggled, type Panes } from '../../apps/web/src/panes';
import { matchesShortcut } from '../../apps/web/src/shortcuts';

const p = (sidebarHidden: boolean, menuHidden: boolean, peek = false): Panes => ({ sidebarHidden, menuHidden, peek });
const kept = (value: string | null) => loadPanes({ getItem: () => value });

describe('the buttons', () => {
  it('each hides its own pane and brings it back', () => {
    expect(withSidebarToggled(p(false, false))).toEqual(p(true, false));
    expect(withSidebarToggled(p(true, true))).toEqual(p(false, true));
    expect(withMenuToggled(p(true, false))).toEqual(p(true, true));
    expect(withMenuToggled(p(true, true))).toEqual(p(true, false));
  });

  it('the third hides what is still shown, and brings both back only when both are hidden', () => {
    expect(withMaximizeToggled(p(false, false))).toEqual(p(true, true));
    expect(withMaximizeToggled(p(true, false))).toEqual(p(true, true));
    expect(withMaximizeToggled(p(false, true))).toEqual(p(true, true));
    expect(withMaximizeToggled(p(true, true))).toEqual(p(false, false));
  });

  it('a hidden sidebar shown for a session is on the screen: the button hides it, and it stays the hidden one it was', () => {
    const during = p(true, true, true);
    expect(sidebarShown(during)).toBe(true);
    expect(maximized(during)).toBe(false);
    expect(withSidebarToggled(during)).toEqual(p(true, true));
    expect(withMaximizeToggled(during)).toEqual(p(true, true));
  });
});

describe('what is kept', () => {
  it('reads what was hidden; anything else hides nothing', () => {
    expect(kept('sidebar')).toEqual(p(true, false));
    expect(kept('sidebar,menu')).toEqual(p(true, true));
    for (const bad of [null, '', '{"a":1}', 'SIDEBAR', ',,']) expect(kept(bad)).toEqual(p(false, false));
    expect(loadPanes({ getItem: () => { throw new Error('denied'); } })).toEqual(p(false, false));
  });
});

it('F10 hides the menu; Shift+F10 stays the keyboard’s right click', () => {
  const press = (shiftKey: boolean) => ({ key: 'F10', ctrlKey: false, metaKey: false, altKey: false, shiftKey });
  expect(matchesShortcut(press(false), 'F10')).toBe(true);
  expect(matchesShortcut(press(true), 'F10')).toBe(false);
});
