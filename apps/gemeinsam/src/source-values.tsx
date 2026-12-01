/**
 * „Neue Quellwerte" (0025 §7) as a shared part (0055): what a new version of a source moved, per
 * title, confirmed per row, per title or all. Confirming only acknowledges — the values are
 * already in the LV, manual values stay and become conflicts in their row (the store's
 * `confirmQuellwerte`). Where the planner goes from here (jump to a row, close the comparison) is
 * the layout's, passed in.
 */
import { useStore } from '@lv-studio/app-state';
import type { SourceValueChange, SourceValueSelection } from '@lv-studio/core';
import { fmt } from '@lv-studio/lv-model';
import { type ReactNode, useState } from 'react';
import { useDesign } from './design.js';

export type SourceValueFieldChoice = SourceValueChange['field'] | 'all';

const FIELDS: readonly SourceValueFieldChoice[] = ['all', 'quantity', 'unit', 'shortText', 'longText', 'position'];

function show(v: string | number | null): string {
  if (v == null) return '—';
  return typeof v === 'number' ? fmt(v) : v.length > 60 ? `${v.slice(0, 59)}…` : v;
}

/** neu − vorher, with the share of the old value when there is one. */
export function sourceValueDifference(c: SourceValueChange): string {
  if (c.difference == null) return '';
  const d = c.difference;
  const pct = typeof c.before === 'number' && c.before ? ` (${d > 0 ? '+' : ''}${Math.round((d / c.before) * 100)} %)` : '';
  return `${d > 0 ? '+' : ''}${fmt(d)}${pct}`;
}

export function SourceValueComparison({
  startField = 'all',
  onOz,
  onEnd,
  empty,
}: {
  startField?: SourceValueFieldChoice;
  /** Jump to the row in the LV; without it the OZ is plain text. */
  onOz?: (key: string) => void;
  /** Close the comparison (Reiter's „Vergleich beenden"). */
  onEnd?: () => void;
  /** Shown when nothing is left to confirm; without it the part shows nothing then. */
  empty?: ReactNode;
}) {
  const q = useStore((s) => s.sourceValues);
  const titleNames = useStore((s) => s.project?.titles);
  const { ui, texts, services, classes } = useDesign();
  const t = texts.sourceValues;
  const [field, setField] = useState<SourceValueFieldChoice>(startField);
  const confirm = (selection: SourceValueSelection) => {
    const r = useStore.getState().confirmSourceValues(selection);
    if (!r.ok) {
      services.reportMessage(r.grund);
      return;
    }
    if (r.text) services.reportMessage(r.text);
    for (const m of r.meldungen ?? []) services.reportMessage(m);
  };
  if (q.open.length === 0) {
    return empty ? (
      <div data-quellwerte>
        <p className={classes.quiet}>{t.no}</p>
        {empty}
      </div>
    ) : null;
  }
  const shown = q.open.filter((c) => field === 'all' || c.field === field);
  const groups = [...new Set(shown.map((c) => c.title))].map((key) => ({
    key,
    name: titleNames?.find((x) => x.key === key)?.name ?? '',
    zeilen: shown.filter((c) => c.title === key),
  }));
  const fieldWord = (c: SourceValueChange) => (c.kind === 'neu' ? t.newPosition : c.kind === 'entfallen' ? t.omitted : t.fields[c.field]);
  return (
    <ui.Section title={`${t.title(q.open.length)}${q.file ? ` · ${t.from(q.file)}` : ''}`} lead={t.lead} data={{ 'data-quellwerte': '' }}>
      <ui.Row kind="aktionen">
        <ui.Choice label={t.fieldChoice} name="quellwerte-feld" value={field} options={FIELDS.map((f) => ({ value: f, label: t.fields[f] }))} onChoice={setField} />
        <span className={classes.quiet}>{t.count(shown.length)}</span>
        <ui.Button kind="haupt" onClick={() => confirm({ alle: true })}>
          {t.all}
        </ui.Button>
        {onEnd ? <ui.Button onClick={onEnd}>{t.end}</ui.Button> : null}
      </ui.Row>
      {shown.length === 0 ? <p className={classes.quiet}>{t.emptyField}</p> : null}
      {groups.map((g) => (
        <div key={g.key} data-quellwerte-titel={g.key}>
          <ui.Row kind="aktionen">
            <span className={classes.strong}>
              1.{g.key} {g.name}
            </span>
            <span className={classes.quiet}>{t.count(g.zeilen.length)}</span>
            <ui.Button onClick={() => confirm({ title: g.key })}>{t.confirmTitle}</ui.Button>
          </ui.Row>
          <ui.List
            columns={[
              { key: 'oz', label: t.columns.oz },
              { key: 'kurztext', label: t.columns.shortText },
              { key: 'feld', label: t.columns.field },
              { key: 'vorher', label: t.columns.before, count: true },
              { key: 'neu', label: t.columns.fresh, count: true },
              { key: 'differenz', label: t.columns.difference, count: true },
              { key: 'aktion', label: t.columns.action },
            ]}
            rows={g.zeilen.map((c) => ({
              key: `${c.key}-${c.field}`,
              cells: {
                oz: onOz ? <ui.Button onClick={() => onOz(c.key)}>{c.oz}</ui.Button> : c.oz,
                kurztext: c.shortText,
                feld: <span className={classes.quiet}>{fieldWord(c)}</span>,
                vorher: c.kind === 'neu' ? t.newPosition : <span className={classes.before}>{show(c.before)}</span>,
                neu: c.kind === 'entfallen' ? t.omitted : <span className={classes.after}>{show(c.next)}</span>,
                differenz: sourceValueDifference(c),
                aktion: <ui.Button onClick={() => confirm({ key: c.key, feld: c.field })}>{t.confirm}</ui.Button>,
              },
            }))}
          />
        </div>
      ))}
      <p className={`${classes.quiet} ${classes.small}`}>{t.hint}</p>
    </ui.Section>
  );
}
