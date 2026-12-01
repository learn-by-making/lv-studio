/**
 * Listen → LV (LTL) as a shared page, in the four steps of the catalogue: the list
 * (a file, or the table on the block's input wire), the columns (column → field, with how sure the
 * detection was), the grouping (which columns must agree for two rows to be one position, where the
 * quantity comes from) and the preview of the positions the block gave in its last run.
 *
 * Built after the list card of the archived layout Standard (apps/standard/src/views/Sources.tsx, until
 * 26 Oct 2026). Every change is a store action — `loadList`/`adoptList`, `setListKind`,
 * `setListColumn`, `setListGroupBy`, `setListQuantity` — followed by a recalculation; the positions
 * come only out of the chain (`list2lv` in runners.ts). „LV aus Liste erzeugen“ (`generateFromListNow`)
 * is not offered: it wrote the project's LV past the chain, a second path.
 *
 * Known limit: the store holds one list per project, not one per block (`listTable`, `listMapping`,
 * `listSettings`); two „Listen → LV“ blocks share it, and the page says so.
 */
import { arrivedAt, type ListPayload, useStore } from '@lv-studio/app-state';
import { defaultGroupBy, kindById, LIST_KINDS, listColumns } from '@lv-studio/list-lv';
import type { ProposalResult } from '@lv-studio/module-api';
import { allBlocks } from '@lv-studio/workflow';
import { useMemo, useState } from 'react';
import { useDesign } from './design.js';
import { ensureBlock, importList, inputLoaded } from './motor.js';

const st = () => useStore.getState();
const SHOWN = 40;
const number = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 3 });
type TablePayload = Extract<ListPayload, { kind: 'table' }>;

