import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { getLocale, t, type PlainKey } from '@3db/i18n';
import { ACTIONS, type UiAction } from '../actions';
import { actionTooltip, currentTopicId } from '../help/context';
import { closeHelp, openHelp, setPicking, useHelp } from '../help/state';
import { applyMenuPrefs, menuPrefs, subscribeMenuPrefs } from '../menu/custom';
import { MENUS, type DocKind, type MenuGroup, type MenuTab } from '../menu/layout';
import { effective, matchesShortcut, overrides } from '../shortcuts';
import { store, useDocumentTitle, useSketcherView, useStore } from '../state/store';
import { ActionIcon } from './ActionIcon';
import { CommandSearch } from './CommandSearch';
import { MenuCustomizeDialog } from './MenuCustomizeDialog';
import { ShutdownButton } from './ShutdownButton';

/** The 檔案 menu of the top bar has this id among the menus; it is never folded into 更多. */
const FILE = 'file';
/** The menu of the tabs that do not fit. */
const MORE = 'more';
export const SEARCH_KEY = 'Ctrl+K';

const byId = new Map(ACTIONS.map((a) => [a.id, a]));
const label = (key: string) => t(key as PlainKey);

/** The search opens on Ctrl+K unless the user gave that key to a command: the command keeps it. */
export function searchKeyFree(): boolean {
  const mine = overrides();
  return !ACTIONS.some((a) => effective(a.id, a.shortcut, mine) === SEARCH_KEY);
}

/**
 * CommandManager (D3.2; regrouped 2026-12-03, docs/design/menu-redesign/plan.md). The top bar has the 檔案 menu, the tabs of the open document, the command
 * search and the quick buttons. Pressing a tab's name drops its commands down below it, by group, each group under its heading; one is chosen, or Esc,
 * or a press anywhere else, and it folds up again. While one is open, moving over another name opens that one instead, as menus do. Where commands are
 * comes from `menu/layout.ts`; what they are, from the action registry. The commands of the menu last opened stay in the page (folded up, out of
 * sight) so that what they say of themselves is there to read.
 *
 * Keyboard: ← → move between the menus' names, ↓ or Enter opens one at its first command; in a menu the arrows go from command to command, Home and End
 * to the first and last; Esc folds up the top layer only (a split button's kinds, then the menu) and gives the focus back to the name.
 */
