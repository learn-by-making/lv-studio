/**
 * Making the LV: what one run of the chain needs from the state, and what the store writes, says
 * and does after it.
 *
 * Plain functions over a state snapshot, so each step can be tested without the store. The store
 * action `generateLv` is the adapter: it calls `runWorkflow` once with what `runPlanOf` and
 * `runOptionsOf` give, applies the writes in the order of the functions below, reads the state
 * again where a write before may have changed it, shows the toasts and settles the pending sources.
 * Nothing here imports the store at run time or writes to it.
 */
import { elementTable } from '@lv-studio/bim';
import { appendLog, type GenerationResult, type GonePosition, releaseLvLayer, storeLvLayer } from '@lv-studio/core';
import { eur, netTotal, type Project, withoutAnyPrice } from '@lv-studio/lv-model';
import type { ProposalResult } from '@lv-studio/module-api';
import {
  allBlocks,
  type Bundle,
  changedSince,
  type FingerprintFile,
  hasBlock,
  LV_BLOCK_ID,
  mainLvBlock,
  neededFor,
  type RunOptions,
  type RunProgress,
  type RunReport,
  reportId,
  runSummary,
  valuesOf,
  type Workflow,
} from '@lv-studio/workflow';
import { estimateFillsOf, keepEstimateFills, keepEstimateProposals } from '../estimate-marks.js';
import { blockFingerprints } from '../node-state.js';
import type { LvWithFills } from '../price-fill.js';
import {
  checkResultsOf,
  type FiledFile,
  generatedLvs,
  type IfcModelSource,
  type RunnerContext,
} from '../runners.js';
import { hasModuleResults, moduleResultsOf } from '../module-results.js';
import type { BimState, StoreState } from '../store.js';

/** What the caller asks for: everything, or a refresh of one block (`target`), maybe forced. */
export interface GenerateLvOptions {
  target?: string;
  showProgress?: boolean;
  force?: boolean;
}

/**
 * What the store hands in because it is live or belongs to the store: the blocks read the state,
 * their files and the stack while they run, and a converter block files what it wrote.
 */
export type RunLinks = Pick<RunnerContext, 'files' | 'fileList' | 'state' | 'stack' | 'ablegen' | 'ablageFile'> & {
  now: () => string;
  /** The module the LV block calculates with. */
  moduleKey: string;
};

/** The block files and the active Stände' checksums of one block, read from the state when asked. */
export type FilesOf = (id: string) => readonly FingerprintFile[];

/** Everything one run needs, taken from the snapshot before it. */
export interface RunPlan {
  project: NonNullable<StoreState['project']>;
  workflow: Workflow;
  target: string | undefined;
  /** A forced run (`sourceLoaded`): the target runs, nothing else runs again, the LV is not written. */
  force: boolean;
  showProgress: boolean;
  /** The last run's report: a refresh passes on what is current since. */
  last: RunReport | null;
  /** The fingerprints of the last run. */
  then: Record<string, string> | null;
  /** The blocks changed since the last run, for a refresh; null: every block counts as changed. */
  changed: Set<string> | null;
  /** The LV block that makes the project's LV, found before the run. */
  mainLv: ReturnType<typeof mainLvBlock>;
  /** Its report id, or null. */
  mainRid: string | null;
  /** The runner context, with the store's live links in it. */
  context: RunnerContext;
}

/**
 * The BIM block's model as the runners see it, with its file text where the app still has it:
 * „IFC → Tabelle" and the IFC-Ansicht read the text, so a model wired into them works.
 */
function ifcModelOfBim(
  name: string,
  model: NonNullable<BimState['model']>,
  source: { name: string; text: string } | null,
): IfcModelSource {
  return source && source.name === name ? { name, model, text: source.text } : { name, model };
}

