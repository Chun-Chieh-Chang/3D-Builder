import { t } from '@3db/i18n';
import { store, useStore } from '../state/store';
import { Icon } from './Icon';

/**
 * 「隨結合複製」 (ADR 0340): the components to copy, and for each of their mates with the rest of the assembly whether the copy has it too: with the same element, with
 * another one picked in the view, or not at all.
 */
export function CopyMatesPanel() {
  const asm = useStore((s) => s.asm)!;
  const a = store.assembly!;
  const draft = asm.copy!;
  return (
    <div className="property-manager" data-help="copy-with-mates">
      <div className="pm-header">
        <Icon name="assembly" />
        <span className="pm-title">{t('copyMates.title')}</span>
        <button className="pm-ok" title={t('copyMates.apply')} data-action="applyCopyMates" onClick={() => a.applyCopyMates()}>
          <Icon name="ok" />
        </button>
        <button className="pm-cancel" title="Esc" data-action="cancelCopyMates" onClick={() => a.cancelCopyMates()}>
          <Icon name="cancel" />
        </button>
      </div>
      <div className="pm-group">
        <h4>{t('copyMates.components')}</h4>
        <ul className="selection-box">{draft.ids.map((id) => <li key={id}>{a.componentLabel(id)}</li>)}</ul>
        <h4>{t('copyMates.mates')}</h4>
        {draft.mates.length === 0 && <p className="hint">{t('copyMates.none')}</p>}
        {draft.mates.map((m) => (
          <div key={m.id} className="pm-row" data-copy-mate={m.id} style={{ flexWrap: 'wrap' }}>
            <label style={{ flex: '1 0 100%' }}>
              <input type="checkbox" checked={m.on} onChange={(e) => a.setCopyMate(m.id, { on: e.target.checked })} /> {m.name}
            </label>
            {m.on && m.canChange && (
              <button data-action="pickCopyMate" aria-pressed={draft.picking === m.id} className={draft.picking === m.id ? 'active' : undefined} onClick={() => a.pickCopyMate(draft.picking === m.id ? null : m.id)}>
                {draft.picking === m.id ? t('copyMates.picking') : m.ref ? t('copyMates.other', { name: a.refLabel(m.ref) }) : t('copyMates.same')}
              </button>
            )}
            {m.on && m.value !== undefined && <input data-field="copyMateValue" aria-label={t('copyMates.value')} value={m.value} onChange={(e) => a.setCopyMate(m.id, { value: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />}
          </div>
        ))}
        <p className="hint">{t('copyMates.hint')}</p>
      </div>
    </div>
  );
}
