/**
 * The page of „Vergabeterminplan“ (NE8.6) by the rule of every block's page: its step „Termine“ on top; left
 * what arrived, the Stichtag (config `heute`) and the run's report; right the plan as the block gives it: per
 * Los its procedure (provisional said in words), its Ausführungsbeginn and buffer, and every step with its
 * latest and earliest end, the buffer in Arbeitstagen (late said in a word, never by colour alone) and its
 * state; then the Befunde and what was not checked. A missing date is shown as missing.
 *
 * Read through app-state (`awardScheduleOf`). Like every shared part it writes no class of its own, no colour
 * and no word.
 */
import { awardScheduleOf, useStore } from '@lv-studio/app-state';
import { blockAt } from '@lv-studio/workflow';
import { type ReactNode, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { BlockArrived, BlockOutput } from '../dock/block-flow.js';
import { BlockSteps, StepHalves } from '../dock/block-steps.js';

const EMPTY: Readonly<Record<string, unknown>> = {};
const de = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : null);

function Today({ blockId, value }: { blockId: string; value: string }) {
  const { ui, texts, services } = useDesign();
  const [d, setD] = useState(value);
  return (
    <ui.Input
      label={texts.awardSchedule.today}
      tip={texts.awardSchedule.todayTip}
      kind="datum"
      value={d}
      onChange={setD}
      onDone={() => {
        if (d === value) return;
        useStore.getState().setBlockConfig(blockId, { heute: d.trim() || undefined });
        void services.recalculate();
      }}
    />
  );
}

/** The plan the block gives: per Los its steps with their dates. */
function Plan({ block }: { block: string }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.awardSchedule;
  const p = useStore((s) => awardScheduleOf(s.runReport, block));
  if (!p) return null;
  const missing = (v: string | null): ReactNode =>
    v ?? (
      <span className={classes.quiet} role="img" aria-label={t.missing} title={t.missing}>
        {t.missingSign}
      </span>
    );
  const c = p.berechnung;
  return (
    <section data-vtp-plan={c.lose.length} aria-label={t.head}>
      <ui.Subheading>{t.head}</ui.Subheading>
      {c.lose.map((l) => (
        <div key={l.losId} data-vtp-los={l.losId}>
          <p className={classes.strong}>{t.lot(l.losNr, l.gewerkName)}</p>
          <p
            className={classes.small}
            title={l.verfahrenQuelle === 'vorlaeufig' ? t.provisionalTip : undefined}
          >
            {t.lotLine(
              l.verfahrenLabel,
              l.verfahrenQuelle === 'vorlaeufig',
              de(l.ausfuehrungsbeginn) ?? t.missingSign,
              l.pufferAT,
            )}
          </p>
          {l.berechnet ? (
            <ui.Table
              columns={[
                { key: 'step', label: t.columns.step },
                { key: 'latest', label: t.columns.latest },
                { key: 'earliest', label: t.columns.earliest },
                { key: 'buffer', label: t.columns.buffer, count: true },
                { key: 'state', label: t.columns.state },
              ]}
              rows={l.schritte.map((s) => ({
                key: s.schrittId,
                cells: {
                  step: s.label,
                  latest: missing(de(s.spaetestEnde)),
                  earliest: missing(de(s.fruehestEnde)),
                  buffer:
                    s.pufferAT === null ? (
                      missing(null)
                    ) : s.pufferAT < 0 ? (
                      <span
                        className={classes.warning}
                        data-vtp-late=""
                      >{`${s.pufferAT} · ${t.late}`}</span>
                    ) : (
                      String(s.pufferAT)
                    ),
                  state: t.states[s.status] ?? s.status,
                },
              }))}
            />
          ) : (
            <p className={classes.warning}>{t.notComputed(l.grund ?? '')}</p>
          )}
        </div>
      ))}
      {c.befunde.length > 0 ? (
        <>
          <ui.Subheading>{t.findings}</ui.Subheading>
          <ul data-vtp-befunde={c.befunde.length}>
            {c.befunde.map((f, i) => (
              <li key={`${f.code}-${i}`} data-severity={f.schwere}>
                <span className={classes.strong}>{t.severity[f.schwere] ?? f.schwere}</span>{' '}
                {f.text}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {c.nichtGeprueft.map((n) => (
        <p key={n.pruefung} className={`${classes.quiet} ${classes.small}`}>
          {t.notChecked(n.pruefung, n.grund)}
        </p>
      ))}
    </section>
  );
}

/** The page of the „Vergabeterminplan“ block at report id `block`. */
export function AwardSchedulePage({ block }: { block: string }) {
  const { texts, classes } = useDesign();
  const t = texts.awardSchedule;
  const config = useStore((s) => blockAt(s.workflow, block)?.config ?? EMPTY);
  const p = useStore((s) => awardScheduleOf(s.runReport, block));
  const skipped = useStore((s) => s.runReport?.skipped.find((x) => x.id === block)?.reason ?? null);
  const plainId = block.split('/').at(-1) as string;
  const today = typeof config.heute === 'string' ? config.heute : '';
  const left = (
    <>
      <BlockArrived block={block} />
      <div data-vtp-heute={today}>
        <Today key={today} blockId={plainId} value={today} />
      </div>
      {p ? (
        <section data-vtp-bericht="" aria-label={t.report}>
          <p className={classes.strong}>{t.source(p.datei)}</p>
          {p.bericht.map((line) => (
            <p key={line} className={classes.small}>
              {line}
            </p>
          ))}
        </section>
      ) : (
        <p className={classes.warning} data-vtp-missing="" title={skipped ? undefined : t.noneTip}>
          {skipped ?? t.none}
        </p>
      )}
    </>
  );
  return (
    <div data-vtp={block}>
      <BlockSteps
        definition="vergabeterminplan"
        steps={{
          Termine: {
            lead: t.lead,
            content: (
              <StepHalves
                step="Termine"
                start={38}
                first={left}
                second={<BlockOutput block={block} after={<Plan block={block} />} />}
              />
            ),
          },
        }}
      />
    </div>
  );
}
