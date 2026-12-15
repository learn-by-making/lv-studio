import type { BlockStatus } from './catalogue.js';

/**
 * The one reading of `BlockDefinition.status` (with `blockRetirement` and `retiredRefusal` in
 * `retired.ts`, which also give the reason). Lists, runs and screens ask these and never compare
 * `status` themselves, so what a status means is decided here once.
 */

type WithStatus = { status: BlockStatus };

/** There is code behind the block that runs today: everything but `planned`. */
export function isBuilt(def: WithStatus): boolean {
  return def.status !== 'planned';
}

/**
 * In the Beta: built and not held back. A retired block counts as in:
 * it runs where a project has it, and `blockOffered` keeps it out of every list.
 */
export function inBeta(def: WithStatus): boolean {
  return def.status === 'ready' || def.status === 'retired';
}

/**
 * „In Vorbereitung“: not in the Beta — shown italic and grey in the create dialog and the Übersicht,
 * never offered for a new instance; a project that has one keeps it and it runs as before. A block
 * not built yet is in Vorbereitung as well.
 */
export function inPreparation(def: WithStatus): boolean {
  return !inBeta(def);
}

/**
 * Is this block offered (in the Übersicht, the add dialog, the palettes, the create dialog)? Not when it is
 * retired, nor when it is an old entry another block or a Werkzeug took over (`replacedBy`: „LV umformatieren“,
 * „Qualitätsprüfung“, retired in the grilling of 7 Dec 2026; NE16.9) — such an entry has no code and never runs.
 */
export function blockOffered(def: WithStatus & { replacedBy?: string | undefined }): boolean {
  return def.status !== 'retired' && def.replacedBy === undefined;
}
