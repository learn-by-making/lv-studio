/**
 * The page of „Übernehmen“ (NE8.3) by the rule of every block's page: its step „Markieren“ on top; left what
 * arrived and the templates with every position and its decision (übernehmen, prüfen, verwerfen; a second
 * click takes it back: silence is no „übernehmen“), right what goes out (the proposals without quantity and
 * price, with their template as source, `BlockOutput`). A mark writes the block's config (`auswahl`) and runs
 * the chain, so the right side follows it. The Vorlagen of the Vorlagenbibliothek are a rare setting and stand
 * in „Eigenschaften“.
 *
 * Read and written through app-state (`adoptTemplatesOf`, `adoptDecisionOf`, `adoptMark`, `adoptCounts`).
 * Like every shared part it writes no class of its own, no colour and no word.
 */
import {
  adoptCounts,
  adoptDecisionOf,
  adoptMark,
  adoptTemplatesOf,
  type AdoptTemplate,
  useStore,
} from '@lv-studio/app-state';
import { shortTextOf } from '@lv-studio/lv-model';
import { blockAt } from '@lv-studio/workflow';
import { useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { BlockArrived, BlockOutput } from '../dock/block-flow.js';
import { BlockSteps, StepHalves } from '../dock/block-steps.js';

const EMPTY: Readonly<Record<string, unknown>> = {};
const DECISIONS = ['uebernehmen', 'pruefen', 'verwerfen'] as const;
const nameOf = (t: AdoptTemplate) => ('lv' in t ? t.lv.name : t.name);

/** The page of the „Übernehmen“ block at report id `block`. */
export function AdoptPage({ block }: { block: string }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.adopt;
  const workflow = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const report = useStore((s) => s.runReport);
  const config = useStore((s) => blockAt(s.workflow, block)?.config ?? EMPTY);
  const templates = useMemo(
    () => adoptTemplatesOf({ workflow, blockFiles, runReport: report }, block),
    [workflow, blockFiles, report, block],
  );
  const [chosen, setChosen] = useState<string | null>(null);
  const plainId = block.split('/').at(-1) as string;
  const shown = templates.find((x) => nameOf(x) === chosen) ?? templates[0];
  const readable = templates.flatMap((x) => ('lv' in x ? [x.lv] : []));
  const counts = adoptCounts(config, readable);

  const decide = (
    lv: Extract<AdoptTemplate, { lv: unknown }>['lv'],
    key: string,
    d: (typeof DECISIONS)[number] | null,
  ) => {
    useStore.getState().setBlockConfig(plainId, adoptMark(config, lv, key, d));
    void services.recalculate();
  };

  const left = (
    <>
      <BlockArrived block={block} />
      {templates.length === 0 ? (
        <p className={classes.warning} title={t.noTemplateTip} data-adopt-missing="">
          {t.noTemplate}
        </p>
      ) : null}
      {templates.length > 1 ? (
        <ui.Choice
          label={t.template}
          name={`uebernehmen-vorlage-${block}`}
          value={shown ? nameOf(shown) : ''}
          list
          options={templates.map((x) => ({ value: nameOf(x), label: nameOf(x) }))}
          onChoice={setChosen}
        />
      ) : null}
      {readable.length > 0 ? (
        <p
          className={classes.strong}
          data-adopt-counts={`${counts.uebernehmen}/${counts.pruefen}/${counts.verwerfen}/${counts.offen}`}
        >
          {t.counts(counts.uebernehmen, counts.pruefen, counts.verwerfen, counts.offen)}
        </p>
      ) : null}
      {shown && 'why' in shown ? (
        <p className={classes.warning}>{t.unreadable(shown.name, shown.why)}</p>
      ) : null}
      {shown && 'lv' in shown ? (
        <div data-adopt-template={shown.lv.name}>
          <p className={classes.quiet}>
            {t.templateLine(
              shown.lv.name,
              t.from[shown.from] ?? shown.from,
              shown.lv.positions.length,
            )}
          </p>
          <ui.Table
            columns={[
              { key: 'oz', label: t.columns.oz },
              { key: 'short', label: t.columns.short },
              { key: 'unit', label: t.columns.unit },
              { key: 'decision', label: t.columns.decision },
            ]}
            rows={shown.lv.positions.map((p) => {
              const now = adoptDecisionOf(config, shown.lv.name, p.key);
              return {
                key: p.key,
                cells: {
                  oz: p.oz,
                  short: shortTextOf(p),
                  unit: p.unit || (
                    <span
                      className={classes.quiet}
                      role="img"
                      aria-label={t.missing}
                      title={t.missing}
                    >
                      {t.missingSign}
                    </span>
                  ),
                  decision: (
                    <span data-adopt-decision={p.key} data-adopt-now={now ?? 'offen'}>
                      {DECISIONS.map((d) => {
                        const word = t.decisions[d] ?? d;
                        const on = now === d;
                        return (
                          <ui.Button
                            key={d}
                            kind="link"
                            pressed={on}
                            label={on ? t.takeBack(word, p.oz) : t.decide(word, p.oz)}
                            onClick={() => decide(shown.lv, p.key, on ? null : d)}
                            data={{ 'data-adopt-choice': d }}
                          >
                            {word}
                          </ui.Button>
                        );
                      })}
                    </span>
                  ),
                },
              };
            })}
          />
        </div>
      ) : null}
    </>
  );

  return (
    <div data-adopt={block}>
      <BlockSteps
        definition="uebernehmen-bewerten"
        steps={{
          Markieren: {
            lead: t.stepTip,
            content: (
              <StepHalves
                step="Markieren"
                start={55}
                first={left}
                second={<BlockOutput block={block} />}
              />
            ),
          },
        }}
      />
    </div>
  );
}
