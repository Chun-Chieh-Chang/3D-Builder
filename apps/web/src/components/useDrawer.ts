import { useEffect, useRef, useState } from 'react';

/** How close to the edge the pointer has to be, how long it rests there before the drawer opens, and how long it may be away before it closes. */
const EDGE = 5;
const OPEN_MS = 120;
const CLOSE_MS = 350;

/** What keeps a drawer open although the pointer left it: a value being typed or chosen in it, or a menu of it that is open. */
const TYPING = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]), select, textarea';
const OPEN_MENU = '.context-menu, .menu.open, .ribbon-group-popover.open, .split-menu, [role="dialog"]';
const inUse = (el: HTMLElement): boolean => {
  const at = document.activeElement;
  return (at !== null && el.contains(at) && at.matches(TYPING)) || el.querySelector(OPEN_MENU) !== null;
};

/**
 * A hidden pane as a drawer (ADR 0336): it slides out over the graphics area while the mouse is at its edge of the window, and goes back when the mouse leaves
 * it. Never while a button is held: that is a drag in the view (or one that began in the drawer, such as a view taken from the palette).
 * `element` finds the pane, `area` the rectangle whose edge it is at. Touch has no hovering: there the buttons of the status bar show the pane.
 */
export function useDrawer(enabled: boolean, edge: 'left' | 'right' | 'top', element: () => HTMLElement | null, area: () => DOMRect | undefined): boolean {
  const [open, setOpen] = useState(false);
  const find = useRef({ element, area });
  find.current = { element, area };
  useEffect(() => {
    if (!enabled) return;
    let shown = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let waiting: 'open' | 'close' | null = null;
    const stop = () => {
      clearTimeout(timer);
      waiting = null;
    };
    const show = (on: boolean) => {
      stop();
      shown = on;
      setOpen(on);
    };
    const wait = (what: 'open' | 'close', ms: number, then: () => void) => {
      if (waiting === what) return;
      stop();
      waiting = what;
      timer = setTimeout(then, ms);
    };
    const atEdge = (x: number, y: number): boolean => {
      const r = find.current.area();
      if (!r || !find.current.element()) return false;
      if (edge === 'top') return y <= r.top + EDGE && x >= r.left && x <= r.right;
      // the corner belongs to the top menu
      if (y < r.top + 4 * EDGE || y > r.bottom) return false;
      return edge === 'left' ? x <= r.left + EDGE : x >= r.right - EDGE;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      if (e.buttons !== 0) return stop();
      const near = atEdge(e.clientX, e.clientY);
      if (!shown) {
        if (near) wait('open', OPEN_MS, () => show(true));
        else stop();
        return;
      }
      const el = find.current.element();
      if (near || (el && e.target instanceof Node && el.contains(e.target))) return stop();
      wait('close', CLOSE_MS, () => {
        waiting = null;
        const now = find.current.element();
        if (!now || !inUse(now)) show(false);
      });
    };
    // a quick move goes past the edge, out of the window, without a move on the edge itself
    const onLeave = (e: MouseEvent) => {
      if (e.relatedTarget !== null || e.buttons !== 0 || shown) return;
      stop();
      if (atEdge(e.clientX, e.clientY)) show(true);
    };
    // a press elsewhere is work in the view: the drawer goes at once, whatever had the keyboard in it
    const onPress = (e: PointerEvent) => {
      const el = find.current.element();
      if (shown && !(el && e.target instanceof Node && el.contains(e.target))) show(false);
      else if (!shown) stop();
    };
    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerdown', onPress, true);
    document.addEventListener('mouseout', onLeave);
    return () => {
      stop();
      setOpen(false);
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerdown', onPress, true);
      document.removeEventListener('mouseout', onLeave);
    };
  }, [enabled, edge]);
  return enabled && open;
}
