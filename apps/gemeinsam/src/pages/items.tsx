/**
 * Offene Punkte as shared parts: the list of a project's open points with a table view
 * like the LV (NF10: a head row that sorts, filters, widths to drag, rows as high as their text, an office
 * template's columns, export) and a plain list, points by
 * hand, Zwischenstände, answers read back from a table, Einarbeiten and the pinned list.
 *
 * Collecting, answering, ticking, freezing and reading answers are `@lv-studio/stapel`'s; these
 * parts only show them. Where a point leads (a position, a Spur) is the layout's navigation,
 * so it comes in as `toItem` / `toPosition`. Stapel shows one part per step, Reiter all on
 * one page.
 */
import { downloadBytes, lvItemsInTheStack, useStack, useStore } from '@lv-studio/app-state';
import {
  addItem,
  answerItem,
  importAnswers,
  answerRows,
  type OpenItem,
  type ItemKind,
  collectItems,
  toggleItem,
  createSnapshot,
} from '@lv-studio/stapel';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { columnDrag, fixedTableWidth, startColumnDrag } from '../controls/column-drag.js';
import { useDesign } from '../controls/design.js';
import { Bar, Button, Note } from '../controls/kit.js';
import { navigate } from '../dock/frame.js';
import { log } from '../motor.js';
import {
  applyView,
  ariaSortOf,
  cellValue,
  COL_WIDTH,
  type ColKey,
  colsOf,
  distinct,
  type FilterState,
  headerAndRows,
  ITEM_FLEX_LEAST,
  ITEM_WIDTH_LEAST,
  itemView,
  pointsXlsx,
  readTemplate,
  rowsOf,
  sortByHead,
  type SortState,
  trackLabel,
} from './items-table.js';

const sp = () => useStack.getState();

export function useItemView() {
  return useSyncExternalStore(itemView.subscribe, itemView.get, itemView.get);
}

/** Collect from every Spur (and the open LV); returns how many points are new. */
export function collectItem(): number {
  const stack = sp().stack;
  if (!stack) return 0;
  const extra = lvItemsInTheStack(stack, useStore.getState(), sp().activeTrack);
  let fresh = 0;
  sp().aendere((s, w) => {
    const r = collectItems(s, extra, w);
    fresh = r.created;
    return r.stack;
  });
  return fresh;
}

/** Collect, then freeze the list as a Zwischenstand; returns how many points it holds. */
export function holdSnapshot(name?: string): number {
  if (!sp().stack) return 0;
  collectItem();
  let n = 0;
  sp().aendere((s, w) => {
    const z = createSnapshot(s, w, name?.trim() || undefined);
    n = z.snapshot.items.length;
    return z.stack;
  });
  log('edit', `Zwischenstand offene Punkte: ${n} Punkte`);
  return n;
}

const toggle = (id: string) => sp().aendere((s, w) => toggleItem(s, id, w));

function AnswerField({ p, raw = false }: { p: OpenItem; raw?: boolean }) {
  const { ui, texts } = useDesign();
  const [v, setV] = useState(p.answer ?? '');
  const save = () => {
    if (v !== (p.answer ?? '')) sp().aendere((s, w) => answerItem(s, p.id, v, w));
  };
  if (raw) {
    // In the table: a field that wraps and grows with its text, as the row does (NF10); Enter keeps it, Umschalt+Enter a new line.
    return (
      <textarea
        data-xl-eingabe=""
        rows={1}
        aria-label={texts.items.answerTo(p.nr ?? '')}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            (e.target as HTMLTextAreaElement).blur();
          }
        }}
      />
    );
  }
  return <ui.Input label={texts.items.answerTo(p.nr ?? '')} placeholder={texts.items.answer} value={v} onChange={setV} onDone={save} />;
}

/* ---------------------------------------------------------------- the list */

