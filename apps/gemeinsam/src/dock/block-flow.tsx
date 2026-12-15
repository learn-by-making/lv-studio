/**
 * The one rule for every block's page (NE7, 09.12.2026), as shared parts:
 *
 * 1. At the top the block's steps (`BlockSteps`, the definition's `steps`).
 * 2. Left what comes in (`BlockArrived`: each input and what arrived there in the last run, or in words
 *    that nothing did) and then the planner's choice of this step.
 * 3. Right what goes out (`BlockOutput`), in the form the next block gets it: a Liste as a table,
 *    Positionen as proposals with their source, an LV as the grid, Befunde as a list, a Text as text.
 *    A choice writes the block's config and runs the chain, so the right side follows it. Missing input
 *    is said as missing, never as zero or an empty result.
 * 4. Rare settings and the help stand in „Eigenschaften“ (tab „Baustein“), not here.
 *
 * `BlockRulePage` puts the three together. Everything shown is read from the authorities: the flow is
 * `blockFlowOf` (app-state: `definitionOf`, `arrivedAt`, the run report, `tableOf`), the LV grid the file
 * preview's `LvPreview` over `lvPreview`. Nothing is derived here.
 *
 * Like every shared part it writes no class of its own, no colour and no word: the words are the Design's
 * (`texts.blockFlow`), the look the layout's, by attribute: `data-block-arrived` (with `data-block-arrived-port`
 * and its `data-state`), `data-block-out` (with `data-block-out-port`, `data-block-out-form` and
 * `data-block-out-state`), `data-block-out-missing` for a value that has none, `data-block-out-findings`,
 * `data-block-out-text`, `data-block-rule` (the page).
 */
import {
  blockFlowOf,
  type FlowOutput,
  lvPreview,
  type Preview,
  PREVIEW_MAX_ROWS,
  type ResultTable,
  useStore,
} from '@lv-studio/app-state';
import { PLUG_ROLE_NAME, shippedBlock } from '@lv-studio/workflow';
import { Fragment, type ReactNode, useMemo } from 'react';
import { useDesign } from '../controls/design.js';
import { BlockSteps, type StepContent, StepHalves } from './block-steps.js';
import { LvPreview } from './file-preview.js';

const FIGURE = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

/** The flow of the block at report id `block`, from the live graph and the last run. */
export function useBlockFlow(block: string) {
  const root = useStore((s) => s.workflow);
  const report = useStore((s) => s.runReport);
  return useMemo(() => blockFlowOf(root, report, block), [root, report, block]);
}

/** A cell: a number in de-DE, a boolean as ja/nein, a missing value as the dash with its word. */
function Cell({ value }: { value: unknown }) {
  const { texts, classes } = useDesign();
  const t = texts.blockFlow;
  if (value === null || value === undefined || value === '')
    return (
      <span
        className={classes.quiet}
        data-block-out-missing=""
        role="img"
        title={t.missing}
        aria-label={t.missing}
      >
        {t.missingSign}
      </span>
    );
  if (typeof value === 'number')
    return <>{Number.isFinite(value) ? FIGURE.format(value) : String(value)}</>;
  if (typeof value === 'boolean') return <>{value ? t.yes : t.no}</>;
  return <>{String(value)}</>;
}

/** A table as the next block gets it, cut at the preview's rows with a line that says so. */
function FlowTable({ table }: { table: ResultTable }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.blockFlow;
  const figures = table.header.map((_, k) => {
    const filled = table.rows
      .map((r) => r[k])
      .filter((c) => c !== null && c !== undefined && c !== '');
    return filled.length > 0 && filled.every((c) => typeof c === 'number');
  });
  const columns = table.header.map((h, i) => ({
    key: String(i),
    label: h || t.missingSign,
    ...(figures[i] ? { count: true } : {}),
  }));
  const shown = table.rows.slice(0, PREVIEW_MAX_ROWS);
  return (
    <>
      <ui.Table
        columns={columns}
        rows={shown.map((r, i) => ({
          key: String(i),
          cells: Object.fromEntries(
            columns.map((c, k) => [c.key, <Cell key={c.key} value={r[k]} />]),
          ),
        }))}
      />
      {table.rows.length === 0 ? <p className={classes.quiet}>{t.noRows}</p> : null}
      {table.rows.length > shown.length ? (
        <p className={classes.quiet}>{t.moreRows(table.rows.length - shown.length)}</p>
      ) : null}
    </>
  );
}

