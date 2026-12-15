/**
 * The text of a Hauptbaustein of texts (NE12.5: Vorbemerkungen, Projektbeschreibung): a manual layer of one
 * text, by the block's report id (`wf-x/id`), never by kind.
 *
 * Until the planner writes there, the block's text **is** its source (the Vorbemerkungen's own and generated
 * blocks, the Projektangaben) and follows it at every run. Once the planner writes, the text is hers: a run
 * never overwrites it (`carryBlockText`). The source as it was when she wrote is kept beside it; a source that
 * moved since is a conflict said in words („Die Quelle hat sich seit deiner Bearbeitung geändert“), and she
 * chooses: take the source (`blockTextTakeSource`, her text goes and the block follows the source again) or
 * keep hers (`blockTextKeep`, the new source is noted as seen). Nothing is merged by itself.
 *
 * Pure: every function returns a new project, never changes the one it got.
 */
import type { BlockText, Project } from '@lv-studio/lv-model';

/** Where a block's text stands. */
export type BlockTextState =
  /** Nothing by hand: the text is the source now. */
  | { kind: 'quelle'; text: string }
  /** The planner's text; its source has not moved since. */
  | { kind: 'von-hand'; text: string }
  /** The planner's text, kept; the source moved under it (`before` → `source`). */
  | { kind: 'quelle-geaendert'; text: string; source: string; before: string };

/** The text the planner wrote in the block `block` (a report id), or null when she wrote nothing there. */
export function blockTextOf(project: Pick<Project, 'blockTexts'> | null | undefined, block: string): BlockText | null {
  return project?.blockTexts?.find((t) => t.block === block) ?? null;
}

const same = (a: string, b: string) => a.replace(/\r\n?/g, '\n').trimEnd() === b.replace(/\r\n?/g, '\n').trimEnd();

/** The block's text now, given its source now: the planner's text wins, a moved source is said. */
export function carryBlockText(held: BlockText | null | undefined, source: string): BlockTextState {
  if (!held) return { kind: 'quelle', text: source };
  const before = held.source ?? '';
  if (same(before, source)) return { kind: 'von-hand', text: held.text };
  return { kind: 'quelle-geaendert', text: held.text, source, before };
}

function withTexts(project: Project, texts: BlockText[]): Project {
  const { blockTexts: _before, ...rest } = project;
  return texts.length > 0 ? { ...rest, blockTexts: texts } : rest;
}

/**
 * The planner wrote `text` in the block. The source it is kept against is the one she saw when she first
 * wrote (a moved source stays said until she chooses); a text the same as the untouched source is no text of
 * hers. Unchanged: the same project.
 */
export function writeBlockText(project: Project, block: string, text: string, source: string): Project {
  const held = blockTextOf(project, block);
  if (held ? same(held.text, text) : same(text, source)) return project;
  const rest = (project.blockTexts ?? []).filter((t) => t.block !== block);
  return withTexts(project, [...rest, { block, text, source: held ? (held.source ?? '') : source }]);
}

/** „Quelle übernehmen“: the planner's text goes, the block follows its source again. */
export function blockTextTakeSource(project: Project, block: string): Project {
  if (!blockTextOf(project, block)) return project;
  return withTexts(
    project,
    (project.blockTexts ?? []).filter((t) => t.block !== block),
  );
}

/** „Meinen Text behalten“: the planner's text stays, the source now is noted as seen. */
export function blockTextKeep(project: Project, block: string, source: string): Project {
  const held = blockTextOf(project, block);
  if (!held) return project;
  return withTexts(
    project,
    (project.blockTexts ?? []).map((t) => (t.block === block ? { ...t, source } : t)),
  );
}
