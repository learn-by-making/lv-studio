/**
 * The Leitfabrikat list: which product the office has in mind, per component,
 * and the neutral criteria it was chosen for.
 *
 * Read from any table through `@lv-studio/wandler`. Columns are recognised by
 * their heading; a column this reader has no field for is read as a Kennwert
 * under its own heading (with the unit from the heading), so „Dicke [mm]" in a
 * list is a criterion and not lost. A row without criteria is reported: its
 * name can be removed from a text, but nothing can take its place.
 */

import { readXlsx } from '@lv-studio/import';
import { looksLikeProduct } from '@lv-studio/lv-model';
import { sheetToTable, type Message, type ConvertedTable, type CellValue } from '@lv-studio/wandler';
import type { KeyFigure } from './key-figures.js';

export interface ReferenceProduct {
  /** 1-based row of the source, where known. */
  zeile: number | null;
  gewerk: string;
  /** OZ as the list writes it (often without the lot: „01.0030"). */
  oz: string;
  bauteil: string;
  hersteller: string;
  produkt: string;
  /** The neutral criteria, split at „;" or line breaks. */
  kriterien: string[];
  /** Further columns read as properties under their own heading. */
  kennwerte: KeyFigure[];
  /** „Name ausschreiben": `true`/`false` when the list says so, `null` when it is silent. */
  nennen: boolean | null;
  begruendung: string;
}

export interface ReferenceProductList {
  liste: ReferenceProduct[];
  meldungen: Message[];
}

type Field =
  | 'gewerk'
  | 'oz'
  | 'bauteil'
  | 'hersteller'
  | 'produkt'
  | 'kriterien'
  | 'nennen'
  | 'begruendung';

/** Which field a heading names, or `null` for a property column. */
export function fieldFromHeading(heading: string): Field | null {
  const h = heading.toLowerCase();
  if (/gewerk/.test(h)) return 'gewerk';
  if (/^(oz|pos\.?|position|ordnungszahl)\b/.test(h)) return 'oz';
  if (/kriteri|kennwert|eigenschaft|anforderung/.test(h)) return 'kriterien';
  if (/ausschreiben|nennen/.test(h)) return 'nennen';
  if (/begründung|bemerkung|anmerkung|hinweis/.test(h)) return 'begruendung';
  if (/hersteller|fabrikat/.test(h)) return 'hersteller';
  if (looksLikeProduct(h)) return 'produkt';
  if (/bauteil|leistung|bezeichnung/.test(h)) return 'bauteil';
  return null;
}

function text(value: CellValue | undefined): string {
  return value == null ? '' : String(value).trim();
}

function yesNo(value: string): boolean | null {
  if (/^(ja|j|x|yes|true|1|✓)$/i.test(value)) return true;
  if (/^(nein|n|no|false|0|-)$/i.test(value)) return false;
  return null;
}

