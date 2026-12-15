/**
 * What the page of „Übernehmen“ reads and writes (NE8.3): the templates whose positions the planner marks
 * (übernehmen, prüfen, verwerfen), and the marks themselves in the block's config (`auswahl`, the
 * `Selection` of `@lv-studio/lv-vergleich`). Pure: nothing runs here.
 *
 * A template is any LV the block gets: a GAEB file it still holds (as before IN loaded everything), the
 * GAEB file of the Ablage an IN plug hands into its `lv` port (read before any run), and every LV that
 * arrived on that port in the last run (from „LV aus PDF lesen“, from another Workflow). The marks carry
 * the texts they need, so the runner builds the Gliederung from them alone (`structureFrom`).
 */
import {
  clearMark,
  type ComparedLv,
  type Decision,
  emptySelection,
  mark,
  type Selection,
} from '@lv-studio/lv-vergleich';
import type { Position, Title } from '@lv-studio/lv-model';
import {
  blockAt,
  INPUT_NODE_ID,
  readPlugs,
  type RunReport,
  valuesOf,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import { ablageFileIn } from './ablage.js';
import { arrivedAt } from './arrived.js';
import { lvStateFromFile } from './module-results-run.js';
import type { BlockFile } from './runners.js';

export interface AdoptSources {
  workflow: Workflow;
  blockFiles: Readonly<Record<string, readonly BlockFile[]>>;
  runReport: RunReport | null;
}

/** A template of the page: the LV, where it came from, or why it could not be read. */
export type AdoptTemplate =
  | { lv: ComparedLv; from: 'baustein' | 'ablage' | 'kabel' }
  | { name: string; from: 'baustein' | 'ablage'; why: string };

const isLv = (
  v: unknown,
): v is { titles: Title[]; positions: Position[]; datei?: unknown; name?: unknown } =>
  typeof v === 'object' &&
  v !== null &&
  Array.isArray((v as { positions?: unknown }).positions) &&
  Array.isArray((v as { titles?: unknown }).titles);

function read(file: BlockFile, from: 'baustein' | 'ablage'): AdoptTemplate {
  try {
    return { lv: lvStateFromFile(file), from };
  } catch (error) {
    return { name: file.name, from, why: error instanceof Error ? error.message : String(error) };
  }
}

/** Every template the block at report id `rid` can mark, each once by name. */
export function adoptTemplatesOf(s: AdoptSources, rid: string): AdoptTemplate[] {
  const block = blockAt(s.workflow, rid);
  if (!block) return [];
  const out: AdoptTemplate[] = [];
  const named = (name: string) => out.some((t) => ('lv' in t ? t.lv.name : t.name) === name);
  for (const f of s.blockFiles[block.id] ?? []) if (!named(f.name)) out.push(read(f, 'baustein'));
  const level = workflowAtPath(s.workflow, rid.split('/').slice(0, -1));
  for (const c of level.connections) {
    if (c.to !== block.id || c.toPort !== 'lv') continue;
    const from = level.blocks.find((b) => b.id === c.from);
    if (from?.definition !== INPUT_NODE_ID) continue;
    const plugs = readPlugs(from.config);
    const held =
      c.plug === undefined ? plugs.filter((p) => p.kind === 'lv' && p.source) : [plugs[c.plug]];
    for (const p of held) {
      const name = p?.source?.file;
      if (!name || named(name)) continue;
      const f = ablageFileIn(s.workflow, s.blockFiles, name);
      if (f) out.push(read(f, 'ablage'));
    }
  }
  for (const v of valuesOf<unknown>(arrivedAt(s.workflow, s.runReport?.outputs, rid), 'lv')) {
    if (!isLv(v)) continue;
    const name =
      typeof v.datei === 'string' ? v.datei : typeof v.name === 'string' ? v.name : 'LV am Eingang';
    if (named(name)) continue;
    out.push({
      lv: { name, titles: v.titles, positions: v.positions.filter((p) => !p.flags?.isRemoved) },
      from: 'kabel',
    });
  }
  return out;
}

/** The marks in a block's config. */
export function adoptSelectionOf(config: Readonly<Record<string, unknown>>): Selection {
  const s = config.auswahl as Selection | undefined;
  return s && Array.isArray(s.eintraege) ? s : emptySelection();
}

/** The decision on one position of a template, or null while it is not chosen (silence is no „übernehmen“). */
export function adoptDecisionOf(
  config: Readonly<Record<string, unknown>>,
  template: string,
  key: string,
): Decision | null {
  return (
    adoptSelectionOf(config).eintraege.find((e) => e.vorlage === template && e.key === key)
      ?.entscheidung ?? null
  );
}

/** The config patch after marking a position (a decision) or taking the mark back (`null`). */
export function adoptMark(
  config: Readonly<Record<string, unknown>>,
  template: ComparedLv,
  key: string,
  decision: Decision | null,
): { auswahl: Selection } {
  const selection = adoptSelectionOf(config);
  return {
    auswahl:
      decision === null
        ? clearMark(selection, template.name, key)
        : mark(selection, template, key, decision),
  };
}

/** How many positions of the templates carry each decision, and how many are not chosen yet. */
export function adoptCounts(
  config: Readonly<Record<string, unknown>>,
  templates: readonly ComparedLv[],
): Record<Decision | 'offen', number> {
  const counts: Record<Decision | 'offen', number> = {
    uebernehmen: 0,
    pruefen: 0,
    verwerfen: 0,
    offen: 0,
  };
  for (const t of templates) {
    for (const p of t.positions) {
      const d = adoptDecisionOf(config, t.name, p.key);
      counts[d ?? 'offen'] += 1;
    }
  }
  return counts;
}
