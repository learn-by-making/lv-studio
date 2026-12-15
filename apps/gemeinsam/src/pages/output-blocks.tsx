/**
 * The Ausgabe-Bausteine of the open workflow, shown in
 * every layout above the list of exported files. „LV ausgeben“: its formats as ticks (block config
 * `formats`) and one „Schreiben“ per ticked format; „Bericht schreiben“: its format (config `format`)
 * and „Schreiben“. The last run's preparation says what would be written; the result files of the
 * run are on the node, and only the button puts a file into the project (`outputWrite`), never a
 * run. Planned formats stand in the list, marked „geplant“.
 * GAEB of an LV with positions without quantity is written only with „Trotzdem schreiben“, ticked
 * for the next write.
 */
import {
  OUTPUT_FORMATE,
  outputFromRun,
  outputsFromRun,
  isGaebFormat,
  isOutputBlock,
  missingQuantities,
  missingQuantityList,
  tickedFormats,
  tickFormat,
  useStore,
} from '@lv-studio/app-state';
import { unevenOutline, unevenOutlineSentence } from '@lv-studio/lv-model';
import { blockById } from '@lv-studio/workflow';
import { useState } from 'react';
import { useDesign } from '../controls/design.js';

const st = () => useStore.getState();

/** „LV ausgeben“: the formats as ticks, one „Schreiben“ per ticked format. */
function LvOutput({ blockId }: { blockId: string }) {
  const block = useStore((s) => s.workflow.blocks.find((b) => b.id === blockId) ?? null);
  const runs = useStore((s) => s.runReport?.outputs.get(blockId)?.list);
  const { ui, texts, services, classes } = useDesign();
  const [allowMissing, setAllowMissing] = useState(false);
  const t = texts.trackPages;
  if (!block) return null;
  const prepared = outputsFromRun(runs, blockId);
  const run = prepared[0] ?? null;
  const def = OUTPUT_FORMATE['lv-ausgeben'];
  const name = blockById(block.definition)?.name ?? block.definition;
  const ticked = tickedFormats(block.config);
  const missing = run?.lv && ticked.some(isGaebFormat) ? missingQuantities(run.lv.positions) : [];
  // Positions on different levels (NE1b.3): warned in the engine's sentence; every format is still written.
  const uneven = run?.lv ? unevenOutline(run.lv) : null;
  const write = (format: string) =>
    void (missing.length > 0 && allowMissing && isGaebFormat(format)
      ? st().outputWrite(blockId, { format, allowMissingQuantity: true })
      : st().outputWrite(blockId, { format })
    ).then((r) => {
      services.reportMessage(r.ok ? r.text : r.reason);
      // The override is for one write, never kept.
      if (r.ok && isGaebFormat(format)) setAllowMissing(false);
    });
  return (
    <div data-ausgabe-baustein={blockId}>
      <p className={classes.small} title={t.outputFormatsTip}>
        {t.outputFormats(name)}
      </p>
      <div data-ausgabe-formate={blockId}>
        {def.formate.map((f) => {
          const on = ticked.includes(f.id);
          return (
            <ui.Tick
              key={f.id}
              label={f.geplant ? t.outputPlanned(f.label) : f.label}
              on={on}
              onSwitch={() => {
                st().setBlockConfig(blockId, tickFormat(block.config, f.id, !on));
                void services.recalculate();
              }}
            />
          );
        })}
      </div>
      {ticked.length === 0 ? (
        <p className={classes.warning} title={t.outputNoFormatTip}>
          {t.outputNoFormat}
        </p>
      ) : null}
      {ticked.map((id) => {
        const f = def.formate.find((x) => x.id === id);
        const label = f?.label ?? id;
        const stopped = isGaebFormat(id) && missing.length > 0 && !allowMissing;
        return (
          <div key={id} data-ausgabe-format={id}>
            <ui.Row kind="aktionen">
              <ui.Button
                kind="haupt"
                label={t.outputWriteOf(`${name} · ${label}`)}
                disabled={!run || !f || !!f.geplant || stopped}
                data={{ 'data-ausgabe-schreiben': `${blockId}:${id}` }}
                onClick={() => write(id)}
              >
                {t.writeOutputAs(label)}
              </ui.Button>
            </ui.Row>
            {f?.geplant ? <p className={classes.warning}>{f.geplant}</p> : null}
          </div>
        );
      })}
      {missing.length > 0 ? (
        <div data-missing-quantity={missing.length}>
          <p className={classes.warning}>▲ {t.outputMissingQuantity(missingQuantityList(missing))}</p>
          <ui.Tick label={t.outputAllowMissingQuantity} on={allowMissing} onSwitch={() => setAllowMissing(!allowMissing)} />
        </div>
      ) : null}
      {uneven ? (
        <p data-uneven-outline="" role="note" className={classes.warning}>
          ▲ {unevenOutlineSentence(uneven)}
        </p>
      ) : null}
      {run ? (
        <p className={`${classes.quiet} ${classes.small}`}>{run.report[0]}</p>
      ) : (
        <p className={classes.quiet} title={t.outputNotRunTip}>
          {t.outputNotRun}
        </p>
      )}
    </div>
  );
}

