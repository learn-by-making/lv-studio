/**
 * The Stände of an LV in the store (gbn/24, decision 0071): thin actions over the pure ones of
 * `@lv-studio/lv-vergleich` (`stands.ts`), and the readers the surface asks.
 *
 * A Stand is taken at „LV ausgeben“ (`lvStandAtOutput`, called by the two ways an LV leaves the house:
 * the Ausgabe-Baustein's „Schreiben“ and the Export-Station) and by hand (`lvStandSave`). It belongs
 * to an LV block by its report id; without a block named, the main LV (`mainLvBlock`). Taking one is
 * not an edit of the LV: it writes no undo step and Strg+Z never takes it back; it writes one log
 * line and marks the project unsaved like every change. A Stand is never changed afterwards.
 */
import { appendLog, lvLayerOf } from '@lv-studio/core';
import type { LvStand, LvStandOrigin, Position, Project, Title } from '@lv-studio/lv-model';
import { textFieldsOf } from '@lv-studio/projekt';
import {
  type ChangesSinceStand,
  changesSinceStand,
  type StandSource,
  standMoment,
  standsOfBlock,
  takeStand,
} from '@lv-studio/lv-vergleich';
import {
  allBlocks,
  INPUT_NODE_ID,
  innerWorkflow,
  LV_BLOCK_ID,
  OUTPUT_NODE_ID,
  reportId,
  WORKFLOW_NODE_ID,
  type Workflow,
} from '@lv-studio/workflow';
import type { StoreApi } from 'zustand';
import { outputFromRun } from './output.js';
import type { ResultFile } from './result-files.js';
import { mainLvRid } from './source-loaded.js';
import type { StoreState } from './store.js';

export type LvStandResult =
  | { ok: true; text: string; stand: LvStand | null }
  | { ok: false; reason: string };

export interface LvStandsState {
  /**
   * „Stand sichern“: a Stand of the LV of `block` (a report id; absent: the main LV) with the
   * planner's name, now. Refused with its reason (no project, no name, no LV, no positions).
   */
  lvStandSave: (name: string, block?: string) => LvStandResult;
  /**
   * The Stand of „LV ausgeben“: the LV that left (`lv`), for the LV block behind the Ausgabe
   * (`block`), named after the file. The same LV as the block's last Stand is no new one.
   */
  lvStandAtOutput: (input: {
    block: string;
    lv: StandSource;
    file: string;
    at?: string;
  }) => LvStandResult;
  /**
   * Files handed out (⤓ on a node, „Herunterladen“ in a preview): for every „LV ausgeben“ among their
   * blocks, the LV it gave in the last run is a Stand of the LV block behind it (`lvStandAtOutput`).
   * The answers of the Stände taken; files of other blocks take none.
   */
  lvStandsAtHandOut: (
    files: readonly { file: Pick<ResultFile, 'block' | 'name'> }[],
  ) => LvStandResult[];
}

type Set = StoreApi<StoreState>['setState'];
type Get = StoreApi<StoreState>['getState'];

type Reading = Pick<StoreState, 'project' | 'workflow' | 'runReport'>;

/*
 * Two small readers of the run and the graph, as `lvOfBlock` and `blockAtReportId` (result-files.ts)
 * read them: that module imports the store, and this one is part of it.
 */
function lvOfRun(report: StoreState['runReport'], id: string): StandSource | null {
  const lv = (report?.outputs.get(id)?.lv ?? []).find(
    (v): v is { titles: Title[]; positions: Position[] } =>
      typeof v === 'object' &&
      v !== null &&
      Array.isArray((v as { titles?: unknown }).titles) &&
      Array.isArray((v as { positions?: unknown }).positions),
  );
  return lv ? { titles: lv.titles, positions: lv.positions } : null;
}

function definitionAt(root: Workflow, rid: string): string | undefined {
  return allBlocks(root).find((f) => reportId(f.path, f.block.id) === rid)?.block.definition;
}

/** The LV block a Stand is taken for when none is named: the main LV (`mainLvBlock`), or null. */
export function standBlockOf(workflow: Workflow): string | null {
  return mainLvRid(workflow);
}

/**
 * The LV of an LV block now, as a Stand is taken of it: its manual layer (NE10: the main LV's in the
 * project, every other one's by report id), with the texts beside Gliederungspunkte; an LV block
 * without a layer yet: what it gave in the last run. `null` when there is none.
 */
export function lvOfStandBlock(s: Reading, block: string): StandSource | null {
  const project = s.project;
  const layer = project ? lvLayerOf(project, block, mainLvRid(s.workflow)) : null;
  // A field in a text is held with the value the project has now (NE12).
  const fields = project ? { fields: textFieldsOf(project.info, project.name) } : {};
  if (layer) {
    return {
      titles: layer.titles,
      positions: layer.positions,
      ...(layer.outlineTexts ? { outlineTexts: layer.outlineTexts } : {}),
      ...fields,
    };
  }
  const run = lvOfRun(s.runReport, block);
  return run ? { ...run, ...fields } : null;
}

/**
 * The LV block behind a block (its report id), along the wires backwards: on the block's level, into
 * a Workflow node through its OUT, out of a Workflow through its IN. The first LV block found; null
 * when none is behind it (then the caller takes the main LV).
 */