/** The runner context's plain values from the snapshot, with the store's links put in. */
function runnerContextOf(
  s: StoreState,
  project: RunPlan['project'],
  mainLv: RunPlan['mainLv'],
  links: RunLinks,
): RunnerContext {
  const { settings, rooms, bim } = s;
  // Block ids are unique on every level of a Gewerk's graph: the report id by the plain id.
  const rids = new Map(allBlocks(s.workflow).map((f) => [f.block.id, reportId(f.path, f.block.id)]));
  return {
    rooms,
    bimRooms: bim.mapped?.rooms ?? [],
    ifcModelle: bim.model ? [ifcModelOfBim(bim.fileName ?? 'Modell', bim.model, s.ifcSource)] : [],
    openings: s.openings,
    fixtures: s.fixtures,
    bimTable:
      bim.model && bim.pickedType && bim.pickedFields.length > 0
        ? (() => {
            const built = elementTable(bim.model, bim.pickedType, bim.pickedFields, {
              fileName: bim.fileName ?? undefined,
              filters: bim.filters,
              includeUnclear: bim.includeUnclear,
            });
            return { table: built.table, note: built.note, ...(bim.pickedType ? { type: bim.pickedType } : {}) };
          })()
        : null,
    checkRules: s.checkRules,
    info: project.info,
    notes: s.notes,
    services: s.services,
    existing: project.positions,
    existingTitles: project.titles,
    ...(project.outlineTexts ? { existingOutlineTexts: project.outlineTexts } : {}),
    // Only the main LV carries the manual layer.
    ...(mainLv ? { mainLv: mainLv.block.id } : {}),
    // Every other LV block carries its own layer (NE10), by its report id.
    lvLayerOf: (id) => {
      const rid = rids.get(id);
      return rid === undefined ? undefined : project.lvLayers?.find((l) => l.block === rid);
    },
    reportIdOf: (id) => rids.get(id),
    // A Hauptbaustein of texts keeps what the planner wrote, by report id (NE12.5).
    blockTextOf: (id) => {
      const rid = rids.get(id);
      return rid === undefined ? undefined : project.blockTexts?.find((t) => t.block === rid);
    },
    projectName: project.name,
    settings,
    moduleKey: links.moduleKey,
    files: links.files,
    fileList: links.fileList,
    ...(links.ablageFile ? { ablageFile: links.ablageFile } : {}),
    equivalent: s.equivalent,
    hints: s.hints,
    costsAssignment: s.costsAssignment,
    lvName: s.trackContext?.name ?? project.name,
    trade: s.trackContext?.trade ?? (project.info.gewerk || null),
    track: s.trackContext?.track ?? null,
    state: links.state,
    stack: links.stack,
    now: links.now,
    ablegen: links.ablegen,
  };
}

/** What the run needs from the snapshot; null without a project (then nothing runs). */
export function runPlanOf(
  s: StoreState,
  options: GenerateLvOptions | undefined,
  links: RunLinks,
  filesOf: FilesOf,
): RunPlan | null {
  const { workflow } = s;
  // A run works on the written form: the main LV's layer in the project's LV fields (NE10).
  const project = s.project ? releaseLvLayer(s.project) : null;
  if (!project) return null;
  // ↻ on a node: what is current since the last run is passed on.
  const target = options?.target;
  const force = !!(target && options?.force);
  const last = s.runReport;
  const then = s.runFingerprints;
  const changed = target && last && then ? changedSince(workflow, then, filesOf) : null;
  const mainLv = mainLvBlock(workflow);
  return {
    project,
    workflow,
    target,
    force,
    showProgress: !!options?.showProgress,
    last,
    then,
    changed,
    mainLv,
    mainRid: mainLv ? reportId(mainLv.path, mainLv.block.id) : null,
    context: runnerContextOf(s, project, mainLv, links),
  };
}

/** The options of the one run: a refresh passes on what is current; the store keeps the progress. */
export function runOptionsOf(
  plan: RunPlan,
  live: { frozen: (id: string) => Bundle | undefined; onProgress: (progress: RunProgress) => void },
): RunOptions {
  const { target, force, changed, last } = plan;
  return {
    ...(target
      ? {
          target,
          reuse: last,
          isStale: (id: string) => (force ? id === target : !changed || changed.has(id)),
        }
      : {}),
    // „aktualisieren aus“: a frozen block passes on what it kept.
    frozen: live.frozen,
    onProgress: live.onProgress,
    ...(plan.showProgress ? { breathe: true } : {}),
  };
}