/** „Bericht schreiben“: one format, one „Schreiben“. */
function ReportOutput({ blockId }: { blockId: string }) {
  const block = useStore((s) => s.workflow.blocks.find((b) => b.id === blockId) ?? null);
  const run = useStore((s) => outputFromRun(s.runReport?.outputs.get(blockId)?.list, blockId));
  const { ui, texts, services, classes } = useDesign();
  const t = texts.trackPages;
  if (block?.definition !== 'bericht-schreiben') return null;
  const def = OUTPUT_FORMATE['bericht-schreiben'];
  const name = blockById(block.definition)?.name ?? block.definition;
  const format = typeof block.config.format === 'string' ? block.config.format : (run?.format ?? def.standard);
  const chosen = def.formate.find((f) => f.id === format);
  return (
    <div data-ausgabe-baustein={blockId}>
      <ui.Row kind="aktionen">
        <ui.Choice
          label={t.outputFormat(name)}
          name={`ausgabe-format-${blockId}`}
          value={format}
          options={def.formate.map((f) => ({
            value: f.id,
            label: f.geplant ? t.outputPlanned(f.label) : f.label,
          }))}
          onChoice={(value) => {
            st().setBlockConfig(blockId, { format: value });
            void services.recalculate();
          }}
        />
        <ui.Button
          kind="haupt"
          label={t.outputWriteOf(name)}
          disabled={!run || !!chosen?.geplant}
          data={{ 'data-ausgabe-schreiben': blockId }}
          onClick={() => void st().outputWrite(blockId).then((r) => services.reportMessage(r.ok ? r.text : r.reason))}
        >
          {t.writeOutput}
        </ui.Button>
      </ui.Row>
      {chosen?.geplant ? <p className={classes.warning}>{chosen.geplant}</p> : null}
      {run ? (
        run.report.slice(0, 3).map((row) => (
          <p key={row} className={`${classes.quiet} ${classes.small}`}>
            {row}
          </p>
        ))
      ) : (
        <p className={classes.quiet} title={t.outputNotRunTip}>
          {t.outputNotRun}
        </p>
      )}
    </div>
  );
}

/** Every Ausgabe-Baustein of the open workflow (top level), or nothing when there is none. */
export function OutputBlocks() {
  const { ui, texts } = useDesign();
  const blocks = useStore((s) =>
    s.workflow.blocks
      .filter((b) => isOutputBlock(b.definition))
      .map((b) => `${b.definition}:${b.id}`)
      .join('|'),
  );
  if (!blocks) return null;
  return (
    <ui.Section title={texts.trackPages.outputTitle} data={{ 'data-ausgabe-bausteine': '' }}>
      {blocks.split('|').map((entry) => {
        const at = entry.indexOf(':');
        const definition = entry.slice(0, at);
        const id = entry.slice(at + 1);
        return definition === 'lv-ausgeben' ? <LvOutput key={id} blockId={id} /> : <ReportOutput key={id} blockId={id} />;
      })}
    </ui.Section>
  );
}
