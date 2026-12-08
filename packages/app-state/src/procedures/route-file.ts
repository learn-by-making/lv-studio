/**
 * What a dropped or chosen file is, and which columns of a door or fixture list are which.
 *
 * Plain functions over the file's name, text or bytes, so the routing can be tested without the
 * store or a layout. The layout's `importFile` is the adapter: it reads the file, asks these
 * functions, and does what the answer says (open a project, read a model, fill an input, ask the
 * planner). Nothing here reads or writes the store.
 */
import { RULESET_MARKER } from '@lv-studio/core';
import { DOOR_FIELDS, FIXTURE_FIELDS } from '@lv-studio/flaechen';
import { detect, pickSheet, readCsv, readXlsx, toTable } from '@lv-studio/import';
import type { ColumnMapping, SourceTable } from '@lv-studio/lv-model';
import { isProjectFileName } from '@lv-studio/stapel';
import { columnsProposal, DOOR_WORDS, FIXTURE_WORDS } from '../kette.js';

export type SourceKind = 'raumliste' | 'tuerliste' | 'einbauten' | 'bim' | 'liste';

/**
 * Where a file goes, from its name alone: a project file, a JSON file (its text decides), a
 * building model, a GAEB file, a table, or nothing this app reads. `as` is the planner's own
 * choice; it only overrides the name for a building model and for the kind of table.
 */
export type FileRoute = 'project' | 'json' | 'bim' | 'gaeb' | 'table' | 'unknown';

export function fileRouteOf(fileName: string, as?: SourceKind): FileRoute {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.gbn') || isProjectFileName(lower)) return 'project';
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.ifc') || as === 'bim') return 'bim';
  if (/\.(x8[0-9]|d8[0-9]|p8[0-9])$/.test(lower)) return 'gaeb';
  if (!/\.(csv|txt|xlsx|xlsm)$/.test(lower)) return 'unknown';
  return 'table';
}

/** A JSON file is a rule set, a workflow file, or else read as a project. */
export function jsonRouteOf(text: string): 'ruleset' | 'workflow' | 'project' {
  if (text.includes(RULESET_MARKER)) return 'ruleset';
  if (text.includes('"lvstudio-workflow"')) return 'workflow';
  return 'project';
}

/** A GAEB file is the LV of its own while the project has none yet; otherwise a template to compare and adopt from. */
export function gaebImportAs(positionCount: number): 'vorlage' | 'lv' {
  return positionCount > 0 ? 'vorlage' : 'lv';
}

function guessKind(lower: string): SourceKind | null {
  if (/t(ü|ue)r|door/.test(lower)) return 'tuerliste';
  if (/einbau|fixture/.test(lower)) return 'einbauten';
  if (/raum|room/.test(lower)) return 'raumliste';
  if (/fenster|window/.test(lower)) return 'liste';
  return null;
}

/**
 * Which list a table is: the planner's choice, else a guess from the file name. A table nobody
 * can place is the first room list of an empty project; once there are rooms, the planner is
 * asked (`ask`).
 */
export function tableKindOf(fileName: string, as: SourceKind | undefined, hasRooms: boolean): SourceKind | 'ask' {
  const kind = as ?? guessKind(fileName.toLowerCase());
  if (kind) return kind;
  return hasRooms ? 'ask' : 'raumliste';
}

/** The rows of a table file: the chosen sheet of a workbook, or the CSV. */
export function rowsOf(fileName: string, bytes: Uint8Array): string[][] {
  const lower = fileName.toLowerCase();
  return lower.endsWith('.xlsx') || lower.endsWith('.xlsm') ? pickSheet(readXlsx(bytes)).rows : readCsv(bytes).rows;
}

/** A door or fixture list as a table, its header row found by the detector. */
export function listTableOf(fileName: string, bytes: Uint8Array): SourceTable {
  const rows = rowsOf(fileName, bytes);
  return toTable(rows, detect(rows).headerRow);
}

/**
 * A proposal from the headings of a dropped door or fixture list, every match marked `low`: the
 * planner confirms. It uses the Türliste and Einbauten blocks' own words, so a list reads the same
 * whether it is dropped or loaded at the block.
 */
export function listMappingOf(kind: 'tuerliste' | 'einbauten', header: readonly string[]): ColumnMapping[] {
  return kind === 'tuerliste'
    ? columnsProposal(header, DOOR_FIELDS, DOOR_WORDS)
    : columnsProposal(header, FIXTURE_FIELDS, FIXTURE_WORDS);
}
