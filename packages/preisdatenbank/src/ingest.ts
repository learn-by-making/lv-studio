import { findColumns, textFrom, numberFrom } from '@lv-studio/kosten';
import { ozIndex, type AvaFile } from '@lv-studio/rueckimport';
import type { ConvertedTable } from '@lv-studio/wandler';
import type { Ingest, PriceEntry, PriceSource, SourceKind } from './types.js';

/**
 * Prices into the database (0051), from three kinds of source:
 *
 * 1. an offer or order file (X84/X86) — inside LV-Studio after a Preisspiegel,
 *    or loaded on its own from a past project;
 * 2. a Preisspiegel **table** another AVA exported (xlsx/csv), or one this app
 *    exported — with an LV (long or short text) beside it, so a price that only
 *    has an OZ gets its text.
 *
 * A Preisspiegel PDF is not read yet (known gap, 0051).
 *
 * The rules are the app's: a missing price is not an entry, a price without a
 * unit is not an entry, and every row left out is counted with its reason.
 * Bidder columns are found by their heading („EP Hanseklar", „Hanseklar EP"),
 * never by guessing that a column of numbers is a bidder — or the planner
 * names them.
 */

export interface PriceContext {
  /** The file's checksum (the app computes it): one file, one source. */
  pruefsumme: string;
  datei: string;
  projekt: string;
  gewerk: string | null;
  /** Offer date `JJJJ-MM-TT`, as the planner states it or the file name says. */
  preisstand: string | null;
  /** ISO, from the app's clock. */
  jetzt: string;
}

/** A row of an LV beside a Preisspiegel table, matched by OZ. */
export interface LvRow {
  oz: string;
  kurztext: string;
  langtext?: string | null;
  einheit?: string | null;
  menge?: number | null;
}

function source(kind: SourceKind, k: PriceContext, bidder: string[], report: string[]): PriceSource {
  return {
    id: k.pruefsumme,
    art: kind,
    datei: k.datei,
    projekt: k.projekt,
    gewerk: k.gewerk,
    preisstand: k.preisstand,
    aufgenommen: k.jetzt,
    bieter: bidder,
    bericht: report,
  };
}

/**
 * The price level a text states (0063): a date (`2024-03-12`, „12.03.2024“) as it is; a month
 * („03/2024“, „03.2024“) or a quarter („Q2/2024“, „Q2 2024“, „2. Quartal 2024“) as `JJJJ-Qn`.
 * `null` when the text names none.
 */
export function priceLevelFromText(text: string): string | null {
  const date = priceLevelFromName(text);
  if (date) return date;
  const q = /\bQ([1-4])\s*[/ .-]?\s*(20\d\d)\b/i.exec(text) ?? null;
  if (q) return `${q[2]}-Q${q[1]}`;
  const qw = /\b([1-4])\.\s*Quartal\s+(20\d\d)\b/i.exec(text);
  if (qw) return `${qw[2]}-Q${qw[1]}`;
  const m = /\b(0?[1-9]|1[0-2])\s*[/.]\s*(20\d\d)\b/.exec(text);
  if (m) return `${m[2]}-Q${Math.floor((Number(m[1]) - 1) / 3) + 1}`;
  return null;
}

/**
 * The price level of a table: from its notes above the header, its column headings, its name, or a
 * column „Preisstand“/„Stand“/„Datum“ whose filled cells all name the same level. `null` when it
 * names none or several — then the planner is asked for year and quarter.
 */
export function priceLevelFromTable(t: ConvertedTable): { preisstand: string; woher: string } | null {
  for (const h of t.hinweise) {
    const s = priceLevelFromText(h);
    if (s) return { preisstand: s, woher: `Hinweis „${h.trim()}“` };
  }
  for (const bidderColumn of t.spalten) {
    const s = /stand|datum/i.test(bidderColumn.label) ? null : priceLevelFromText(bidderColumn.label);
    if (s) return { preisstand: s, woher: `Spalte „${bidderColumn.label}“` };
  }
  const name = priceLevelFromText(t.name);
  if (name) return { preisstand: name, woher: `Blatt „${t.name}“` };
  const column = t.spalten.find((bidderColumn) => /^(preis)?stand$|^datum$|^preisstand/i.test(bidderColumn.label.trim()));
  if (column) {
    const values = new Set(
      t.zeilen
        .map((z) => z[column.key])
        .filter((v) => v !== null && v !== undefined && String(v).trim() !== '')
        .map((v) => priceLevelFromText(String(v))),
    );
    if (values.size === 1 && !values.has(null)) return { preisstand: [...values][0] as string, woher: `Spalte „${column.label}“` };
  }
  return null;
}

