/**
 * The window „Markierungen“: every marking of the open PDF as a row — Typ · Betreff · Ebene · Messung · Höhe ·
 * Ergebnis, then the planner's own columns — with a filter by Ebene, the sums per Betreff and unit, and the exports
 * (Excel, CSV, the PDF with markings, PW8, the report, PW9); under the list the PDF's own drawings („aus der PDF“,
 * read only, each to take over: `PlanForeign`). A row chosen here is chosen on the plan and in „Eigenschaften“ (one
 * selection, the session's); Delete removes it (undo brings it back).
 *
 * PF (13 Dec 2026): no Status and no LV-Position for now (the OZ shift during a takeoff), so no Aufmaß (DA11), which
 * needs an OZ per row. The height is typed in the row: a Länge, Polylinie or Umfang with a height gives a wall area
 * (m²), a Fläche a volume (m³), shown under „Ergebnis“ — without a height none, never 0. The planner's own columns are
 * added („+ Text“, „+ Zahl“), named and removed in the list's head, and their cells typed in the row; a formula's
 * cell is calculated. „Spalten“ keeps every kind (Auswahl and Formel with their options and formula) and the order.
 *
 * A switch in the bar shows instead „Summen“ (the shown markings grouped by Betreff, Raum, Ebene or Seite,
 * `groupSums` in plaene; Excel and CSV of them) or „Spalten“ (the planner's own columns: add, name, order, remove;
 * options, formula, unit).
 *
 * A shared part: no class, no colour, no word of its own. The chosen row is marked by `aria-selected`
 * and drawn with a line at its left and its ground, a missing value by the word „ohne Menge“.
 */
import {
  COLUMN_KINDS,
  type ColumnKind,
  cellText,
  type ColumnCell,
  columnNameProblem,
  columnTable,
  formulaNames,
  formulaProblems,
  GROUP_BYS,
  type GroupBy,
  germanNumber,
  groupSums,
  groupSumsCsv,
  groupSumsXlsx,
  groupSumText,
  KIND_WORD,
  type MarkColour,
  type MarkupColumn,
  type MarkupRow,
  markupRows,
  markupSums,
  markupsCsv,
  markupsXlsx,
  readGermanNumber,
  rowValueText,
  sumSources,
  takesHeight,
} from '@lv-studio/plaene';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { columnDrag, fixedTableWidth, startColumnDrag } from '../../controls/column-drag.js';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import { Bar, Button, FieldGroup, Fields, Field, FieldText, Note, Segments } from '../../controls/kit.js';
import { ColourSwatches } from './colour-swatches.js';
import { Explain } from './explain.js';
import { PlanForeign, PlanPdfOut } from './pdf-out.js';
import { FilterSign } from './signs.js';
import { PlanReport } from './report.js';
import { type MarkingFilter, type MarkingsView, type PlanSession, type PlanState, passesFilter, usePlan } from './session.js';

const VIEWS: readonly MarkingsView[] = ['liste', 'summen', 'spalten'];

/** The kinds of column the list's head adds at once; Auswahl and Formel need their options or formula („Spalten“). */
const QUICK_COLUMNS: readonly ColumnKind[] = ['text', 'zahl'];

/** The marking layers in use, in the order they first appear (`''` = without a layer). */
export function layersOf(rows: readonly { ebene?: string }[]): string[] {
  return [...new Set(rows.map((r) => r.ebene ?? ''))];
}

/** The rows of the list now: every marking, then the filter; and the planner's columns. */
function useRows(session: PlanSession) {
  const history = usePlan(session, (s) => s.history) as PlanState['history'];
  const filter = usePlan(session, (s) => s.filter) as MarkingFilter;
  const all = markupRows(history.present.markups, history.present.calibrations, history.present.regions);
  const colours = new Map(history.present.markups.map((m) => [m.id, m.farbe ?? null]));
  return { all, shown: all.filter((z) => passesFilter(z, filter)), filter, columns: history.present.columns ?? [], colours };
}

/** The count in the window's head: „7“, or „3 von 7“ while a filter holds some back. */
export function PlanMarkingsCount({ session }: { session: PlanSession }) {
  const { texts } = useDesign();
  const { all, shown } = useRows(session);
  return <span data-plan-markings-count="">{texts.planviewer.markingsCount(shown.length, all.length)}</span>;
}

