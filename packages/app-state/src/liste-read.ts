import { parseDoors, parseFixtures, parseRooms, DOOR_FIELDS, FIXTURE_FIELDS } from '@lv-studio/flaechen';
import { detectColumns, labelOf } from '@lv-studio/import';
import { readCostCalculation, type CostCalculation } from '@lv-studio/kosten';
import type { BuildingOpening, ColumnMapping, Fixture, Room, SourceTable } from '@lv-studio/lv-model';
import type { Warning } from '@lv-studio/module-api';
import { type ReferenceProductList, referenceProductsFromRows } from '@lv-studio/produkte';
import type { CostGroupsPayload } from './areas/overarching.js';
import type { CostCalculationPayload, ReferenceProductsPayload } from './module-results.js';
import {
  type ColumnChoice,
  type ColumnType,
  COLUMN_TYPES,
  headingOf,
  isListe,
  LIST_TYPES,
  type Liste,
  type ListType,
  listeRows,
} from '@lv-studio/wandler';
import { type Bundle, valuesOf } from '@lv-studio/workflow';
import { columnsProposal, DOOR_WORDS, FIXTURE_WORDS } from './column-words.js';
import { tableToSource } from './runner-helpers.js';

/**
 * Reading a Liste (KA2, way A). Outside there is one Datenart Liste with its Listenart; inside,
 * each consumer reads the standard columns of the kind it needs with the reader it already had
 * (`parseRooms`, `parseDoors`, `parseFixtures`, `referenceProductsFromRows`,
 * `readCostCalculation`) and says, by the column's name, what is missing or of the wrong kind.
 * Nothing here guesses a value: a column that is not there is reported, never filled.
 */

/** German name of a Listenart, for messages and the surface. */
export const LIST_TYPE_NAME: Readonly<Record<ListType, string>> = {
  raeume: 'Räume',
  tueren: 'Türen',
  bauteile: 'Bauteile',
  produkte: 'Produkte',
  kosten: 'Kosten',
  termine: 'Termine',
  andere: 'andere',
};

/**
 * A Liste on the `list` wire. `note` is its line for the screen (what and where from). `read`
 * holds records a source already read with the planner's own column mapping — the room list,
 * door list and fixtures loaded into the project, the rooms of an IFC model — so they are not
 * read a second time by a guessed mapping. Every value keeps its source either way.
 */
export interface ListeOnWire extends Liste {
  note: string;
  /**
   * The spreadsheet this Liste was read from at IN (KA3): a „Liste“ behind IN reads it again with
   * its own heading rows, sheet and columns. Missing on a Liste a block made.
   */
  file?: { name: string; inhalt: string | Uint8Array };
  read?: {
    rooms?: readonly Room[];
    openings?: readonly BuildingOpening[];
    fixtures?: readonly Fixture[];
    /**
     * Set on the Liste of Kosten that „Kostengruppen DIN 276“ hands on (KA2.6): its whole run, for
     * its page and the Kostenabgleich. It also marks the Liste as no Kostenberechnung.
     */
    costGroups?: CostGroupsPayload;
  };
}

/** A Liste with its screen line, ready for the wire. */
export function onWire(liste: Liste, note?: string, read?: ListeOnWire['read']): ListeOnWire {
  return {
    ...liste,
    note: note ?? `${liste.name} · ${liste.zeilen.length} Zeile${liste.zeilen.length === 1 ? '' : 'n'}`,
    ...(read ? { read } : {}),
  };
}

/** Every Liste on the `list` wire, of the Listenarten given (all without). */
export function listenAt(inputs: Bundle | undefined, ...types: readonly ListType[]): ListeOnWire[] {
  return valuesOf<unknown>(inputs, 'list').filter(
    (v): v is ListeOnWire => isListe(v) && (types.length === 0 || types.includes(v.listType)),
  );
}

/** The Liste as the plain table the readers of the room book take. */
export function listeTable(liste: Liste): SourceTable {
  return tableToSource(liste);
}

const NUMBER_FIELDS = new Set(['floorArea', 'perimeter', 'height', 'width', 'wallThickness', 'count', 'area']);

/** A mapped field whose column the Liste says is no number: one sentence by the column's name. */
function wrongKinds(liste: Liste, mapping: readonly ColumnMapping[]): string[] {
  const out: string[] = [];
  for (const m of mapping) {
    if (!NUMBER_FIELDS.has(m.field)) continue;
    const column = liste.spalten.find((s) => headingOf(s) === m.column);
    if (column && column.type !== 'zahl') {
      out.push(`In der Liste „${liste.name}“ ist die Spalte „${column.label}“ keine Zahl; sie wird als Zahl gelesen, wo es geht.`);
    }
  }
  return out;
}