/** The fingerprints to store after the run, and which blocks ran in it themselves. */
export interface Fingerprints {
  runFingerprints: Record<string, string>;
  /** What ran in this run, not passed on from the last one or from a frozen block. */
  fresh: string[];
}

/**
 * What the blocks looked like for this run: a later change makes them out of date. A block a
 * refresh did not need keeps its fingerprint of the run it last ran in. `filesOf` reads the state
 * as it is after the run.
 */
export function fingerprintsAfter(
  plan: RunPlan,
  report: RunReport,
  filesOf: FilesOf,
): Fingerprints {
  const { workflow, target, then, force, mainRid } = plan;
  const passed = new Set([...(report.reused ?? []), ...(report.frozen ?? [])]);
  const fresh = report.ran.filter((id) => !passed.has(id));
  const nowPrints = blockFingerprints(workflow, filesOf);
  const needed = target ? new Set(neededFor(workflow, target.split('/'))) : null;
  const kept = new Set((report.reused ?? []).filter((id) => !needed?.has(id)));
  const keepsOld = (id: string) => kept.has(id) || [...kept].some((k) => k.startsWith(`${id}/`));
  // A kept block behind one that ran again is out of date: its input is not what it saw.
  const ranAgain = new Set(fresh);
  const behind = needed
    ? changedSince(
        workflow,
        Object.fromEntries(
          Object.entries(nowPrints).map(([id, fp]) => [id, ranAgain.has(id) ? `${fp}!` : fp]),
        ),
        filesOf,
      )
    : new Set<string>();
  // A forced run never writes the LV: a main LV block it had to run gives an output the project
  // does not have, so it reads „veraltet“.
  const forcedMain = force && mainRid !== null && fresh.includes(mainRid);
  return {
    runFingerprints: {
      ...(needed && then
        ? Object.fromEntries(
            Object.entries(nowPrints).map(([id, fp]) => [
              id,
              kept.has(id) && behind.has(id) ? '!' : keepsOld(id) ? (then[id] ?? fp) : fp,
            ]),
          )
        : nowPrints),
      ...(forcedMain && mainRid ? { [mainRid]: '!' } : {}),
    },
    fresh,
  };
}

/**
 * The layers of the LV blocks besides the main LV after a run (NE10): each one that ran itself in it
 * keeps its LV (with the manual layer `carryManual` put back) as its layer, by report id. A forced run
 * writes none, as it writes no main LV. `project` unchanged when nothing moved.
 */
export function lvLayersAfterRun(
  project: Project,
  plan: Pick<RunPlan, 'workflow' | 'force' | 'mainRid'>,
  report: RunReport,
  fresh: readonly string[],
): Project {
  if (plan.force) return project;
  let next = project;
  for (const f of allBlocks(plan.workflow)) {
    if (f.block.definition !== LV_BLOCK_ID) continue;
    const rid = reportId(f.path, f.block.id);
    if (rid === plan.mainRid || !fresh.includes(rid)) continue;
    const lv = valuesOf<GenerationResult & { kind?: unknown; outlineTexts?: Project['outlineTexts'] }>(report.outputs.get(rid), 'lv').find(
      (x) => x.kind === undefined,
    );
    if (!lv) continue;
    const before = next.lvLayers?.find((l) => l.block === rid);
    if (before && JSON.stringify(before.positions) === JSON.stringify(lv.positions) && JSON.stringify(before.titles) === JSON.stringify(lv.titles)) continue;
    next = storeLvLayer(
      next,
      { block: rid, titles: lv.titles, positions: lv.positions, ...(lv.outlineTexts ? { outlineTexts: lv.outlineTexts } : {}) },
      plan.mainRid,
    );
  }
  return next;
}

/**
 * The module results, the files the converter blocks wrote, the last hint table, and the
 * Schätzpreise proposals kept on their blocks so their page lists them after opening. `workflow` is
 * the state's graph as it is now.
 */
