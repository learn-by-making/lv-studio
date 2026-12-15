/**
 * „Liste“ as a shared page (KA2): the Listenart (it only proposes the standard columns), which rows
 * are the heading (one or two, two joined into one name per column), and the columns as a table in
 * the logic of a spreadsheet — „Spalte“, „Art“ (Text, Zahl with unit, ja/nein), „Werte“ — without
 * letters and row numbers. The program proposes, the planner confirms: a change is kept in the
 * block's config (`columns`, `listType`, `headerRows`) and the chain runs again. What a column is
 * read as decides the reader behind the block, never this page. NE13: below the columns the Legende
 * of a column (`ListeLegend`): its values with their counts and the full word of each.
 */
import {
  LIST_TYPE_NAME,
  type ListeOnWire,
  standardColumns,
  useStore,
} from '@lv-studio/app-state';
import {
  type ColumnChoice,
  type ColumnType,
  columnValues,
  COLUMN_TYPES,
  headingOf,
  isListe,
  LIST_TYPES,
  type ListType,
} from '@lv-studio/wandler';
import { blockAt } from '@lv-studio/workflow';
import { type ReactNode, useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { ListeLegend } from './liste-legend.js';

/** Up to this many different values a column shows them all. */
const FEW = 5;

const recordOf = (v: unknown): Record<string, ColumnChoice> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, ColumnChoice>) : {};