export function lvBlockBehind(
  root: Workflow,
  blockId: string,
  path: readonly string[] = [],
): string | null {
  const levelAt = (p: readonly string[]): Workflow | null => {
    let w: Workflow | null = root;
    for (const id of p) {
      const node: Workflow['blocks'][number] | undefined = w?.blocks.find((b) => b.id === id);
      w = node ? (innerWorkflow(node) ?? null) : null;
    }
    return w;
  };
  const seen = new Set<string>();
  const queue: { path: readonly string[]; id: string }[] = [{ path, id: blockId }];
  while (queue.length > 0) {
    const { path: p, id } = queue.shift() as { path: readonly string[]; id: string };
    const level = levelAt(p);
    if (!level) continue;
    for (const c of level.connections) {
      if (c.to !== id) continue;
      const from = level.blocks.find((b) => b.id === c.from);
      if (!from) continue;
      const key = reportId(p, from.id);
      if (seen.has(key)) continue;
      seen.add(key);
      if (from.definition === LV_BLOCK_ID) return key;
      const inner = from.definition === WORKFLOW_NODE_ID ? innerWorkflow(from) : undefined;
      if (inner) {
        // Into the Workflow node: from its OUT backwards.
        for (const out of inner.blocks.filter((b) => b.definition === OUTPUT_NODE_ID))
          queue.push({ path: [...p, from.id], id: out.id });
        continue;
      }
      queue.push({ path: p, id: from.id });
    }
    // Out of a Workflow through its IN: the node's own wires on the level above.
    const self = level.blocks.find((b) => b.id === id);
    if (self && p.length > 0 && self.definition === INPUT_NODE_ID) {
      queue.push({ path: p.slice(0, -1), id: p[p.length - 1] as string });
    }
  }
  return null;
}

/** The Stände of an LV block in the open project, oldest first. */
export function lvStandsOf(project: Project | null, block: string | null): LvStand[] {
  return project && block ? standsOfBlock(project.lvStands, block) : [];
}

/** What changed in the LV of an LV block against its last Stand; null without a Stand or an LV. */
export function lvChangesNow(s: Reading, block: string | null): ChangesSinceStand | null {
  if (!s.project || !block) return null;
  const lv = lvOfStandBlock(s, block);
  return lv ? changesSinceStand(s.project.lvStands, block, lv) : null;
}

const ORIGIN_WORDS: Record<LvStandOrigin, string> = {
  'von-hand': 'von Hand',
  'lv-ausgeben': 'LV ausgeben',
};

/** How a Stand arose, in the planner's words. */
export function lvStandOriginWord(origin: LvStandOrigin): string {
  return ORIGIN_WORDS[origin];
}

export function lvStandActions(set: Set, get: Get): LvStandsState {
  function take(input: {
    block: string;
    name: string;
    origin: LvStandOrigin;
    at: string;
    file?: string;
    lv: StandSource;
    skipWhenSame?: boolean;
  }): LvStandResult {
    const project = get().project;
    if (!project) return { ok: false, reason: 'Kein Projekt geöffnet.' };
    const r = takeStand(project.lvStands, input);
    if (!r.ok) return r;
    if (!r.stand)
      return {
        ok: true,
        text: `Das LV ist unverändert seit Stand „${r.same.name}“: kein neuer Stand.`,
        stand: null,
      };
    const text = `Stand „${r.stand.name}“ gesichert (${lvStandOriginWord(r.stand.origin)}, ${standMoment(r.stand.at)}, ${r.stand.positions.length} Positionen).`;
    set({
      project: {
        ...project,
        lvStands: r.stands,
        log: appendLog(
          project.log,
          input.origin === 'lv-ausgeben' ? 'export' : 'edit',
          text,
          input.at,
        ),
      },
      // The flags of `markUnsaved` (stack-store), set here as every LV action of this store sets them.
      dirty: true,
      saved: false,
    });
    return { ok: true, text, stand: r.stand };
  }

  return {
    lvStandSave: (name, block) => {
      const s = get();
      const at = block ?? standBlockOf(s.workflow);
      if (!at) return { ok: false, reason: 'Kein LV-Baustein im Workflow: kein Stand gesichert.' };
      const lv = lvOfStandBlock(s, at);
      if (!lv)
        return {
          ok: false,
          reason: 'Dieses LV ist noch nicht gelaufen: erst aktualisieren, dann den Stand sichern.',
        };
      return take({ block: at, name, origin: 'von-hand', at: new Date().toISOString(), lv });
    },
    lvStandAtOutput: ({ block, lv, file, at }) =>
      take({
        block,
        name: `LV ausgegeben: ${file}`,
        origin: 'lv-ausgeben',
        at: at ?? new Date().toISOString(),
        file,
        lv,
        skipWhenSame: true,
      }),
    lvStandsAtHandOut: (files) => {
      const s = get();
      const byBlock = new Map<string, string[]>();
      for (const { file } of files) {
        if (definitionAt(s.workflow, file.block) !== 'lv-ausgeben') continue;
        byBlock.set(file.block, [...(byBlock.get(file.block) ?? []), file.name]);
      }
      const out: LvStandResult[] = [];
      for (const [rid, names] of byBlock) {
        const parts = rid.split('/');
        const id = parts.at(-1) as string;
        const lv = outputFromRun(s.runReport?.outputs.get(rid)?.list, id)?.lv;
        const block = lvBlockBehind(s.workflow, id, parts.slice(0, -1)) ?? standBlockOf(s.workflow);
        if (lv && block) out.push(get().lvStandAtOutput({ block, lv, file: names.join(', ') }));
      }
      return out;
    },
  };
}