/** „Angebot_2024-03-12.X84" → `2024-03-12`; a German date „12.03.2024" too. `null` = none. */
export function priceLevelFromName(name: string): string | null {
  const iso = /(20\d\d)-(\d\d)-(\d\d)/.exec(name);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const de = /(\d\d)\.(\d\d)\.(20\d\d)/.exec(name);
  if (de) return `${de[3]}-${de[2]}-${de[1]}`;
  return null;
}

/**
 * One offer (X84) or order (X86). `lv` gives the tender's long texts by OZ
 * when the file's own are shorter; the file's unit wins, a different one in
 * the LV is reported.
 */
export function fromBid(
  file: AvaFile,
  bidder: string,
  k: PriceContext,
  lv: readonly LvRow[] = [],
): Ingest {
  const kind: SourceKind = file.phase === '86' ? 'x86' : 'x84';
  const omitted: string[] = [];
  const report: string[] = [`${file.positionen.length} Position(en) in ${file.dateiName}`];
  const index = ozIndex(lv, (z) => z.oz);
  const entries: PriceEntry[] = [];
  file.positionen.forEach((p, i) => {
    if (p.doppelt) {
      omitted.push(`${p.oz}: doppelte OZ in der Datei — nicht aufgenommen`);
      return;
    }
    if (p.ep === null) {
      omitted.push(`${p.oz}: kein Einheitspreis`);
      return;
    }
    if (!p.einheit.trim()) {
      omitted.push(`${p.oz}: keine Einheit — ein Preis ohne Einheit vergleicht mit nichts`);
      return;
    }
    const z = index.finde(p.oz).treffer;
    if (z?.einheit && z.einheit.trim() !== p.einheit.trim()) {
      report.push(`${p.oz}: Einheit im LV „${z.einheit}“, in der Datei „${p.einheit}“ — die der Datei gilt`);
    }
    const long = (z?.langtext ?? '').length > p.langtext.length ? (z?.langtext ?? null) : p.langtext || null;
    entries.push({
      id: `${k.pruefsumme}:${i}`,
      quelle: k.pruefsumme,
      bieter: bidder,
      oz: p.oz,
      kurztext: p.kurztext || z?.kurztext || '',
      langtext: long,
      einheit: p.einheit.trim(),
      menge: p.menge,
      ep: p.ep,
    });
  });
  return {
    quelle: source(kind, k, [bidder], report),
    eintraege: entries,
    ausgelassen: omitted,
    ...(kind === 'x86'
      ? {
          zuschlag: {
            projekt: k.projekt,
            gewerk: k.gewerk,
            bieter: bidder,
            datum: k.preisstand ?? k.jetzt.slice(0, 10),
            herkunft: 'x86' as const,
          },
        }
      : {}),
  };
}

const FIELDS = {
  oz: ['oz', 'pos', 'pos_nr', 'position', 'ordnungszahl', 'positionsnummer'],
  kurztext: ['kurztext', 'leistung', 'bezeichnung', 'positionstext', 'text'],
  langtext: ['langtext', 'beschreibung'],
  einheit: ['einheit', 'eh', 'me', 'mengeneinheit'],
  menge: ['menge', 'lv_menge', 'vordersatz'],
} as const;

type PriceField = keyof typeof FIELDS;

/** Headings that are numbers of the comparison, not a bidder's price. */
const NO_BIDDER_COLUMN = /^(schaetzpreis|schätzpreis|min|max|median|mittel|mittelwert|kostenschaetzung|kostenschätzung|abw)\b/i;

/** „EP Hanseklar", „Hanseklar EP", „Einheitspreis Hanseklar" → „Hanseklar"; else `null`. */
export function bidderFromHeading(label: string): string | null {
  const t = label.trim();
  const front = /^(?:ep|einheitspreis)\s*[:\-–]?\s+(.+)$/i.exec(t);
  if (front) return (front[1] as string).trim();
  const back = /^(.+?)\s*[:\-–]?\s+(?:ep|einheitspreis)$/i.exec(t);
  if (back) return (back[1] as string).trim();
  return null;
}