export function resultsPatch(
  workflow: Workflow,
  report: RunReport,
  moduleResults: StoreState['moduleResults'],
  filed: Record<string, FiledFile>,
): Partial<Pick<StoreState, 'moduleResults' | 'filedFiles' | 'hints' | 'workflow'>> {
  const hintTable = moduleResults.hinweistabellen.at(-1);
  const keptProposals = keepEstimateProposals(workflow, report.outputs);
  return {
    moduleResults,
    filedFiles: filed,
    ...(hintTable ? { hints: hintTable.zeilen } : {}),
    ...(keptProposals !== workflow ? { workflow: keptProposals } : {}),
  };
}

/**
 * Whether a Preisspiegel ran itself in this run: its offers then go into the Preisdatenbank by
 * themselves (a block with config `preisdatenbank: false`, every demo block, keeps them out).
 */
export function bidComparisonRan(report: RunReport, fresh: readonly string[]): boolean {
  return moduleResultsOf(report.outputs, fresh).preisspiegel.length > 0;
}

/**
 * The findings of the run. Null rather than an empty result when no check ran at all: „nothing
 * found" and „not checked" are different answers.
 */
export function checkResultAfter(report: RunReport): StoreState['checkResult'] {
  const checks = checkResultsOf(report.outputs, report.ran);
  return checks.length === 0
    ? null
    : {
        findings: checks.flatMap((entry) => entry.findings),
        ran: [...new Set(checks.flatMap((entry) => entry.ran))],
        notRun: checks.flatMap((entry) => entry.notRun),
      };
}

/** A toast: its title and text. */
export interface RunToast {
  title: string;
  text: string;
}

/** How the run ends, with what the store writes and says. */
export type RunEnd =
  | {
      /** A refresh that did not reach the main LV: the project's LV stays as it is. */
      kind: 'refreshed';
      patch: Pick<StoreState, 'runReport' | 'warnings' | 'checkResult'>;
      /** None for a forced run. */
      toast: RunToast | null;
    }
  | {
      /** A chain without an LV block that produced something: it ran fine. */
      kind: 'chain-ran';
      patch: Pick<StoreState, 'runReport' | 'warnings' | 'checkResult'>;
      toast: RunToast;
    }
  | {
      /** Nothing was produced: the toast says what stopped it. */
      kind: 'no-lv';
      patch: Pick<StoreState, 'runReport' | 'warnings' | 'checkResult'>;
      toast: RunToast;
    }
  | {
      /** An LV was produced and becomes the project's LV. */
      kind: 'lv';
      patch: Partial<Pick<StoreState, 'workflow'>> &
        Pick<
          StoreState,
          | 'project'
          | 'lvBasis'
          | 'warnings'
          | 'runReport'
          | 'checkResult'
          | 'flowStep'
          | 'selected'
          | 'dirty'
          | 'saved'
        >;
      /** The lines appended to the project's log, in order. */
      logLines: string[];
      toast: RunToast;
    };

/** What the steps before the end found: `fingerprintsAfter`, `moduleResultsOf`, `checkResultAfter`. */
export interface RunFound {
  fresh: readonly string[];
  moduleResults: StoreState['moduleResults'];
  checkResult: StoreState['checkResult'];
}

/**
 * Which of the four ends applies. `s` is the state as it is after the results were written and
 * the Preisdatenbank was asked; `now` stamps the log lines.
 */
