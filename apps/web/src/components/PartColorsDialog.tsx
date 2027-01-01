import { useEffect, useRef, useState } from 'react';
import { t } from '@3db/i18n';
import { partColorsIn, relativePath } from '@3db/model';
import { store, useStore } from '../state/store';
import { Frame } from './ParametersDialogs';

/** What a part without a chosen color starts from in the color picker: the grey bodies are drawn in. */
const UNSET = '#bcc3cc';

/**
 * A color swatch that reports the color once, when the picker is closed. React's `onChange` of a color input is the browser's `input` event, which comes for
 * every color the pointer passes over: each would be an undo step.
 */
function ColorInput({ value, label, onPick }: { value: string; label: string; onPick: (color: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [color, setColor] = useState(value);
  const pick = useRef(onPick);
  pick.current = onPick;
  useEffect(() => setColor(value), [value]);
  useEffect(() => {
    const el = input.current!;
    const chosen = () => pick.current(el.value);
    el.addEventListener('change', chosen);
    return () => el.removeEventListener('change', chosen);
  }, []);
  return <input ref={input} type="color" aria-label={label} title={label} value={color} onChange={(e) => setColor(e.target.value)} />;
}

/** 外觀 of an assembly (ADR 0334): every part file it uses, those inside sub-assemblies too, each with the color chosen for it here. */
export function PartColorsDialog() {
  const open = useStore((s) => s.dialog === 'appearance' && s.active === 'assembly' && !s.editingPart);
  const asm = useStore((s) => s.asm);
  const chosenRow = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (open) chosenRow.current?.scrollIntoView({ block: 'nearest' });
  }, [open]);
  if (!open || !asm) return null;
  // one row a part file, in the order the parts come in the assembly
  const rows = new Map<string, { count: number; selected: boolean }>();
  for (const leaf of store.assembly?.leaves() ?? []) {
    if (leaf.file === undefined) continue;
    const row = rows.get(leaf.file) ?? { count: 0, selected: false };
    row.count++;
    row.selected ||= asm.selectedComponents.includes(leaf.top) || asm.selected === leaf.top;
    rows.set(leaf.file, row);
  }
  const colorOf = partColorsIn(asm.doc, asm.folder);
  const colored = [...rows.keys()].filter((file) => colorOf(file) !== null);
  const set = (files: string[], color: string | null) => store.assembly?.execute({ type: 'setPartColors', colors: files.map((file) => ({ path: relativePath(asm.folder, file), color })) });
  const first = [...rows].find(([, row]) => row.selected)?.[0];
  return (
    <Frame title={t('partColors.title')} hint={t('partColors.hint')} className="part-colors">
      <table className="eq-table">
        <thead>
          <tr>
            <th>{t('appearance.color')}</th>
            <th>{t('partColors.part')}</th>
            <th>{t('partColors.count')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.size === 0 && (
            <tr>
              <td className="muted" colSpan={4}>{t('partColors.none')}</td>
            </tr>
          )}
          {[...rows].map(([file, row]) => {
            const path = relativePath(asm.folder, file);
            const color = colorOf(file);
            return (
              <tr key={file} ref={file === first ? chosenRow : undefined} data-part-color={path} className={row.selected ? 'selected' : undefined}>
                <td>
                  <ColorInput value={color ?? UNSET} label={t('partColors.pick', { part: path })} onPick={(c) => set([file], c)} /> <span className="muted">{color ?? t('partColors.unset')}</span>
                </td>
                <td>{path}</td>
                <td>{row.count}</td>
                <td>
                  {color !== null && (
                    <button title={t('appearance.remove')} aria-label={t('partColors.removeOf', { part: path })} onClick={() => set([file], null)}>
                      ✕
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="modal-actions">
        <button disabled={colored.length === 0} onClick={() => set(colored, null)}>{t('partColors.removeAll')}</button>
      </div>
    </Frame>
  );
}
