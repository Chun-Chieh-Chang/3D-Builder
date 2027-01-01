import { useEffect, useRef } from 'react';
import { t } from '@3db/i18n';
import { store, useStore } from '../state/store';

/** Moving components into or out of a sub-assembly changes its file, and with it every use of that file (ADR 0340): said before it is done. */
export function RestructureDialog() {
  const ask = useStore((s) => s.asm?.confirmRestructure ?? null);
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => ok.current?.focus(), [ask]);
  if (!ask) return null;
  const a = store.assembly;
  const close = () => a?.cancelRestructure();
  const title = t(ask.way === 'in' ? 'restructure.inTitle' : 'restructure.outTitle');
  return (
    <div className="modal-backdrop" onPointerDown={close}>
      <div className="modal" role="dialog" aria-label={title} data-restructure={ask.way} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h3>{title}</h3>
        <p>{t(ask.way === 'in' ? 'restructure.inBody' : 'restructure.outBody', { n: ask.ids.length, name: a?.componentLabel(ask.target) ?? '' })}</p>
        <p>{t('restructure.fileBody', { path: ask.path })}</p>
        {ask.uses > 1 && <p data-field="restructureUses">{t('restructure.uses', { n: ask.uses })}</p>}
        <div className="modal-actions">
          <button ref={ok} className="primary" data-action="confirm-restructure" onClick={() => a?.applyRestructure()}>
            {t('restructure.confirm')}
          </button>
          <button data-action="cancel-restructure" onClick={close}>{t('export.cancel')}</button>
        </div>
      </div>
    </div>
  );
}