/** Left, at the top: what arrived at each input of the block. */
export function BlockArrived({ block }: { block: string }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.blockFlow;
  const flow = useBlockFlow(block);
  return (
    <section data-block-arrived={block} aria-label={t.arrived}>
      <ui.Subheading>{t.arrived}</ui.Subheading>
      {flow.inputs.length === 0 ? (
        <p className={classes.quiet} title={t.noInputsTip}>
          {t.noInputs}
        </p>
      ) : null}
      {flow.inputs.map((input) => (
        <p key={input.port} data-block-arrived-port={input.port} data-state={input.state}>
          <span className={classes.strong}>{input.name}:</span>{' '}
          {input.state === 'angekommen' || input.items.length > 0 ? (
            input.items.map((item, i) => (
              <Fragment key={`${item.form}-${item.name ?? i}`}>
                {i > 0 ? '; ' : ''}
                {item.form === 'liste'
                  ? t.item.liste(item.name, item.count)
                  : item.form === 'positionen'
                    ? t.item.positionen(item.count)
                    : item.form === 'lv'
                      ? t.item.lv(item.name, item.count)
                      : item.form === 'befunde'
                        ? t.item.befunde(item.count)
                        : item.form === 'text'
                          ? t.item.text(item.name)
                          : item.form === 'ablage'
                            ? t.item.ablage(item.name)
                            : item.form === 'datei'
                              ? t.item.datei(item.name)
                              : t.item.tabelle(item.name, item.count)}
                {item.role ? <span data-block-arrived-role={item.role}>{t.item.role(PLUG_ROLE_NAME[item.role])}</span> : null}
              </Fragment>
            ))
          ) : (
            <span className={classes.warning}>{t.inputState[input.state] ?? input.state}</span>
          )}
          {input.state === 'kein-lauf' && input.items.length > 0 ? (
            <span className={classes.quiet}>{` · ${t.inputState['kein-lauf']}`}</span>
          ) : null}
        </p>
      ))}
    </section>
  );
}

