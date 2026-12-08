/**
 * The page of a part LV: an LVZ that is not the Gewerk's main LV (`mainLvBlock`) —
 * the Positionsliste, „Teil-LV Böden“, „Teil-LV Türen“ in Lindenhof — shows the LV it gave in the
 * last run, read only. Only the main LV carries the manual layer (`carryManual`), so a part LV is
 * not edited here; the line above the table says so and leads to the main LV.
 *
 * Like every shared part it writes no class and no colour: the table is the file preview's LV
 * (`LvPreview`, `data-preview-lv`), the page is `data-part-lv`.
 */
import { lvOfBlock, lvPreview, type Preview, useStore } from '@lv-studio/app-state';
import { blockAt, instanceLabel, mainLvBlock, reportId, type Workflow } from '@lv-studio/workflow';
import { useDesign } from '../controls/design.js';
import { EstimateCount, useEstimates } from './estimates.js';
import { LvPreview } from './file-preview.js';
import { StaleLine } from './refresh.js';

/** The report id (`wf-x/id`) of the Gewerk's main LV, or null when the graph has no LVZ. */
export function mainLvId(root: Workflow): string | null {
  const m = mainLvBlock(root);
  return m ? reportId(m.path, m.block.id) : null;
}

/** Whether the block at a report id is the main LV — or no main LV is known, so the grid stays. */
export function isMainLv(root: Workflow, id: string): boolean {
  const main = mainLvId(root);
  return main === null || main === id;
}

/** The part LV at report id `block`, from the last run, read only. */
export function PartLv({ block, toLv }: { block: string; toLv: () => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.workflowTabs;
  const root = useStore((s) => s.workflow);
  const report = useStore((s) => s.runReport);
  const lv = lvOfBlock(report, block);
  const estimates = useEstimates(block);
  const main = mainLvBlock(root);
  const own = blockAt(root, block);
  const name = own ? instanceLabel(own) : block;
  return (
    <div data-part-lv={block}>
      {/* Not current: the mark with ↻ at the head. */}
      <StaleLine rid={block} />
      <ui.Row kind="aktionen">
        <span className={classes.quiet} data-part-lv-note="">
          {main ? t.partLv(instanceLabel(main.block)) : t.partLvNoMain}
        </span>
        {main ? (
          <ui.Button kind="link" onClick={toLv} data={{ 'data-part-lv-main': '' }}>
            {t.toMainLv}
          </ui.Button>
        ) : null}
        <EstimateCount block={block} />
      </ui.Row>
      {lv ? (
        <LvPreview preview={lvPreview(name, lv.titles, lv.positions) as Extract<Preview, { kind: 'lv' }>} estimates={estimates} />
      ) : (
        <>
          <p className={classes.quiet}>{t.partLvNotRun}</p>
          <ui.Button onClick={() => void services.recalculate()}>{t.partLvRefresh}</ui.Button>
        </>
      )}
    </div>
  );
}
