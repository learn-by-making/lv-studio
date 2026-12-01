/**
 * Whole Workflows from the palette or a palette file (the frame's plus, step 3 of 23 Nov 2026): an entry
 * of kind `phase` holds whole Workflows (tracks) and is put in through the palette's one path
 * (`usePalette.insert`) for a given LV; an entry of kind `workflow` is one Station and is not put in
 * here (it belongs in the Baukasten). A phase with an LV-Erstellung is refused whole for an LV that
 * already has one (Q1 a): the engine would put its Stationen into the existing one,
 * which is a different act. No words: the layout says what each answer means.
 */
import { type PaletteResult, usePalette, useStack } from '@lv-studio/app-state';
import { PALETTE_EXTENSION, type Palette, type PaletteEntry, readPalette, sameContent } from '@lv-studio/palette';
import { isOldLvKind, lvTrackOf } from '@lv-studio/stapel';

/** What the file dialog offers: the palette's own extension (and plain JSON, as the palette page does). */
export const WHOLE_WORKFLOW_FILES = `${PALETTE_EXTENSION},.json`;

/** The entries that hold whole Workflows (kind `phase`): the browser's palette, then the examples. */
export function wholeWorkflowEntries(palette: Pick<Palette, 'eintraege'>, examples: readonly PaletteEntry[]): PaletteEntry[] {
  return [...palette.eintraege, ...examples].filter((e) => e.art === 'phase');
}

/** Does the entry hold an LV-Erstellung (or a Workflow of an old LV kind, which the engine puts into one)? */
export function holdsLvCreation(e: PaletteEntry): boolean {
  return e.art === 'phase' && e.inhalt.workflows.some((w) => w.art === 'lv-erstellung' || isOldLvKind(w.art));
}

export type WholeWorkflowAnswer =
  /** Put in: the palette's answer and the tracks it made, in their order. */
  | { kind: 'inserted'; result: PaletteResult; tracks: string[] }
  /** The palette refused (no project, graph locked, …): its answer. */
  | { kind: 'refused'; result: PaletteResult }
  /** One Station (kind `workflow`): not put in. */
  | { kind: 'station'; name: string }
  /** An LV-Erstellung into an LV that has one: nothing put in. */
  | { kind: 'lv-exists'; name: string; lv: string }
  /** No such entry. */
  | { kind: 'unknown' };

function entryOf(id: string): PaletteEntry | undefined {
  const p = usePalette.getState();
  return p.palette.eintraege.find((e) => e.id === id) ?? p.examples().find((e) => e.id === id);
}

/** Put the palette entry `id` into the LV `trade` as whole Workflows. */
export function insertWholeWorkflow(id: string, trade: string): WholeWorkflowAnswer {
  const e = entryOf(id);
  if (!e) return { kind: 'unknown' };
  if (e.art === 'workflow') return { kind: 'station', name: e.name };
  const stack = useStack.getState().stack;
  if (stack && holdsLvCreation(e) && lvTrackOf(stack, trade)) {
    return { kind: 'lv-exists', name: e.name, lv: stack.trades.find((g) => g.id === trade)?.name ?? trade };
  }
  const before = new Set((stack?.tracks ?? []).map((t) => t.id));
  const result = usePalette.getState().insert(id, trade);
  if (!result.ok) return { kind: 'refused', result };
  const tracks = (useStack.getState().stack?.tracks ?? []).filter((t) => !before.has(t.id)).map((t) => t.id);
  return { kind: 'inserted', result, tracks };
}

export interface WholeWorkflowFile {
  /** The palette's answer to the file (its entries joined the palette, or why not). */
  file: PaletteResult;
  /** One answer per entry of the file, in its order; empty when the file was not read. */
  entries: WholeWorkflowAnswer[];
}

/**
 * A palette file: its entries join the palette (`fileLoad`, as the palette page does); then every
 * entry of kind `phase` is put into the LV `trade`. A file that cannot be read changes nothing.
 */
export function loadWholeWorkflowFile(text: string, trade: string): WholeWorkflowFile {
  const file = usePalette.getState().fileLoad(text);
  const read = readPalette(text);
  if (!file.ok || !read.ok) return { file, entries: [] };
  const entries = read.palette.eintraege.map((fresh): WholeWorkflowAnswer => {
    if (fresh.art === 'workflow') return { kind: 'station', name: fresh.name };
    // The entry as it stands in the palette now (its id may have been made free, or it was there already).
    const there = usePalette.getState().palette.eintraege.find((e) => sameContent(e, fresh));
    return there ? insertWholeWorkflow(there.id, trade) : { kind: 'unknown' };
  });
  return { file, entries };
}