function List({ points, toItem }: { points: OpenItem[]; toItem: (p: OpenItem) => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.items;
  const stack = useStack((s) => s.stack);
  const regions = [...new Set(points.map((p) => p.track))];
  return (
    <div data-punkteliste="">
      {regions.map((track) => {
        const items = points.filter((p) => p.track === track);
        return (
          <div key={track ?? 'projekt'} data-punktegruppe="">
            <ui.Subheading>
              {trackLabel(stack, track)} <span className={`${classes.quiet} ${classes.small}`}>{t.openOf(items.filter((p) => !p.done).length, items.length)}</span>
            </ui.Subheading>
            <ui.Table
              columns={[
                { key: 'erledigt', label: t.resolved },
                { key: 'nr', label: 'Nr.', count: true },
                { key: 'art', label: t.kind },
                { key: 'thema', label: t.title },
                { key: 'hin', label: t.hin },
                { key: 'antwort', label: t.answer },
              ]}
              rows={items.map((p) => ({
                key: p.id,
                cells: {
                  erledigt: (
                    <ui.Button label={t.toggleResolved} pressed={p.done} onClick={() => toggle(p.id)}>
                      {p.done ? `✓ ${t.resolved}` : t.open}
                    </ui.Button>
                  ),
                  nr: <span className={classes.quiet}>{p.nr ?? ''}</span>,
                  art: <span className={p.kind === 'frage' || p.kind === 'konflikt' ? classes.strong : classes.quiet}>{t.kinds[p.kind] ?? p.kind}</span>,
                  thema: (
                    <span data-punkt={p.done ? 'erledigt' : 'offen'}>
                      {p.topic} <span className={`${classes.quiet} ${classes.small}`}>{p.by}</span>
                    </span>
                  ),
                  hin: (
                    <ui.Button label={t.hinTo(p.oz ?? trackLabel(stack, p.track))} onClick={() => toItem(p)}>
                      → {p.oz ?? trackLabel(stack, p.track)}
                    </ui.Button>
                  ),
                  antwort: <AnswerField key={`${p.id}-${p.answer ?? ''}`} p={p} />,
                },
              }))}
            />
          </div>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------- the table like the LV */

/** The widths dragged in this session, per column key (as the LV's and the Positionsfächer's: kept while the app is open). */
const dragged: Partial<Record<string, number>> = {};

/** A column's key for its width: its field, or `frei<n>` for a column of an office template that has none. */
const widthKey = (c: { key: string }, i: number): string => c.key || `frei${i}`;

/**
 * The edge of a head to drag its column's width (NF5e): the edge stays under the pointer (`columnDrag`,
 * `startColumnDrag`: the columns that share what is left keep their width left of the edge; Escape gives the
 * widths back); the arrows move it by 10 px the same way.
 */
function WidthGrip({
  col,
  label,
  now,
  widthsAt,
  onDrag,
  onKeep,
}: {
  col: string;
  label: string;
  now: number;
  /** The widths the edge sets after `dx` px, from the columns as drawn (the head row of `th`). */
  widthsAt: (th: HTMLElement | null) => (dx: number) => Record<string, number>;
  /** While dragging: the widths to show (null: the ones before). */
  onDrag: (widths: Record<string, number> | null) => void;
  onKeep: (widths: Record<string, number>) => void;
}) {
  return (
    <span
      data-xl-grip={col}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={now}
      aria-valuemin={ITEM_WIDTH_LEAST}
      title={label}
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
      tabIndex={0}
      onKeyDown={(e) => {
        // The arrows move the edge by 10 px, as dragging does.
        const step = e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0;
        if (step === 0) return;
        onKeep(widthsAt(e.currentTarget.parentElement)(step));
        e.preventDefault();
      }}
    />
  );
}

/**
 * The open points as a table like the LV (NF10, Befund 36): one head row with the columns' names; a
 * click on a head sorts by it, ascending, a second click descending — its sign ▲ or ▼ and `aria-sort` say
 * which, never a colour alone; ⏷ beside a name filters. A row is as high as its text. The edge of a head
 * drags the column's width.
 */
function Table({ points }: { points: OpenItem[] }) {
  const { texts } = useDesign();
  const t = texts.items;
  const stack = useStack((s) => s.stack);
  const view = useItemView();
  const cols = colsOf(view);
  const [sort, setSort] = useState<SortState>({ key: 'nr', dir: 1 });
  const [filter, setFilter] = useState<FilterState>({});
  const [fOpen, setFOpen] = useState<ColKey | null>(null);
  const [widths, setWidths] = useState<Partial<Record<string, number>>>(() => ({ ...dragged }));
  const list = applyView(points, sort, filter, stack);
  const filtered = Object.values(filter).some(Boolean) || sort.key !== 'nr' || sort.dir !== 1;
  // While an edge is dragged, the widths it sets; let go, they are kept (`dragged`, this session).
  const [drag, setDrag] = useState<Record<string, number> | null>(null);
  const shown = drag ? { ...widths, ...drag } : widths;
  const widthOf = (key: string): number | undefined => shown[key] ?? COL_WIDTH[key];
  const order = cols.map(widthKey);
  const keep = (patch: Record<string, number>) => {
    Object.assign(dragged, patch);
    setWidths((x) => ({ ...x, ...patch }));
  };
  // The widths an edge sets, from the columns as they are drawn when it is pressed.
  const widthsAt = (key: string) => (th: HTMLElement | null) => {
    const heads = th?.parentElement ? ([...th.parentElement.children] as HTMLElement[]) : [];
    const start: Record<string, number> = {};
    order.forEach((k, i) => {
      start[k] = heads[i]?.getBoundingClientRect().width || widthOf(k) || ITEM_FLEX_LEAST;
    });
    const flexible = order.filter((k) => widthOf(k) === undefined);
    return (dx: number) => columnDrag({ order, start, flexible, key, dx, least: ITEM_WIDTH_LEAST });
  };
  // The columns without a width share what is left, each at least ITEM_FLEX_LEAST: below that the table scrolls.
  const least = order.reduce((sum, k) => sum + (widthOf(k) ?? ITEM_FLEX_LEAST), 0);
  // With none left to share, the table is as wide as its columns (no room spread over them).
  const tableWidth = fixedTableWidth(order.map(widthOf));
  return (
    <div data-xl="">
      {filtered ? (
        <div data-xl-leiste="">
          <button
            type="button"
            data-xl-link=""
            onClick={() => {
              setFilter({});
              setSort({ key: 'nr', dir: 1 });
              setFOpen(null);
            }}
          >
            {t.reset}
          </button>
        </div>
      ) : null}
      <div data-xl-scroll="">
        <table
          data-xl-tabelle=""
          // As wide as its dragged columns (NF5e): it ends where they end, so the layout does not run it on to the edge.
          data-xl-fest={tableWidth === null ? undefined : ''}
          style={{ minWidth: least, ...(tableWidth === null ? {} : { width: tableWidth }) }}
        >
          <colgroup>
            {cols.map((c, i) => {
              const w = widthOf(widthKey(c, i));
              return <col key={`w${i}${c.label}`} data-xl-col={c.key || 'frei'} style={w === undefined ? undefined : { width: w }} />;
            })}
          </colgroup>
          <thead>
            <tr>
              {cols.map((c, i) => {
                const vals = distinct(points, c.key, stack);
                const active = filter[c.key];
                const aria = ariaSortOf(sort, c.key);
                return (
                  <th key={`h${i}${c.label}`} scope="col" data-xl-kopf={c.key || 'frei'} aria-sort={aria}>
                    <div data-xl-kopfzeile="">
                      <button
                        type="button"
                        data-xl-sort={aria}
                        aria-label={t.sortTo(c.label)}
                        title={aria === 'none' ? t.sortTo(c.label) : t.sortWord[aria]}
                        onClick={() => setSort(sortByHead(sort, c.key))}
                      >
                        <span data-xl-name="">{c.label}</span>
                        {aria === 'none' ? null : (
                          <span data-xl-sym="" aria-hidden="true">
                            {t.sortSign[aria]}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        data-xl-filter={active ? 'an' : ''}
                        aria-label={t.filter(c.label)}
                        title={t.filter(c.label)}
                        aria-pressed={!!active}
                        aria-expanded={fOpen === c.key}
                        onClick={() => setFOpen(fOpen === c.key ? null : c.key)}
                      >
                        {t.filterSign}
                      </button>
                    </div>
                    {fOpen === c.key ? (
                      <div data-xl-pop="">
                        <button
                          type="button"
                          data-xl-link=""
                          onClick={() => {
                            setFilter({ ...filter, [c.key]: null });
                            setFOpen(null);
                          }}
                        >
                          {t.chooseAll}
                        </button>
                        {vals.slice(0, 40).map((v) => {
                          const on = !active || active.includes(v);
                          return (
                            <button
                              type="button"
                              key={v}
                              data-xl-wert=""
                              aria-pressed={on}
                              onClick={() => {
                                const soFar = active ?? vals;
                                const fresh = soFar.includes(v) ? soFar.filter((z) => z !== v) : [...soFar, v];
                                setFilter({ ...filter, [c.key]: fresh.length === vals.length ? null : fresh });
                              }}
                            >
                              <span data-xl-kasten="">{on ? '■' : ''}</span>
                              {v || t.emptyValue}
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                    {i < cols.length - 1 ? (
                      <WidthGrip
                        col={widthKey(c, i)}
                        label={t.widthOf(c.label)}
                        now={widthOf(widthKey(c, i)) ?? ITEM_FLEX_LEAST}
                        widthsAt={widthsAt(widthKey(c, i))}
                        onDrag={setDrag}
                        onKeep={keep}
                      />
                    ) : null}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} data-punkt={p.done ? 'erledigt' : 'offen'}>
                {cols.map((c, j) => (
                  <td key={`${p.id}-${j}-${c.label}`} data-xl-zelle={c.key || 'frei'} data-xl-mitte={c.key === 'nr' || c.key === 'erledigt' ? '' : undefined}>
                    {c.key === 'antwort' ? (
                      <AnswerField key={`${p.id}-${p.answer ?? ''}`} p={p} raw />
                    ) : c.key === 'erledigt' ? (
                      <button type="button" data-xl-haken="" aria-label={t.toggleResolved} aria-pressed={p.done} onClick={() => toggle(p.id)}>
                        {p.done ? `✓ ${t.resolved}` : t.open}
                      </button>
                    ) : c.key === 'art' ? (
                      (t.kinds[p.kind] ?? p.kind)
                    ) : (
                      String(cellValue(p, c.key, stack))
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div data-xl-fuss="">{t.status(list.length, points.length)}</div>
    </div>
  );
}

/* ---------------------------------------------------------------- the page parts */

/** The list: collect, add by hand, table or list, export, pin, an office template's columns. */
export function ItemList({ toItem }: { toItem: (p: OpenItem) => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.items;
  const stack = useStack((s) => s.stack);
  const view = useItemView();
  const [mode, setMode] = useState<'tabelle' | 'liste'>('tabelle');
  const [topic, setTopic] = useState('');
  const [kind, setKind] = useState<ItemKind>('frage');
  if (!stack) return null;
  const points = stack.openItems;
  const zs = stack.snapshots;
  const last = zs[zs.length - 1];
  const open = points.filter((p) => !p.done).length;
  const create = () => {
    if (!topic.trim()) return;
    sp().aendere((s, w) => addItem(s, { kind: kind, topic: topic, track: null }, w));
    setTopic('');
  };
  return (
    <ui.Section title={t.title} data={{ 'data-offenepunkte': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" onClick={() => services.reportMessage(t.collected(collectItem()))}>
          {t.collect}
        </ui.Button>
        {last ? <span className={classes.quiet}>{t.info(last.at.slice(0, 16).replace('T', ' '), points.length, open)}</span> : null}
        <ui.Button
          disabled={points.length === 0}
          onClick={() => {
            const name = stack.name || 'Projekt';
            downloadBytes(
              `Offene Punkte ${name}.xlsx`,
              pointsXlsx(t.fileTitle(name), last?.at.slice(0, 10) ?? new Date().toISOString().slice(0, 10), colsOf(view), points, stack),
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            );
          }}
        >
          {t.export}
        </ui.Button>
        <ui.Button disabled={points.length === 0} pressed={view.pinned} onClick={() => itemView.set({ pinned: !view.pinned, pinOpen: true })}>
          {view.pinned ? t.fixed : t.fix}
        </ui.Button>
      </ui.Row>
      <ui.Row kind="auswahl">
        <ui.Choice
          label={t.view}
          name="punkte-ansicht"
          value={mode}
          options={[
            { value: 'tabelle', label: t.views.table },
            { value: 'liste', label: t.views.list },
          ]}
          onChoice={setMode}
        />
        <span className={classes.quiet}>
          {t.template}: {view.colsName || t.templateStd}
        </span>
        <ui.Button
          onClick={() =>
            services.chooseFile('.xlsx,.csv', (f) =>
              void (async () => {
                const c = await readTemplate(f);
                if (!c.length) return services.reportMessage(t.templateNo);
                itemView.set({ cols: c, colsName: f.name.replace(/\.(xlsx|csv)$/i, '') });
                services.reportMessage(t.templateSet(c.length, c.filter((x) => x.key).length));
              })(),
            )
          }
        >
          {t.chooseTemplate}
        </ui.Button>
        {view.cols ? <ui.Button onClick={() => itemView.set({ cols: null, colsName: '' })}>{t.templateBack}</ui.Button> : null}
      </ui.Row>
      {/* A new point right above the head row, its field as wide as the row (NF10, Befund 36). */}
      <ui.Row kind="auswahl" data={{ 'data-items-new': '' }}>
        <ui.Choice
          label={t.kind}
          name="punkt-art"
          value={kind}
          options={(['frage', 'notiz'] as const).map((a) => ({ value: a, label: t.kinds[a] ?? a }))}
          onChoice={(a) => setKind(a)}
        />
        <ui.Input label={t.fresh} wide value={topic} onChange={setTopic} onEnter={create} />
        <ui.Button disabled={!topic.trim()} onClick={create}>
          {t.create}
        </ui.Button>
      </ui.Row>
      {points.length === 0 ? (
        <p className={classes.quiet}>{t.empty}</p>
      ) : mode === 'tabelle' ? (
        <Table points={points} />
      ) : (
        <List points={points} toItem={toItem} />
      )}
    </ui.Section>
  );
}

/**
 * Where an open point leads: its position (by OZ) in the table, else its Workflow; an OZ that is no
 * longer in the LV is said (`missing`) before the Workflow opens.
 */
export function goToItem(p: { oz?: string; track: string | null }, toLv: () => void, missing: (oz: string) => void): void {
  if (toOz(p.oz, toLv)) return;
  if (p.oz) missing(p.oz);
  const track = useStack.getState().stack?.tracks.find((x) => x.id === p.track);
  if (track) navigate({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, station: null });
}

function toOz(oz: string | undefined, toLv: () => void): boolean {
  if (!oz) return false;
  const p = useStore.getState().project?.positions.find((x) => x.oz === oz || x.oz.endsWith(oz));
  if (!p) return false;
  toLv();
  navigate({ kind: 'position', key: p.key });
  return true;
}

/**
 * The open points as a narrow list, for a window beside the work (the frame's „Offene Punkte“): collect
 * from the Workflows, the table view in the middle (`onTable`), and per point its state (a press ticks
 * it), its topic and where it leads (`goToItem`; `toLv` shows the table first). The full page keeps everything else.
 */
export function ItemPanel({ toLv, onTable }: { toLv: () => void; onTable: () => void }) {
  const { texts, services, classes } = useDesign();
  const toItem = (p: OpenItem) => goToItem(p, toLv, (oz) => services.reportMessage(texts.lvTable.parts.ozNotInLv(oz)));
  const t = texts.items;
  const stack = useStack((s) => s.stack);
  if (!stack) return null;
  const points = stack.openItems;
  const open = points.filter((p) => !p.done).length;
  return (
    <div data-item-panel="">
      <Bar>
        <Button small onClick={() => services.reportMessage(t.collected(collectItem()))}>
          {t.collect}
        </Button>
        <Button small data={{ 'data-item-panel-table': '' }} onClick={onTable}>
          {t.panel.asTable}
        </Button>
      </Bar>
      {points.length === 0 ? (
        <Note>{t.panel.none}</Note>
      ) : (
        <>
          <Note>{t.openOf(open, points.length)}</Note>
          <ul data-item-panel-list="">
            {points.map((p) => (
              <li key={p.id} data-punkt={p.done ? 'erledigt' : 'offen'}>
                <Button small label={t.toggleResolved} pressed={p.done} onClick={() => toggle(p.id)}>
                  {p.done ? t.panel.doneSign : t.panel.openSign}
                </Button>
                <span data-item-panel-topic="">
                  <span className={p.kind === 'frage' || p.kind === 'konflikt' ? classes.strong : classes.quiet}>{t.kinds[p.kind] ?? p.kind}</span> {p.topic}
                </span>
                <Button kind="link" label={t.hinTo(p.oz ?? trackLabel(stack, p.track))} onClick={() => toItem(p)}>
                  → {p.oz ?? trackLabel(stack, p.track)}
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Zwischenstände: collect and freeze, with a name; the frozen ones listed. */
export function ItemSnapshots() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.items;
  const stack = useStack((s) => s.stack);
  const [name, setName] = useState('');
  if (!stack) return null;
  const create = () => {
    services.reportMessage(t.subheadingCreated(holdSnapshot(name)));
    setName('');
  };
  return (
    <ui.Section title={t.subheadingTitle} data={{ 'data-zwischenstaende': '' }}>
      <ui.Row kind="aktionen">
        <ui.Input label={t.subheadingName} value={name} onChange={setName} onEnter={create} />
        <ui.Button kind="haupt" onClick={create}>
          {t.createSubheading}
        </ui.Button>
      </ui.Row>
      {stack.snapshots.length === 0 ? (
        <p className={classes.quiet}>{t.subheadingEmpty}</p>
      ) : (
        <ui.Table
          columns={[
            { key: 'name', label: t.subheadingName.replace(/ \(.*\)$/, '') },
            { key: 'am', label: 'Stand' },
            { key: 'punkte', label: t.title },
          ]}
          rows={stack.snapshots.map((z) => ({
            key: z.id,
            cells: {
              name: z.name,
              am: <span className={classes.quiet}>{z.at.slice(0, 16).replace('T', ' ')}</span>,
              punkte: <span className={classes.quiet}>{t.subheadingRow(z.items.length, z.items.filter((p) => !p.done).length)}</span>,
            },
          }))}
        />
      )}
    </ui.Section>
  );
}

/** Answers read back from a table (Nr., OZ, Antwort, erledigt); what does not match is named. */
export function ItemAnswers({ examples }: { examples?: (read: (f: File) => void) => ReactNode }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.items;
  const [report, setReport] = useState<{ text: string; error: boolean }[]>([]);
  const read = (f: File) =>
    void (async () => {
      const hr = headerAndRows(await rowsOf(f));
      if (!hr) return services.reportMessage(t.templateNo);
      let rows: { text: string; error: boolean }[] = [];
      sp().aendere((s, w) => {
        const r = importAnswers(s, answerRows(hr.header, hr.rows), w);
        rows = [{ text: t.answersRead(f.name, r.adopted), error: false }, ...r.withoutHit.map((o) => ({ text: t.row(o.row, o.reason), error: true }))];
        return r.stack;
      });
      setReport(rows);
      services.reportMessage(rows[0]?.text ?? '');
    })();
  return (
    <ui.Section title={t.answersTitle} data={{ 'data-punkteantworten': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" onClick={() => services.chooseFile('.csv,.txt,.xlsx', read)}>
          {t.chooseAnswers}
        </ui.Button>
      </ui.Row>
      {report.map((z) => (
        <p key={z.text} className={z.error ? classes.strong : undefined}>
          {z.text}
        </p>
      ))}
      {examples?.(read)}
    </ui.Section>
  );
}

/** Points with an OZ that are still open: to the position, work it in, tick it off. */
export function IncorporateItem({ toPosition }: { toPosition: (p: OpenItem) => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.items;
  const stack = useStack((s) => s.stack);
  if (!stack) return null;
  const withOz = stack.openItems.filter((p) => p.oz && !p.done);
  return (
    <ui.Section title={t.incorporateTitle} data={{ 'data-einarbeiten': '' }}>
      {withOz.length === 0 ? (
        <p className={classes.quiet}>{t.incorporateEmpty}</p>
      ) : (
        <ui.Table
          columns={[
            { key: 'oz', label: 'OZ' },
            { key: 'thema', label: t.title },
            { key: 'aktion', label: '' },
          ]}
          rows={withOz.map((p) => ({
            key: p.id,
            cells: {
              oz: <span className={`${classes.count} ${classes.quiet}`}>{p.oz}</span>,
              thema: p.topic,
              aktion: (
                <ui.Row kind="aktionen">
                  <ui.Button onClick={() => toPosition(p)}>{t.toPosition}</ui.Button>
                  <ui.Button label={t.toggleResolved} onClick={() => toggle(p.id)}>
                    {t.resolved}
                  </ui.Button>
                </ui.Row>
              ),
            },
          }))}
        />
      )}
    </ui.Section>
  );
}

/** The pinned list above every page, until it is released. */
export function ItemFixed({ toList }: { toList: () => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.items;
  const view = useItemView();
  const stack = useStack((s) => s.stack);
  const items = stack?.openItems ?? [];
  if (!view.pinned || items.length === 0) return null;
  const open = items.filter((p) => !p.done).length;
  return (
    <div data-punktefixiert="">
      <ui.Row kind="aktionen">
        <ui.Button pressed={view.pinOpen} onClick={() => itemView.set({ pinOpen: !view.pinOpen })}>
          {view.pinOpen ? '▾' : '▸'} {t.fixedHeader(open, items.length)}
        </ui.Button>
        <ui.Button onClick={toList}>{t.toList}</ui.Button>
        <ui.Button onClick={() => itemView.set({ pinned: false })}>{t.detach}</ui.Button>
      </ui.Row>
      {view.pinOpen ? (
        <div data-punktefixiert-liste="">
          {[...items]
            .sort((a, b) => Number(a.done) - Number(b.done))
            .map((p) => (
              <div key={p.id} data-punkt={p.done ? 'erledigt' : 'offen'}>
                <span role="img" aria-label={p.done ? t.resolved : t.open}>
                  {p.done ? '✓' : '☐'}
                </span>
                <span className={classes.quiet}>{p.nr}</span>
                <span>{p.topic}</span>
                <span className={classes.quiet}>{p.oz ?? ''}</span>
              </div>
            ))}
        </div>
      ) : null}
    </div>
  );
}
