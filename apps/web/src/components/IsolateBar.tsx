import { t } from '@3db/i18n';
import { ISOLATE_OTHERS, type IsolateOthers } from '../state/assembly';
import { store } from '../state/store';

/** While some components are isolated (ADR 0339): how many, what the others look like, and the way out. */
export function IsolateBar({ count, others }: { count: number; others: IsolateOthers }) {
  return (
    <div className="isolate-bar" role="toolbar" aria-label={t('isolate.act')}>
      <span>{t('isolate.now', { n: count })}</span>
      <label>
        {t('isolate.others')}
        <select data-field="isolate-others" value={others} onChange={(e) => store.assembly?.setIsolateOthers(e.target.value as IsolateOthers)}>
          {ISOLATE_OTHERS.map((o) => (
            <option key={o} value={o}>
              {t(`interference.others.${o}`)}
            </option>
          ))}
        </select>
      </label>
      <button data-action="exit-isolate" onClick={() => store.assembly?.exitIsolate()}>
        {t('isolate.exit')}
      </button>
    </div>
  );
}
