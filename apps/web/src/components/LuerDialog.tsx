import { useState } from 'react';
import { t } from '@3db/i18n';
import { LUER_GROUPS, luerLabel, luerUse, type LuerId } from '@3db/library';
import { store, useStore } from '../state/store';

/** The connectors of ISO 80369-7 to choose from, those for a product first, and what the chosen one is for. */
export function LuerPicker({ value, onPick }: { value: LuerId; onPick: (id: LuerId) => void }) {
  return (
    <>
      <label className="pm-row">
        <span>{t('luer.which')}</span>
        <select value={value} onChange={(e) => onPick(e.target.value as LuerId)}>
          {LUER_GROUPS.map((g) => (
            <optgroup key={g.title} label={t(g.title)}>
              {g.ids.map((id) => (
                <option key={id} value={id}>
                  {luerLabel(id)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="hint">{luerUse(value)}</p>
    </>
  );
}

/** 「ISO 80369-7 接頭」 (ADR 0334): a connector added to the open part, standing on the face that is selected, or beginning a part without a body (ADR 0337). */
export function LuerDialog() {
  const open = useStore((s) => s.dialog === 'luer');
  const begins = useStore((s) => store.luerBegins(s));
  return !open ? null : begins ? <Begin /> : <Opened />;
}

/** The part has no body: the connector goes on the origin, with a base to go on from. */
function Begin() {
  const [id, setId] = useState<LuerId>('B.3');
  const close = () => store.openDialog(null);
  return (
    <div className="modal-backdrop" onPointerDown={close}>
      <div className="modal" role="dialog" aria-label={t('luer.title')} data-help="luer-connector" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h3>{t('luer.title')}</h3>
        <p className="hint">{t('luer.beginHint')}</p>
        <LuerPicker value={id} onPick={setId} />
        <div className="modal-actions">
          <button onClick={close}>{t('export.cancel')}</button>
          <button className="primary" onClick={() => store.beginLuer(id)}>
            {t('luer.create')}
          </button>
        </div>
      </div>
    </div>
  );
}

function Opened() {
  const [id, setId] = useState<LuerId>('B.3');
  const [bore, setBore] = useState('0');
  const target = store.luerTarget();
  const close = () => store.openDialog(null);
  // an empty field is not a zero the user typed
  const deep = bore.trim() === '' ? NaN : Number(bore);
  const badBore = !(Number.isFinite(deep) && deep >= 0);
  const ready = typeof target !== 'string' && !badBore;
  const add = () => void (ready && store.addLuer(id, deep));
  return (
    <div className="modal-backdrop" onPointerDown={close}>
      <div className="modal" role="dialog" aria-label={t('luer.title')} data-help="luer-connector" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && close()}>
        <h3>{t('luer.title')}</h3>
        <p className="hint">{t('luer.hint')}</p>
        {typeof target === 'string' ? (
          <>
            <p className="error-text">{target}</p>
            <p className="hint">{t('luer.pickHint')}</p>
          </>
        ) : (
          <>
            <LuerPicker value={id} onPick={setId} />
            <div className="pm-row">
              <span>{t('luer.faceRow')}</span>
              <span>{t('luer.facePicked')}</span>
            </div>
            <div className="pm-row">
              <span>{t('luer.centreRow')}</span>
              <span>{t(!target.at ? 'luer.centreFace' : target.at.kind === 'edge' ? 'luer.centreEdge' : 'luer.centreVertex')}</span>
            </div>
            <label className="pm-row">
              <span>{t('luer.boreRow')}</span>
              <input
                className={badBore ? 'invalid' : ''}
                value={bore}
                inputMode="decimal"
                onChange={(e) => setBore(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') add();
                  if (e.key !== 'Escape') e.stopPropagation();
                }}
              />
            </label>
            <p className={badBore ? 'error-text' : 'hint'}>{t(badBore ? 'luer.badBore' : 'luer.boreHint')}</p>
          </>
        )}
        <div className="modal-actions">
          <button onClick={close}>{t('export.cancel')}</button>
          <button className="primary" disabled={!ready} onClick={add}>
            {t('luer.addButton')}
          </button>
        </div>
      </div>
    </div>
  );
}
