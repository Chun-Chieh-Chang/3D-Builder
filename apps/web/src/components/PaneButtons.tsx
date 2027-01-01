import { ACTIONS, shortcutOf } from '../actions';
import { usePanes } from '../panes';
import { ActionIcon } from './ActionIcon';

/** The buttons that hide and show the sidebar and the top menu (ADR 0336). In the status bar, which every kind of document has and nothing hides. */
export function PaneButtons() {
  usePanes(); // the actions' names and states are read from it when drawn
  return (
    <span className="pane-buttons" role="group">
      {ACTIONS.filter((a) => a.group === 'window').map((a) => (
        // `data-preserve-editor`: pressing one while a value is typed does not end the editing of it
        <button key={a.id} type="button" data-pane={a.id} data-help={a.id} data-preserve-editor aria-pressed={a.active?.()} className={a.active?.() ? 'active' : ''} aria-label={a.label} title={shortcutOf(a) ? `${a.label} (${shortcutOf(a)})` : a.label} onClick={a.run}>
          <ActionIcon id={a.id} />
          <span className="pane-label">{a.label}</span>
        </button>
      ))}
    </span>
  );
}
