/**
 * The one shape every converter speaks.
 *
 * A `Tabelle` is deliberately plain: named columns, rows keyed by column, and
 * the notes that belong to the table. A cell is text, a number or `null` —
 * and `null` means *nobody said anything*, never 0 and never „".
 */

export type CellValue = string | number | null;

export interface Column {
  /** Stable key within the table, e.g. `flaeche` or `pset:Pset_DoorCommon.FireRating`. */
  key: string;
  /** Heading without the unit, e.g. „Fläche". */
  label: string;
  /** Unit read from the heading (`Fläche [m²]` → `m²`), never from the values. */
  einheit?: string;
}

/** Which of our own templates a table came from (see `vorlage.ts`). */
export interface TemplateIdentifier {
  /** Format version, e.g. `wandler/1`. */
  version: string;
  /** What the template is for, e.g. `lv`. */
  art: string;
  /** The full marker line as read. */
  zeile: string;
}

export interface ConvertedTable {
  name: string;
  spalten: Column[];
  zeilen: Record<string, CellValue>[];
  /** Notes that travel with the table (written as `#` lines above the header). */
  hinweise: string[];
  /** 1-based row of the source file for each entry of `zeilen`, where known. */
  zeilennummern?: number[];
  /** Set when the table is one of our templates; the way back then needs no guessing. */
  vorlage?: TemplateIdentifier;
}

/**
 * One line of a converter's report.
 *
 * `verworfen` — something from the source is not in the result.
 * `unklar` — it is in the result, but somebody should look at it.
 * `info` — how the converter read the source, for the record.
 */
export interface Message {
  art: 'verworfen' | 'unklar' | 'info';
  /** Which step of a chain said it (`konvertiere`, 0042), e.g. „GAEB → Tabelle". */
  schritt?: string;
  text: string;
  /** 1-based row of the source, where the message is about one row. */
  zeile?: number;
  /** Column heading, where the message is about one column. */
  spalte?: string;
  /** The position (OZ as in the source), where the message is about one — the check list sorts by it. */
  oz?: string;
}

/**
 * What every converter returns. A file it cannot read at all is `ok: false`
 * with the reason — it never throws for a bad input and never returns a
 * half-read result as if it were complete.
 */
export type ConverterResult<T> =
  | { ok: true; ergebnis: T; bericht: Message[] }
  | { ok: false; fehler: string; bericht: Message[] };

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