/** The page; `block` is the report id of the „Listen → LV“ block it was opened for. */
export function ListToLvPage({ block }: { block?: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.trackPages.list;
  const root = useStore((s) => s.workflow);
  const outputs = useStore((s) => s.runReport?.outputs);
  const table = useStore((s) => s.listTable);
  const file = useStore((s) => s.listFile);
  const kindNow = useStore((s) => s.listKind);
  const mapping = useStore((s) => s.listMapping);
  const settings = useStore((s) => s.listSettings);
  const note = useStore((s) => s.listNote);
  const [unit, setUnit] = useState<string | null>(null);

  const wired = useMemo(
    () =>
      ((block ? (arrivedAt(root, outputs, block).list ?? []) : []) as ListPayload[]).filter(
        (p): p is TablePayload => p?.kind === 'table',
      ),
    [root, outputs, block],
  );
  const shared = useMemo(
    () => allBlocks(root).filter((b) => b.block.definition === 'list2lv').length,
    [root],
  );
  const generated = ((block ? outputs?.get(block)?.positions : undefined) ??
    []) as ProposalResult[];

  const again = () => void services.recalculate();
  const fromWire = async (p: TablePayload) => {
    st().adoptList(p.table, p.note);
    ensureBlock('list2lv');
    await inputLoaded({ kind: 'liste' });
    services.reportMessage(t.fromWireDone(p.note));
  };
  const sameHeader = (p: TablePayload) =>
    !!table && p.table.header.join('\u0000') === table.header.join('\u0000');

  const kind = kindNow ? (kindById(kindNow.id) ?? kindNow) : null;
  const free = table && kind ? listColumns(table.header, mapping, kind) : [];
  const mapped = (key: string) => mapping.some((m) => m.field === key);
  const candidates = kind
    ? [
        ...kind.fields
          .filter((f) => (f.role === 'property' || f.role === 'dimension') && mapped(f.key))
          .map((f) => ({ key: f.key, label: f.label })),
        ...free.map((c) => ({ key: c.key, label: c.column })),
      ]
    : [];
  const numeric = kind
    ? [
        ...kind.fields
          .filter((f) => f.role === 'dimension' && mapped(f.key))
          .map((f) => ({ key: f.key, label: f.label })),
        ...free.map((c) => ({ key: c.key, label: c.column })),
      ]
    : [];
  const groupBy = kind ? (settings.groupBy ?? defaultGroupBy(kind, free)) : [];
  const sample = (column: string) => {
    const i = table?.header.indexOf(column) ?? -1;
    const v = i < 0 ? undefined : table?.rows.find((r) => (r[i] ?? '').trim() !== '')?.[i];
    return v ?? '';
  };
  const proposals = generated.flatMap((r) => r.proposals);
  const titles = new Map(generated.flatMap((r) => r.titles).map((x) => [x.key, x.name]));
  const warnings = generated.flatMap((r) => r.warnings);

  return (
    <ui.Section title={t.title} lead={t.lead} data={{ 'data-ltl': file ?? '' }}>
      {shared > 1 ? <ui.Hint kind="meldung">{t.shared(shared)}</ui.Hint> : null}

      {/* 1 · Liste */}
      <div data-ltl-schritt="liste">
        <ui.Subheading>{t.steps.list}</ui.Subheading>
        {table && file ? (
          <p data-ltl-datei={file}>
            <span className={classes.strong}>{file}</span>
            {` · ${t.rows(table.rows.length)}`}
            {note ? (
              <span className={`${classes.quiet} ${classes.small}`}>{` · ${note}`}</span>
            ) : null}
          </p>
        ) : (
          <p className={classes.quiet}>{t.noList}</p>
        )}
        <ui.Row kind="aktionen">
          <ui.Button
            kind="haupt"
            data={{ 'data-ltl-laden': '' }}
            onClick={() => services.chooseFile('.xlsx,.xlsm,.csv', (f) => void importList(f))}
          >
            {t.load}
          </ui.Button>
          {wired.map((p, i) => (
            <ui.Button
              key={`${i}-${p.note}`}
              data={{ 'data-ltl-vom-eingang': String(i) }}
              disabled={sameHeader(p) && file === p.note}
              onClick={() => void fromWire(p)}
            >
              {t.fromWire(p.note || t.wireUnnamed)}
            </ui.Button>
          ))}
        </ui.Row>
        {wired.some((p) => table && !sameHeader(p)) ? (
          <p className={classes.warning}>{t.wireDiffers}</p>
        ) : null}
        {table && kind ? (
          <ui.Choice
            label={t.kind}
            name={`ltl-art-${block ?? ''}`}
            value={kind.id}
            options={LIST_KINDS.map((k) => ({ value: k.id, label: k.label }))}
            onChoice={(id) => {
              st().setListKind(id);
              again();
            }}
          />
        ) : null}
      </div>

      {table && kind ? (
        <>
          {/* 2 · Zuordnung */}
          <div data-ltl-schritt="zuordnung">
            <ui.Subheading>{t.steps.columns}</ui.Subheading>
            <p className={`${classes.quiet} ${classes.small}`}>{t.columnsLead}</p>
            <div data-ltl-spalten={mapping.length}>
              <ui.Table
                columns={[
                  { key: 'column', label: t.columns.column },
                  { key: 'sample', label: t.columns.sample },
                  { key: 'field', label: t.columns.field },
                  { key: 'confidence', label: t.columns.confidence },
                ]}
                rows={mapping.map((m) => ({
                  key: m.column,
                  cells: {
                    column: <span className={classes.strong}>{m.column}</span>,
                    sample: sample(m.column) || <span className={classes.quiet}>{t.empty}</span>,
                    field: (
                      <ui.Choice
                        label={t.fieldFor(m.column)}
                        name={`ltl-feld-${m.column}`}
                        value={m.field}
                        list
                        options={[
                          { value: '', label: t.freeColumn },
                          ...kind.fields.map((f) => ({ value: f.key, label: f.label })),
                        ]}
                        onChoice={(field) => {
                          st().setListColumn(m.column, field);
                          again();
                        }}
                      />
                    ),
                    confidence: (
                      <span data-ltl-guete={m.confidence}>
                        {t.confidence[m.confidence] ?? m.confidence}
                      </span>
                    ),
                  },
                }))}
              />
            </div>
          </div>

          {/* 3 · Gruppierung */}
          <div data-ltl-schritt="gruppierung">
            <ui.Subheading>{t.steps.grouping}</ui.Subheading>
            <p className={`${classes.quiet} ${classes.small}`}>
              {settings.groupBy === undefined
                ? t.groupDefault
                : settings.groupBy.length === 0
                  ? t.groupAllOne
                  : t.groupOwn}
            </p>
            {candidates.length === 0 ? (
              <p className={classes.quiet}>{t.noCandidates}</p>
            ) : (
              <div data-ltl-gleich={groupBy.join(',')}>
                <ui.Row kind="auswahl">
                  {candidates.map((c) => (
                    <ui.Tick
                      key={c.key}
                      label={c.label}
                      on={groupBy.includes(c.key)}
                      onSwitch={() => {
                        st().setListGroupBy(
                          groupBy.includes(c.key)
                            ? groupBy.filter((k) => k !== c.key)
                            : [...groupBy, c.key],
                        );
                        again();
                      }}
                    />
                  ))}
                </ui.Row>
              </div>
            )}
            {settings.groupBy !== undefined ? (
              <ui.Button
                data={{ 'data-ltl-gleich-zurueck': '' }}
                onClick={() => {
                  st().setListGroupBy(undefined);
                  again();
                }}
              >
                {t.groupReset}
              </ui.Button>
            ) : null}
            <ui.Choice
              label={t.quantity}
              name={`ltl-menge-${block ?? ''}`}
              value={settings.quantityBy ?? ''}
              list={numeric.length > 3}
              options={[
                { value: '', label: t.quantityRows },
                ...numeric.map((c) => ({ value: c.key, label: t.quantitySum(c.label) })),
              ]}
              onChoice={(key) => {
                st().setListQuantity(key === '' ? undefined : key, settings.unit);
                setUnit(null);
                again();
              }}
            />
            {settings.quantityBy ? (
              <ui.Input
                label={t.unit}
                placeholder={t.unitPlaceholder}
                value={unit ?? settings.unit ?? ''}
                onChange={setUnit}
                onDone={() => {
                  if (unit === null) return;
                  st().setListQuantity(settings.quantityBy, unit.trim());
                  setUnit(null);
                  again();
                }}
              />
            ) : null}
          </div>

          {/* 4 · Vorschau */}
          <div data-ltl-schritt="vorschau">
            <ui.Subheading>{t.steps.preview}</ui.Subheading>
            {proposals.length === 0 ? (
              <p className={classes.quiet}>{block ? t.noPreview : t.noBlock}</p>
            ) : (
              <>
                <p
                  className={`${classes.quiet} ${classes.small}`}
                  data-ltl-positionen={proposals.length}
                >
                  {t.previewCount(proposals.length)}
                  {proposals.length > SHOWN ? ` · ${t.shown(SHOWN)}` : ''}
                </p>
                <div data-ltl-vorschau="">
                  <ui.Table
                    columns={[
                      { key: 'title', label: t.columns.title },
                      { key: 'text', label: t.columns.text },
                      { key: 'quantity', label: t.columns.quantity, count: true },
                      { key: 'unit', label: t.columns.unit },
                    ]}
                    rows={proposals.slice(0, SHOWN).map((p) => ({
                      key: p.key,
                      cells: {
                        title: titles.get(p.titleKey) ?? p.titleKey,
                        text: p.shortText,
                        quantity: p.mengeFehlt ? (
                          <span className={classes.quiet}>{t.missing}</span>
                        ) : (
                          number(p.quantity)
                        ),
                        unit: p.unit || <span className={classes.quiet}>{t.missing}</span>,
                      },
                    }))}
                  />
                </div>
              </>
            )}
            {warnings.length > 0 ? (
              <ui.Expand title={t.warnings(warnings.length)}>
                <ul data-ltl-warnungen={warnings.length}>
                  {warnings.slice(0, SHOWN).map((w, i) => (
                    <li key={`${i}-${w.kind}`}>
                      {w.text} <span className={`${classes.quiet} ${classes.small}`}>{w.hint}</span>
                    </li>
                  ))}
                </ul>
              </ui.Expand>
            ) : null}
          </div>
        </>
      ) : null}
    </ui.Section>
  );
}
