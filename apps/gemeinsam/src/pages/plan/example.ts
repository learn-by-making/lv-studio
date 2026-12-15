/**
 * „Beispiel öffnen“ of the standalone PDF tool: the example plan of `@lv-studio/plaene` (Familienzentrum Am Kiesweg,
 * Grundriss Erdgeschoss 1:50 with Detail A 1:20) opens as a new tab with its markings loaded, and its tool set goes
 * into this browser's Werkzeugkasten — once: a set of that name already in the chest is shown, not added again.
 * The PDF is drawn by the generator at the click (pure code, no file, no network). Nothing here writes a word: the
 * host says what happened.
 */
import { EXAMPLE_PAGES_PDF_NAME, EXAMPLE_PDF_NAME, exampleMarkingFile, examplePagesPdf, examplePdf, exampleToolSet, takeToolSet } from '@lv-studio/plaene';
import type { PlanDesk, PlanSession } from './session.js';
import { sharedToolChest, type ToolChestStore, toolId, toolSetId } from './toolbox-store.js';

export interface ExampleOpened {
  session: PlanSession;
  /** The tool set's name, and whether it went into the chest now (`false`: it was there already). */
  toolSet: string;
  toolSetAdded: boolean;
  markings: number;
}

/** Open the example: a new tab with the plan and its markings (counted as saved), its tool set in the chest once and shown. */
export function openExample(desk: PlanDesk, chest: ToolChestStore = sharedToolChest()): ExampleOpened {
  const session = desk.open(EXAMPLE_PDF_NAME, examplePdf());
  const { state } = exampleMarkingFile();
  session.replace(state);
  const set = exampleToolSet();
  const there = chest.get().chest.saetze.find((s) => s.name === set.name);
  if (there) {
    chest.choose(there.id);
    return { session, toolSet: there.name, toolSetAdded: false, markings: state.markups.length };
  }
  const taken = takeToolSet(chest.get().chest, set, toolSetId(), toolId);
  chest.change(() => taken.chest);
  chest.choose(taken.set.id);
  return { session, toolSet: taken.set.name, toolSetAdded: true, markings: state.markups.length };
}

/** The pages in the second example (PF): a set of seven plans to reorder, turn, delete and take out. */
export const EXAMPLE_PAGES_COUNT = 7;

/** Open the second example (PF): the set of seven plans, without markings, as a new tab; nothing goes into the Werkzeugkasten. */
export function openPagesExample(desk: PlanDesk): PlanSession {
  return desk.open(EXAMPLE_PAGES_PDF_NAME, examplePagesPdf());
}
