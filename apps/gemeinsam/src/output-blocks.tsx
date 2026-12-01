/**
 * The Ausgabe-Bausteine of the open workflow, shown in
 * every layout above the list of exported files: per block its format (block config `format`) and
 * the button „Schreiben“. The last run's preparation says what would be written; only the button
 * writes (`ausgabeSchreiben`), never a run. Planned formats stand in the list, marked „geplant“.
 * GAEB of an LV with positions without quantity is written only with „Trotzdem schreiben“, ticked
 * for the next write.
 */
import {
  OUTPUT_FORMATE,
  outputFromRun,
  isGaebFormat,
  isOutputBlock,
  missingQuantities,
  missingQuantityList,
  useStore,
} from '@lv-studio/app-state';
import { blockById } from '@lv-studio/workflow';
import { useState } from 'react';
import { useDesign } from './design.js';

const st = () => useStore.getState();

function Output({ blockId }: { blockId: string }) {
  const block = useStore((s) => s.workflow.blocks.find((b) => b.id === blockId) ?? null);
  const run = useStore((s) => outputFromRun(s.runReport?.outputs.get(blockId)?.list, blockId));
  const { ui, texts, services, classes } = useDesign();
  const [allowMissing, setAllowMissing] = useState(false);
  const t = texts.trackPages;
  if (!block || !isOutputBlock(block.definition)) return null;
  const def = OUTPUT_FORMATE[block.definition];
  const name = blockById(block.definition)?.name ?? block.definition;
  const format =
    typeof block.config.format === 'string' ? block.config.format : (run?.format ?? def.standard);
  const chosen = def.formate.find((f) => f.id === format);
  const missing = block.definition === 'tabelle-gaeb' && isGaebFormat(format) && run?.lv ? missingQuantities(run.lv.positions) : [];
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
          disabled={!run || !!chosen?.geplant || (missing.length > 0 && !allowMissing)}
          data={{ 'data-ausgabe-schreiben': blockId }}
          onClick={() =>
            void (missing.length > 0 && allowMissing ? st().outputWrite(blockId, { allowMissingQuantity: true }) : st().outputWrite(blockId))
              .then((r) => {
                services.reportMessage(r.ok ? r.text : r.reason);
                // The override is for one write, never kept.
                if (r.ok) setAllowMissing(false);
              })
          }
        >
          {t.writeOutput}
        </ui.Button>
      </ui.Row>
      {chosen?.geplant ? <p className={classes.warning}>{chosen.geplant}</p> : null}
      {missing.length > 0 ? (
        <div data-missing-quantity={missing.length}>
          <p className={classes.warning}>▲ {t.outputMissingQuantity(missingQuantityList(missing))}</p>
          <ui.Tick label={t.outputAllowMissingQuantity} on={allowMissing} onSwitch={() => setAllowMissing(!allowMissing)} />
        </div>
      ) : null}
      {run ? (
        run.report.slice(0, 3).map((row) => (
          <p key={row} className={`${classes.quiet} ${classes.small}`}>
            {row}
          </p>
        ))
      ) : (
        <p className={classes.quiet}>{t.outputNotRun}</p>
      )}
    </div>
  );
}

/** Every Ausgabe-Baustein of the open workflow (top level), or nothing when there is none. */
export function OutputBlocks() {
  const { ui, texts } = useDesign();
  const ids = useStore((s) =>
    s.workflow.blocks
      .filter((b) => isOutputBlock(b.definition))
      .map((b) => b.id)
      .join('|'),
  );
  if (!ids) return null;
  return (
    <ui.Section
      title={texts.trackPages.outputTitle}
      lead={texts.trackPages.outputLead}
      data={{ 'data-ausgabe-bausteine': '' }}
    >
      {ids.split('|').map((id) => (
        <Output key={id} blockId={id} />
      ))}
    </ui.Section>
  );
}