function asWarnings(texts: readonly string[], kind: string): Warning[] {
  return texts.map((text) => ({ kind, text, hint: 'Die Liste im Baustein „Liste“ prüfen.' }));
}

/** The rooms of a Liste of Räume, by the room book's own reader and detection. */
export function roomsFromListe(liste: ListeOnWire): { rooms: Room[]; warnings: Warning[] } {
  if (liste.read?.rooms) return { rooms: [...liste.read.rooms], warnings: [] };
  const table = listeTable(liste);
  const mapping = detectColumns(table.header, table.rows);
  const parsed = parseRooms(table, mapping);
  const missing = ['number', 'name']
    .filter((f) => !mapping.some((m) => m.field === f))
    .map((f) => `In der Liste „${liste.name}“ fehlt die Spalte „${labelOf(f)}“.`);
  return {
    rooms: parsed.rooms,
    warnings: [...asWarnings([...missing, ...wrongKinds(liste, mapping)], 'liste'), ...parsed.warnings],
  };
}

/** The doors of a Liste of Türen, by the door list's reader; the columns proposed from the headings. */
export function openingsFromListe(liste: ListeOnWire): { openings: BuildingOpening[]; warnings: Warning[] } {
  if (liste.read?.openings) return { openings: [...liste.read.openings], warnings: [] };
  const table = listeTable(liste);
  const mapping = columnsProposal(table.header, DOOR_FIELDS, DOOR_WORDS);
  const parsed = parseDoors(table, mapping);
  const missing = mapping.some((m) => m.field === 'id')
    ? []
    : [`In der Liste „${liste.name}“ fehlt die Spalte „Tür-Nr.“.`];
  return {
    openings: parsed.openings,
    warnings: [...asWarnings([...missing, ...wrongKinds(liste, mapping)], 'liste'), ...parsed.warnings],
  };
}

/** The fixtures of a Liste of Bauteile, by the fixture list's reader. */
export function fixturesFromListe(liste: ListeOnWire): { fixtures: Fixture[]; warnings: Warning[] } {
  if (liste.read?.fixtures) return { fixtures: [...liste.read.fixtures], warnings: [] };
  const table = listeTable(liste);
  const mapping = columnsProposal(table.header, FIXTURE_FIELDS, FIXTURE_WORDS);
  const parsed = parseFixtures(table, mapping);
  const missing = mapping.some((m) => m.field === 'room')
    ? []
    : [`In der Liste „${liste.name}“ fehlt die Spalte „Raum“.`];
  return {
    fixtures: parsed.fixtures,
    warnings: [...asWarnings([...missing, ...wrongKinds(liste, mapping)], 'liste'), ...parsed.warnings],
  };
}

/** The Leitfabrikate of a Liste of Produkte, by the Leitfabrikat-Liste's reader. */
export function productsFromListe(liste: Liste): ReferenceProductList {
  return referenceProductsFromRows(listeRows(liste), liste.name);
}

/** The Leitfabrikate of every Liste of Produkte on the wire, as the Leitfabrikat-Liste handed them on. */
export function productPayloadsAt(inputs: Bundle | undefined): ReferenceProductsPayload[] {
  return listenAt(inputs, 'produkte').map(productPayloadOf);
}

/** One Liste of Produkte read as the payload the pages of the Leitfabrikate show. */
export function productPayloadOf(liste: Liste): ReferenceProductsPayload {
  const read = productsFromListe(liste);
  return { kind: 'leitfabrikate', datei: liste.name, liste: read.liste, meldungen: read.meldungen };
}

/**
 * The Listen of Kosten on the wire that are a Kostenberechnung: every one but the Kostengruppen
 * Liste of „Kostengruppen DIN 276“, which is an assignment of the LV, not a budget.
 */
export function costCalculationsAt(inputs: Bundle | undefined): ListeOnWire[] {
  return listenAt(inputs, 'kosten').filter((l) => !isCostGroupsListe(l));
}

/** True for the Liste of Kosten that „Kostengruppen DIN 276“ hands on. */
export function isCostGroupsListe(liste: Liste): liste is ListeOnWire & { read: { costGroups: CostGroupsPayload } } {
  return (liste as ListeOnWire).read?.costGroups !== undefined;
}

/** One Liste of Kosten read as the Kostenberechnung the pages of the Kostenabgleich show. */
export function costPayloadOf(liste: Liste): CostCalculationPayload {
  return { kind: 'kostenberechnung', datei: liste.name, kb: costsFromListe(liste) };
}

