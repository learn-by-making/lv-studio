/**
 * The page of „Modell → Liste“ (NE8.2) by the rule of every block's page: the steps Zeilen and Spalten on
 * top; left what arrived (the model at IN) and the choice of the step, right what goes out (the Liste as
 * the next block gets it, `BlockOutput`). A choice writes the block's config and runs the chain, so the
 * right side follows it.
 *
 * - **Zeilen**: Räume, Türen or the elements of one IFC class, the classes with their counts from the model.
 * - **Spalten**: for Türen and Bauteile every field of the class with how many elements fill it; until a
 *   tick every field is a column (the Wandler's reading), a tick chooses the columns (the GlobalId stays).
 *   Räume have fixed columns.
 *
 * Read and written through app-state (`ifcViewModelOf` for the model at the block's port,
 * `modelListChoiceOf`, `modelListRows`, `modelListClass`, `modelListColumn`). Like every shared part it
 * writes no class of its own, no colour and no word.
 */
import {
  GLOBAL_ID_FIELD,
  ifcViewModelOf,
  type ModelListChoice,
  modelListAllColumns,
  modelListChoiceOf,
  modelListClass,
  modelListColumn,
  modelListRows,
  useStore,
} from '@lv-studio/app-state';
import { blockAt } from '@lv-studio/workflow';
import { type ReactNode, useMemo } from 'react';
import { useDesign } from '../controls/design.js';
import { BlockArrived, BlockOutput } from '../dock/block-flow.js';
import { BlockSteps, StepHalves } from '../dock/block-steps.js';

const EMPTY: Readonly<Record<string, unknown>> = {};
type Rows = ModelListChoice['rows'];
const ROWS: readonly Rows[] = ['raeume', 'tueren', 'bauteile'];

/** The page of the „Modell → Liste“ block at report id `block`. */
export function ModelListPage({ block }: { block: string }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.modelList;
  const workflow = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const report = useStore((s) => s.runReport);
  const ifcSource = useStore((s) => s.ifcSource);
  const config = useStore((s) => blockAt(s.workflow, block)?.config ?? EMPTY);
  const model = useMemo(
    () => ifcViewModelOf({ workflow, blockFiles, runReport: report, ifcSource }, block),
    [workflow, blockFiles, report, ifcSource, block],
  );
  const choice = useMemo(
    () => (model ? modelListChoiceOf(model.text, config) : null),
    [model, config],
  );
  const plainId = block.split('/').at(-1) as string;

  /** Write the whole next config: keys it no longer has are cleared. */
  const write = (next: Record<string, unknown>) => {
    const patch: Record<string, unknown> = { ...next };
    for (const k of Object.keys(config)) if (!(k in next)) patch[k] = undefined;
    useStore.getState().setBlockConfig(plainId, patch);
    void services.recalculate();
  };

  const half = (step: string, choiceNode: ReactNode) => (
    <StepHalves
      step={step}
      start={50}
      first={
        <>
          <BlockArrived block={block} />
          {model ? <p data-model-list-file="">{t.file(model.name)}</p> : null}
          {choiceNode}
        </>
      }
      second={<BlockOutput block={block} />}
    />
  );

  const missing = !model ? (
    <p className={classes.warning} data-model-list-missing="" title={t.noModelTip}>
      {t.noModel}
    </p>
  ) : !choice ? (
    <p className={classes.warning} data-model-list-missing="">
      {t.unreadable(model.name)}
    </p>
  ) : null;

  const rowsChoice = choice ? (
    <div data-model-list-rows={choice.rows}>
      <ui.Choice
        label={t.rows}
        name={`modell-liste-zeilen-${block}`}
        value={choice.rows}
        options={ROWS.map((r) => ({ value: r, label: t.rowKinds[r] ?? r }))}
        onChoice={(r) => write(modelListRows(config, r))}
      />
      {choice.rows !== 'raeume' ? (
        <ui.Choice
          label={t.klasse}
          name={`modell-liste-klasse-${block}`}
          value={choice.klasse ?? ''}
          list
          options={[
            ...(choice.klasse ? [] : [{ value: '', label: t.klasseNone }]),
            ...choice.types.map((x) => ({
              value: x.type,
              label: t.klasseOption(x.label, x.count),
            })),
          ]}
          onChoice={(k) => {
            if (k) write(modelListClass(config, k));
          }}
        />
      ) : null}
      {choice.rows === 'bauteile' && !choice.klasse ? (
        <p className={classes.warning} title={t.noKlasseTip}>
          {t.noKlasse}
        </p>
      ) : null}
    </div>
  ) : null;

  const columnsChoice = choice ? (
    choice.rows === 'raeume' ? (
      <p className={classes.quiet} title={t.roomsFixedTip}>
        {t.roomsFixed}
      </p>
    ) : !choice.klasse ? (
      <p className={classes.warning} title={t.noKlasseTip}>
        {t.noKlasse}
      </p>
    ) : (
      <div data-model-list-columns={choice.ticked ? 'gewaehlt' : 'alle'}>
        <p className={classes.small} title={choice.ticked ? undefined : t.allColumnsTip}>
          {choice.ticked ? t.ownColumns(choice.columns.length) : t.allColumns}{' '}
          {choice.ticked ? (
            <ui.Button
              kind="link"
              onClick={() => write(modelListAllColumns(config))}
              data={{ 'data-model-list-all': '' }}
            >
              {t.backToAll}
            </ui.Button>
          ) : null}
        </p>
        <ui.Table
          columns={[
            { key: 'tick', label: t.columnHeads.tick },
            { key: 'field', label: t.columnHeads.field },
            { key: 'present', label: t.columnHeads.present, count: true },
            { key: 'group', label: t.columnHeads.group },
          ]}
          rows={choice.fields.map((f) => {
            const on = choice.columns.includes(f.key);
            const fixed = f.key === GLOBAL_ID_FIELD;
            return {
              key: f.key,
              cells: {
                tick: fixed ? (
                  <span className={classes.quiet}>{t.globalIdFixed}</span>
                ) : (
                  <span data-model-list-field={f.key} data-model-list-on={on ? 'ja' : 'nein'}>
                    <ui.Tick
                      label={f.label}
                      on={on}
                      onlyBox
                      onSwitch={() => write(modelListColumn(config, choice, f.key, !on))}
                    />
                  </span>
                ),
                field: f.label,
                group: t.groups[f.group] ?? f.group,
                present: (
                  <span
                    {...(f.present < f.total
                      ? { title: t.partly, className: classes.warning }
                      : {})}
                  >
                    {t.present(f.present, f.total)}
                  </span>
                ),
              },
            };
          })}
        />
      </div>
    )
  ) : null;

  return (
    <div data-model-list={block}>
      <BlockSteps
        definition="modell-liste"
        steps={{
          Zeilen: { lead: t.leads.Zeilen, content: half('Zeilen', missing ?? rowsChoice) },
          Spalten: { lead: t.leads.Spalten, content: half('Spalten', missing ?? columnsChoice) },
        }}
      />
    </div>
  );
}