/** The page; `block` is the report id of the „Liste“ block it was opened for. */
export function ListePage({ block }: { block?: string }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.trackPages.liste;
  const report = useStore((s) => s.runReport);
  const config = useStore((s) => (block ? blockAt(s.workflow, block)?.config : undefined));
  const [names, setNames] = useState<Record<string, string>>({});
  const read = useMemo(
    () => ((block ? report?.outputs.get(block)?.list : undefined) ?? []).find((v): v is ListeOnWire => isListe(v)),
    [report, block],
  );
  if (!block)
    return (
      <p className={classes.quiet} title={t.noBlockTip}>
        {t.noBlock}
      </p>
    );
  const plainId = block.split('/').at(-1) as string;
  const skipped = report?.skipped.find((s) => s.id === block);
  const listType: ListType =
    typeof config?.listType === 'string' && (LIST_TYPES as readonly string[]).includes(config.listType)
      ? (config.listType as ListType)
      : 'andere';
  const headerRows = config?.headerRows === 2 ? '2' : '1';
  const choices = recordOf(config?.columns);

  const write = (patch: Record<string, unknown>) => {
    useStore.getState().setBlockConfig(plainId, patch);
    void services.recalculate();
  };
  const choose = (key: string, change: ColumnChoice) =>
    write({ columns: { ...choices, [key]: { ...choices[key], ...change } } });
  const confirmAll = () => {
    if (!read) return;
    const all: Record<string, ColumnChoice> = { ...choices };
    for (const s of read.spalten) {
      all[s.key] = { ...all[s.key], type: s.type, ...(s.einheit ? { einheit: s.einheit } : {}) };
    }
    write({ columns: all });
  };

  const standard = standardColumns(listType);
  const fromProject = read?.read !== undefined;
  const c = t.columns;
  const rows: { key: string; cells: Record<string, ReactNode> }[] = (read?.spalten ?? []).map((s) => {
    const values = columnValues(read as ListeOnWire, s.key);
    const counts = values.distinct.map((v) => t.valueCount(v.value, v.count));
    if (values.empty > 0) counts.push(t.emptyCells(values.empty));
    const shown =
      values.distinct.length === 0
        ? t.empty
        : values.distinct.length <= FEW
          ? values.distinct.map((v) => v.value).join(', ')
          : t.values(values.distinct.length, values.distinct[0]?.value ?? '');
    const match = standard.find((m) => m.matches(headingOf(s)));
    return {
      key: s.key,
      cells: {
        name: (
          <ui.Input
            label={t.columnName(s.label)}
            value={names[s.key] ?? s.label}
            onChange={(v) => setNames({ ...names, [s.key]: v })}
            onDone={() => {
              const v = (names[s.key] ?? s.label).trim();
              if (v !== '' && v !== s.label) choose(s.key, { label: v });
            }}
          />
        ),
        type: (
          <ui.Row kind="auswahl">
            <ui.Choice<ColumnType>
              label={t.columnType(s.label)}
              name={`liste-art-${s.key}`}
              value={s.type}
              options={COLUMN_TYPES.map((v) => ({ value: v, label: t.types[v] ?? v }))}
              onChoice={(v) => choose(s.key, { type: v })}
            />
            {s.type === 'zahl' ? (
              <ui.Input
                label={t.columnUnit(s.label)}
                value={s.einheit ?? ''}
                onChange={(v) => choose(s.key, { einheit: v })}
              />
            ) : null}
          </ui.Row>
        ),
        values: (
          <span title={counts.join('\n')} data-liste-werte={s.key}>
            {shown}
            {match ? <span className={classes.quiet}> · {match.name}</span> : null}
          </span>
        ),
        state: (
          <span className={s.confirmed ? classes.strong : classes.quiet} data-liste-stand={s.confirmed ? 'bestaetigt' : 'vorgeschlagen'}>
            {s.confirmed ? t.confirmed : t.proposed}
          </span>
        ),
      },
    };
  });

  return (
    // No title of its own (NF5a, Befund 20): „Liste“ stands in the window's head already.
    <div data-liste={block}>
      <ui.Row kind="auswahl">
        <ui.Choice<ListType>
          label={t.listType}
          tip={t.listTypeTip}
          name="liste-art"
          value={listType}
          options={LIST_TYPES.map((v) => ({ value: v, label: LIST_TYPE_NAME[v] }))}
          onChoice={(v) => write({ listType: v })}
        />
        <ui.Choice<'1' | '2'>
          label={t.headerRows}
          name="liste-kopfzeilen"
          value={headerRows}
          options={[
            { value: '1', label: t.headerRowsOne },
            { value: '2', label: t.headerRowsTwo },
          ]}
          onChoice={(v) => write({ headerRows: v === '2' ? 2 : 1 })}
        />
      </ui.Row>
      {skipped ? (
        <p data-liste-refused="">
          <span className={classes.strong}>{t.refused}</span> {skipped.reason}
        </p>
      ) : null}
      {!skipped && !read ? (
        <p className={classes.quiet} title={t.notRunTip}>
          {t.notRun}
        </p>
      ) : null}
      {read ? (
        <>
          <p data-liste-count="">
            {t.count(read.zeilen.length, read.spalten.length, read.name)}
            {fromProject ? (
              <span className={classes.quiet} title={t.fromProjectTip}>
                {` · ${t.fromProject}`}
              </span>
            ) : null}
          </p>
          <ui.Subheading>{t.standard}</ui.Subheading>
          {standard.length === 0 ? (
            <p className={classes.quiet} title={t.noStandardTip}>
              {t.noStandard}
            </p>
          ) : (
            <p data-liste-standard="">
              {standard
                .map((m) => {
                  const found = read.spalten.find((s) => m.matches(headingOf(s)));
                  return found ? t.standardFound(m.name, found.label) : t.standardMissing(m.name);
                })
                .join(' · ')}
            </p>
          )}
          {read.spalten.length > 0 ? (
            <div data-liste-spalten="">
              <ui.Table
                columns={[
                  { key: 'name', label: c.name },
                  { key: 'type', label: c.type },
                  { key: 'values', label: c.values },
                  { key: 'state', label: c.state },
                ]}
                rows={rows}
              />
              <ui.Row kind="aktionen">
                <ui.Button kind="link" onClick={confirmAll} data={{ 'data-liste-bestaetigen': '' }}>
                  {t.confirm}
                </ui.Button>
              </ui.Row>
            </div>
          ) : null}
          {read.spalten.length > 0 ? <ListeLegend block={block} read={read} config={config ?? {}} /> : null}
          {read.hinweise.length > 0 ? (
            <>
              <ui.Subheading>{t.notesHeading(read.hinweise.length)}</ui.Subheading>
              <ul data-liste-hinweise="">
                {read.hinweise.map((h, i) => (
                  <li key={`${i}:${h}`}>{h}</li>
                ))}
              </ul>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
