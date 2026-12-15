/**
 * The Mengenfächer as a shared page (B5.24): three windows side by side, Eingang · Filter · Ausgang,
 * drawn by the shared part `StepWindows` inside the block's one step (`BlockSteps`).
 *
 * - **Eingang**: the Liste on the block's wire as it arrives. The chosen group marks its quantity
 *   column; a chosen filter (or position) marks its cells and dims the rows it does not take. An empty
 *   cell of a number column says „fehlt“, never 0.
 * - **Filter**, where the work is done: one group per quantity („Menge“), own ones added with
 *   „+ Menge“ (a name, the column of the quantity) and removed. Per group „Filter nach“ with one or more
 *   columns (a second one combines; „÷ mit …“ divides the quantity between two columns, the inner and
 *   outer face). A filter is a value: typed, the program finds its column. A factor per filter where
 *   the group has one.
 * - **Ausgang**: the positions by group, with quantity, unit and rows; what no filter takes as
 *   „ohne Filter“, with a button per value to make it a filter. A click on a position chooses it and
 *   marks its cells on the left.
 *
 * Everything shown comes from the engine (`fanOut`, `quantityFanPositions` … in mengenfaecher;
 * `quantityListeOf`, `quantityGroupsOf` in app-state) on the block's config; a change writes the whole
 * list of groups into the config and the chain runs again. No wires between the windows, no Kürzel.
 *
 * The part writes no class and no colour; its look is the layout's, by attribute: `data-mf` (the page),
 * `data-mf-none`, `data-mf-in` (the table) with `data-mf-col` (`menge`/`filter`), `data-mf-row`
 * (`data-mf-off`), `data-mf-hit`, `data-mf-qty`, `data-mf-number`, `data-mf-missing`; `data-mf-groups`,
 * `data-mf-group` (`aria-current`), `data-mf-group-head`, `data-mf-choose` (`aria-pressed`),
 * `data-mf-quiet`, `data-mf-state`, `data-mf-remove`, `data-mf-fields`, `data-mf-by`, `data-mf-by-column`,
 * `data-mf-filter` (`data-mf-selected`), `data-mf-factor`, `data-mf-add`, `data-mf-found`, `data-mf-new`
 * (`data-mf-new-add`); `data-mf-out`, `data-mf-out-group`, `data-mf-position` (`aria-selected`),
 * `data-mf-rest`, `data-mf-quick`, `data-mf-warnings`.
 */
