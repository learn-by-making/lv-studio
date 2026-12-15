/**
 * The page of „LV-Vergleich“ (NE8.4) by the rule of every block's page: its step „Vergleich“ on top; left what
 * arrived, which LV stands left and which right (from itself when exactly two arrive), and the counts of the
 * last comparison; right what goes out: the Befunde, one per difference, each with its OZ (`BlockOutput`).
 * A choice writes the block's config (`links`, `rechts`) and runs the chain. Neither LV is changed.
 *
 * Read through app-state (`lvComparisonCandidatesOf`, `lvComparisonOf`). Like every shared part it writes no
 * class of its own, no colour and no word.
 */
import { lvComparisonCandidatesOf, lvComparisonOf, useStore } from '@lv-studio/app-state';
import { blockAt } from '@lv-studio/workflow';
import { useMemo } from 'react';
import { useDesign } from '../controls/design.js';
import { showHint } from '../controls/hint.js';
import { BlockArrived, BlockOutput } from '../dock/block-flow.js';
import { BlockSteps, StepHalves } from '../dock/block-steps.js';

const EMPTY: Readonly<Record<string, unknown>> = {};
const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : '');

/** The page of the „LV-Vergleich“ block at report id `block`. */
export function LvComparisonPage({ block }: { block: string }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.lvComparison;
  const workflow = useStore((s) => s.workflow);
  const blockFiles = useStore((s) => s.blockFiles);
  const report = useStore((s) => s.runReport);
  const config = useStore((s) => blockAt(s.workflow, block)?.config ?? EMPTY);
  const candidates = useMemo(
    () => lvComparisonCandidatesOf({ workflow, blockFiles, runReport: report }, block),
    [workflow, blockFiles, report, block],
  );
  const comparison = useMemo(() => lvComparisonOf(report, block), [report, block]);
  const plainId = block.split('/').at(-1) as string;
  const left = text(config.links);
  const right = text(config.rechts);
  const label = (key: string) => (key === 'lv' ? t.own : key);
  const write = (side: 'links' | 'rechts', value: string) => {
    useStore.getState().setBlockConfig(plainId, { [side]: value === '' ? undefined : value });
    void services.recalculate();
    // The same LV on both sides compares nothing: the state word stays, the hint comes at the choice (NF8b).
    if (value !== '' && value === (side === 'links' ? right : left)) {
      showHint(
        'lv-vergleich.dasselbe-lv',
        document.querySelector(`[data-lv-comparison="${block}"] [data-lv-comparison-choice]`),
        t.sameBothHint,
      );
    }
  };
  const options = [
    { value: '', label: t.automatic },
    ...candidates.map((c) => ({ value: c.key, label: label(c.key) })),
  ];
  const choice = (
    <div data-lv-comparison-choice={`${left}|${right}`}>
      {candidates.length === 0 ? (
        <p className={classes.warning} title={t.noneTip} data-lv-comparison-missing="">
          {t.none}
        </p>
      ) : null}
      {candidates.length === 1 ? (
        <p className={classes.warning} title={t.oneTip} data-lv-comparison-missing="">
          {t.one}
        </p>
      ) : null}
      {candidates.length > 0 ? (
        <ui.Row kind="auswahl">
          <ui.Choice
            label={t.left}
            name={`lv-vergleich-links-${block}`}
            value={left}
            list
            options={options}
            onChoice={(v) => write('links', v)}
          />
          <ui.Choice
            label={t.right}
            name={`lv-vergleich-rechts-${block}`}
            value={right}
            list
            options={options}
            onChoice={(v) => write('rechts', v)}
          />
        </ui.Row>
      ) : null}
      {left !== '' && left === right ? <p className={classes.warning}>{t.sameBoth}</p> : null}
      {comparison ? (
        <>
          <p className={classes.quiet}>{t.compared(comparison.left, comparison.right)}</p>
          <p
            className={classes.strong}
            data-lv-comparison-counts={`${comparison.counts.gleich}/${comparison.counts.geaendert}/${comparison.counts.nurLinks}/${comparison.counts.nurRechts}`}
          >
            {t.counts(
              comparison.counts.gleich,
              comparison.counts.geaendert,
              comparison.counts.nurLinks,
              comparison.counts.nurRechts,
            )}
          </p>
          {comparison.notApplied.map((n) => (
            <p key={n} className={`${classes.quiet} ${classes.small}`}>
              {t.notApplied(n)}
            </p>
          ))}
        </>
      ) : null}
    </div>
  );
  return (
    <div data-lv-comparison={block}>
      <BlockSteps
        definition="lv-vergleich"
        steps={{
          Vergleich: {
            lead: t.stepTip,
            content: (
              <StepHalves
                step="Vergleich"
                start={45}
                first={
                  <>
                    <BlockArrived block={block} />
                    {choice}
                  </>
                }
                second={<BlockOutput block={block} />}
              />
            ),
          },
        }}
      />
    </div>
  );
}
