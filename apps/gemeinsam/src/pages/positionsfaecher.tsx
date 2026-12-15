/**
 * „Listen → Positionen“ as a shared page (KA6.5): the Positionsfächer in the block's two steps, drawn
 * by the shared part `BlockSteps` (the steps are the definition's: Gruppieren, Text).
 *
 * - **Gruppieren**: left the columns of the Liste on the block's wire as rows, in the Liste's order,
 *   in a table in the logic of a spreadsheet („Spalte“, „Art“, „Werte“, then one segment of four equal
 *   buttons: trennt, eigene, Zulage, im Text; a second click takes the choice back, keys 1–4 and 0 work
 *   on the marked row); a Zulage row gets a row below it with the choice of its base execution. Under the
 *   table the quantity. Right, live: the number of positions large, the positions with quantity, Zulagen
 *   indented under their base position, and the engine's notes.
 * - **Text**: left the Positionsvorlage as a text editor with the row „Feld einsetzen“ (every column as a
 *   chip; a field in the text is a chip and is deleted like a letter; never a typed notation), the
 *   Vorlagen of the library under it; right the finished text of one position, with arrows through the
 *   positions, a value that is not unique marked and named below.
 *
 * Everything shown comes from the engine (`fanGroups`, `fanCount`, `fanPositions`, `renderTemplate` in
 * list-lv; `fanListeOf`, `fanChoiceOf` … in app-state) on the block's config, so every tick shows at
 * once; a change is written into the config (`fanUsePatch`, `fanBasePatch`, `fanQuantityPatch`) and the
 * chain runs again. The OZ of another position as a field is not built and not offered.
 *
 * The part writes no class and no colour; its look is the layout's, by attribute: `data-pf` (the page),
 * `data-pf-table`, `data-pf-grip`, `data-pf-row` (`data-pf-used`, `aria-selected`), `data-pf-name`,
 * `data-pf-quiet`, `data-pf-use` (`aria-checked`), `data-pf-base-row`, `data-pf-missing`,
 * `data-pf-quantity`, `data-pf-count`, `data-pf-count-number`, `data-pf-positions`, `data-pf-position`
 * (`data-pf-zulage`), `data-pf-fields`, `data-pf-chip` (`field`/`written`/`unit`, `data-pf-chip-quiet`),
 * `data-pf-editor`, `data-pf-browse`, `data-pf-text`, `data-pf-short`, `data-pf-unclear`, `data-pf-gap`,
 * `data-pf-unknown` (a value written out that the Legende does not know, NE13).
 */
import {
  type ListeOnWire,
  arrivedAt,
  fanBasePatch,
  fanChoiceOf,
  fanListeOf,
  fanListenOf,
  fanListOf,
  fanQuantityPatch,
  fanTemplatesIn,
  fanUsePatch,
  templateOf,
  useStore,
} from '@lv-studio/app-state';
import {
  COLUMN_USES,
  type ColumnUse,
  type FanChoice,
  type FanList,
  type FieldGap,
  fanCount,
  fanGroups,
  fanPositions,
  renderTemplate,
  rowId,
  type TemplatePart,
} from '@lv-studio/list-lv';
import { columnValues, isListe } from '@lv-studio/wandler';
import { blockAt } from '@lv-studio/workflow';
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { columnDrag, fixedTableWidth, startColumnDrag } from '../controls/column-drag.js';
import { useDesign } from '../controls/design.js';
import { showHint } from '../controls/hint.js';
import { BlockArrived, BlockOutput } from '../dock/block-flow.js';
import { BlockSteps, StepHalves } from '../dock/block-steps.js';
import { chipNode, insertAtCaret, partsOf } from '../controls/field-chips.js';

const EMPTY: Readonly<Record<string, unknown>> = {};
/** Up to this many different values a column shows them all. */
const FEW = 4;
const st = () => useStore.getState();
const number = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 3 });

type WidthKey = 'name' | 'type' | 'use';
/** The columns' widths at the start; „Werte“ has none: it takes what is left. */
const WIDTH_START: Record<WidthKey, number> = { name: 130, type: 84, use: 58 };
/**
 * The widths of the table's columns in this session, set by dragging a head's edge (`use`: each of the four
 * buttons). „Werte“ gets one only when an edge right of it was dragged (NF5e).
 */