/** The Kostenberechnung of a Liste of Kosten, by the Kostenberechnung's reader. */
export function costsFromListe(liste: Liste): CostCalculation {
  return readCostCalculation(liste);
}

/** A standard column of a Listenart: its German name and how a heading is recognised as it. */
export interface StandardColumn {
  name: string;
  /** The reader's field behind it (`id`, `width` …), for whoever needs to tell the columns apart. */
  field: string;
  matches: (heading: string) => boolean;
}

const ROOM_STANDARD = ['number', 'name', 'storey', 'floorArea', 'perimeter', 'height', 'finishFloor', 'finishWall', 'finishCeiling'];
const DOOR_STANDARD: readonly [string, string][] = [
  ['id', 'Tür-Nr.'],
  ['width', 'Breite'],
  ['height', 'Höhe'],
  ['roomFrom', 'von Raum'],
  ['roomTo', 'nach Raum'],
  ['type', 'Türtyp'],
];
const FIXTURE_STANDARD: readonly [string, string][] = [
  ['room', 'Raum'],
  ['component', 'Bauteil'],
  ['count', 'Anzahl'],
  ['area', 'Fläche'],
];

/**
 * The standard columns a Listenart proposes, recognised the way the reader behind it recognises
 * them (the room book's synonyms, the door and fixture lists' heading words). Only a proposal:
 * the Liste keeps every column, and the consumer reports what it misses.
 */
export function standardColumns(listType: ListType): StandardColumn[] {
  if (listType === 'raeume') {
    return ROOM_STANDARD.map((field) => ({
      name: labelOf(field),
      field,
      matches: (h: string) => detectColumns([h], []).some((m) => m.field === field),
    }));
  }
  const words = listType === 'tueren' ? DOOR_WORDS : listType === 'bauteile' ? FIXTURE_WORDS : null;
  const fields = listType === 'tueren' ? DOOR_STANDARD : FIXTURE_STANDARD;
  if (!words) return [];
  return fields.map(([field, name]) => ({ name, field, matches: (h: string) => words[field]?.test(h.trim()) === true }));
}

/** The Listenart in a block's config (`listType`); none or an unknown one is „andere“. */
export function listTypeOf(config: Record<string, unknown>): ListType {
  const t = config.listType;
  return typeof t === 'string' && (LIST_TYPES as readonly string[]).includes(t) ? (t as ListType) : 'andere';
}

/** What the rows of a „Modell → Liste“ are (KA2.3): the planner's choice in the block (config `rows`). */
export type ModelRows = Extract<ListType, 'raeume' | 'tueren' | 'bauteile'>;

/** The rows a „Modell → Liste“ config asks for; Räume unless Türen or Bauteile are chosen. */
export function modelRowsOf(config: Readonly<Record<string, unknown>>): ModelRows {
  return config.rows === 'tueren' || config.rows === 'bauteile' ? config.rows : 'raeume';
}

/** The planner's choices per column (`columns`), kept only where they are well-formed. */
export function columnChoicesOf(config: Record<string, unknown>): Record<string, ColumnChoice> {
  const raw = config.columns;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
  const out: Record<string, ColumnChoice> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue;
    const v = value as Record<string, unknown>;
    const choice: ColumnChoice = {};
    if (typeof v.label === 'string') choice.label = v.label;
    if (typeof v.type === 'string' && (COLUMN_TYPES as readonly string[]).includes(v.type)) choice.type = v.type as ColumnType;
    if (typeof v.einheit === 'string') choice.einheit = v.einheit;
    out[key] = choice;
  }
  return out;
}

/**
 * The Bauzeitenplan of the Vergabeterminplan from the Listen on its wire (KA3): the one Liste of
 * the Listenart Termine, as its file (the table IN read) or, made by a block, as CSV of its rows.
 * A Liste of another Listenart is refused by its name; none: null (the block reads its own file).
 */
export function scheduleListeFile(listen: readonly ListeOnWire[]): { name: string; inhalt: string | Uint8Array } | null {
  if (listen.length === 0) return null;
  const termine = listen.filter((l) => l.listType === 'termine');
  if (termine.length === 0) {
    throw new Error(`Die Liste „${listen[0]?.name ?? ''}“ ist keine Liste der Art Termine: im Baustein „Liste“ die Listenart Termine wählen.`);
  }
  const liste = termine[0] as ListeOnWire;
  if (liste.file) return liste.file;
  const csv = listeRows(liste)
    .map((row) => row.map((c) => c.replace(/;/g, ',')).join(';'))
    .join('\n');
  return { name: `${liste.name}.csv`, inhalt: csv };
}