export function runEndOf(
  plan: RunPlan,
  report: RunReport,
  found: RunFound,
  s: StoreState,
  now: () => string,
): RunEnd {
  const { fresh, moduleResults, checkResult } = found;
  const { target, force, mainRid, mainLv, workflow, project } = plan;
  // Whichever block ended up holding an LV: the app does not need to know which instance that
  // was, and a planner may well have renamed it. An LV a block only read or previewed („LV lesen“,
  // LV-Morph) is not one of them.
  const produced = generatedLvs(report);
  const proposals = report.ran.flatMap((id) =>
    valuesOf<ProposalResult>(report.outputs.get(id), 'positions'),
  );
  // The door-list findings travel with every run: they are about the source documents, not about
  // this generation, and they stay until the documents change.
  const warnings = [
    ...s.doorWarnings,
    ...s.fixtureWarnings,
    ...proposals.flatMap((r) => [...r.warnings]),
  ];
  // A refresh that did not reach the main LV leaves the project's LV as it is (the manual layer
  // stays): it shows what the blocks gave.
  if (target && (force || !mainRid || !fresh.includes(mainRid))) {
    return {
      kind: 'refreshed',
      patch: { runReport: report, warnings, checkResult },
      toast: force ? null : { title: 'Aktualisiert', text: runSummary(report) },
    };
  }

  if (produced.length === 0) {
    const blocking = report.skipped.filter((entry) => !entry.upstream);
    const patch = { runReport: report, warnings, checkResult };
    // A Spur whose chain has no LV block (Produkte, Lese-LV …) ran fine.
    const withoutLv = !hasBlock(workflow, 'lv');
    if (withoutLv && (hasModuleResults(moduleResults) || s.ownBlockRuns.length > 0)) {
      return {
        kind: 'chain-ran',
        patch,
        toast: { title: 'Kette ausgeführt', text: runSummary(report) },
      };
    }
    return {
      kind: 'no-lv',
      patch,
      toast: {
        title: 'Kein LV erzeugt',
        text: blocking[0] ? `${blocking[0].label}: ${blocking[0].reason}` : runSummary(report),
      },
    };
  }

  // Already carries the manual layer: the LV block produced it that way, so every block behind it
  // saw the LV the planner actually has. The main LV's output by its report id; a workflow without
  // one keeps the last.
  const mainOut = mainLv
    ? valuesOf<GenerationResult & { kind?: unknown }>(
        report.outputs.get(reportId(mainLv.path, mainLv.block.id)),
        'lv',
      ).find((x) => x.kind === undefined)
    : undefined;
  const lv = (mainOut ?? produced[produced.length - 1]) as GenerationResult;
  const logLines = [
    `LV erzeugt: ${lv.positions.length} Positionen, ${withoutAnyPrice(lv.positions) ? 'noch keine Preise' : `Summe ${eur(netTotal(lv.positions))}`} · ${runSummary(report)}`,
  ];
  // Positions whose source row is gone are named, never dropped silently.
  const named = (list: readonly GonePosition[]) =>
    list.map((g) => `${g.oz} ${g.shortText}`).join('; ');
  const goneKept = (lv.gone ?? []).filter((g) => g.kept);
  const goneDropped = (lv.gone ?? []).filter((g) => !g.kept);
  if (goneKept.length > 0)
    logLines.push(
      `Quellzeile entfallen, Position bleibt als „entfallen“ mit den Werten von Hand: ${named(goneKept)}`,
    );
  if (goneDropped.length > 0)
    logLines.push(
      `Quellzeile entfallen, Position ohne Werte von Hand aus dem LV genommen: ${named(goneDropped)}`,
    );
  const log = logLines.reduce(
    (entries, line) => appendLog(entries, 'generation', line, now()),
    project.log,
  );

  // The main LV's Schätzpreise stay known after the file is opened again.
  const keptFills = mainLv
    ? keepEstimateFills(
        s.workflow,
        mainLv.block.id,
        estimateFillsOf((mainOut as LvWithFills | undefined)?.priceFills),
      )
    : s.workflow;
  return {
    kind: 'lv',
    patch: {
      ...(keptFills !== s.workflow ? { workflow: keptFills } : {}),
      project: { ...project, titles: lv.titles, positions: lv.positions, log },
      // The inputs this LV was calculated from: the export record of a stale LV names them.
      lvBasis: {
        ...(project.sourceFile !== undefined ? { sourceFile: project.sourceFile } : {}),
        sourceRevision: project.sourceRevision,
      },
      warnings,
      runReport: report,
      checkResult,
      flowStep: 4,
      selected: lv.positions[0]?.key ?? null,
      dirty: true,
      saved: false,
    },
    logLines,
    toast: {
      title: 'LV erzeugt',
      text: `${lv.positions.length} Positionen · ${runSummary(report)}`,
    },
  };
}
