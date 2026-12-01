/**
 * Importing a manufacturer text: plain text, a `.txt` file, or table rows.
 *
 * The result is a structured reading of the text — names, manufacturers,
 * claimed properties — next to the text itself. Only what is written is read;
 * every line that gave neither a name nor a Kennwert is kept in `rest`, so the
 * planner sees what the reader did not understand instead of losing it.
 */

import { looksLikeProduct } from '@lv-studio/lv-model';
import type { ConvertedTable, CellValue } from '@lv-studio/wandler';
import { type KeyFigure, readKeyFigures } from './key-figures.js';
import { type Known, type NameFind, findNames, summariseNames } from './names.js';

export interface ManufacturerText {
  /** Where the text came from: file name, table row, „Eingabe". */
  quelle: string;
  text: string;
  /** Manufacturer names, as written. */
  hersteller: string[];
  /** Product and brand names, as written. */
  produkte: string[];
  /** Each name with the reason it was read as one. */
  namen: { name: string; art: 'hersteller' | 'produkt'; grund: string; anzahl: number }[];
  kennwerte: KeyFigure[];
  /** Non-empty lines that yielded neither a name nor a Kennwert. */
  rest: string[];
}

export function readManufacturerText(
  text: string,
  source = 'Eingabe',
  known: Known = {},
): ManufacturerText {
  const clean = text.replace(/\r\n?/g, '\n');
  const finds: NameFind[] = findNames(clean, known);
  const keyFigures = readKeyFigures(clean);
  const names = summariseNames(finds);

  const rest: string[] = [];
  let offset = 0;
  for (const line of clean.split('\n')) {
    const from = offset;
    const until = offset + line.length;
    offset = until + 1;
    if (line.trim() === '') continue;
    const hit =
      finds.some((f) => f.von < until && f.bis > from) ||
      keyFigures.some((k) => k.von < until && k.bis > from);
    if (!hit) rest.push(line.trim());
  }

  return {
    quelle: source,
    text: clean,
    hersteller: names.filter((n) => n.art === 'hersteller').map((n) => n.name),
    produkte: names.filter((n) => n.art === 'produkt').map((n) => n.name),
    namen: names,
    kennwerte: keyFigures.map(({ von: _v, bis: _b, ...k }) => k),
    rest,
  };
}

/** A `.txt` file: UTF-8 (with or without BOM), else Windows-1252 — as office PCs write it. */
export function manufacturerTextFromFile(
  bytes: Uint8Array,
  fileName: string,
  known: Known = {},
): ManufacturerText {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes);
  }
  return readManufacturerText(text.replace(/^﻿/, ''), fileName, known);
}

function cell(value: CellValue | undefined): string {
  return value == null ? '' : String(value).trim();
}

/**
 * Table rows (a product list from a manufacturer, an export of a catalogue):
 * one text per row. A column whose heading names a product (`looksLikeProduct`)
 * gives the name; every other column becomes „Heading: value" so the Kennwert
 * reader sees the property under its own name, and a unit in the heading
 * travels with the value.
 */
export function manufacturerTextsFromTable(
  table: ConvertedTable,
  known: Known = {},
): ManufacturerText[] {
  const nameColumns = table.spalten.filter((s) => looksLikeProduct(s.label));
  const manufacturer = nameColumns.filter((s) => /hersteller|fabrikat/i.test(s.label));
  const products = nameColumns.filter((s) => !manufacturer.includes(s));
  return table.zeilen.map((row, index) => {
    const rows: string[] = [];
    for (const s of table.spalten) {
      const value = cell(row[s.key]);
      if (value === '') continue;
      rows.push(
        `${s.label}: ${value}${s.einheit && !nameColumns.includes(s) ? ` ${s.einheit}` : ''}`,
      );
    }
    const addition: Known = {
      hersteller: [...(known.hersteller ?? []), ...manufacturer.map((s) => cell(row[s.key]))],
      produkte: [...(known.produkte ?? []), ...products.map((s) => cell(row[s.key]))],
    };
    const number = table.zeilennummern?.[index] ?? index + 1;
    return readManufacturerText(rows.join('\n'), `${table.name}, Zeile ${number}`, addition);
  });
}