const widths: Record<WidthKey, number> & { values: number | null } = { ...WIDTH_START, values: null };
const WIDTH_LEAST: Record<WidthKey, number> = { name: 60, type: 52, use: 44 };
const WIDTH_MOST = 320;
/** The column „Werte“ keeps at least this width: the table scrolls sideways instead. */
const VALUES_LEAST = 140;

/** The table's least width, and its own width once every column has one (no room spread over them). */
function tableStyle(): { minWidth: number; width?: number } {
  const use = COLUMN_USES.length * widths.use;
  const minWidth = widths.name + widths.type + (widths.values ?? VALUES_LEAST) + use;
  const width = fixedTableWidth([widths.name, widths.type, widths.values, use]);
  return width === null ? { minWidth } : { minWidth, width };
}

/** The page; `block` is the report id of the „Listen → Positionen“ block it was opened for. */
export function ListToPositionsPage({ block }: { block?: string }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.trackPages.list;
  const root = useStore((s) => s.workflow);
  const outputs = useStore((s) => s.runReport?.outputs);
  const config = useStore((s) => (block ? blockAt(s.workflow, block)?.config : undefined)) ?? EMPTY;
  // The Positionsvorlage being written, until it is written into the config (on leaving the editor).
  const [draft, setDraft] = useState<TemplatePart[] | null>(null);
  // Counts up when the Vorlage changes from outside the editor (the library), so the editor is drawn anew.
  const [taken, setTaken] = useState(0);

  const listen = useMemo(
    () =>
      ((block ? (arrivedAt(root, outputs, block).list ?? []) : []) as unknown[]).filter(
        (p): p is ListeOnWire => isListe(p),
      ),
    [root, outputs, block],
  );
  const read = useMemo((): { liste: ListeOnWire } | { why: string } => {
    try {
      return { liste: fanListeOf(listen, config) };
    } catch (error) {
      return { why: error instanceof Error ? error.message : t.noListe };
    }
  }, [listen, config, t.noListe]);
  const liste = 'liste' in read ? read.liste : null;
  const fan = useMemo(() => (liste ? fanListOf(liste) : null), [liste]);
  const choice = useMemo(() => (liste ? fanChoiceOf(config, liste) : null), [config, liste]);

  if (!block)
    return (
      <p className={classes.quiet} title={t.noBlockTip}>
        {t.noBlock}
      </p>
    );
  const plainId = block.split('/').at(-1) as string;
  const write = (patch: Record<string, unknown>) => {
    st().setBlockConfig(plainId, patch);
    void services.recalculate();
  };
  const template = draft ?? [...(templateOf(config) ?? [])];
  const commit = () => {
    if (draft === null) return;
    write({ template: draft });
    setDraft(null);
  };

  const candidates = fanListenOf(listen);
  const listeChoice =
    candidates.length > 1 ? (
      <ui.Row kind="auswahl">
        <ui.Choice
          label={t.liste}
          name={`pf-liste-${block}`}
          value={typeof config.liste === 'string' ? config.liste : ''}
          list
          options={[
            { value: '', label: t.listeChoose },
            ...candidates.map((l) => ({ value: l.name, label: l.name })),
          ]}
          onChoice={(v) => write({ liste: v === '' ? undefined : v })}
        />
      </ui.Row>
    ) : null;
  const missing = (
    <div data-pf-none="">
      <BlockArrived block={block} />
      {listeChoice}
      <p className={classes.warning}>{'why' in read ? read.why : t.noListe}</p>
    </div>
  );
  // NE7: without a Liste the right side says that nothing goes out, in words (never an empty list).
  const missingIn = (step: string) => (
    <StepHalves step={step} start={62} first={missing} second={<BlockOutput block={block} />} />
  );

  return (
    <div data-pf={block}>
      <BlockSteps
        definition="list2lv"
        steps={{
          Gruppieren: {
            lead: t.leads.Gruppieren,
            content:
              liste && fan && choice ? (
                <StepHalves
                  step="Gruppieren"
                  start={62}
                  first={
                    <>
                      {/* NE7: what arrived at the input first, then the choice. */}
                      <BlockArrived block={block} />
                      {listeChoice}
                      <FanTable
                        liste={liste}
                        fan={fan}
                        choice={choice}
                        config={config}
                        write={write}
                      />
                    </>
                  }
                  // What goes out, live as the choice changes (the engine's fan on the block's config).
                  second={
                    <div data-block-out={block}>
                      <FanPositions fan={fan} choice={choice} />
                    </div>
                  }
                />
              ) : (
                missingIn('Gruppieren')
              ),
          },
          Text: {
            lead: t.leads.Text,
            content:
              liste && fan && choice ? (
                <StepHalves
                  step="Text"
                  first={
                    <TemplateWriter
                      key={`${block}:${taken}`}
                      block={block}
                      liste={liste}
                      fan={fan}
                      choice={choice}
                      template={template}
                      onChange={setDraft}
                      onCommit={commit}
                      onTaken={() => {
                        setDraft(null);
                        setTaken((n) => n + 1);
                        void services.recalculate();
                      }}
                    />
                  }
                  second={
                    <TemplatePreview
                      fan={fan}
                      choice={{ ...choice, ...(template.length > 0 ? { template } : {}) }}
                    />
                  }
                />
              ) : (
                missingIn('Text')
              ),
          },
        }}
      />
    </div>
  );
}