/** A read table → the typed list. */
export function referenceProductsFromTable(table: ConvertedTable): ReferenceProductList {
  const messages: Message[] = [];
  const fields = new Map<string, Field>();
  const extra: ConvertedTable['spalten'] = [];
  for (const column of table.spalten) {
    const field = fieldFromHeading(column.label);
    if (field && ![...fields.values()].includes(field)) fields.set(column.key, field);
    else extra.push(column);
  }
  const has = (f: Field) => [...fields.values()].includes(f);
  if (!has('hersteller') && !has('produkt')) {
    messages.push({
      art: 'unklar',
      text: 'Keine Spalte für Hersteller oder Produkt erkannt — die Liste nennt keine Namen.',
    });
  }
  if (!has('kriterien') && extra.length === 0) {
    messages.push({ art: 'unklar', text: 'Keine Spalte für Kriterien oder Kennwerte erkannt.' });
  }

  const list: ReferenceProduct[] = [];
  table.zeilen.forEach((row, index) => {
    const line = table.zeilennummern?.[index] ?? null;
    const value = (f: Field) => {
      for (const [key, field] of fields) if (field === f) return text(row[key]);
      return '';
    };
    const keyFigures: KeyFigure[] = extra
      .filter((s) => text(row[s.key]) !== '')
      .map((s) => {
        const raw = row[s.key] ?? null;
        return {
          merkmal: s.label,
          wert: s.einheit ? `${text(raw)} ${s.einheit}` : text(raw),
          zahl: typeof raw === 'number' ? raw : null,
          einheit: s.einheit ?? null,
          fundstelle: `${s.label}: ${text(raw)}`,
          kriterium: true,
        };
      });
    const entry: ReferenceProduct = {
      zeile: line,
      gewerk: value('gewerk'),
      oz: value('oz'),
      bauteil: value('bauteil'),
      hersteller: value('hersteller'),
      produkt: value('produkt'),
      kriterien: value('kriterien')
        .split(/[;\n]/)
        .map((k) => k.trim())
        .filter((k) => k !== ''),
      kennwerte: keyFigures,
      nennen: yesNo(value('nennen')),
      begruendung: value('begruendung'),
    };
    if (entry.hersteller === '' && entry.produkt === '') {
      if (entry.kriterien.length > 0 || entry.bauteil !== '') {
        messages.push({
          art: 'unklar',
          text: 'Zeile ohne Hersteller und Produkt.',
          zeile: line ?? undefined,
        });
      }
      return;
    }
    const who = [entry.bauteil, entry.produkt || entry.hersteller].filter(Boolean).join(', ');
    if (entry.kriterien.length === 0 && entry.kennwerte.length === 0) {
      messages.push({
        art: 'unklar',
        text: `${who}: keine Kriterien — der Name kann entfernt, aber nicht neutral ersetzt werden.`,
        zeile: line ?? undefined,
      });
    }
    if (entry.nennen === null && has('nennen')) {
      messages.push({
        art: 'unklar',
        text: `${who}: „Name ausschreiben" ist leer — gilt als nicht angekreuzt.`,
        zeile: line ?? undefined,
      });
    }
    list.push(entry);
  });
  return { liste: list, meldungen: messages };
}

/**
 * Rows of a sheet or CSV → the list. The converter finds the header; the
 * headings this reader knows (`feldVonUeberschrift`) go along as
 * `erwarteteFelder`, so a list of names — text all the way down — does not
 * lose its header to a data row (decision 0017, Nachtrag 21. Oktober).
 */
export function referenceProductsFromRows(
  rows: readonly (readonly string[])[],
  name = 'Leitfabrikate',
): ReferenceProductList {
  // Numbers stay text: „02.0030" is an OZ, not twenty thousand and thirty.
  const read = sheetToTable(rows, name, {
    zahlenErkennen: false,
    erwarteteFelder: fieldFromHeading,
  });
  if (!read.ok) {
    return {
      liste: [],
      meldungen: [...read.bericht, { art: 'verworfen', text: read.fehler }],
    };
  }
  const result = referenceProductsFromTable(read.ergebnis);
  return { liste: result.liste, meldungen: [...read.bericht, ...result.meldungen] };
}

/** An `.xlsx` → the list (first sheet with rows). */
export function referenceProductsFromExcel(bytes: Uint8Array): ReferenceProductList {
  let sheets: { name: string; rows: string[][] }[];
  try {
    sheets = readXlsx(bytes).sheets;
  } catch (error) {
    return {
      liste: [],
      meldungen: [
        { art: 'verworfen', text: error instanceof Error ? error.message : String(error) },
      ],
    };
  }
  const sheet = sheets.find((s) => s.rows.length > 1) ?? sheets[0];
  if (!sheet)
    return { liste: [], meldungen: [{ art: 'verworfen', text: 'Die Datei enthält kein Blatt.' }] };
  return referenceProductsFromRows(sheet.rows, sheet.name);
}
