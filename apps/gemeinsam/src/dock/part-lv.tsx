/**
 * Teil-LVs on screen (NE10): every LV block is a Hauptbaustein, so a Teil-LV — an LVZ that is not the
 * Gewerk's main LV (`mainLvBlock`): the Positionsliste, „Teil-LV Böden“, „Teil-LV Türen“ in Lindenhof —
 * is worked in on its own page with the LV grid, its layer held while the page shows (`useHoldLv`).
 * `LvRoleLine` says above a Teil-LV's grid which LV it is (the main LV begins with its table, NF5f). In a page window of its own a Teil-LV stays the
 * LV it gave in the last run, read only (`PartLv`): two grids on two LVs at once are not built.
 *
 * Like every shared part it writes no class and no colour: the table is the file preview's LV
 * (`LvPreview`, `data-preview-lv`), the page is `data-part-lv`, the line `data-lv-role`.
 */
import { lvOfBlock, lvPreview, lvRoleOf, type Preview, useStore } from '@lv-studio/app-state';
import { blockAt, instanceLabel, mainLvBlock, reportId, type Workflow } from '@lv-studio/workflow';
import { type ReactNode, useEffect, useMemo } from 'react';
import { useDesign } from '../controls/design.js';
import { EstimateCount, useEstimates } from './estimates.js';
import { LvPreview } from './file-preview.js';
import { GonePositions } from './lv-status.js';
import { LvStandsArea } from './lv-stands.js';
import { BlockHead } from './block-head.js';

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
      {/* The head line (NF5a): the state in a word, ↻, the Prüfpunkt's „bestätigen“. */}
      <BlockHead rid={block} />
      <ui.Row kind="aktionen">
        <span className={classes.quiet} data-part-lv-note="" title={main ? t.partLvTip(instanceLabel(main.block)) : undefined}>
          {t.partLvNoMain}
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

/**
 * While the page of the Teil-LV at report id `block` shows, its manual layer stands in the project's LV
 * fields (`holdLv`), so the grid, its edits, undo and conflicts work on it; leaving the page gives the
 * main LV back. True once it is held.
 */
export function useHoldLv(block: string): boolean {
  const held = useStore((s) => s.project?.lvHeld?.block ?? null);
  const hasProject = useStore((s) => s.project !== null);
  useEffect(() => {
    if (!hasProject) return;
    useStore.getState().holdLv(block);
    return () => {
      if (useStore.getState().project?.lvHeld?.block === block) useStore.getState().holdLv(null);
    };
  }, [block, hasProject]);
  return held === block;
}

/** In words above an LV's grid: the main LV with the Teil-LVs in it, or a Teil-LV and where it stands. */
export function LvRoleLine({ block, toLv }: { block: string; toLv: () => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.workflowTabs;
  const workflow = useStore((s) => s.workflow);
  const runReport = useStore((s) => s.runReport);
  const project = useStore((s) => s.project);
  const role = useMemo(() => lvRoleOf({ workflow, runReport, project }, block), [workflow, runReport, project, block]);
  if (role.kind === 'haupt') {
    return (
      <p className={classes.quiet} data-lv-role="haupt">
        {role.teile.length > 0
          ? t.lvRoleMainWith(role.name, role.teile.map((j) => t.lvRolePart(j.name, j.key)).join(', '))
          : t.lvRoleMain(role.name)}
      </p>
    );
  }
  return (
    <ui.Row kind="aktionen">
      <span className={classes.quiet} data-lv-role="teil" title={role.main ? t.lvRoleTeilTip : undefined}>
        {role.main ? t.lvRoleTeil(role.name, role.main.name) : t.partLvNoMain}
        {role.joinedAs ? ` ${t.lvRoleTeilJoined(role.joinedAs)}` : ''}
      </span>
      {role.main ? (
        <ui.Button kind="link" onClick={toLv} data={{ 'data-part-lv-main': '' }}>
          {t.toMainLv}
        </ui.Button>
      ) : null}
    </ui.Row>
  );
}

/**
 * The page of a Teil-LV: the LV grid of that block (asked by report id, held while shown), with its
 * line, „nicht aktuell“ with ↻, its Stände and its „entfallen“ positions, as the main LV has them.
 */
export function TeilLvPage({ block, lvGrid, toLv }: { block: string; lvGrid: ReactNode; toLv: () => void }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.workflowTabs;
  const held = useHoldLv(block);
  const empty = useStore((s) => (s.project?.positions.length ?? 0) === 0);
  return (
    <div data-teil-lv={block}>
      <BlockHead rid={block} />
      <LvRoleLine block={block} toLv={toLv} />
      {!held ? null : empty ? (
        <>
          <p className={classes.quiet}>{t.lvRoleTeilEmpty}</p>
          <ui.Button onClick={() => void services.recalculate()}>{t.partLvRefresh}</ui.Button>
        </>
      ) : (
        <>
          <LvStandsArea block={block} lv={lvGrid} />
          <GonePositions />
        </>
      )}
    </div>
  );
}