/** The filter's switch in the window's head (the funnel); pressed while the filter row is open or holds rows back. */
export function PlanMarkingsFilterButton({ session }: { session: PlanSession }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const open = usePlan(session, (s) => s.filterOpen) as boolean;
  const filter = usePlan(session, (s) => s.filter) as MarkingFilter;
  const active = filter.layer !== null;
  return (
    <button
      type="button"
      data-plan-filter-switch={active ? 'aktiv' : ''}
      aria-pressed={open || active}
      aria-expanded={open}
      aria-label={t.filter}
      title={t.filterTip(open)}
      onClick={() => session.set({ filterOpen: !open })}
    >
      <FilterSign />
    </button>
  );
}

export interface PlanMarkingsProps {
  session: PlanSession;
}

/* ---------- the columns' widths (14 Dec 2026: movable lines between the columns, as in the Offene Punkte) ---------- */

/**
 * The start width of a column of the list in px, by its key; Betreff and the planner's own columns have none: they
 * share what is left until their line is dragged (the Offene Punkte's rule, `column-drag.ts`).
 */
export const MARKING_COL_WIDTH: Readonly<Record<string, number>> = { typ: 80, ebene: 110, messung: 92, hoehe: 70, ergebnis: 92, farbe: 124 };
/** The least width a drag leaves a column. */
export const MARKING_WIDTH_LEAST = 40;
/** The least width a column that shares what is left keeps (the list rolls sideways instead). */
const MARKING_FLEX_LEAST = 120;

/** The widths dragged in this session, per column key: kept while the tool is open, for every PDF; never in the marking file. */
const draggedWidths: Partial<Record<string, number>> = {};

/** Forget the widths dragged in this session (a test starts from the layout's widths). */
export function resetMarkingWidths(): void {
  for (const k of Object.keys(draggedWidths)) delete draggedWidths[k];
}

/** An own column's key for its width. */
const ownWidthKey = (id: string): string => `eigene:${id}`;

/**
 * The widths of the list's columns (`order`, by key): the layout's start widths, the ones dragged in this session, and
 * while a line is dragged the widths it sets; `widthsAt` measures the columns as drawn when a line is pressed.
 */
function useListWidths(order: readonly string[]) {
  const [widths, setWidths] = useState<Partial<Record<string, number>>>(() => ({ ...draggedWidths }));
  const [drag, setDrag] = useState<Record<string, number> | null>(null);
  const shown: Partial<Record<string, number>> = drag ? { ...widths, ...drag } : widths;
  const widthOf = (key: string): number | undefined => shown[key] ?? MARKING_COL_WIDTH[key];
  const keep = (patch: Record<string, number>) => {
    Object.assign(draggedWidths, patch);
    setWidths((x) => ({ ...x, ...patch }));
  };
  const reset = (key: string) => {
    delete draggedWidths[key];
    setWidths((x) => {
      const next = { ...x };
      delete next[key];
      return next;
    });
  };
  const widthsAt = (key: string) => (th: HTMLElement | null) => {
    const heads = th?.parentElement ? ([...th.parentElement.children] as HTMLElement[]) : [];
    const start: Record<string, number> = {};
    order.forEach((k, i) => {
      start[k] = heads[i]?.getBoundingClientRect().width || widthOf(k) || MARKING_FLEX_LEAST;
    });
    const flexible = order.filter((k) => widthOf(k) === undefined);
    return (dx: number) => columnDrag({ order, start, flexible, key, dx, least: MARKING_WIDTH_LEAST });
  };
  // the columns without a width share what is left, each at least MARKING_FLEX_LEAST; with none left to share, the
  // list is as wide as its columns (no room spread over them, so the dragged line stays under the pointer)
  const least = order.reduce((sum, k) => sum + (widthOf(k) ?? MARKING_FLEX_LEAST), 0);
  const table = fixedTableWidth(order.map(widthOf));
  return { widthOf, widthsAt, setDrag, keep, reset, least, table };
}

/**
 * The line at the right of a column's head: dragged, it sets the column's width (the line stays under the pointer,
 * Escape gives the widths back: `startColumnDrag`); the arrows move it by 10 px; a double-click gives the column its
 * start width again. Drawn as the Offene Punkte's (`data-xl-grip`).
 */
