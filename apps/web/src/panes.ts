import { useSyncExternalStore } from 'react';

/**
 * The sidebar and the top menu, which the user can hide to give their room to the sketch, the model or the sheet (ADR 0336). Kept in the browser, like
 * the ribbon's own fold. The status bar always stays, and has the buttons that bring them back.
 */
export interface Panes {
  sidebarHidden: boolean;
  menuHidden: boolean;
  /** A session whose fields are only in the sidebar (a mate, an insertion ...) is open: the hidden sidebar is shown until it ends. */
  peek: boolean;
}

const KEY = '3db.hiddenPanes';

/** What was kept, or nothing hidden when it is not there or not readable. */
export function loadPanes(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): Panes {
  let kept: string[] = [];
  try {
    kept = (storage?.getItem(KEY) ?? '').split(',');
  } catch {
    // no storage: nothing hidden
  }
  return { sidebarHidden: kept.includes('sidebar'), menuHidden: kept.includes('menu'), peek: false };
}

function savePanes(p: Panes, storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = safeStorage()): void {
  const hidden = [p.sidebarHidden && 'sidebar', p.menuHidden && 'menu'].filter(Boolean).join(',');
  try {
    if (hidden) storage?.setItem(KEY, hidden);
    else storage?.removeItem(KEY);
  } catch {
    // no storage (a private window): the choice lasts until the page is closed
  }
}

function safeStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export const sidebarShown = (p: Panes): boolean => !p.sidebarHidden || p.peek;
export const maximized = (p: Panes): boolean => !sidebarShown(p) && p.menuHidden;

/** What is on the screen is what the button changes: a sidebar shown only for a session is hidden by it, not made permanent. */
export const withSidebarToggled = (p: Panes): Panes => ({ ...p, sidebarHidden: sidebarShown(p), peek: false });
export const withMenuToggled = (p: Panes): Panes => ({ ...p, menuHidden: !p.menuHidden });
/** Hides both, or brings both back when both are hidden. */
export const withMaximizeToggled = (p: Panes): Panes => {
  const hide = !maximized(p);
  return { sidebarHidden: hide, menuHidden: hide, peek: false };
};

let current: Panes | null = null;
const listeners = new Set<() => void>();

export const panes = (): Panes => (current ??= loadPanes());

function set(next: Panes): void {
  current = next;
  savePanes(next);
  for (const fn of listeners) fn();
}

export const toggleSidebar = (): void => set(withSidebarToggled(panes()));
export const toggleTopMenu = (): void => set(withMenuToggled(panes()));
export const toggleMaximized = (): void => set(withMaximizeToggled(panes()));
/** A session that needs the sidebar begins or ends. */
export const peekSidebar = (peek: boolean): void => {
  if (panes().peek !== peek) set({ ...panes(), peek });
};

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const usePanes = (): Panes => useSyncExternalStore(subscribe, panes);