/** One output in its form. */
function OutputPort({ out }: { out: FlowOutput }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.blockFlow;
  let body: ReactNode;
  if (out.state === 'kein-lauf')
    body = (
      <p className={classes.quiet} title={t.outStateTip['kein-lauf']}>
        {t.outState['kein-lauf']}
      </p>
    );
  else if (out.state === 'nicht-gelaufen')
    body = <p className={classes.warning}>{t.outState['nicht-gelaufen'](out.reason)}</p>;
  else if (out.state === 'eingang-fehlt')
    body = (
      <>
        <p className={classes.warning} title={t.outStateTip['eingang-fehlt']}>
          {t.outState['eingang-fehlt']}
        </p>
        {/* The run's own words, where it said why („Wartet auf: …“). */}
        {out.reason ? <p className={classes.quiet}>{out.reason}</p> : null}
      </>
    );
  else if (out.state === 'leer')
    body = (
      <p className={classes.quiet} title={t.outStateTip.leer}>
        {t.outState.leer(out.name)}
      </p>
    );
  else if (out.form === 'positionen')
    body = (
      <>
        <p className={classes.strong}>{t.proposalCount(out.proposals.length)}</p>
        <ui.Table
          columns={[
            { key: 'short', label: t.proposalColumns.short },
            { key: 'quantity', label: t.proposalColumns.quantity, count: true },
            { key: 'unit', label: t.proposalColumns.unit },
            { key: 'source', label: t.proposalColumns.source },
          ]}
          rows={out.proposals.slice(0, PREVIEW_MAX_ROWS).map((p, i) => ({
            key: `${p.key}-${i}`,
            cells: {
              short: p.addOn ? `${t.addOn}: ${p.shortText}` : p.shortText,
              quantity: <Cell value={p.quantity} />,
              unit: <Cell value={p.unit} />,
              source: <Cell value={t.source(p.formula, p.rows)} />,
            },
          }))}
        />
        {out.proposals.length > PREVIEW_MAX_ROWS ? (
          <p className={classes.quiet}>{t.moreRows(out.proposals.length - PREVIEW_MAX_ROWS)}</p>
        ) : null}
      </>
    );
  else if (out.form === 'lv')
    body = out.lvs.map((lv, i) => (
      <LvPreview
        key={`${lv.name}-${i}`}
        preview={lvPreview(lv.name, lv.titles, lv.positions) as Extract<Preview, { kind: 'lv' }>}
      />
    ));
  else if (out.form === 'befunde')
    body = (
      <>
        <p className={classes.strong}>{t.findingCount(out.findings.length)}</p>
        {out.findings.length > 0 ? (
          <ul data-block-out-findings={out.findings.length}>
            {out.findings.map((f, i) => (
              <li key={`${i}-${f.text}`} data-severity={f.severity}>
                <span className={classes.strong}>{t.severity[f.severity] ?? f.severity}</span>{' '}
                {f.text}
                {f.oz ? <span className={classes.quiet}>{` · ${t.at(f.oz)}`}</span> : null}
                {f.hint ? (
                  <span className={`${classes.quiet} ${classes.small}`}>{` · ${f.hint}`}</span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
      </>
    );
  else if (out.form === 'text')
    body = out.texts.map((x, i) => (
      <div key={`${x.title ?? ''}-${i}`} data-block-out-text="">
        {x.title ? <p className={classes.strong}>{x.title}</p> : null}
        {x.text.split(/\n{2,}/).map((para, k) => (
          <p key={k}>{para}</p>
        ))}
      </div>
    ));
  if (
    body === undefined ||
    (out.state === 'werte' &&
      (out.form === 'liste' || out.form === 'tabelle' || out.form === 'datei'))
  ) {
    body = (
      <>
        {body}
        {out.tables.map((table, i) => (
          <FlowTable key={i} table={table} />
        ))}
        {out.files.length > 0 ? (
          <ul aria-label={t.files}>
            {out.files.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        ) : null}
      </>
    );
  }
  return (
    <div
      data-block-out-port={out.port}
      data-block-out-form={out.form}
      data-block-out-state={out.state}
    >
      <ui.Subheading>{out.name}</ui.Subheading>
      {body}
    </div>
  );
}

/** Right: what goes out at each output, in the form the next block gets it. `after` stands below (the result files). */
export function BlockOutput({ block, after }: { block: string; after?: ReactNode }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.blockFlow;
  const flow = useBlockFlow(block);
  return (
    <section data-block-out={block} aria-label={t.out}>
      <ui.Subheading>{t.out}</ui.Subheading>
      {flow.outputs.length === 0 ? (
        <p className={classes.quiet} title={t.noOutputsTip}>
          {t.noOutputs}
        </p>
      ) : null}
      {flow.outputs.map((out) => (
        <OutputPort key={out.port} out={out} />
      ))}
      {after}
    </section>
  );
}

/**
 * A block's page by the rule. `block` is its report id, `definition` its catalogue id (its steps are the
 * definition's; without any, one step). `choices` gives the planner's decisions per step (left, under what
 * arrived); `choice` stands in the first step. `after` stands under what goes out (the result files).
 */
export function BlockRulePage({
  block,
  definition,
  choices = {},
  choice,
  after,
}: {
  block: string;
  definition: string;
  choices?: Readonly<Record<string, ReactNode>>;
  choice?: ReactNode;
  after?: ReactNode;
}) {
  const { texts, classes } = useDesign();
  const t = texts.blockFlow;
  // A page without choices shows one step: the definition's only one, else „Übersicht“.
  const named = shippedBlock(definition)?.steps ?? [];
  const chosen = choice !== undefined || Object.keys(choices).length > 0;
  const names = chosen && named.length > 0 ? named : named.length === 1 ? named : [t.oneStep];
  const steps: Record<string, StepContent> = {};
  names.forEach((name, i) => {
    const own = choices[name] ?? (i === 0 ? choice : undefined);
    steps[name] = {
      content: (
        <StepHalves
          step={name}
          start={55}
          first={
            <>
              <BlockArrived block={block} />
              {own ?? <p className={classes.quiet}>{t.nothingToChoose}</p>}
            </>
          }
          second={<BlockOutput block={block} after={after} />}
        />
      ),
    };
  });
  return (
    <div data-block-rule={block}>
      <BlockSteps definition={definition} steps={steps} only={names} />
    </div>
  );
}
