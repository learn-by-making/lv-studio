import type { SourceTable } from '@lv-studio/lv-model';
import { type QuantityGroup, readGroups, suggestGroups } from '@lv-studio/mengenfaecher';
import { type ListeOnWire, listeTable } from './liste-read.js';

/**
 * The Mengenfächer reads the Liste on its wire with the groups of its own block (B5.24): no table is
 * held in the store, and two Mengenfächer in one project each read their own Liste. Everything here is
 * pure; the runner (`blocks/mengenfaecher.ts`) and the block's page read the same answers.
 *
 * The config keeps `groups` (the planner's quantities, `QuantityGroup[]` of `packages/mengenfaecher`)
 * and `liste` (the name of the Liste it reads when several arrive). Without `groups` — a new block, or
 * a config from before B5.24, which kept nothing of this — the table's suggestion applies
 * (`suggestGroups`); the first change stores the whole list, so nothing the planner saw changes but it.
 */

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() !== '' ? value : undefined;

/** The Listen on a wire the Mengenfächer may read: those with rows that no source read for another block. */
export function quantityListenOf(listen: readonly ListeOnWire[]): ListeOnWire[] {
  return listen.filter((l) => l.zeilen.length > 0 && l.read === undefined);
}

/**
 * The Liste this block reads: the one named in its config (`liste`), else the only one on its wire.
 * Several: refused by their names, never guessed.
 */
export function quantityListeOf(
  listen: readonly ListeOnWire[],
  config: Readonly<Record<string, unknown>>,
): ListeOnWire {
  const wished = textOf(config.liste);
  const candidates = quantityListenOf(listen);
  if (wished) {
    const found = candidates.find((l) => l.name === wished || l.file?.name === wished);
    if (found) return found;
    throw new Error(`Die Liste „${wished}“ kommt nicht am Eingang an.`);
  }
  if (candidates.length === 1) return candidates[0] as ListeOnWire;
  if (candidates.length === 0) throw new Error('Keine Bauteilliste am Eingang: einen Baustein „Liste“ anschließen.');
  throw new Error(
    `Mehrere Listen am Eingang (${candidates.map((l) => `„${l.name}“`).join(', ')}): im Baustein eine wählen.`,
  );
}

/** The Liste as the table the Mengenfächer reads: its headings (with their units) and its cells as text. */
export function quantityTableOf(liste: ListeOnWire): SourceTable {
  return listeTable(liste);
}

/** Whether the planner has changed the groups in this block (`groups` stored), or the suggestion applies. */
export function quantityGroupsChosen(config: Readonly<Record<string, unknown>>): boolean {
  return readGroups(config.groups) !== undefined;
}

/** The groups of a block over its table: what the config stores, well-formed only, else the suggestion. */
export function quantityGroupsOf(config: Readonly<Record<string, unknown>>, table: SourceTable): QuantityGroup[] {
  return readGroups(config.groups) ?? suggestGroups(table);
}

/** The config patch that stores the groups (the first change stores the whole list). */
export function quantityGroupsPatch(groups: readonly QuantityGroup[]): Record<string, unknown> {
  return { groups: groups.map((g) => ({ ...g })) };
}
