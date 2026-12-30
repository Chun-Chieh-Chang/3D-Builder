import { useEffect } from 'react';
import { t } from '@3db/i18n';
import { useStore, store } from '../state/store';

/**
 * Notices (success or failure of an import/export, refused operations) also appear as a toast above the status bar, because the
 * status-bar line alone went unnoticed. Failures stay until clicked; successes disappear after a few seconds. The status bar keeps
 * showing the same text. Above them, and staying while they come and go (saving gives one), what to do when a part of the program did not load (ADR 0331).
 */
export function NoticeToast() {
  const notice = useStore((s) => s.notice);
  const trouble = useStore((s) => s.loadTrouble);
  useEffect(() => {
    if (!notice || notice.kind === 'error') return;
    const timer = window.setTimeout(() => store.dismissNotice(), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  if (!notice && !trouble) return null;
  return (
    <div className="notice-toasts">
      {trouble && (
        <div className="notice-toast load-trouble" role="alert">
          <span>{t(trouble === 'updated' ? 'load.updated' : 'load.offline')}</span>
          {trouble === 'updated' && (
            <button className="pm-button primary" onClick={() => window.location.reload()}>
              {t('load.reload')}
            </button>
          )}
          <button className="pm-button" onClick={() => store.dismissLoadTrouble()}>
            {t('load.later')}
          </button>
        </div>
      )}
      {notice && (
        <div className={`notice-toast ${notice.kind}`} role={notice.kind === 'error' ? 'alert' : 'status'} onClick={() => store.dismissNotice()}>
          {notice.text}
        </div>
      )}
    </div>
  );
}
