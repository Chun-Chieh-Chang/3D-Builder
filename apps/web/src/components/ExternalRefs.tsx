import { useEffect, useRef, useState } from 'react';
import { t } from '@3db/i18n';
import { externalUses, type ExternalPartRef, type Id } from '@3db/model';
import type { ExternalTrial } from '@3db/regen';
import { store, useStore, type ExternalTarget } from '../state/store';
import { Icon } from './Icon';

/** How many files are listed before the user is asked to type a part of the name. */
const LISTED = 30;

/** The files of the open part's external references that cannot be read now. */
function useStale(): string[] {
  const refs = useStore((s) => s.doc.externalRefs);
  const problems = useStore((s) => s.result?.externalProblems);
  return (refs ?? []).flatMap((x) => (!x.locked && problems?.has(x.id) ? [x.path] : []));
}

/** The status bar's word of it (A4): which files are missing, and that what is shown is not the latest. A click opens the list. */
export function ExternalStatus() {
  const stale = useStale();
  if (stale.length === 0) return null;
  const text = t('external.stale', { files: stale.join(t('cmd.listSeparator')) });
  return (
    <button className="whats-wrong-button warning external-status" data-external-status onClick={() => store.showExternal(true)} title={`${text}\n${t('external.staleTip')}`}>
      {text}
    </button>
  );
}

/** 「外部參照 (n)」 at the top of the FeatureManager and the list it opens (ADR 0324 slice 4); nothing for a part that takes nothing from another. */
export function ExternalRefs() {
  const refs = useStore((s) => s.doc.externalRefs);
  const open = useStore((s) => s.externalPanel);
  const editing = useStore((s) => !!s.editing);
  const noFolder = useStore((s) => s.externalNoFolder);
  const stale = useStale();
  if (!refs || refs.length === 0) return null;
  return (
    <section className={`external-refs ${stale.length > 0 ? 'warning' : ''}`} data-external-refs data-help="concept.external-refs">
      <button type="button" className="external-row" data-action="externalRefs" aria-expanded={open} title={t('external.rowTip')} onClick={() => store.showExternal(!open)}>
        <Icon name={stale.length > 0 ? 'warning' : 'part'} />
        <span className="name">{t('external.row', { n: refs.length })}</span>
        {stale.length > 0 && <span className="external-missing">{t('external.missingRow', { n: stale.length })}</span>}
      </button>
      {open && (
        <div className="external-panel" role="region" aria-label={t('external.title')}>
          {editing && <p className="hint">{t('external.editFirst')}</p>}
          {noFolder && stale.length > 0 && (
            <p className="hint">
              {t('external.noFolder')}{' '}
              <button type="button" className="pm-button" data-action="externalFolder" onClick={() => void store.askExternalFolder()}>{t('external.pickFolder')}</button>
            </p>
          )}
          <ul>
            {refs.map((x) => (
              <ExternalRow key={x.id} x={x} disabled={editing} />
            ))}
          </ul>
          <button type="button" className="pm-button" data-action="externalReread" disabled={editing} title={t('external.rereadTip')} onClick={() => store.rereadExternal()}>
            {t('external.reread')}
          </button>
        </div>
      )}
    </section>
  );
}

function ExternalRow({ x, disabled }: { x: ExternalPartRef; disabled: boolean }) {
  const doc = useStore((s) => s.doc);
  const problem = useStore((s) => (x.locked ? undefined : s.result?.externalProblems.get(x.id)));
  const [relinking, setRelinking] = useState(false);
  const uses = externalUses(doc, x.id);
  const byFeature = new Map<Id, number>();
  for (const u of uses) byFeature.set(u.featureId, (byFeature.get(u.featureId) ?? 0) + 1);
  const nameOf = (id: Id) => doc.features.find((f) => f.id === id)?.name ?? id;
  const state = x.locked ? 'locked' : uses.length === 0 ? 'unused' : problem ? 'missing' : 'following';
  return (
    <li data-external={x.id} data-state={state}>
      <strong className="external-file">{x.path}</strong>
      {state === 'missing' ? (
        <p className="warning-text" role="status">{problem}<br />{t('external.notLatest')}</p>
      ) : (
        <p className="muted">{t(state === 'locked' ? 'external.locked' : state === 'unused' ? 'external.unused' : 'external.following')}</p>
      )}
      {byFeature.size > 0 && (
        <p className="external-uses">
          {[...byFeature].map(([id, n]) => (
            <button key={id} type="button" className="link" data-feature={id} onClick={() => store.select(id)}>{t('external.useCount', { name: nameOf(id), n })}</button>
          ))}
        </p>
      )}
      <p className="muted">{x.owner ? t('external.owner', { file: x.owner.assembly }) : t('external.noOwner')}</p>
      <div className="external-actions">
        <button type="button" className="pm-button" data-action={x.locked ? 'externalUnlock' : 'externalLock'} disabled={disabled} title={t(x.locked ? 'external.unlockTip' : 'external.lockTip')} onClick={() => void store.lockExternal(x.id, !x.locked)}>
          {t(x.locked ? 'external.unlock' : 'external.lock')}
        </button>
        <button type="button" className="pm-button" data-action="externalRelink" aria-expanded={relinking} disabled={disabled} title={t('external.relinkTip')} onClick={() => setRelinking(!relinking)}>
          {t('external.relink')}
        </button>
        <button type="button" className="pm-button" data-action="externalBreak" disabled={disabled} title={t('external.breakTip')} onClick={() => void store.breakExternal(x.id)}>
          {t('external.break')}
        </button>
      </div>
      {relinking && !disabled && <Relink key={x.path} x={x} close={() => setRelinking(false)} />}
    </li>
  );
}

