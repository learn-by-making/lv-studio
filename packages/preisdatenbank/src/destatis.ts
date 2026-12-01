/**
 * The construction price index of the Federal Statistical Office (Destatis, GENESIS-Online table
 * 61261, „Preisindizes für die Bauwirtschaft“), read from a file the planner downloaded himself
 * (0063). LV-Studio ships no index values and goes to no server: a value from the office's own
 * download carries its source, a value recalled from memory would be a plausible wrong number.
 *
 * Read: the „Flatfile CSV“ export (ffcsv) — one header line, then one value per line,
 * semicolon-separated, decimal comma, columns found **by name** (their order is not fixed). The
 * classic table CSV is recognised and refused with a hint, until a real file has been checked.
 * The file is untrusted input: a line that does not fit is left out and counted.
 *
 * Every combination of characteristics other than time and quarter is one series (e.g.
 * „Bürogebäude · Trockenbauarbeiten · Indizes einschließlich Umsatzsteuer“); the planner picks the
 * one the office indexes with. Quarters come from the report month (February … November → Q1 … Q4).
 */
import type { IndexSeries, PriceIndex } from './types.js';

export interface DestatisSeries {
  /** Stable key from the attribute codes, e.g. `BPNG1|BPNB443|STEMW1`. */
  schluessel: string;
  /** The attribute labels, e.g. „Bürogebäude · Trockenbauarbeiten · Indizes einschließlich Umsatzsteuer“. */
  name: string;
  /** „2021=100“ as the file states it. */
  einheit: string;
  /** By `JJJJ-Qn`, or `JJJJ` for a series of annual values. */
  werte: Record<string, number>;
}

export type DestatisResult =
  | { ok: true; tabelle: string; titel: string; reihen: DestatisSeries[]; meldungen: string[] }
  | { ok: false; grund: string };

/** The attribution the data licence asks for (Datenlizenz Deutschland – Namensnennung 2.0). */
export function destatisSource(table: string, retrieved: string): string {
  return `Datenquelle: Statistisches Bundesamt (Destatis), Genesis-Online, Tabelle ${table}, ${retrieved}; Datenlizenz by-2-0`;
}

const MONTH_QUARTER: Readonly<Record<string, string>> = {
  MONAT01: 'Q1', MONAT02: 'Q1', MONAT03: 'Q1',
  MONAT04: 'Q2', MONAT05: 'Q2', MONAT06: 'Q2',
  MONAT07: 'Q3', MONAT08: 'Q3', MONAT09: 'Q3',
  MONAT10: 'Q4', MONAT11: 'Q4', MONAT12: 'Q4',
};

/** Characteristics that are place or time, not part of a series' name. */
const NO_SERIES = new Set(['QUARM1', 'DINSG']);

function cells(line: string): string[] {
  // The flat file quotes no fields in practice; quoted fields are still read correctly.
  const out: string[] = [];
  let field = '';
  let inQuery = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuery) {
      if (c === '"' && line[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') inQuery = false;
      else field += c;
    } else if (c === '"') inQuery = true;
    else if (c === ';') {
      out.push(field);
      field = '';
    } else field += c;
  }
  out.push(field);
  return out.map((x) => x.trim());
}