function WidthGrip({ col, label, now, widthsAt, onDrag, onKeep, onReset }: { col: string; label: string; now: number; widthsAt: (th: HTMLElement | null) => (dx: number) => Record<string, number>; onDrag: (w: Record<string, number> | null) => void; onKeep: (w: Record<string, number>) => void; onReset: () => void }) {
  return (
    <span
      data-xl-grip={col}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={now}
      aria-valuemin={MARKING_WIDTH_LEAST}
      title={label}
      tabIndex={0}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => {
        const at = widthsAt(e.currentTarget.parentElement);
        startColumnDrag(e, {
          move: (dx) => onDrag(at(dx)),
          end: (dx) => {
            onDrag(null);
            onKeep(at(dx));
          },
          cancel: () => onDrag(null),
        });
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onReset();
      }}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0;
        if (step === 0) return;
        e.preventDefault();
        e.stopPropagation();
        onKeep(widthsAt(e.currentTarget.parentElement)(step));
      }}
    />
  );
}

/** A key in a field of a row is the field's: the row neither removes nor moves on it. */
const inField = (e: KeyboardEvent): boolean => {
  const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
  return tag === 'input' || tag === 'select' || tag === 'textarea';
};

export function PlanMarkings({ session }: PlanMarkingsProps) {
  const { texts, services } = useDesign();
  const t = texts.planviewer;
  const { all, shown, filter, columns, colours } = useRows(session);
  const selected = usePlan(session, (s) => s.selected) ?? null;
  const filterOpen = usePlan(session, (s) => s.filterOpen) as boolean;
  const view = (usePlan(session, (s) => s.markingsView) ?? 'liste') as MarkingsView;
  // the column just added from the list's head: its name field takes the focus
  const [added, setAdded] = useState<string | null>(null);
  const sums = markupSums(shown).filter((s) => s.zeilen > 1 || s.ohneWert > 0);
  const layers = layersOf(all);
  const base = session.name.replace(/\.pdf$/i, '');
  const cells = columnTable(shown, columns);
  const heights = shown.some((z) => takesHeight(z.art));
  // the list's columns in their order: key (for the width), name (for the line's label), head, its attributes
  const heads: { key: string; name: string; content: ReactNode; data?: Readonly<Record<`data-${string}`, string>> }[] = [
    { key: 'typ', name: t.columns.kind, content: t.columns.kind },
    { key: 'betreff', name: t.columns.subject, content: t.columns.subject },
    { key: 'ebene', name: t.columns.layer, content: t.columns.layer },
    { key: 'messung', name: t.columns.measure, content: t.columns.measure },
    ...(heights
      ? [
          {
            key: 'hoehe',
            name: t.columns.height,
            content: (
              <>
                {t.columns.height}
                <Explain text={t.heightHint} />
              </>
            ),
            data: { 'data-plan-height-column': '' },
          },
          {
            key: 'ergebnis',
            name: t.columns.result,
            content: (
              <>
                {t.columns.result}
                <Explain text={t.resultTip} />
              </>
            ),
            data: { 'data-plan-result-column': '' },
          },
        ]
      : []),
    { key: 'farbe', name: t.lookField.colour, content: t.lookField.colour, data: { 'data-plan-colour-column': '' } },
    ...columns.map((c) => ({ key: ownWidthKey(c.id), name: c.name, content: <ColumnHead session={session} columns={columns} c={c} focus={c.id === added} />, data: { 'data-plan-own-column': c.id } })),
  ];
  const sizes = useListWidths(heads.map((h) => h.key));

  const exportAs = (w: 'xlsx' | 'csv') => {
    if (w === 'xlsx') download(`${base}_Markups.xlsx`, markupsXlsx(shown, session.name, columns), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    else download(`${base}_Markups.csv`, markupsCsv(shown, columns), 'text/csv;charset=utf-8');
  };

  const key = (e: KeyboardEvent<HTMLTableRowElement>, id: string, i: number) => {
    if (inField(e)) return;
    if (e.key === 'Delete') {
      e.preventDefault();
      const name = all.find((z) => z.id === id)?.bezeichnung ?? '';
      session.remove(id);
      services.reportMessage(t.removed(name));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = shown[i + (e.key === 'ArrowDown' ? 1 : -1)];
      if (next) {
        session.select(next.id);
        const row = e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-plan-row="${next.id}"]`);
        row?.focus();
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      session.select(id);
    }
  };

  return (
    <div data-plan-markings="">
      {filterOpen ? (
        <Bar data={{ 'data-plan-filter': '' }}>
          <label data-plan-input="">
            <span>{t.columns.layer}</span>
            <select aria-label={t.columns.layer} value={filter.layer === null ? '*' : `=${filter.layer}`} onChange={(e) => session.set({ filter: { layer: e.target.value === '*' ? null : e.target.value.slice(1) } })}>
              <option value="*">{t.allLayers}</option>
              {layers.map((l) => (
                <option key={l} value={`=${l}`}>
                  {l === '' ? t.noLayer : l}
                </option>
              ))}
            </select>
          </label>
        </Bar>
      ) : null}
      {view === 'summen' ? (
        <PlanSums session={session} shown={shown} columns={columns} />
      ) : view === 'spalten' ? (
        <PlanColumns session={session} columns={columns} />
      ) : (
        <>
          <Bar data={{ 'data-plan-exports': '' }}>
            <ViewSwitch session={session} view={view} />
            {QUICK_COLUMNS.map((k) => (
              <Button key={k} small label={t.addColumnTip(t.columnKind[k])} onClick={() => setAdded(session.addColumn(k))} data={{ 'data-plan-add-column': k, 'data-plan-add-column-in': 'liste' }}>
                {t.addColumn(t.columnKind[k])}
              </Button>
            ))}
            <span data-plan-exports-label="" />
            {(['xlsx', 'csv'] as const).map((w) => (
              <Button key={w} small disabled={shown.length === 0} label={`${t.exportTip}: ${w === 'xlsx' ? t.excel : t.csv}`} onClick={() => exportAs(w)} data={{ 'data-plan-export': w }}>
                {w === 'xlsx' ? t.excel : t.csv}
              </Button>
            ))}
            <PlanPdfOut session={session} />
            <PlanReport session={session} kind="markierungen" />
          </Bar>
          {all.length === 0 ? (
            <Note>
              {t.noMarkings}
              <Explain text={t.noMarkingsTip} />
            </Note>
          ) : shown.length === 0 ? (
            <Note>{t.noneFiltered}</Note>
          ) : null}
          {shown.length > 0 ? (
            <table data-plan-list="" aria-label={t.markings} style={{ minWidth: sizes.least, ...(sizes.table === null ? {} : { width: sizes.table }) }}>
              <colgroup>
                {heads.map((h) => {
                  const w = sizes.widthOf(h.key);
                  return <col key={h.key} style={w === undefined ? undefined : { width: w }} />;
                })}
              </colgroup>
              <thead>
                <tr>
                  {heads.map((h, i) => (
                    <th key={h.key} scope="col" {...h.data}>
                      {h.content}
                      {i < heads.length - 1 ? (
                        <WidthGrip
                          col={h.key}
                          label={t.columnWidthOf(h.name)}
                          now={sizes.widthOf(h.key) ?? MARKING_FLEX_LEAST}
                          widthsAt={sizes.widthsAt(h.key)}
                          onDrag={sizes.setDrag}
                          onKeep={sizes.keep}
                          onReset={() => sizes.reset(h.key)}
                        />
                      ) : null}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((z, i) => {
                  const measured = z.grundmass ?? z;
                  const value = rowValueText(measured);
                  return (
                    <tr
                      key={z.id}
                      data-plan-row={z.id}
                      aria-selected={z.id === selected}
                      tabIndex={z.id === selected || (selected === null && i === 0) ? 0 : -1}
                      onClick={() => session.select(z.id)}
                      onKeyDown={(e) => key(e, z.id, i)}
                    >
                      <td data-plan-cell="typ">{KIND_WORD[z.art]}</td>
                      <td data-plan-cell="betreff" title={`${z.bezeichnung} · ${t.pageShort(z.seite)}`}>
                        {z.bezeichnung}
                      </td>
                      <td data-plan-cell="ebene">{z.ebene || t.noValue}</td>
                      <td data-plan-cell="messung" title={measured.grund ?? measured.formel}>
                        {value ?? (measured.einheit === '' ? t.noValue : <span data-plan-missing="">{t.withoutQuantity}</span>)}
                      </td>
                      {heights ? (
                        <>
                          <td data-plan-cell="hoehe">{takesHeight(z.art) ? <HeightCell session={session} id={z.id} subject={z.bezeichnung} value={z.hoehe} /> : null}</td>
                          <td data-plan-cell="ergebnis" title={z.abgeleitet ? (z.abgeleitet.grund ?? z.abgeleitet.formel) : undefined}>
                            <ResultCell z={z} />
                          </td>
                        </>
                      ) : null}
                      <td data-plan-cell="farbe">
                        <ColourCell session={session} id={z.id} subject={z.bezeichnung} colour={colours.get(z.id) ?? null} />
                      </td>
                      {(cells[i] ?? []).map((cell, k) => (
                        <OwnCell key={cell.id} session={session} id={z.id} subject={z.bezeichnung} column={columns[k] as MarkupColumn} cell={cell} />
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : null}
          {sums.length > 0 ? (
            <div data-plan-sums="" role="group" aria-label={t.sums}>
              {sums.map((s) => (
                <span key={`${s.bezeichnung}|${s.einheit}`} data-plan-sum="">
                  <b>{s.bezeichnung}</b>
                  {/* a sum of rows that all lack their value is missing, not 0 */}
                  {s.zeilen > s.ohneWert ? ` · ${t.sum(`${germanNumber(s.summe, s.einheit === 'St' ? 0 : 2)} ${s.einheit}`)}` : ''}
                  {s.ohneWert > 0 ? <span data-plan-missing="">{` · ${s.ohneWert} ${t.withoutQuantity}`}</span> : null}
                </span>
              ))}
            </div>
          ) : null}
          <PlanForeign session={session} window="markierungen" />
        </>
      )}
    </div>
  );
}

/** What the height makes of a row's measurement (a wall area, a volume); nothing for a kind without a height. Without a height: none, never 0. */
function ResultCell({ z }: { z: MarkupRow }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  if (!z.abgeleitet) return null;
  if (z.hoehe === null) return <>{t.noValue}</>;
  return <>{rowValueText(z.abgeleitet) ?? <span data-plan-missing="">{t.withoutQuantity}</span>}</>;
}

/** A number as a field shows it: with a decimal comma; none is empty. */
const numberText = (v: number | null): string => (v === null ? '' : String(v).replace('.', ','));

/**
 * A number typed in a cell (German, decimal comma): handed on at each keystroke; empty or not a number is none, never
 * 0 — a text that is no number stays as typed, marked and said in its tooltip. Undo from outside: the field follows.
 */
function NumberInput({ label, value, onValue, data }: { label: string; value: number | null; onValue: (v: number | null) => void; data: Readonly<Record<`data-${string}`, string>> }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const [text, setText] = useState(() => numberText(value));
  useEffect(() => {
    setText((now) => (readGermanNumber(now) === value ? now : numberText(value)));
  }, [value]);
  const wrong = text.trim() !== '' && readGermanNumber(text) === null;
  return (
    <input
      aria-label={label}
      value={text}
      inputMode="decimal"
      aria-invalid={wrong || undefined}
      title={wrong ? t.notANumber(text.trim()) : undefined}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        setText(e.target.value);
        onValue(readGermanNumber(e.target.value));
      }}
      {...data}
    />
  );
}

/**
 * A marking's colour chosen in its row (PF, finding 9): a name of the page's palette or „Standard“ (the layout's colour
 * of markings), shown as swatches (14 Dec 2026). The colour is never the only sign: the row keeps its Betreff, the plan
 * its label, each swatch its word.
 */
function ColourCell({ session, id, subject, colour }: { session: PlanSession; id: string; subject: string; colour: MarkColour | null }) {
  const { texts } = useDesign();
  return <ColourSwatches label={texts.planviewer.colourOf(subject)} value={colour} onChoose={(c) => session.setColour(id, c)} data={{ 'data-plan-colour-input': id }} />;
}

/** The height of a Länge, Polylinie, Umfang or Fläche, typed in its row (metres). */
function HeightCell({ session, id, subject, value }: { session: PlanSession; id: string; subject: string; value: number | null }) {
  const { texts } = useDesign();
  return <NumberInput label={texts.planviewer.heightOf(subject)} value={value} onValue={(v) => session.setMeasure(id, v)} data={{ 'data-plan-height-input': id }} />;
}

/**
 * One cell of the planner's own columns in the list: a text or a number typed in it, an option chosen in it, or for a
 * formula its value — or „ohne Wert“ and why.
 */
function OwnCell({ session, id, subject, column, cell }: { session: PlanSession; id: string; subject: string; column: MarkupColumn; cell: ColumnCell }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const label = t.cellOf(column.name, subject);
  const data = { 'data-plan-cell': 'eigene', 'data-plan-own-cell': cell.id } as const;
  if (column.art === 'text') {
    return (
      <td {...data}>
        <input aria-label={label} value={typeof cell.wert === 'string' ? cell.wert : ''} onClick={(e) => e.stopPropagation()} onChange={(e) => session.setValue(id, column.id, e.target.value)} data-plan-own-input={column.id} />
      </td>
    );
  }
  if (column.art === 'zahl') {
    return (
      <td {...data}>
        <NumberInput label={label} value={typeof cell.wert === 'number' ? cell.wert : null} onValue={(v) => session.setValue(id, column.id, v)} data={{ 'data-plan-own-input': column.id }} />
      </td>
    );
  }
  if (column.art === 'auswahl') {
    const options = column.optionen ?? [];
    const chosen = typeof cell.wert === 'string' ? cell.wert : '';
    const list = chosen !== '' && !options.includes(chosen) ? [...options, chosen] : options;
    return (
      <td {...data} title={cell.fremd ? t.notInOptions(chosen) : undefined}>
        <select aria-label={label} value={chosen} onClick={(e) => e.stopPropagation()} onChange={(e) => session.setValue(id, column.id, e.target.value === '' ? null : e.target.value)} data-plan-own-input={column.id}>
          <option value="">{t.noChoice}</option>
          {list.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      </td>
    );
  }
  const text = cellText(cell);
  return (
    <td {...data} title={cell.grund ?? (cell.formel || undefined)}>
      {text ?? <span data-plan-missing="">{t.withoutValue}</span>}
    </td>
  );
}

/** An own column's head in the list: its name to change in place, and × to remove it (undo brings it back with its values). */
function ColumnHead({ session, columns, c, focus }: { session: PlanSession; columns: readonly MarkupColumn[]; c: MarkupColumn; focus: boolean }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const [name, setName] = useState(c.name);
  const field = useRef<HTMLInputElement>(null);
  const problem = columnNameProblem(columns, name, c.id);
  // undo and redo, or „Spalten“, rename it from outside: the field follows (a name that cannot be yet stays as typed)
  useEffect(() => {
    setName((now) => (columnNameProblem(columns, now, c.id) === null && now.trim() !== c.name ? c.name : now));
  }, [c.name, c.id, columns]);
  useEffect(() => {
    if (focus) field.current?.select();
  }, [focus]);
  return (
    <span data-plan-column-head="">
      <input
        ref={field}
        aria-label={t.columnNameOf(c.name)}
        value={name}
        aria-invalid={problem ? true : undefined}
        title={problem ?? (c.einheit?.trim() ? `${c.name} (${c.einheit.trim()})` : c.name)}
        onChange={(e) => {
          setName(e.target.value);
          session.renameColumn(c.id, e.target.value);
        }}
        data-plan-column-name={c.id}
      />
      <button type="button" aria-label={t.removeColumnTip(c.name)} title={t.removeColumnTip(c.name)} onClick={() => session.removeColumn(c.id)} data-plan-column-remove="">
        {t.removeSign}
      </button>
    </span>
  );
}

/** The switch „Liste · Summen · Spalten“ at the start of the window's bar. */
function ViewSwitch({ session, view }: { session: PlanSession; view: MarkingsView }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  return (
    <Segments
      label={t.markingsView}
      value={view}
      options={VIEWS.map((v) => [v, t.markingsViews[v] ?? v] as const)}
      onChoose={(v: MarkingsView) => session.set({ markingsView: v })}
      each="data-plan-view"
      data={{ 'data-tip-anchor': 'markierungen-ansicht' }}
    />
  );
}

/**
 * „Summen“: the shown markings grouped (Betreff, Raum, Ebene, Seite), the sum of the quantity or of a number or formula
 * column, its unit, the measurements and how many lack a value. Excel and CSV.
 */
function PlanSums({ session, shown, columns }: { session: PlanSession; shown: readonly MarkupRow[]; columns: readonly MarkupColumn[] }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const chosen = (usePlan(session, (s) => s.groupBy) ?? 'betreff') as GroupBy;
  // a grouping no longer offered (by LV-Position) falls back to the first
  const by: GroupBy = GROUP_BYS.includes(chosen) ? chosen : (GROUP_BYS[0] as GroupBy);
  const sources = sumSources(columns);
  const wanted = usePlan(session, (s) => s.sumOf) ?? null;
  const of = sources.some((x) => x.id === wanted) ? wanted : null;
  const sums = groupSums(shown, by, { columns, of });
  const ofName = of === null ? t.sumOfQuantity : (sources.find((x) => x.id === of)?.name ?? t.sumOfQuantity);
  const base = session.name.replace(/\.pdf$/i, '');
  const exportAs = (w: 'xlsx' | 'csv') => {
    if (w === 'xlsx') download(`${base}_Summen.xlsx`, groupSumsXlsx(sums, by, session.name, ofName), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    else download(`${base}_Summen.csv`, groupSumsCsv(sums, by), 'text/csv;charset=utf-8');
  };
  return (
    <div data-plan-sums-view="">
      <Bar data={{ 'data-plan-exports': 'summen' }}>
        <ViewSwitch session={session} view="summen" />
        <label data-plan-input="">
          <span>{t.groupBy}</span>
          <select aria-label={t.groupBy} value={by} onChange={(e) => session.set({ groupBy: e.target.value as GroupBy })} data-plan-group-by="">
            {GROUP_BYS.map((g) => (
              <option key={g} value={g}>
                {t.groupWord[g] ?? g}
              </option>
            ))}
          </select>
        </label>
        <label data-plan-input="">
          <span>{t.sumOf}</span>
          <select aria-label={t.sumOf} value={of ?? ''} onChange={(e) => session.set({ sumOf: e.target.value === '' ? null : e.target.value })} data-plan-sum-of="">
            {sources.map((x) => (
              <option key={x.id ?? ''} value={x.id ?? ''}>
                {x.id === null ? t.sumOfQuantity : x.name}
              </option>
            ))}
          </select>
        </label>
        <Explain text={t.sumsNote} data={{ 'data-plan-sums-note': '' }} />
        <span data-plan-exports-label="" />
        {(['xlsx', 'csv'] as const).map((w) => (
          <Button key={w} small disabled={sums.length === 0} label={`${t.sumsExportTip}: ${w === 'xlsx' ? t.excel : t.csv}`} onClick={() => exportAs(w)} data={{ 'data-plan-sums-export': w }}>
            {w === 'xlsx' ? t.excel : t.csv}
          </Button>
        ))}
      </Bar>
      {sums.length === 0 ? (
        <Note>
          {t.noSums}
          <Explain text={t.noSumsTip} />
        </Note>
      ) : (
        <table data-plan-list="summen" aria-label={t.sumsTable}>
          <thead>
            <tr>
              <th scope="col">{t.groupWord[by]}</th>
              <th scope="col">{t.sumColumns.quantity}</th>
              <th scope="col">{t.sumColumns.unit}</th>
              <th scope="col">{t.sumColumns.measurements}</th>
              <th scope="col">{t.sumColumns.withoutValue}</th>
              <th scope="col">{t.sumColumns.note}</th>
            </tr>
          </thead>
          <tbody>
            {sums.map((g) => {
              const value = groupSumText(g);
              return (
                <tr key={g.schluessel} data-plan-sum-row={g.schluessel}>
                  <td data-plan-cell="gruppe">{g.name}</td>
                  <td data-plan-cell="menge" title={g.grund ?? g.formel}>
                    {value ?? <span data-plan-missing="">{t.noSum}</span>}
                  </td>
                  <td data-plan-cell="einheit">{g.einheit ?? g.einheiten.join(', ')}</td>
                  <td data-plan-cell="messungen">{String(g.messungen)}</td>
                  <td data-plan-cell="ohne-wert">{g.ohneWert > 0 ? <span data-plan-missing="">{String(g.ohneWert)}</span> : '0'}</td>
                  <td data-plan-cell="hinweis" title={g.grund ?? undefined}>
                    {g.grund ? <span data-plan-missing="">{g.grund}</span> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** „Spalten“: the planner's own columns — add one of each kind, name it, its options, formula and unit, order, remove. */
function PlanColumns({ session, columns }: { session: PlanSession; columns: readonly MarkupColumn[] }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const problems = formulaProblems(columns);
  return (
    <div data-plan-columns="">
      <Bar data={{ 'data-plan-exports': 'spalten' }}>
        <ViewSwitch session={session} view="spalten" />
        <span data-plan-exports-label="" />
        {COLUMN_KINDS.map((k) => (
          <Button key={k} small label={t.addColumnTip(t.columnKind[k])} onClick={() => session.addColumn(k)} data={{ 'data-plan-add-column': k }}>
            {t.addColumn(t.columnKind[k])}
          </Button>
        ))}
      </Bar>
      {columns.length === 0 ? (
        <Note>
          {t.noColumns}
          <Explain text={t.noColumnsTip} />
        </Note>
      ) : null}
      {columns.map((c, i) => (
        <ColumnDefinition key={c.id} session={session} columns={columns} c={c} first={i === 0} last={i === columns.length - 1} problem={problems.get(c.id) ?? null} />
      ))}
    </div>
  );
}

const optionsOf = (text: string): string[] =>
  text
    .split(';')
    .map((x) => x.trim())
    .filter((x) => x !== '');

function ColumnDefinition({ session, columns, c, first, last, problem }: { session: PlanSession; columns: readonly MarkupColumn[]; c: MarkupColumn; first: boolean; last: boolean; problem: string | null }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const f = t.columnField;
  // the name and the options as typed: a name that cannot be yet (empty, taken) stays in the field with its reason
  const [name, setName] = useState(c.name);
  const [options, setOptions] = useState((c.optionen ?? []).join('; '));
  const nameProblem = columnNameProblem(columns, name, c.id);
  // undo and redo change them from outside: the fields follow
  useEffect(() => {
    setName((now) => (columnNameProblem(columns, now, c.id) === null && now.trim() !== c.name ? c.name : now));
  }, [c.name, c.id, columns]);
  useEffect(() => {
    setOptions((now) => (optionsOf(now).join(';') === (c.optionen ?? []).join(';') ? now : (c.optionen ?? []).join('; ')));
  }, [c.optionen]);
  return (
    <Fields label={t.columnLabel(c.name)} data={{ 'data-plan-column-definition': c.id }}>
      <FieldGroup>
        {c.name}
        <Button small kind="link" disabled={first} label={t.moveColumnLeft(c.name)} onClick={() => session.moveColumn(c.id, -1)} data={{ 'data-plan-column-move': 'vor' }}>
          {t.leftSign}
        </Button>
        <Button small kind="link" disabled={last} label={t.moveColumnRight(c.name)} onClick={() => session.moveColumn(c.id, 1)} data={{ 'data-plan-column-move': 'zurueck' }}>
          {t.rightSign}
        </Button>
        <Button small kind="link" label={t.removeColumnTip(c.name)} onClick={() => session.removeColumn(c.id)} data={{ 'data-plan-column-remove': '' }}>
          {t.removeColumn}
        </Button>
      </FieldGroup>
      <FieldText
        name={f.name}
        value={name}
        onChange={(v) => {
          setName(v);
          session.renameColumn(c.id, v);
        }}
        data={{ 'data-plan-column-field': 'name' }}
      />
      {nameProblem ? <Note data={{ 'data-plan-column-problem': 'name' }}>{nameProblem}</Note> : null}
      <Field name={f.kind} set data={{ 'data-plan-column-field': 'art' }}>
        {t.columnKind[c.art]}
      </Field>
      {c.art === 'auswahl' ? (
        <FieldText
          name={f.options}
          value={options}
          placeholder={t.optionsHint}
          onChange={(v) => {
            setOptions(v);
            session.changeColumn(c.id, { optionen: optionsOf(v) });
          }}
          data={{ 'data-plan-column-field': 'optionen' }}
        />
      ) : null}
      {c.art === 'formel' ? (
        <>
          <FieldText name={f.formula} value={c.formel ?? ''} tip={t.formulaHint(formulaNames(columns, c.id).join(', '))} onChange={(v) => session.changeColumn(c.id, { formel: v })} data={{ 'data-plan-column-field': 'formel' }} />
          {problem ? <Note data={{ 'data-plan-column-problem': 'formel' }}>{problem}</Note> : null}
        </>
      ) : null}
      {c.art === 'zahl' || c.art === 'formel' ? (
        <FieldText name={f.unit} value={c.einheit ?? ''} placeholder={t.unitHint} onChange={(v) => session.changeColumn(c.id, { einheit: v })} data={{ 'data-plan-column-field': 'einheit' }} />
      ) : null}
    </Fields>
  );
}
