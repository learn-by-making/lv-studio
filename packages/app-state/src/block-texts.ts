/**
 * The texts of the Hauptbausteine of texts in the store (NE12.5: Vorbemerkungen, Projektbeschreibung). Each
 * block keeps its own text by its report id (`Project.blockTexts`), never by kind; the engine is core's
 * `block-text.ts`, the source is the block's behaviour (`textSource`). What the planner writes is never
 * overwritten by a run; a source that moved under it is said on the block's page, and she chooses.
 */
import {
  appendLog,
  type BlockTextState,
  blockTextKeep,
  blockTextOf,
  blockTextTakeSource,
  carryBlockText,
  writeBlockText,
} from '@lv-studio/core';
import { outlineDepthOf } from '@lv-studio/lv-model';
import { allBlocks, reportId, type Workflow } from '@lv-studio/workflow';
import type { StoreApi } from 'zustand';
import { behaviourOf } from './blocks/index.js';
import type { StoreState } from './store.js';

/** A block's text as its page shows it. */
export interface BlockTextNow {
  /** The block's report id (`wf-x/id`), the key its text is kept by. */
  rid: string;
  definition: string;
  /** The source now (the Vorbemerkungen's blocks, the Projektangaben). */
  source: string;
  state: BlockTextState;
  /** How many levels a number of its outline shows (NF5c, the block's config `outlineDepth`; default 1). */
  outlineDepth: number;
}

export type BlockTextResult = { ok: true; text: string } | { ok: false; reason: string };

export interface BlockTextsState {
  /** The planner wrote `text` in the block `block` (its report id or instance id); a run keeps it. */
  blockTextWrite: (block: string, text: string) => BlockTextResult;
  /** „Quelle übernehmen“: her text in the block goes, the block follows its source again. */
  blockTextTakeSource: (block: string) => BlockTextResult;
  /** „Meinen Text behalten“: her text stays, the moved source is noted as seen. */
  blockTextKeep: (block: string) => BlockTextResult;
  /**
   * NF5c: how many levels a number of the block's outline shows (1–3), kept in the block's config
   * (`outlineDepth`), so the text and what a run hands on follow it; the text itself is not changed.
   */
  blockTextDepth: (block: string, depth: number) => BlockTextResult;
}

/** The outline depth a block keeps in its config (NF5c); a block without the setting reads with the default. */
export function blockOutlineDepth(config: Readonly<Record<string, unknown>> | undefined): number {
  return outlineDepthOf(config?.outlineDepth);
}

type Reading = Pick<StoreState, 'project' | 'workflow' | 'notes'>;

/**
 * The report id and definition of a block, named by its report id (`wf-x/id`, as a page gets it) or by its
 * instance id (as a runner has it; ids are unique in a Gewerk's graph).
 */
function found(root: Workflow, block: string): { rid: string; id: string; definition: string; outlineDepth: number } | null {
  const all = allBlocks(root);
  const f = all.find((x) => reportId(x.path, x.block.id) === block) ?? all.find((x) => x.block.id === block);
  return f ? { rid: reportId(f.path, f.block.id), id: f.block.id, definition: f.block.definition, outlineDepth: blockOutlineDepth(f.block.config) } : null;
}

/** The text of a Hauptbaustein of texts now; null for a block that holds no text of its own. */
export function blockTextNow(s: Reading, block: string): BlockTextNow | null {
  const at = found(s.workflow, block);
  const source = at ? behaviourOf(at.definition)?.textSource : undefined;
  if (!at || !source) return null;
  const text = source({ notes: s.notes, info: s.project?.info ?? {} });
  return { rid: at.rid, definition: at.definition, outlineDepth: at.outlineDepth, source: text, state: carryBlockText(blockTextOf(s.project, at.rid), text) };
}

const NOTHING_MOVED: ReadonlySet<string> = new Set();

/**
 * The report ids of the Hauptbausteine of texts whose text by hand had its source move under it (state
 * `quelle-geaendert`): what `nodeState()` says as „!“ on their node (NE16.6). The same empty set when none.
 */
export function blockTextsMoved(s: Reading): ReadonlySet<string> {
  if (!s.project?.blockTexts?.length) return NOTHING_MOVED;
  const out = new Set<string>();
  for (const held of s.project.blockTexts) {
    if (blockTextNow(s, held.block)?.state.kind === 'quelle-geaendert') out.add(held.block);
  }
  return out.size > 0 ? out : NOTHING_MOVED;
}

type Set = StoreApi<StoreState>['setState'];
type Get = StoreApi<StoreState>['getState'];

export function blockTextActions(set: Set, get: Get): BlockTextsState {
  const change = (
    block: string,
    next: (project: NonNullable<StoreState['project']>, now: BlockTextNow) => NonNullable<StoreState['project']>,
    words: (now: BlockTextNow) => string,
  ): BlockTextResult => {
    const s = get();
    const project = s.project;
    if (!project) return { ok: false, reason: 'Kein Projekt geöffnet.' };
    const now = blockTextNow(s, block);
    if (!now) return { ok: false, reason: 'Dieser Baustein hält keinen eigenen Text.' };
    const after = next(project, now);
    if (after === project) return { ok: false, reason: 'Der Text ist schon so.' };
    const text = words(now);
    set({ project: { ...after, log: appendLog(project.log, 'edit', text, new Date().toISOString()) }, dirty: true, saved: false });
    return { ok: true, text };
  };
  const name = (now: BlockTextNow) => (now.definition === 'projektbeschreibung' ? 'Projektbeschreibung' : 'Vorbemerkungen');
  return {
    blockTextWrite: (block, text) =>
      change(
        block,
        (project, now) => writeBlockText(project, now.rid, text, now.source),
        (now) => `${name(now)}: Text von Hand geschrieben; ein neuer Lauf behält ihn.`,
      ),
    blockTextTakeSource: (block) =>
      change(
        block,
        (project, now) => blockTextTakeSource(project, now.rid),
        (now) => `${name(now)}: Text aus der Quelle übernommen; der Text von Hand ist verworfen.`,
      ),
    blockTextKeep: (block) =>
      change(
        block,
        (project, now) => blockTextKeep(project, now.rid, now.source),
        (now) => `${name(now)}: Text von Hand behalten; die geänderte Quelle ist gesehen.`,
      ),
    blockTextDepth: (block, depth) => {
      const at = found(get().workflow, block);
      if (!at || !blockTextNow(get(), block)) return { ok: false, reason: 'Dieser Baustein hält keinen eigenen Text.' };
      const next = outlineDepthOf(depth);
      if (next !== depth) return { ok: false, reason: 'Die Gliederung hat eine bis drei Ebenen.' };
      if (next === at.outlineDepth) return { ok: false, reason: 'Die Gliederung ist schon so.' };
      get().setBlockConfig(at.id, { outlineDepth: next });
      const words = at.definition === 'projektbeschreibung' ? 'Projektbeschreibung' : 'Vorbemerkungen';
      return { ok: true, text: `${words}: Gliederung mit ${next === 1 ? 'einer Ebene' : `${next} Ebenen`} je Nummer.` };
    },
  };
}