/** „133,7“ → 133.7; „...“, „-“, „x“, „.“ and empty are no value (never 0). */
function number(text: string): number | null {
  const t = text.trim();
  if (!/^-?\d+(?:\.\d{3})*(?:,\d+)?$/.test(t) && !/^-?\d+(?:,\d+)?$/.test(t)) return null;
  const n = Number.parseFloat(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function readDestatisConstructionPriceIndex(text: string): DestatisResult {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((z) => z.trim() !== '');
  const header = cells(lines[0] ?? '');
  const column = (name: string) => header.indexOf(name);
  if (column('statistics_code') < 0 || column('value') < 0 || column('time') < 0) {
    if (/GENESIS-Tabelle|Statistisches Bundesamt/i.test(text.slice(0, 2000))) {
      return {
        ok: false,
        grund: 'Das ist die Tabellen-CSV von GENESIS. Bitte die Tabelle als „Flatfile CSV“ (ffcsv) herunterladen; diese Form liest LV-Studio.',
      };
    }
    return { ok: false, grund: 'Keine Datei aus GENESIS-Online (Destatis): die Kopfzeile mit „statistics_code“, „time“ und „value“ fehlt.' };
  }
  const iCode = column('statistics_code');
  const iLabel = column('statistics_label');
  const iTime = column('time');
  const iValue = column('value');
  const iUnit = column('value_unit');
  // The characteristic blocks: n_variable_code, n_variable_attribute_code, n_variable_attribute_label.
  const blocks: { code: number; attr: number; label: number }[] = [];
  for (let n = 1; column(`${n}_variable_code`) >= 0; n++) {
    blocks.push({ code: column(`${n}_variable_code`), attr: column(`${n}_variable_attribute_code`), label: column(`${n}_variable_attribute_label`) });
  }
  const seriesList = new Map<string, DestatisSeries>();
  const messages: string[] = [];
  let withoutValue = 0;
  let unreadable = 0;
  let duplicate = 0;
  let table = '';
  let title = '';
  for (const raw of lines.slice(1)) {
    const z = cells(raw);
    if (z.length < header.length) {
      unreadable += 1;
      continue;
    }
    table ||= z[iCode] ?? '';
    title ||= iLabel >= 0 ? (z[iLabel] ?? '') : '';
    const year = z[iTime] ?? '';
    if (!/^\d{4}$/.test(year)) {
      unreadable += 1;
      continue;
    }
    let quarter: string | null = null;
    const parts: { code: string; label: string }[] = [];
    for (const b of blocks) {
      const variable = z[b.code] ?? '';
      const attr = z[b.attr] ?? '';
      if (variable === 'QUARM1') quarter = MONTH_QUARTER[attr] ?? null;
      else if (variable && !NO_SERIES.has(variable)) parts.push({ code: attr, label: z[b.label] ?? attr });
    }
    const value = number(z[iValue] ?? '');
    if (value === null) {
      withoutValue += 1;
      continue;
    }
    const keyText = parts.map((t) => t.code).join('|');
    const series = seriesList.get(keyText) ?? {
      schluessel: keyText,
      name: parts.map((t) => t.label).join(' · '),
      einheit: iUnit >= 0 ? (z[iUnit] ?? '') : '',
      werte: {},
    };
    const k = quarter ? `${year}-${quarter}` : year;
    if (series.werte[k] !== undefined && series.werte[k] !== value) duplicate += 1;
    else series.werte[k] = value;
    seriesList.set(keyText, series);
  }
  if (withoutValue) messages.push(`${withoutValue} Angabe(n) ohne Wert („...“, „-“) — ausgelassen`);
  if (unreadable) messages.push(`${unreadable} Zeile(n) nicht lesbar — ausgelassen`);
  if (duplicate) messages.push(`${duplicate} Angabe(n) zweimal mit verschiedenem Wert — der erste Wert gilt`);
  if (seriesList.size === 0) return { ok: false, grund: 'Keine Indexwerte in der Datei gefunden.' };
  const list = [...seriesList.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return { ok: true, tabelle: table, titel: title, reihen: list, meldungen: messages };
}

/** One series as the office's index, with its source as the licence asks. */
export function indexFromSeries(r: DestatisSeries, table: string, retrieved: string): PriceIndex {
  return { name: r.name, quelle: `${destatisSource(table, retrieved)}; ${r.einheit}`, werte: { ...r.werte } };
}

/**
 * Every series of a file as series of the own settings (4d3): overall per building type and per
 * trade, each with its source. The key holds table and attribute codes, so reading a newer download
 * of the same table replaces the series instead of adding a second copy.
 */
export function seriesFromDestatis(r: { tabelle: string; reihen: readonly DestatisSeries[] }, retrieved: string): IndexSeries[] {
  return r.reihen.map((x) => ({ schluessel: `destatis:${r.tabelle}:${x.schluessel}`, ...indexFromSeries(x, r.tabelle, retrieved) }));
}