export interface TablesOptions {
  /** Column key → bidder: the planner's naming wins over the headings. */
  bieterSpalten?: Record<string, string>;
}

/**
 * A Preisspiegel as a table (another AVA's export, or this app's own). The
 * LV beside it fills what the table lacks — text, unit, quantity — by OZ.
 */
export function fromBidComparisonTable(
  table: ConvertedTable,
  k: PriceContext,
  lv: readonly LvRow[] = [],
  options: TablesOptions = {},
): Ingest | { fehler: string } {
  const { zuordnung: assignment } = findColumns(table, FIELDS as Record<PriceField, readonly string[]>);
  const report: string[] = [];
  const bidderColumns = new Map<string, string>();
  const named = options.bieterSpalten ?? {};
  const taken = new Set(Object.values(assignment));
  const withoutUse: string[] = [];
  for (const s of table.spalten) {
    if (taken.has(s.key)) continue;
    const fromPlanner = named[s.key];
    if (fromPlanner) {
      bidderColumns.set(s.key, fromPlanner);
      continue;
    }
    const b = NO_BIDDER_COLUMN.test(s.label) ? null : bidderFromHeading(s.label);
    if (b) bidderColumns.set(s.key, b);
    else if (s.label.trim()) withoutUse.push(s.label);
  }
  if (bidderColumns.size === 0) {
    return {
      fehler: `„${table.name}“: keine Bieterspalte erkannt (Überschrift „EP <Bieter>“ oder „<Bieter> EP“) — Spalten bitte benennen.`,
    };
  }
  if (!assignment.oz && !assignment.kurztext) {
    return { fehler: `„${table.name}“: weder OZ noch Kurztext — die Preise wären keiner Leistung zuzuordnen.` };
  }
  if (withoutUse.length > 0) report.push(`nicht verwendet: ${withoutUse.join(', ')}`);
  report.push(`Bieter: ${[...new Set(bidderColumns.values())].join(', ')}`);

  const index = ozIndex(lv, (z) => z.oz);
  const entries: PriceEntry[] = [];
  const omitted: string[] = [];
  let withoutLv = 0;
  table.zeilen.forEach((row, i) => {
    const no = table.zeilennummern?.[i] ?? i + 1;
    const oz = assignment.oz ? textFrom(row[assignment.oz]) : null;
    let shortText = assignment.kurztext ? textFrom(row[assignment.kurztext]) : null;
    if (!oz && shortText && /^summe\b/i.test(shortText)) return;
    let longText = assignment.langtext ? textFrom(row[assignment.langtext]) : null;
    let unit = assignment.einheit ? textFrom(row[assignment.einheit]) : null;
    let quantity = assignment.menge ? numberFrom(row[assignment.menge]) : null;
    const z = oz ? index.finde(oz).treffer : undefined;
    if (oz && lv.length > 0 && !z) withoutLv += 1;
    if (z) {
      shortText = shortText || z.kurztext;
      longText = longText || z.langtext || null;
      if (unit && z.einheit && unit.trim() !== z.einheit.trim()) {
        report.push(`${oz}: Einheit im Preisspiegel „${unit}“, im LV „${z.einheit}“ — die des Preisspiegels gilt`);
      }
      unit = unit || z.einheit || null;
      quantity = quantity ?? z.menge ?? null;
    }
    const where = oz ?? `Zeile ${no}`;
    if (!shortText) {
      omitted.push(`${where}: kein Text${lv.length === 0 ? ' — ein LV daneben laden' : ''}`);
      return;
    }
    if (!unit) {
      omitted.push(`${where}: keine Einheit`);
      return;
    }
    for (const [key, bidder] of bidderColumns) {
      const unitPriceValue = numberFrom(row[key]);
      if (unitPriceValue === null) continue;
      entries.push({
        id: `${k.pruefsumme}:${i}:${key}`,
        quelle: k.pruefsumme,
        bieter: bidder,
        oz,
        kurztext: shortText,
        langtext: longText,
        einheit: unit.trim(),
        menge: quantity,
        ep: unitPriceValue,
      });
    }
  });
  if (withoutLv > 0) report.push(`${withoutLv} OZ nicht im LV daneben — Text nur aus dem Preisspiegel`);
  return {
    quelle: source('preisspiegel-tabelle', k, [...new Set(bidderColumns.values())], report),
    eintraege: entries,
    ausgelassen: omitted,
  };
}