import {
  arrivedAt,
  type ListeOnWire,
  quantityGroupsChosen,
  quantityGroupsOf,
  quantityGroupsPatch,
  quantityListenOf,
  quantityListeOf,
  quantityTableOf,
  useStore,
} from '@lv-studio/app-state';
import { parseDe, type SourceTable } from '@lv-studio/lv-model';
import {
  addFilter,
  addFilterColumn,
  addPartColumn,
  confirmGroup,
  factorOf,
  fanOut,
  filterableColumns,
  type GroupFan,
  groupOf,
  groupToConfirm,
  numberColumns,
  positionName,
  type QuantityGroup,
  quantityFanPositions,
  removeFilter,
  removeFilterColumn,
  setFactorValue,
  setGroupFactor,
  whereValue,
} from '@lv-studio/mengenfaecher';
import { isListe } from '@lv-studio/wandler';
import { blockAt } from '@lv-studio/workflow';
import { type ReactNode, useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { BlockArrived, BlockOutput } from '../dock/block-flow.js';
import { BlockSteps, StepWindows } from '../dock/block-steps.js';
import { importDemoWallList } from '../motor.js';

const EMPTY: Readonly<Record<string, unknown>> = {};
const st = () => useStore.getState();
const QUANTITY = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FACTOR = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

/** What is chosen: a group, one of its filters, one of its positions, or what no filter takes. */
type Choice =
  | { group: string; kind: 'group' }
  | { group: string; kind: 'filter'; index: number; value: string }
  | { group: string; kind: 'position'; combo: readonly string[] }
  | { group: string; kind: 'rest' }
  | null;

/** The page; `block` is the report id of the Mengenfächer it was opened for. */
export function QuantityFanPage({ block }: { block?: string }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.quantityFan;
  const root = useStore((s) => s.workflow);
  const outputs = useStore((s) => s.runReport?.outputs);
  const config = useStore((s) => (block ? blockAt(s.workflow, block)?.config : undefined)) ?? EMPTY;
  const [choice, setChoice] = useState<Choice>(null);

  const listen = useMemo(
    () =>
      ((block ? (arrivedAt(root, outputs, block).list ?? []) : []) as unknown[]).filter(
        (p): p is ListeOnWire => isListe(p),
      ),
    [root, outputs, block],
  );
  const read = useMemo((): { liste: ListeOnWire } | { why: string } => {
    try {
      return { liste: quantityListeOf(listen, config) };
    } catch (error) {
      return { why: error instanceof Error ? error.message : t.noListe };
    }
  }, [listen, config, t.noListe]);
  const liste = 'liste' in read ? read.liste : null;
  const table = useMemo(() => (liste ? quantityTableOf(liste) : null), [liste]);
  const groups = useMemo(() => (table ? quantityGroupsOf(config, table) : []), [config, table]);
  const fans = useMemo(() => (table ? groups.map((g) => fanOut(table, g)) : []), [groups, table]);
  const result = useMemo(() => (table ? quantityFanPositions(table, groups) : null), [groups, table]);

  if (!block) return <p className={classes.quiet}>{t.noBlock}</p>;
  const plainId = block.split('/').at(-1) as string;
  const writeConfig = (patch: Record<string, unknown>) => {
    st().setBlockConfig(plainId, patch);
    void services.recalculate();
  };
  const write = (next: readonly QuantityGroup[]) => writeConfig(quantityGroupsPatch(next));
  const change = (id: string, next: QuantityGroup) => write(groups.map((g) => (g.id === id ? next : g)));

  const candidates = quantityListenOf(listen);
  const listeChoice =
    candidates.length > 1 ? (
      <ui.Row kind="auswahl">
        <ui.Choice
          label={t.liste}
          name={`mf-liste-${block}`}
          value={typeof config.liste === 'string' ? config.liste : ''}
          list
          options={[{ value: '', label: t.listeChoose }, ...candidates.map((l) => ({ value: l.name, label: l.name }))]}
          onChoice={(v) => writeConfig({ liste: v === '' ? undefined : v })}
        />
      </ui.Row>
    ) : null;

  const chosen = choice ? groups.find((g) => g.id === choice.group) : undefined;
  const live = chosen ? choice : null;
  const filters = groups.reduce((n, g) => n + g.by.reduce((m, f) => m + f.values.length, 0), 0);
  const open =
    fans.reduce((n, f) => n + f.positions.filter((p) => p.quantity === null).length + (f.rest.rows.length > 0 ? 1 : 0), 0) +
    groups.filter((g) => g.unit.trim() === '').length;
  const positions = result?.proposals.length ?? 0;

  const inWindow = table ? (
    <FanTable table={table} group={chosen} choice={live} />
  ) : (
    <div data-mf-none="">
      <BlockArrived block={block} />
      {listeChoice}
      <p className={classes.warning}>{'why' in read ? read.why : t.noListe}</p>
      <ui.Row kind="aktionen">
        <ui.Button label={t.demoTip} onClick={() => void importDemoWallList()}>
          {t.demo}
        </ui.Button>
      </ui.Row>
    </div>
  );

  const marked = table && chosen ? rowsOn(table, chosen, live) : null;
  return (
    <div data-mf={block}>
      <BlockSteps
        definition="mengenfaecher"
        steps={{
          Bauteile: {
            content: (
              <StepWindows
                step="Mengenfächer"
                start={[48, 28, 24]}
                windows={[
                  {
                    name: t.windows.in,
                    subject: liste?.name,
                    tools: table ? (
                      <span data-mf-quiet="">
                        {marked ? t.marked(marked.size, table.rows.length) : t.rows(table.rows.length)}
                      </span>
                    ) : undefined,
                    content: inWindow,
                  },
                  {
                    name: t.windows.filter,
                    tools: table ? (
                      <>
                        <span data-mf-quiet="">{t.counts(groups.length, filters)}</span>
                        {quantityGroupsChosen(config) ? (
                          <ui.Button kind="link" label={t.suggestionTip} onClick={() => writeConfig({ groups: undefined })}>
                            {t.suggestion}
                          </ui.Button>
                        ) : (
                          <span data-mf-state="" title={t.suggestedTip}>
                            {t.suggested}
                          </span>
                        )}
                      </>
                    ) : undefined,
                    content: table ? (
                      <FanGroups
                        table={table}
                        groups={groups}
                        choice={live}
                        choose={setChoice}
                        change={change}
                        write={write}
                      />
                    ) : null,
                  },
                  {
                    name: t.windows.out,
                    subject: t.outSubject,
                    tools: table ? (
                      <span data-mf-quiet="">
                        {t.outCount(positions)}
                        {open > 0 ? (
                          <>
                            {' · '}
                            <span className={classes.warning}>{t.open(open)}</span>
                          </>
                        ) : null}
                      </span>
                    ) : undefined,
                    content: table ? (
                      <>
                        <FanOutput
                          table={table}
                          fans={fans}
                          choice={live}
                          choose={setChoice}
                          change={change}
                        />
                        {result && result.warnings.length > 0 ? (
                          <div data-mf-warnings="">
                            <ui.Expand title={t.warnings(result.warnings.length)}>
                              <ul>
                                {result.warnings.map((w, i) => (
                                  <li key={`${i}-${w.kind}`}>
                                    {w.text} <span className={`${classes.quiet} ${classes.small}`}>{w.hint}</span>
                                  </li>
                                ))}
                              </ul>
                            </ui.Expand>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      // Without a Liste nothing goes out, said in words (NE7), never an empty table.
                      <div data-mf-none="">
                        <BlockOutput block={block} />
                      </div>
                    ),
                  },
                ]}
              />
            ),
          },
        }}
      />
    </div>
  );
}

/* ---------- what a choice marks ---------- */

const cellOf = (table: SourceTable, row: readonly string[], column: string): string => {
  const at = table.header.indexOf(column);
  return at < 0 ? '' : (row[at] ?? '').trim();
};

/** Whether row `row` carries the chosen filter (or every value of the chosen position). */
function takes(table: SourceTable, group: QuantityGroup, choice: Exclude<Choice, null>, row: readonly string[], index: number, rest: ReadonlySet<number>): boolean {
  if (choice.kind === 'group') return true;
  if (choice.kind === 'rest') return rest.has(index);
  const wanted = choice.kind === 'filter' ? [{ i: choice.index, v: choice.value }] : choice.combo.map((v, i) => ({ i, v }));
  return wanted.every(({ i, v }) => (group.by[i]?.columns ?? []).some((c) => cellOf(table, row, c) === v));
}

/** The rows a choice takes (by index), or `null` when nothing of a group is chosen. */
function rowsOn(table: SourceTable, group: QuantityGroup, choice: Choice): Set<number> | null {
  if (!choice) return null;
  const rest = new Set(choice.kind === 'rest' ? fanOut(table, group).rest.rows : []);
  const on = new Set<number>();
  table.rows.forEach((row, index) => {
    if (takes(table, group, choice, row, index, rest)) on.add(index);
  });
  return on;
}

/** Whether a cell is one the choice is about: a filter column's cell holding the chosen value. */
function hits(group: QuantityGroup, choice: Choice, column: string, value: string): boolean {
  if (!choice || choice.kind === 'group' || value === '') return false;
  return group.by.some((f, i) => {
    if (!f.columns.includes(column)) return false;
    if (choice.kind === 'filter') return choice.index === i && choice.value === value;
    if (choice.kind === 'position') return choice.combo[i] === value;
    return !f.values.includes(value);
  });
}

/* ---------- Eingang ---------- */

function FanTable({ table, group, choice }: { table: SourceTable; group: QuantityGroup | undefined; choice: Choice }) {
  const { texts } = useDesign();
  const t = texts.quantityFan;
  const numbers = useMemo(() => new Set(numberColumns(table)), [table]);
  const on = group ? rowsOn(table, group, choice) : null;
  return (
    <table data-mf-in="">
      <thead>
        <tr>
          {table.header.map((h) => (
            <th
              key={h}
              data-mf-col={group?.quantity === h ? 'menge' : group?.by.some((f) => f.columns.includes(h)) ? 'filter' : undefined}
              data-mf-number={numbers.has(h) ? '' : undefined}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {table.rows.map((row, r) => {
          const off = on !== null && !on.has(r);
          return (
            <tr key={r} data-mf-row={r} data-mf-off={off ? '' : undefined}>
              {table.header.map((h, c) => {
                const value = (row[c] ?? '').trim();
                const number = numbers.has(h);
                return (
                  <td
                    key={h}
                    data-mf-number={number ? '' : undefined}
                    data-mf-hit={group && !off && hits(group, choice, h, value) ? '' : undefined}
                    data-mf-qty={group && on !== null && !off && group.quantity === h ? '' : undefined}
                  >
                    {value === '' && number ? (
                      <span data-mf-missing="" title={t.missingTip(h)}>
                        {t.missing}
                      </span>
                    ) : (
                      value
                    )}
                  </td>
                );
              })}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/* ---------- Filter ---------- */

function FanGroups({
  table,
  groups,
  choice,
  choose,
  change,
  write,
}: {
  table: SourceTable;
  groups: readonly QuantityGroup[];
  choice: Choice;
  choose: (c: Choice) => void;
  change: (id: string, next: QuantityGroup) => void;
  write: (next: readonly QuantityGroup[]) => void;
}) {
  const { ui, texts } = useDesign();
  const t = texts.quantityFan;
  const numbers = numberColumns(table);
  const [name, setName] = useState('');
  const [column, setColumn] = useState('');
  return (
    <div data-mf-groups="">
      {groups.map((g) => (
        <FanGroup
          key={g.id}
          table={table}
          group={g}
          choice={choice?.group === g.id ? choice : null}
          choose={choose}
          change={(next) => change(g.id, next)}
          remove={() => {
            if (choice?.group === g.id) choose(null);
            write(groups.filter((x) => x.id !== g.id));
          }}
        />
      ))}
      <div data-mf-new="">
        <ui.Input label={t.newName} placeholder={t.newNamePlaceholder} value={name} onChange={setName} />
        <ui.Choice
          label={t.newColumn}
          name="mf-neue-menge"
          value={column}
          list
          options={[{ value: '', label: t.newColumnChoose }, ...numbers.map((c) => ({ value: c, label: c }))]}
          onChoice={setColumn}
        />
        <ui.Button
          data={{ 'data-mf-new-add': '' }}
          disabled={column === ''}
          onClick={() => {
            const group = groupOf(column, name, groups.map((g) => g.id));
            write([...groups, group]);
            choose({ group: group.id, kind: 'group' });
            setName('');
            setColumn('');
          }}
        >
          {t.newGroup}
        </ui.Button>
      </div>
    </div>
  );
}

function FanGroup({
  table,
  group,
  choice,
  choose,
  change,
  remove,
}: {
  table: SourceTable;
  group: QuantityGroup;
  choice: Choice;
  choose: (c: Choice) => void;
  change: (next: QuantityGroup) => void;
  remove: () => void;
}) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.quantityFan;
  const [typed, setTyped] = useState('');
  const current = choice !== null;
  const filterColumns = filterableColumns(table).filter((c) => !group.by.some((f) => f.columns.includes(c)));
  const found = typed.trim() === '' ? [] : whereValue(table, typed);
  const add = (value: string) => {
    const r = addFilter(group, table, value);
    if ('why' in r) {
      services.reportMessage(r.why);
      return;
    }
    change(r.group);
    setTyped('');
    const index = r.group.by.findIndex((f) => f.columns.includes(r.column));
    choose({ group: group.id, kind: 'filter', index, value: r.value });
  };

  return (
    <div data-mf-group={group.id} aria-current={current ? 'true' : undefined}>
      <div data-mf-group-head="">
        <button
          type="button"
          data-mf-choose=""
          aria-pressed={choice?.kind === 'group'}
          title={t.chooseGroup(group.name)}
          onClick={() => choose(choice?.kind === 'group' ? null : { group: group.id, kind: 'group' })}
        >
          {group.name}
        </button>
        <span data-mf-quiet="">
          {t.from(group.quantity)}
          {' · '}
          {group.unit.trim() === '' ? (
            <span className={classes.warning} title={t.unitMissingTip}>
              {t.unitMissing}
            </span>
          ) : (
            group.unit
          )}
        </span>
        {groupToConfirm(group) ? (
          <>
            <span data-mf-state="">{t.toConfirm}</span>
            <ui.Button kind="link" label={t.confirmTip(group.name)} onClick={() => change(confirmGroup(group))}>
              {t.confirm}
            </ui.Button>
          </>
        ) : null}
        <button type="button" data-mf-remove="" aria-label={t.removeGroup(group.name)} title={t.removeGroup(group.name)} onClick={remove}>
          ×
        </button>
      </div>

      {current ? <GroupFields table={table} group={group} change={change} /> : null}

      <div data-mf-by="">
        <span data-mf-quiet="">{t.by}</span>
        {group.by.length === 0 ? <span data-mf-quiet="">{t.byNone}</span> : null}
        {group.by.map((f, i) => (
          <span key={f.columns.join('/')} data-mf-by-column="" title={f.columns.length > 1 ? t.dividedTip : group.by.length > 1 ? t.combineTip : undefined}>
            {f.columns.join(' / ')}
            {f.columns.length > 1 ? ` ${t.divided(f.columns.length)}` : ''}
            <button
              type="button"
              data-mf-remove=""
              aria-label={t.removeColumn(f.columns.join(' / '))}
              title={t.removeColumn(f.columns.join(' / '))}
              onClick={() => {
                if (choice && choice.kind !== 'group') choose({ group: group.id, kind: 'group' });
                change(removeFilterColumn(group, i));
              }}
            >
              ×
            </button>
          </span>
        ))}
        {filterColumns.length > 0 ? (
          <ui.Choice
            label={t.addColumn}
            name={`mf-spalte-${group.id}`}
            value=""
            list
            options={[
              { value: '', label: t.addColumnChoose },
              ...filterColumns.map((c) => ({ value: `+${c}`, label: t.combine(c) })),
              ...(group.by.length > 0 ? filterColumns.map((c) => ({ value: `÷${c}`, label: t.divide(c) })) : []),
            ]}
            onChoice={(v) => {
              if (v === '') return;
              const c = v.slice(1);
              change(v.startsWith('÷') ? addPartColumn(group, group.by.length - 1, c) : addFilterColumn(group, c));
            }}
          />
        ) : null}
      </div>

      {group.by.map((f, i) =>
        f.values.map((value) => {
          const selected =
            (choice?.kind === 'filter' && choice.index === i && choice.value === value) ||
            (choice?.kind === 'position' && choice.combo[i] === value);
          return (
            <div key={`${i}-${value}`} data-mf-filter="" data-mf-selected={selected ? '' : undefined}>
              <button
                type="button"
                data-mf-choose=""
                aria-pressed={selected}
                title={t.chooseFilter(value)}
                onClick={() => choose(selected ? { group: group.id, kind: 'group' } : { group: group.id, kind: 'filter', index: i, value })}
              >
                {value}
              </button>
              {group.by.length > 1 ? <span data-mf-quiet="">{f.columns.join(' / ')}</span> : null}
              {i === 0 && group.factor ? <FactorField group={group} value={value} change={change} /> : null}
              <button
                type="button"
                data-mf-remove=""
                aria-label={t.removeFilter(value)}
                title={t.removeFilter(value)}
                onClick={() => {
                  if (selected) choose({ group: group.id, kind: 'group' });
                  change(removeFilter(group, i, value));
                }}
              >
                ×
              </button>
            </div>
          );
        }),
      )}

      {group.by.length > 0 ? (
        <div data-mf-add="">
          <ui.Input label={t.value} placeholder={t.value} value={typed} onChange={setTyped} onEnter={() => add(typed)} />
          <ui.Button disabled={typed.trim() === ''} onClick={() => add(typed)}>
            {t.add}
          </ui.Button>
          {typed.trim() !== '' ? (
            <span data-mf-found="">
              {found.length === 0 ? (
                <span className={classes.warning}>{t.notFound}</span>
              ) : (
                found
                  .map((x) =>
                    group.by.some((f) => f.columns.includes(x.column)) ? t.found(x.count, x.column) : t.foundElsewhere(x.count, x.column),
                  )
                  .join(' · ')
              )}
            </span>
          ) : null}
        </div>
      ) : group.factor ? (
        <div data-mf-filter="">
          <span data-mf-quiet="">{group.name}</span>
          <FactorField group={group} value="" change={change} />
        </div>
      ) : null}
    </div>
  );
}

/** The fields of the chosen group: name, the column of its quantity, its unit, its factor. */
function GroupFields({ table, group, change }: { table: SourceTable; group: QuantityGroup; change: (next: QuantityGroup) => void }) {
  const { ui, texts } = useDesign();
  const t = texts.quantityFan;
  const [name, setName] = useState<string | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [factor, setFactor] = useState<string | null>(null);
  const [factorUnit, setFactorUnit] = useState<string | null>(null);
  const numbers = numberColumns(table);
  const columns = numbers.includes(group.quantity) ? numbers : [group.quantity, ...numbers];
  const factorNow = () => {
    const label = (factor ?? group.factor?.label ?? '').trim();
    const u = (factorUnit ?? group.factor?.unit ?? '').trim();
    setFactor(null);
    setFactorUnit(null);
    if (label === (group.factor?.label ?? '') && u === (group.factor?.unit ?? '')) return;
    if (label !== '' && group.factor) change({ ...group, factor: { label, unit: u } });
    else change(setGroupFactor(group, label === '' ? null : { label, unit: u }));
  };
  return (
    <div data-mf-fields="">
      <ui.Input
        label={t.name}
        value={name ?? group.name}
        onChange={setName}
        onDone={() => {
          if (name !== null && name.trim() !== '' && name.trim() !== group.name) change({ ...group, name: name.trim() });
          setName(null);
        }}
      />
      <ui.Choice
        label={t.quantityColumn}
        name={`mf-menge-${group.id}`}
        value={group.quantity}
        list
        options={columns.map((c) => ({ value: c, label: table.header.includes(c) ? c : t.columnMissing(c) }))}
        onChoice={(c) => change({ ...group, quantity: c })}
      />
      <ui.Input
        label={t.unit}
        value={unit ?? group.unit}
        onChange={setUnit}
        onDone={() => {
          if (unit !== null && unit.trim() !== group.unit) change({ ...group, unit: unit.trim() });
          setUnit(null);
        }}
      />
      <ui.Input label={t.factor} placeholder={t.factorPlaceholder} value={factor ?? group.factor?.label ?? ''} onChange={setFactor} onDone={factorNow} />
      {group.factor || (factor ?? '').trim() !== '' ? (
        <ui.Input label={t.factorUnit} value={factorUnit ?? group.factor?.unit ?? ''} onChange={setFactorUnit} onDone={factorNow} />
      ) : null}
    </div>
  );
}

/** The factor of one value (`''`: of a group without filter column): typed by the planner, read as a proposal. */
function FactorField({ group, value, change }: { group: QuantityGroup; value: string; change: (next: QuantityGroup) => void }) {
  const { ui, texts } = useDesign();
  const t = texts.quantityFan;
  const entry = (group.factors ?? []).find((f) => f.value === value);
  const now = factorOf(group, value);
  const shown = now === null ? '' : FACTOR.format(now);
  const [draft, setDraft] = useState<string | null>(null);
  const label = group.factor ? t.factorOf(`${group.factor.label}${group.factor.unit ? ` ${group.factor.unit}` : ''}`, value || group.name) : '';
  return (
    <span data-mf-factor="" title={entry ? (entry.factor.source === 'planer' ? t.byHand : t.read(entry.reading)) : undefined}>
      <ui.Input
        label={label}
        placeholder={t.factorMissing}
        value={draft ?? shown}
        onChange={setDraft}
        onDone={() => {
          if (draft === null) return;
          const text = draft.trim();
          const n = text === '' ? null : parseDe(text);
          setDraft(null);
          if (text !== '' && (n === null || n <= 0)) return;
          if (n !== now) change(setFactorValue(group, value, n));
        }}
      />
    </span>
  );
}

/* ---------- Ausgang ---------- */

function FanOutput({
  table,
  fans,
  choice,
  choose,
  change,
}: {
  table: SourceTable;
  fans: readonly GroupFan[];
  choice: Choice;
  choose: (c: Choice) => void;
  change: (id: string, next: QuantityGroup) => void;
}) {
  const { services, texts, classes } = useDesign();
  const t = texts.quantityFan;
  const rows: ReactNode[] = [];
  for (const fan of fans) {
    const g = fan.group;
    const mine = choice?.group === g.id ? choice : null;
    rows.push(
      <tr key={`${g.id}-head`} data-mf-out-group={g.id}>
        <td colSpan={4}>{g.name}</td>
      </tr>,
    );
    for (const p of fan.positions) {
      const name = positionName(g, p.combo);
      const selected =
        (mine?.kind === 'position' && mine.combo.join('|') === p.combo.join('|')) ||
        (mine?.kind === 'filter' && p.combo[mine.index] === mine.value) ||
        (mine?.kind === 'group' && g.by.length === 0);
      rows.push(
        <tr key={`${g.id}-${p.combo.join('|')}`} data-mf-position="" aria-selected={selected}>
          <td>
            <button
              type="button"
              data-mf-choose=""
              aria-pressed={selected}
              title={t.choosePosition(name)}
              onClick={() =>
                choose(
                  p.combo.length === 0
                    ? { group: g.id, kind: 'group' }
                    : p.combo.length === 1
                      ? { group: g.id, kind: 'filter', index: 0, value: p.combo[0] as string }
                      : { group: g.id, kind: 'position', combo: p.combo },
                )
              }
            >
              {name}
            </button>
          </td>
          <td data-mf-number="">
            {p.quantity === null ? (
              <span data-mf-missing="" title={p.why ?? undefined}>
                {t.quantityMissing}
              </span>
            ) : (
              QUANTITY.format(p.quantity)
            )}
          </td>
          <td>
            {g.unit.trim() === '' ? (
              <span className={classes.warning} title={t.unitMissingTip}>
                {t.unitMissing}
              </span>
            ) : (
              g.unit
            )}
          </td>
          <td data-mf-number="">
            {p.rows.length}
            {p.missingRows.length > 0 ? (
              <>
                {' · '}
                <span data-mf-missing="">{t.withoutValue(p.missingRows.length)}</span>
              </>
            ) : null}
          </td>
        </tr>,
      );
    }
    if (fan.rest.rows.length > 0) {
      rows.push(
        <tr key={`${g.id}-rest`} data-mf-rest="" aria-selected={mine?.kind === 'rest'}>
          <td>
            <button
              type="button"
              data-mf-choose=""
              aria-pressed={mine?.kind === 'rest'}
              title={t.restTip}
              onClick={() => choose({ group: g.id, kind: 'rest' })}
            >
              <span data-mf-missing="">{t.rest}</span>
            </button>
            {fan.rest.values
              .filter((v) => v.value !== '')
              .map((v) => (
                <button
                  key={`${v.index}-${v.value}`}
                  type="button"
                  data-mf-quick=""
                  title={t.quickTip(v.value)}
                  onClick={() => {
                    const r = addFilter(g, table, v.value);
                    if ('why' in r) {
                      services.reportMessage(r.why);
                      return;
                    }
                    change(g.id, r.group);
                    const index = r.group.by.findIndex((f) => f.columns.includes(r.column));
                    choose({ group: g.id, kind: 'filter', index, value: r.value });
                  }}
                >
                  {t.quick(v.value)}
                </button>
              ))}
          </td>
          <td data-mf-number="">{g.factor || fan.rest.quantity === null ? '' : QUANTITY.format(fan.rest.quantity)}</td>
          <td>{g.factor ? '' : g.unit}</td>
          <td data-mf-number="">{fan.rest.rows.length}</td>
        </tr>,
      );
    }
  }
  return (
    <table data-mf-out="">
      <thead>
        <tr>
          <th>{t.columns.position}</th>
          <th data-mf-number="">{t.columns.quantity}</th>
          <th>{t.columns.unit}</th>
          <th data-mf-number="">{t.columns.rows}</th>
        </tr>
      </thead>
      <tbody>{rows}</tbody>
    </table>
  );
}
