import { t } from '@3db/i18n';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { useDrawer } from './useDrawer';
import { peekSidebar, sidebarShown, usePanes } from '../panes';

const WIDTH_KEY = '3db-workspace-sidebar-width';
const DEFAULT_WIDTH = 360;
const MIN_WIDTH = 260;
const MAX_WIDTH = 560;
const MIN_MODEL_WIDTH = 440;
const OVERLAY_WIDTH = 768;
/** The column a feature's parameters are docked in, on the right of the graphics area (ADR 0300). */
const PARAMETER_WIDTH = 280;

function savedWidth(): number {
  try {
    const width = Number(localStorage.getItem(WIDTH_KEY));
    if (width >= MIN_WIDTH && width <= MAX_WIDTH) return width;
  } catch { /* Storage can be unavailable in a private browser session. */ }
  return DEFAULT_WIDTH;
}

export function WorkspaceLayout({ drawing, editing, sidebarNeeded, sidebar, parameters, children }: {
  drawing: boolean;
  editing: boolean;
  /** A session is open whose fields are only in the sidebar: a hidden sidebar is shown for it (ADR 0336). */
  sidebarNeeded: boolean;
  sidebar: ReactNode;
  /** A feature's parameters docked on the right (ADR 0300); the graphics area narrows to make room. */
  parameters?: ReactNode;
  children: ReactNode;
}) {
  const [screenWidth, setScreenWidth] = useState(() => window.innerWidth);
  const [preferred, setPreferred] = useState(savedWidth);
  const [preview, setPreview] = useState<number | null>(null);
  const [expanded, setExpanded] = useState(editing);
  const toggle = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointer: number; x: number; width: number } | null>(null);
  const hidden = !sidebarShown(usePanes());
  const root = useRef<HTMLDivElement>(null);
  const area = () => root.current?.getBoundingClientRect();
  const drawer = useDrawer(hidden, 'left', () => root.current?.querySelector<HTMLElement>(':scope > .left-panel') ?? null, area);
  // a drawing has a pane on the right as well: its View Palette
  const paletteDrawer = useDrawer(hidden && drawing, 'right', () => root.current?.querySelector<HTMLElement>(':scope > .task-pane') ?? null, area);
  const overlay = screenWidth <= OVERLAY_WIDTH;
  const docked = !!parameters && !overlay;
  const maxWidth = Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, screenWidth - MIN_MODEL_WIDTH - (docked ? PARAMETER_WIDTH : 0)));
  const clamp = (value: number) => Math.round(Math.max(MIN_WIDTH, Math.min(value, maxWidth)));
  const width = clamp(preview ?? preferred);

  useEffect(() => {
    const measure = () => setScreenWidth(window.innerWidth);
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  useEffect(() => {
    if (editing) setExpanded(true);
  }, [editing]);

  useEffect(() => peekSidebar(sidebarNeeded), [sidebarNeeded]);

  const save = (value: number, reset = false) => {
    const next = reset ? DEFAULT_WIDTH : clamp(value);
    setPreferred(next);
    try {
      localStorage.setItem(WIDTH_KEY, String(next));
    } catch { /* Keep the width for the current session when storage is unavailable. */ }
  };
  const finishDrag = (pointer: number, x?: number) => {
    const start = drag.current;
    if (!start || start.pointer !== pointer) return;
    drag.current = null;
    setPreview(null);
    if (x !== undefined && x !== start.x) save(start.width + x - start.x);
  };
  const close = () => {
    toggle.current?.focus({ preventScroll: true });
    setExpanded(false);
  };
  // Place focus on a layout control before the editor blurs, including on touch browsers.
  const focusLayoutControl = (e: PointerEvent<HTMLButtonElement>) => e.currentTarget.focus({ preventScroll: true });

  return (
    <div ref={root} className={`workspace${drawing ? ' with-task-pane' : ''}${overlay ? ' sidebar-overlay' : ''}${parameters ? ' with-parameters' : ''}${hidden ? ' sidebar-hidden' : ''}${drawer ? ' drawer-left' : ''}${paletteDrawer ? ' drawer-right' : ''}`}
      style={{ '--sidebar-width': `${overlay ? preferred : width}px`, '--parameter-width': `${PARAMETER_WIDTH}px` } as CSSProperties}>
      {overlay && !hidden && (
        <button ref={toggle} className="sidebar-toggle" type="button" data-preserve-editor
          aria-controls="workspace-sidebar" aria-expanded={expanded}
          onPointerDown={focusLayoutControl}
          onClick={() => expanded ? close() : setExpanded(true)}>
          {t(expanded ? 'sidebar.collapse' : 'sidebar.expand')}
        </button>
      )}
      {overlay && expanded && !hidden && <button className="sidebar-backdrop" type="button" data-preserve-editor
        tabIndex={-1} aria-label={t('sidebar.collapse')} onPointerDown={focusLayoutControl} onClick={close} />}
      <aside id="workspace-sidebar" className="left-panel" data-collapsed={overlay && !expanded && !drawer || undefined}
        inert={overlay && !expanded && !drawer} data-help={editing ? 'concept.property-manager' : 'concept.feature-tree'}>
        {sidebar}
      </aside>
      {!drawing && !overlay && !hidden && (
        <div className="sidebar-divider" role="separator" tabIndex={0} aria-orientation="vertical"
          aria-controls="workspace-sidebar" aria-label={t('sidebar.resize')}
          aria-valuemin={MIN_WIDTH} aria-valuenow={width} aria-valuemax={maxWidth} data-preserve-editor
          title={t('sidebar.resize')}
          onPointerDown={(e) => {
            if (e.button !== 0 || drag.current) return;
            e.preventDefault();
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { pointer: e.pointerId, x: e.clientX, width };
          }}
          onPointerMove={(e) => {
            const start = drag.current;
            if (start?.pointer === e.pointerId) setPreview(clamp(start.width + e.clientX - start.x));
          }}
          onPointerUp={(e) => finishDrag(e.pointerId, e.clientX)}
          onPointerCancel={(e) => finishDrag(e.pointerId)}
          onLostPointerCapture={(e) => finishDrag(e.pointerId)}
          onDoubleClick={() => save(DEFAULT_WIDTH, true)}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 32 : 8;
            const value = { ArrowLeft: width - step, ArrowRight: width + step, Home: MIN_WIDTH, End: maxWidth }[e.key];
            if (value === undefined) return;
            e.preventDefault();
            e.stopPropagation();
            save(value);
          }}
        />
      )}
      {children}
      {parameters && <aside className="right-panel" data-help="concept.property-manager">{parameters}</aside>}
    </div>
  );
}