/** 「改接…」: pick a file, see how many references are found in it, then decide. */
function Relink({ x, close }: { x: ExternalPartRef; close: () => void }) {
  const doc = useStore((s) => s.doc);
  const [targets, setTargets] = useState<ExternalTarget[] | null>(null);
  const [filter, setFilter] = useState('');
  const [trial, setTrial] = useState<{ target: ExternalTarget; answer: ExternalTrial | null; doc: typeof doc } | null>(null);
  const asked = useRef(0);
  useEffect(() => {
    let live = true;
    store.externalTargets(x.id).then((all) => live && setTargets(all), () => live && setTargets([]));
    return () => {
      live = false;
      asked.current++;
    };
  }, [x.id]);
  const nameOf = (id: Id) => doc.features.find((f) => f.id === id)?.name ?? id;
  const choose = (target: ExternalTarget) => {
    const mine = ++asked.current;
    setTrial({ target, answer: null, doc });
    void store.tryRelinkExternal(x.id, target).then((answer) => mine === asked.current && setTrial({ target, answer, doc }));
  };
  // an answer about a part that was changed since says nothing about the part as it is
  if (trial && trial.doc === doc) {
    const { target, answer } = trial;
    const back = () => {
      asked.current++;
      setTrial(null);
    };
    if (!answer) return <div className="external-relink" role="status"><p className="muted">{t('external.trying', { file: target.label })}</p></div>;
    if (answer.refused !== undefined) {
      return (
        <div className="external-relink" data-trial="refused" role="alert">
          <p className="error-text">{t('external.refused', { file: target.label, why: answer.refused })}</p>
          <button type="button" className="pm-button" data-action="externalCancel" onClick={back}>{t('external.cancel')}</button>
        </div>
      );
    }
    const { total, lost, guessed, failed } = answer;
    return (
      <div className="external-relink" data-trial={lost.length > 0 ? 'lost' : 'found'}>
        <strong className="external-file">{target.label}</strong>
        <p className={lost.length > 0 ? 'warning-text' : 'ok-text'}>{lost.length > 0 ? t('external.someLost', { n: total, found: total - lost.length, lost: lost.length }) : t('external.allFound', { n: total })}</p>
        {lost.length > 0 && (
          <ul className="external-lost">
            {lost.map((l) => (
              <li key={`${l.featureId}:${l.entityId ?? ''}:${l.name}`}>{nameOf(l.featureId)}: <code>{l.name}</code></li>
            ))}
          </ul>
        )}
        {guessed > 0 && <p className="warning-text">{t('external.guessed', { n: guessed })}</p>}
        {failed.length > 0 && <p className="warning-text">{t('external.failed')} {failed.map((f) => nameOf(f.featureId)).join(t('cmd.listSeparator'))}</p>}
        {lost.length > 0 && <p className="hint">{t('external.lostNote')}</p>}
        <div className="external-actions">
          <button type="button" className="pm-button" data-action="externalApply" onClick={() => void store.relinkExternal(x.id, target).then((ok) => ok && close())}>
            {t(lost.length > 0 || failed.length > 0 ? 'external.applyAnyway' : 'external.apply')}
          </button>
          <button type="button" className="pm-button" data-action="externalCancel" onClick={back}>{t('external.cancel')}</button>
        </div>
      </div>
    );
  }
  const needle = filter.trim().toLowerCase();
  const found = (targets ?? []).filter((p) => `${p.label} ${p.file}`.toLowerCase().includes(needle));
  return (
    <div className="external-relink">
      <input type="search" value={filter} placeholder={t('external.search')} aria-label={t('external.search')} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      {targets === null ? <p className="muted">{t('external.searching')}</p> : found.length === 0 && <p className="muted">{t('external.noTargets')}</p>}
      <ul className="external-targets">
        {found.slice(0, LISTED).map((p) => (
          <li key={`${p.file}|${p.owner?.otherComponent ?? ''}`}>
            <button type="button" className="link" data-target={p.file} data-component={p.owner?.otherComponent} onClick={() => choose(p)}>{p.owner ? t('external.inAssembly', { label: p.label }) : p.label}</button>
          </li>
        ))}
      </ul>
      {found.length > LISTED && <p className="hint">{t('external.more', { n: found.length - LISTED })}</p>}
      <button type="button" className="pm-button" data-action="externalCancel" onClick={close}>{t('external.cancel')}</button>
    </div>
  );
}