/* ---------- Gruppieren, left: the columns and their use ---------- */

function FanTable({
  liste,
  fan,
  choice,
  config,
  write,
}: {
  liste: ListeOnWire;
  fan: FanList;
  choice: FanChoice;
  config: Readonly<Record<string, unknown>>;
  write: (patch: Record<string, unknown>) => void;
}) {
  const { ui, texts, classes } = useDesign();
  const t = texts.trackPages.list;
  const [marked, setMarked] = useState(0);
  // The keys of the segment are said once, when a row is first clicked here (NF8b: a hint at the first arrival).
  const keysSaid = useRef(false);
  const table = useRef<HTMLDivElement>(null);
  const sayKeys = () => {
    if (keysSaid.current) return;
    keysSaid.current = showHint('positionsfaecher.tasten', table.current, t.keys);
  };
  const [, redraw] = useState(0);
  const [unit, setUnit] = useState<string | null>(null);
  const columns = fan.columns;

  const setUse = (column: string, use: ColumnUse | null) =>
    write(fanUsePatch(config, liste, column, use));
  const toggle = (column: string, use: ColumnUse) =>
    setUse(column, choice.uses[column] === use ? null : use);
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const column = columns[marked];
    if (e.key === 'ArrowDown') setMarked(Math.min(columns.length - 1, marked + 1));
    else if (e.key === 'ArrowUp') setMarked(Math.max(0, marked - 1));
    else if (column && e.key >= '1' && e.key <= '4')
      setUse(column.name, COLUMN_USES[Number(e.key) - 1] as ColumnUse);
    else if (column && e.key === '0') setUse(column.name, null);
    else return;
    e.preventDefault();
  };

  // The edge of a head (NF5e): it stays under the pointer (`columnDrag`, `startColumnDrag`). The four
  // buttons of the segment share one width, so the segment's edge spreads the drag over them; „Werte“, which
  // takes what is left, keeps its drawn width while an edge right of it is dragged. A double click gives the
  // column its width back and „Werte“ the rest again; Escape while dragging gives the widths back.
  const grip = (which: WidthKey, label: string) => (
    <span
      data-pf-grip={which}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      title={label}
      onPointerDown={(e: PointerEvent<HTMLSpanElement>) => {
        const heads = e.currentTarget.parentElement?.parentElement?.children;
        const drawn = (i: number, own: number) => (heads?.[i] as HTMLElement | undefined)?.getBoundingClientRect().width || own;
        const group = COLUMN_USES.length;
        const start = {
          name: drawn(0, widths.name),
          type: drawn(1, widths.type),
          values: drawn(2, widths.values ?? VALUES_LEAST),
          use: drawn(3, widths.use * group),
        };
        const scale = which === 'use' ? group : 1;
        const before = { ...widths };
        const at = (dx: number) => {
          const patch = columnDrag({
            order: ['name', 'type', 'values', 'use'],
            start,
            flexible: widths.values === null ? ['values'] : [],
            key: which,
            dx,
            least: WIDTH_LEAST[which] * scale,
            most: WIDTH_MOST * scale,
          });
          const use = patch.use === undefined ? before.use : patch.use / group;
          return {
            ...before,
            ...patch,
            use,
            values: patch.values === undefined ? before.values : Math.round(start.values),
          };
        };
        startColumnDrag(e, {
          move: (dx) => {
            Object.assign(widths, at(dx));
            redraw((n) => n + 1);
          },
          end: (dx) => {
            Object.assign(widths, at(dx));
            redraw((n) => n + 1);
          },
          cancel: () => {
            Object.assign(widths, before);
            redraw((n) => n + 1);
          },
        });
      }}
      onDoubleClick={() => {
        widths[which] = WIDTH_START[which];
        widths.values = null;
        redraw((n) => n + 1);
      }}
    />
  );

  const numbers = columns.filter((c) => c.type === 'zahl');
  return (
    <>
      <div ref={table} data-pf-table="" tabIndex={-1} onKeyDown={key}>
        <table style={tableStyle()}>
          <colgroup>
            <col style={{ width: widths.name }} />
            <col style={{ width: widths.type }} />
            <col style={widths.values === null ? undefined : { width: widths.values }} />
            {COLUMN_USES.map((u) => (
              <col key={u} style={{ width: widths.use }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th>
                {t.columns.name}
                {grip('name', t.widthOf(t.columns.name))}
              </th>
              <th>
                {t.columns.type}
                {grip('type', t.widthOf(t.columns.type))}
              </th>
              <th>{t.columns.values}</th>
              <th colSpan={COLUMN_USES.length}>
                {t.columns.use}
                {grip('use', t.widthOf(t.columns.use))}
              </th>
            </tr>
          </thead>
          <tbody>
            {columns.map((c, index) => {
              const use = choice.uses[c.name];
              const values = columnValues(liste, c.key);
              const counts = values.distinct.map((v) => t.valueCount(v.value, v.count));
              if (values.empty > 0) counts.push(t.emptyCells(values.empty));
              const shown =
                values.distinct.length === 0
                  ? t.empty
                  : values.distinct.length <= FEW
                    ? values.distinct.map((v) => v.value).join(', ')
                    : t.values(values.distinct.length, values.distinct[0]?.value ?? '');
              const base = choice.base?.[c.name] ?? '';
              const rows: ReactNode[] = [
                <tr
                  key={c.name}
                  data-pf-row={c.name}
                  data-pf-used={use ?? ''}
                  aria-selected={index === marked}
                  onPointerDown={() => {
                    setMarked(index);
                    sayKeys();
                  }}
                >
                  <td
                    data-pf-name=""
                    title={use ? `${c.name}: ${t.usesLong[use]}` : `${c.name}: ${t.notUsed}`}
                  >
                    {c.name}
                  </td>
                  <td data-pf-quiet="">
                    {t.types[c.type] ?? c.type}
                    {c.unit ? ` · ${c.unit}` : ''}
                  </td>
                  <td data-pf-quiet="" title={counts.join('\n')}>
                    {shown}
                  </td>
                  {COLUMN_USES.map((u) => (
                    <td key={u} data-pf-segment="">
                      <button
                        type="button"
                        role="radio"
                        data-pf-use={u}
                        aria-checked={use === u}
                        aria-label={t.columnUse(c.name, t.usesLong[u])}
                        title={t.columnUse(c.name, t.usesLong[u])}
                        onClick={() => {
                          setMarked(index);
                          toggle(c.name, u);
                        }}
                      >
                        {t.uses[u]}
                      </button>
                    </td>
                  ))}
                </tr>,
              ];
              if (use === 'zulage')
                rows.push(
                  <tr key={`${c.name}-base`} data-pf-base-row={c.name}>
                    <td colSpan={3 + COLUMN_USES.length} title={base !== '' ? t.baseSet : undefined}>
                      <ui.Choice
                        label={t.base(c.name)}
                        name={`pf-base-${c.name}`}
                        value={base}
                        list
                        options={[
                          { value: '', label: t.baseChoose },
                          ...values.distinct.map((v) => ({ value: v.value, label: v.value })),
                        ]}
                        onChoice={(v) => write(fanBasePatch(config, c.name, v === '' ? null : v))}
                      />
                      {base !== '' ? null : (
                        <span data-pf-missing="" className={classes.warning} title={t.baseMissingTip}>
                          {t.baseMissing}
                        </span>
                      )}
                    </td>
                  </tr>,
                );
              return rows;
            })}
          </tbody>
        </table>
      </div>
      <div data-pf-quantity="">
        <ui.Row kind="auswahl">
          <ui.Choice
            label={t.quantity}
            name={`pf-menge-${liste.name}`}
            value={choice.quantityBy ?? ''}
            list
            options={[
              { value: '', label: t.quantityRows },
              ...numbers.map((c) => ({ value: c.name, label: t.quantitySum(c.name) })),
            ]}
            onChoice={(v) => {
              setUnit(null);
              write(fanQuantityPatch(config, liste, v === '' ? null : v));
            }}
          />
          {choice.quantityBy ? (
            <ui.Input
              label={t.unit}
              placeholder={t.unitPlaceholder}
              value={unit ?? choice.unit ?? ''}
              onChange={setUnit}
              onDone={() => {
                if (unit === null) return;
                write({ unit: unit.trim() === '' ? undefined : unit.trim() });
                setUnit(null);
              }}
            />
          ) : null}
        </ui.Row>
      </div>
    </>
  );
}

/* ---------- Gruppieren, right: the live count and the positions ---------- */

function FanPositions({ fan, choice }: { fan: FanList; choice: FanChoice }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.trackPages.list;
  const count = useMemo(() => fanCount(fan, choice), [fan, choice]);
  const result = useMemo(() => fanPositions(fan, choice), [fan, choice]);
  const names = new Map(result.proposals.map((p) => [p.key, p.shortText]));
  return (
    <div data-pf-positions="">
      <div data-pf-count="">
        <strong data-pf-count-number={count.positions}>{t.count(count.positions)}</strong>
        <span className={classes.quiet}>
          {t.countMore(count.addOns, count.rows)}
          {count.leftOut > 0 ? t.leftOut(count.leftOut) : ''}
        </span>
      </div>
      {result.proposals.length === 0 ? (
        <p className={classes.quiet}>{t.noPositions}</p>
      ) : (
        <table>
          <colgroup>
            <col />
            <col style={{ width: 72 }} />
            <col style={{ width: 44 }} />
          </colgroup>
          <thead>
            <tr>
              <th>{t.positionColumns.position}</th>
              <th data-pf-number="">{t.positionColumns.quantity}</th>
              <th>{t.positionColumns.unit}</th>
            </tr>
          </thead>
          <tbody>
            {result.proposals.map((p) => {
              const addOn = p.positionsart === 'zulage';
              const base = addOn && p.addOnTo ? names.get(p.addOnTo) : undefined;
              return (
                <tr key={p.key} data-pf-position={p.key} data-pf-zulage={addOn ? '' : undefined}>
                  <td title={base ? `${p.shortText} · ${t.addOnTo(base)}` : p.shortText}>
                    {p.shortText}
                  </td>
                  <td data-pf-number="">{number(p.quantity)}</td>
                  <td>{p.unit || <span className={classes.warning}>{t.missing}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {result.warnings.length > 0 ? (
        <ui.Expand title={t.warnings(result.warnings.length)}>
          <ul data-pf-warnings={result.warnings.length}>
            {result.warnings.map((w, i) => (
              <li key={`${i}-${w.kind}`}>
                {w.text} <span className={`${classes.quiet} ${classes.small}`}>{w.hint}</span>
              </li>
            ))}
          </ul>
        </ui.Expand>
      ) : null}
    </div>
  );
}

/* ---------- Text, left: the Positionsvorlage ---------- */

function TemplateWriter({
  block,
  liste,
  fan,
  choice,
  template,
  onChange,
  onCommit,
  onTaken,
}: {
  block: string;
  liste: ListeOnWire;
  fan: FanList;
  choice: FanChoice;
  template: readonly TemplatePart[];
  onChange: (parts: TemplatePart[]) => void;
  onCommit: () => void;
  onTaken: () => void;
}) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.trackPages.list;
  const editor = useRef<HTMLDivElement>(null);
  const library = useStore((s) => s.library);
  const offered = useMemo(() => fanTemplatesIn(library, liste.listType), [library, liste.listType]);
  const [pick, setPick] = useState('');
  const [title, setTitle] = useState('');

  // The editor is drawn from the Vorlage once (a new key draws it anew); after that it is the editor's.
  // biome-ignore lint/correctness/useExhaustiveDependencies: drawn once per key, never over what is being typed
  useLayoutEffect(() => {
    const el = editor.current;
    if (!el) return;
    el.replaceChildren(
      ...template.map((part) =>
        typeof part === 'string'
          ? document.createTextNode(part)
          : 'field' in part
            ? part.writtenOut
              ? chipNode('written', part.field, t.writtenChip(part.field))
              : chipNode('field', part.field, part.field)
            : chipNode('unit', part.unit, t.unitChip(part.unit)),
      ),
    );
  }, []);

  const changed = () => {
    if (editor.current) onChange(partsOf(editor.current));
  };
  const put = (node: Node) => {
    const el = editor.current;
    if (!el) return;
    el.focus();
    insertAtCaret(el, node);
    changed();
  };
  const near = (name: string) => choice.uses[name] === 'trennt' || choice.uses[name] === 'text';
  const say = (r: { ok: boolean; text?: string; grund?: string }) =>
    services.reportMessage((r.ok ? r.text : r.grund) ?? '');

  return (
    <div data-pf-writer="">
      <div data-pf-fields="" role="group" aria-label={t.insertField}>
        <span className={classes.quiet}>{t.insertField}</span>
        {fan.columns.map((c) => (
          <span key={c.name} data-pf-chips="">
            <button
              type="button"
              data-pf-chip="field"
              data-pf-chip-quiet={near(c.name) ? undefined : ''}
              title={near(c.name) ? t.fieldTip : t.fieldQuiet}
              // Keep the caret in the editor: the field goes where it stands.
              onPointerDown={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => put(chipNode('field', c.name, c.name))}
            >
              {c.name}
            </button>
            {c.legend && c.legend.length > 0 ? (
              // NE13: the value written out by the column's Legende.
              <button
                type="button"
                data-pf-chip="written"
                data-pf-chip-quiet={near(c.name) ? undefined : ''}
                title={t.writtenTip(c.name)}
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => put(chipNode('written', c.name, t.writtenChip(c.name)))}
              >
                {t.writtenButton}
              </button>
            ) : null}
            {c.type === 'zahl' && c.unit ? (
              <button
                type="button"
                data-pf-chip="unit"
                data-pf-chip-quiet={near(c.name) ? undefined : ''}
                title={t.unitTip(c.name, c.unit)}
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => put(chipNode('unit', c.name, t.unitChip(c.name)))}
              >
                {c.unit}
              </button>
            ) : null}
          </span>
        ))}
      </div>
      <div
        ref={editor}
        data-pf-editor=""
        role="textbox"
        aria-multiline="true"
        aria-label={t.editor}
        title={t.editorHelp}
        contentEditable
        suppressContentEditableWarning
        spellCheck={false}
        tabIndex={0}
        onInput={changed}
        onBlur={onCommit}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          e.preventDefault();
          put(document.createTextNode('\n'));
        }}
        onPaste={(e) => {
          e.preventDefault();
          put(document.createTextNode(e.clipboardData.getData('text/plain')));
        }}
      />
      {template.length === 0 ? (
        <p className={classes.quiet} title={t.noTemplateTip}>
          {t.noTemplate}
        </p>
      ) : null}
      <div data-pf-library="">
        {offered.length === 0 ? (
          <p className={`${classes.quiet} ${classes.small}`}>{t.noLibrary}</p>
        ) : (
          <ui.Row kind="auswahl">
            <ui.Choice
              label={t.libraryTemplates}
              name={`pf-vorlage-${block}`}
              value={pick}
              list
              options={[
                { value: '', label: t.listeChoose },
                ...offered.map((e) => ({ value: e.id, label: e.titel })),
              ]}
              onChoice={setPick}
            />
            <ui.Button
              data={{ 'data-pf-take': '' }}
              disabled={pick === ''}
              onClick={() => {
                const r = st().positionTemplateTake(block, pick);
                say(r);
                if (r.ok) onTaken();
              }}
            >
              {t.take}
            </ui.Button>
          </ui.Row>
        )}
        <ui.Row kind="auswahl">
          <ui.Input label={t.saveTitle} value={title} onChange={setTitle} />
          <ui.Button
            data={{ 'data-pf-save': '' }}
            disabled={title.trim() === '' || template.length === 0}
            onClick={() => {
              onCommit();
              say(st().positionTemplateSave(block, title));
            }}
          >
            {t.save}
          </ui.Button>
        </ui.Row>
      </div>
    </div>
  );
}

/* ---------- Text, right: the finished text of one position ---------- */

function gapLine(
  t: ReturnType<typeof useDesign>['texts']['trackPages']['list'],
  gap: FieldGap,
): string {
  if (gap.why === 'uneinheitlich')
    return t.gap.uneinheitlich(
      gap.field,
      gap.values.map((v) => t.valueCount(v.value === '' ? t.empty : v.value, v.count)).join(', '),
    );
  return t.gap[gap.why](gap.field);
}

function TemplatePreview({ fan, choice }: { fan: FanList; choice: FanChoice }) {
  const { texts, classes } = useDesign();
  const t = texts.trackPages.list;
  const [at, setAt] = useState(0);
  const { groups } = useMemo(() => fanGroups(fan, choice), [fan, choice]);
  const { proposals } = useMemo(() => fanPositions(fan, choice), [fan, choice]);
  // The positions whose text the Vorlage writes: the groups (an own position and a Zulage have their own).
  const shown = groups
    .map((g, i) => ({ group: g, proposal: proposals[i] }))
    .filter((x) => x.group.kind === 'gruppe');
  const index = Math.max(0, Math.min(at, shown.length - 1));
  const current = shown[index];
  const rendered =
    current && choice.template ? renderTemplate(fan, current.group.rows, choice.template) : null;
  return (
    <div data-pf-preview="">
      <div data-pf-browse="">
        <button
          type="button"
          aria-label={t.previous}
          title={t.previous}
          disabled={index <= 0}
          onClick={() => setAt(index - 1)}
        >
          {t.previousSign}
        </button>
        <button
          type="button"
          aria-label={t.next}
          title={t.next}
          disabled={index >= shown.length - 1}
          onClick={() => setAt(index + 1)}
        >
          {t.nextSign}
        </button>
        <span>{shown.length > 0 ? t.positionOf(index + 1, shown.length) : t.noTextPosition}</span>
      </div>
      {current?.proposal ? (
        <div data-pf-text="">
          <p data-pf-short="">{current.proposal.shortText}</p>
          <p data-pf-long="">
            {rendered
              ? rendered.parts.map((part, i) =>
                  'text' in part ? (
                    <span key={i}>{part.text}</span>
                  ) : part.value === null ? (
                    <span key={i} data-pf-unclear="">
                      {rendered.gaps.some(
                        (g) => g.field === part.field && g.why === 'uneinheitlich',
                      )
                        ? t.unclear(part.field)
                        : t.noValue(part.field)}
                    </span>
                  ) : part.unknown ? (
                    // NE13: written as it stands, said in words (never by colour alone).
                    <span key={i} data-pf-unknown="" title={t.notInLegend(part.value)}>
                      {part.value}
                    </span>
                  ) : (
                    <span key={i}>{part.value}</span>
                  ),
                )
              : current.proposal.longText}
          </p>
          <p className={`${classes.quiet} ${classes.small}`}>
            {t.quantityLine(
              number(current.proposal.quantity),
              current.proposal.unit,
              current.group.rows.map((r) => rowId(fan, r)).join(', '),
            )}
          </p>
          {rendered?.gaps.map((g) => (
            <p key={`${g.field}-${g.why}`} data-pf-gap={g.why}>
              {gapLine(t, g)}
            </p>
          ))}
          {rendered?.unknown.map((u) => (
            <p key={`${u.field}-${u.value}`} data-pf-gap="legende">
              {t.notInLegend(u.value)} · {u.field}
            </p>
          ))}
          {rendered?.dropped.map((d) => (
            <p key={d.line} data-pf-gap="zeile" className={classes.quiet}>
              {t.dropped(d.line)}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