export function CommandBar() {
  const state = useStore((s) => s);
  // a part edited in place in an assembly is worked on as a part (ADR 0274 §4): the assembly's own commands are locked
  const kind: DocKind = state.active === 'drawing' ? 'drawing' : state.active === 'assembly' && !state.editingPart ? 'assembly' : 'part';
  const [prefs, setPrefs] = useState(() => menuPrefs());
  useEffect(() => subscribeMenuPrefs(() => setPrefs(menuPrefs())), []);
  const menu = useMemo(() => applyMenuPrefs(kind, prefs), [kind, prefs]);
  const defaultQuickCount = MENUS[kind].quick.length;
  const [tab, setTab] = useState(menu.home);
  const [open, setOpen] = useState<string | null>(null);
  /** The button whose drop-down of kinds is open, if any. */
  const [dropped, setDropped] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  /** How many tabs fit beside the rest of the bar; the others are under 更多. */
  const [fit, setFit] = useState(menu.tabs.length);
  const bar = useRef<HTMLElement>(null);
  const nav = useRef<HTMLElement>(null);
  const measure = useRef<HTMLDivElement>(null);
  /** The tab shown before a sketch was opened, to go back to when it is closed. */
  const beforeSketch = useRef<string | null>(null);
  const title = useDocumentTitle();
  const help = useHelp();
  useSketcherView(); // re-render when the active sketch tool changes
  const sketching = state.editing?.kind === 'sketch';

  // a sketch shows the 草圖 tab while it is open, and the tab it was on when it is closed
  useEffect(() => {
    if (sketching) {
      setTab((now) => {
        beforeSketch.current = now === 'sketch' ? beforeSketch.current : now;
        return 'sketch';
      });
    } else if (beforeSketch.current) {
      const back = beforeSketch.current;
      beforeSketch.current = null;
      setTab((now) => (now === 'sketch' ? back : now));
    }
  }, [sketching]);
  // Every document opened or created shows its main tab (組合件, 建模 or 視圖配置), as in SolidWorks.
  useEffect(() => {
    setTab(MENUS[kind].home);
    setOpen(null);
    beforeSketch.current = null;
  }, [kind, state.documentSerial]);
  useEffect(() => {
    if (!open) setDropped(null);
  }, [open]);

  const tabs = menu.tabs;
  const current = tabs.find((x) => x.id === tab) ?? tabs[0]!;
  const shown = tabs.slice(0, fit);
  const folded = tabs.slice(fit);

  // As many tabs as fit, the rest under 更多 (never cut off at the edge): measured on a hidden row with every name, against the room the bar leaves.
  useLayoutEffect(() => {
    const header = bar.current;
    const row = nav.current;
    const names = measure.current;
    if (!header || !row || !names) return;
    const place = () => {
      const widths = [...names.querySelectorAll<HTMLElement>('[data-measure-tab]')].map((x) => x.getBoundingClientRect().width);
      const more = names.querySelector<HTMLElement>('[data-measure-more]')?.getBoundingClientRect().width ?? 0;
      const file = row.querySelector<HTMLElement>(`[data-menu="${FILE}"]`)?.getBoundingClientRect().width ?? 0;
      // the room is what the bar leaves beside everything else on it (not the row's own width: that follows the tabs it shows, and would never grow back)
      const style = getComputedStyle(header);
      const others = [...header.children].filter((c) => c !== row && c !== names && getComputedStyle(c).position !== 'absolute' && getComputedStyle(c).position !== 'fixed');
      // the document's name may shrink to nothing but its first characters; it gives up its room before the tabs do
      const used = others.reduce((sum, c) => sum + (c.classList.contains('doc-title') ? Math.min(c.scrollWidth, 80) : c.getBoundingClientRect().width), 0);
      const gaps = parseFloat(style.columnGap || '0') * others.length;
      const wraps = row.getBoundingClientRect().top - header.getBoundingClientRect().top > 4; // narrow: the tabs have a row of their own
      const room = (wraps ? header.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) : header.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - used - gaps) - file;
      let n = widths.length;
      const total = (k: number) => widths.slice(0, k).reduce((a, b) => a + b, 0) + (k < widths.length ? more : 0);
      while (n > 0 && total(n) > room + 0.5) n--;
      setFit(n);
    };
    place();
    // every part of the bar: one that grows or shrinks (the version, a language's longer names) changes the room as much as the window does
    const watch = new ResizeObserver(place);
    watch.observe(header);
    for (const part of header.children) watch.observe(part);
    for (const name of names.children) watch.observe(name);
    return () => watch.disconnect();
  }, [tabs, menu.quick, getLocale()]);

  // an open menu stays inside the window: one that would run past its right edge is moved left, never cut off
  useLayoutEffect(() => {
    const shown = bar.current?.querySelector<HTMLElement>('.menu-panel:not(.folded)');
    if (!shown) return;
    shown.style.left = '';
    const right = shown.getBoundingClientRect().right;
    const over = right - (document.documentElement.clientWidth - 8);
    if (over > 0) shown.style.left = `${-Math.min(over, shown.getBoundingClientRect().left - 8)}px`;
  }, [open, tab, dropped, fit]);

  const close = useCallback((focus?: string) => {
    setOpen(null);
    setDropped(null);
    // a tab under 更多 has no name of its own on the bar: the focus goes back to 更多
    if (focus) setTimeout(() => (bar.current?.querySelector<HTMLElement>(`[data-menu="${focus}"] > .tab`) ?? bar.current?.querySelector<HTMLElement>(`[data-menu="${MORE}"] > .tab`))?.focus());
  }, []);

  // folds up on Esc (the top layer only), and on a press anywhere that is not the menu
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // only the top layer folds up: a key press starts at the focused element, so this capturing listener on window hears it first and nothing else does
      e.stopImmediatePropagation();
      e.preventDefault();
      if (dropped) {
        const split = dropped;
        setDropped(null);
        setTimeout(() => bar.current?.querySelector<HTMLElement>(`[data-split-toggle="${split}"]`)?.focus());
      } else close(open);
    };
    const onPress = (e: PointerEvent) => {
      if (!(e.target instanceof Node) || !bar.current?.querySelector('.menu.open')?.contains(e.target)) close();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [open, dropped, close]);

  // Ctrl+K opens the search, unless the user gave that key to a command
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!matchesShortcut(e, SEARCH_KEY) || e.shiftKey || e.altKey) return;
      if (store.getState().dialog || !searchKeyFree()) return;
      e.preventDefault();
      close();
      setSearching(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close]);

  const run = (a: UiAction) => {
    close();
    a.run();
  };

  /** The commands of a group that are on this bar (a split button's kinds are under it). */
  const commands = (group: MenuGroup) => group.ids.map((id) => byId.get(id)).filter((a): a is UiAction => !!a && !a.menuOnly && !a.parent);

  const button = (x: UiAction) => (
    <button
      key={x.id}
      role="menuitem"
      className={x.active?.() ? 'tool with-icon active' : 'tool with-icon'}
      data-help={x.id}
      disabled={!x.enabled(state)}
      onClick={() => run(x)}
      title={actionTooltip(x)}
    >
      <ActionIcon id={x.id} /><span className="tool-label">{x.label}</span>
    </button>
  );

  const command = (a: UiAction) => {
    const children = ACTIONS.filter((x) => x.parent === a.id);
    if (children.length === 0) return button(a);
    // a button with a drop-down of its kinds (ADR 0177), as SolidWorks's 智慧型尺寸 ▾: the kind on now is the one shown as on
    const on = children.find((x) => x.active?.());
    return (
      <span key={a.id} className={`tool-split${dropped === a.id ? ' open' : ''}`} data-split={a.id}>
        {button(a)}
        <button
          role="menuitem"
          className={on ? 'tool split-arrow active' : 'tool split-arrow'}
          aria-haspopup="menu"
          aria-expanded={dropped === a.id}
          aria-label={t('cmdbar.moreKinds', { name: a.label })}
          title={t('cmdbar.moreKinds', { name: a.label })}
          data-split-toggle={a.id}
          disabled={!a.enabled(state)}
          onClick={() => setDropped(dropped === a.id ? null : a.id)}
        >
          ▾
        </button>
        {dropped === a.id && (
          <span className="split-menu" role="menu">
            {children.map(button)}
          </span>
        )}
      </span>
    );
  };

  /** A menu's commands, by group, each group under its heading. */
  const panel = (id: string, groups: readonly MenuGroup[], isOpen: boolean) => (
    <div className={isOpen ? 'tools menu-panel' : 'tools menu-panel folded'} role="menu" data-panel={id} onKeyDown={(e) => movePanel(e, id)}>
      {groups.map((group) => {
        const list = commands(group);
        if (list.length === 0) return null;
        return (
          <section key={group.id} className="menu-group" role="group" aria-label={label(group.label)} data-group={group.id}>
            <h4 className="menu-group-title">{label(group.label)}</h4>
            <div className="menu-group-commands">{list.map(command)}</div>
          </section>
        );
      })}
      {id === FILE && (
        <div className="menu-panel-footer">
          <button
            type="button"
            role="menuitem"
            className="tool with-icon menu-customize-trigger"
            data-menu-customize
            onClick={() => {
              close();
              setCustomizing(true);
            }}
          >
            <span aria-hidden="true">⚙</span>
            <span className="tool-label">{t('menu.customize')}</span>
          </button>
        </div>
      )}
    </div>
  );

  /** The names of the menus on the bar, in order, for ← and →. */
  const names = [FILE, ...shown.map((x) => x.id), ...(folded.length ? [MORE] : [])];
  const focusName = (id: string) => (bar.current?.querySelector<HTMLElement>(`[data-menu="${id}"] > .tab`) ?? bar.current?.querySelector<HTMLElement>(`[data-menu="${MORE}"] > .tab`))?.focus();
  const firstCommand = (id: string) =>
    setTimeout(() => bar.current?.querySelector<HTMLElement>(`[data-panel="${id}"]:not(.folded) [role="menuitem"]:not(:disabled)`)?.focus());

  const openMenu = (id: string, focus = false) => {
    if (id !== FILE && id !== MORE) setTab(id);
    setOpen(id);
    if (focus) firstCommand(id);
  };

  const onName = (e: ReactKeyboardEvent, id: string) => {
    const at = names.indexOf(id);
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = names[(at + (e.key === 'ArrowRight' ? 1 : names.length - 1)) % names.length]!;
      focusName(next);
      if (open) openMenu(next);
    } else if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openMenu(id, true);
    }
  };

  function movePanel(e: ReactKeyboardEvent, id: string) {
    const keys = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'];
    if (!keys.includes(e.key)) return;
    const items = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[role="menuitem"]:not(:disabled)')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (items.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    // ← on the first command goes back to the menus' names, → past the last to the next name (as a menu bar does)
    if (e.key === 'ArrowLeft' && at <= 0) return focusName(id);
    const step = e.key === 'Home' ? -Infinity : e.key === 'End' ? Infinity : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    const next = step === -Infinity ? 0 : step === Infinity ? items.length - 1 : (at + step + items.length) % items.length;
    items[next]!.focus();
  }

  const menuName = (id: string, text: string, extra?: { title?: string; active?: boolean }) => (
    <button
      role="menuitem"
      aria-haspopup="menu"
      aria-expanded={open === id}
      className={['tab', extra?.active ? 'active' : '', open === id ? 'open' : '', id === FILE ? 'file-tab' : '', id === MORE ? 'more-tab' : ''].filter(Boolean).join(' ')}
      title={extra?.title}
      onClick={() => (open === id ? close() : openMenu(id))}
      onPointerEnter={() => {
        if (open && open !== id) openMenu(id);
      }}
      onKeyDown={(e) => onName(e, id)}
    >
      {text}
    </button>
  );

  const tabMenu = (m: MenuTab) => {
    const here = m.id === current.id;
    return (
      <div key={m.id} className={open === m.id ? 'menu open' : 'menu'} data-menu={m.id}>
        {menuName(m.id, label(m.label), { active: here })}
        {here && panel(m.id, m.groups, open === m.id)}
      </div>
    );
  };

  const quick = menu.quick.map((id) => byId.get(id)).filter((a): a is UiAction => !!a);
  const searchTip = searchKeyFree() ? t('menu.searchTip', { key: SEARCH_KEY }) : t('menu.search');
  return (
    <header className="command-bar" ref={bar}>
      <div className="brand">
        3D-Builder
        <span className="brand-version" data-app-version>v{__APP_BUILD__}</span>
      </div>
      <nav className="tabs" role="menubar" ref={nav}>
        <div className={open === FILE ? 'menu open' : 'menu'} data-menu={FILE}>
          {menuName(FILE, t('menu.file'))}
          {panel(FILE, menu.file, open === FILE)}
        </div>
        {shown.map(tabMenu)}
        {folded.length > 0 && (
          <div className={open === MORE || (open !== null && folded.some((m) => m.id === open)) ? 'menu open' : 'menu'} data-menu={MORE}>
            {menuName(MORE, `${t('menu.more')} ▾`, { title: t('menu.moreTip'), active: folded.includes(current) })}
            {/* always there (folded when closed), like the file menu, so a tab under it can be found by its name before it is opened */}
            <div className={open === MORE ? 'tools menu-panel more-panel' : 'tools menu-panel more-panel folded'} role="menu" data-panel={MORE} onKeyDown={(e) => movePanel(e, MORE)}>
              {folded.map((m) => (
                <button key={m.id} role="menuitem" tabIndex={open === MORE ? undefined : -1} className={m.id === current.id ? 'tool active' : 'tool'} data-more-tab={m.id} onClick={() => openMenu(m.id, true)}>
                  {label(m.label)}
                </button>
              ))}
            </div>
            {/* the tab chosen from the More menu drops its commands down here, under it */}
            {folded.includes(current) && open !== MORE && panel(current.id, current.groups, open === current.id)}
          </div>
        )}
      </nav>
      <div className="menu-measure" ref={measure} aria-hidden="true">
        {tabs.map((m) => (
          <span key={m.id} className="tab" data-measure-tab>
            {label(m.label)}
          </span>
        ))}
        <span className="tab" data-measure-more>
          {t('menu.more')} ▾
        </span>
      </div>
      <button className="tool command-search-button" data-command-search title={searchTip} aria-label={t('menu.search')} onClick={() => setSearching(true)}>
        <span aria-hidden="true">⌕</span>
        <span className="tool-label">{t('menu.search')}</span>
      </button>
      <div className="quick-actions">
        {quick.map((a, idx) => (
          <button
            key={a.id}
            className={a.active?.() ? 'tool with-icon active' : 'tool with-icon'}
            data-help={a.id}
            {...(idx >= defaultQuickCount ? { 'data-pinned': a.id } : {})}
            disabled={!a.enabled(state)}
            onClick={a.run}
            title={actionTooltip(a)}
          >
            <ActionIcon id={a.id} /><span className="tool-label">{a.label}</span>
          </button>
        ))}
      </div>
      <div className="help-buttons">
        <button className={help.open ? 'tool active' : 'tool'} title={t('helpui.buttonTip')} onClick={() => (help.open ? closeHelp() : openHelp(currentTopicId()))}>
          {t('helpui.button')}
        </button>
        <button className={help.picking ? 'tool active' : 'tool'} title={t('helpui.whatIsThisTip')} onClick={() => setPicking(!help.picking)}>
          {t('helpui.whatIsThis')}
        </button>
        <ShutdownButton />
      </div>
      <div className="doc-title" title={state.dirty ? t('doc.unsaved') : undefined}>
        {title}
      </div>
      {searching && (
        <CommandSearch
          menu={menu}
          onClose={() => setSearching(false)}
          onCustomize={() => {
            setSearching(false);
            setCustomizing(true);
          }}
        />
      )}
      {customizing && <MenuCustomizeDialog kind={kind} onClose={() => setCustomizing(false)} />}
    </header>
  );
}
