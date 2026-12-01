import { buildTablePdf, unrepresentable, textWidth } from '@lv-studio/pdf';
import { cellText } from './number-text.js';
import { headingOf } from './table.js';
import type { Message, ConvertedTable, ConverterResult } from './types.js';

/**
 * Tabelle → PDF (0042): any table as a clean A4 table, through the generic
 * table writer in `packages/pdf` (Helvetica metrics, no embedded font).
 *
 * A PDF is something people read, but we are asked to read PDFs back, and a
 * file this app wrote must be readable without guessing (docs/invariants.md). So the
 * document information carries a marker and the table itself:
 *
 *   /LVStudio        (tabelle-pdf/1 · <Name>)
 *   /LVStudioTabelle (the Tabelle as JSON)
 *
 * both as hex strings of their UTF-8 bytes. Reading a PDF prefers that over
 * the page text — and says so, because a PDF edited afterwards would show one
 * thing and carry another.
 */

export const TABLE_PDF_IDENTIFIER = 'tabelle-pdf/1';
export const TABLE_PDF_INFO_MARKER = 'LVStudio';
export const TABLE_PDF_INFO_DATA = 'LVStudioTabelle';

export interface ConverterPdfOptions {
  /** Landscape. Default: chosen by width (landscape when portrait would wrap). */
  quer?: boolean;
  /** Printed in the footer; never read from the clock here. */
  datum?: Date;
  /** Title above the table; default the table name. */
  titel?: string;
}

export interface PdfFile {
  bytes: Uint8Array;
  dateiname: string;
  seiten: number;
}


function germanDate(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()}`;
}

function fileNameText(name: string): string {
  const base =
    name
      .trim()
      .replace(/[^\wäöüÄÖÜß-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Tabelle';
  return `${base}.pdf`;
}

export function tableToPdf(
  table: ConvertedTable,
  settings: ConverterPdfOptions = {},
): ConverterResult<PdfFile> {
  const report: Message[] = [];
  if (table.spalten.length === 0) {
    return { ok: false, fehler: `„${table.name}“ hat keine Spalten.`, bericht: report };
  }
  const known = new Set(table.spalten.map((s) => s.key));
  const foreign = new Set<string>();
  for (const row of table.zeilen) {
    for (const [key, value] of Object.entries(row)) {
      if (!known.has(key) && value !== null) foreign.add(key);
    }
  }
  if (foreign.size > 0) {
    report.push({
      art: 'verworfen',
      text: `Werte ohne Spalte nicht gedruckt (${[...foreign].join(', ')}).`,
    });
  }

  const headRow = table.spalten.map(headingOf);
  const lines = table.zeilen.map((row) => table.spalten.map((s) => cellText(row[s.key], s)));
  const right = table.spalten.map(
    (s) =>
      table.zeilen.some((row) => row[s.key] != null) &&
      table.zeilen.every((row) => row[s.key] == null || typeof row[s.key] === 'number'),
  );

  // Portrait unless the columns need more room than it has.
  let landscape = settings.quer;
  if (landscape === undefined) {
    const contingency = headRow.reduce((sum, label, i) => {
      let w = textWidth(label, true, 8);
      for (const z of lines) w = Math.max(w, Math.min(textWidth(z[i] ?? '', false, 8), 260));
      return sum + w + 6;
    }, 0);
    landscape = contingency > 595 - 80;
    if (landscape) {
      report.push({
        art: 'info',
        text: 'Querformat gewählt: die Spalten brauchen mehr Breite als A4 hoch bietet.',
      });
    }
  }

  const chars = new Set<string>();
  for (const text of [...headRow, ...lines.flat(), ...table.hinweise, table.name]) {
    for (const c of unrepresentable(text.replace(/\r?\n/g, ' '))) chars.add(c);
  }
  if (chars.size > 0) {
    report.push({
      art: 'unklar',
      text: `Zeichen ohne Platz in der PDF-Schrift (Helvetica, WinAnsi) als „?“ gedruckt: ${[
        ...chars,
      ]
        .map(
          (c) =>
            `„${c}“ (U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')})`,
        )
        .join(', ')}. In der eingebetteten Tabelle bleiben sie erhalten.`,
    });
  }

  const title = settings.titel ?? table.name;
  let outcome: ReturnType<typeof buildTablePdf>;
  try {
    outcome = buildTablePdf(
      table.spalten.map((_s, i) => ({
        label: headRow[i] as string,
        ausrichtung: right[i] ? ('right' as const) : ('left' as const),
      })),
      lines,
      {
        title: title,
        landscape: landscape,
        hints: table.hinweise,
        ...(settings.datum ? { date: germanDate(settings.datum) } : {}),
        producer: 'LV-Studio Wandler',
        info: {
          [TABLE_PDF_INFO_MARKER]: `${TABLE_PDF_IDENTIFIER} · ${table.name}`,
          [TABLE_PDF_INFO_DATA]: JSON.stringify(table),
        },
      },
    );
  } catch (error) {
    return { ok: false, fehler: error instanceof Error ? error.message : String(error), bericht: report };
  }
  if (outcome.wrapped > 0) {
    report.push({
      art: 'info',
      text: `${outcome.wrapped} Zelle(n) auf mehrere Zeilen umbrochen (nichts gekürzt).`,
    });
  }
  report.push({
    art: 'info',
    text: `${table.zeilen.length} Zeilen auf ${outcome.pages} Seite(n) ${landscape ? 'quer' : 'hoch'}; Kennung ${TABLE_PDF_IDENTIFIER} und Tabelle in den Dokumentinformationen, damit die Datei ohne Raten zurückgelesen wird.`,
  });
  return {
    ok: true,
    ergebnis: {
      bytes: outcome.bytes,
      dateiname: fileNameText(table.name),
      seiten: outcome.pages,
    },
    bericht: report,
  };
}

/**
 * Our marker and data from a PDF's document information (strings already
 * decoded) → the table, or `null` when the marker is absent. A marker whose
 * data does not parse is an error, never a silent fallback.
 */
export function tableFromPdfInfo(
  info: ReadonlyMap<string, string>,
): ConverterResult<ConvertedTable> | null {
  const marker = info.get(TABLE_PDF_INFO_MARKER);
  if (marker === undefined) return null;
  const version = marker.split('·')[0]?.trim() ?? '';
  if (version !== TABLE_PDF_IDENTIFIER) {
    return {
      ok: false,
      fehler: `LV-Studio-PDF in Fassung „${version}“; gelesen wird ${TABLE_PDF_IDENTIFIER}. Bitte mit einer neueren LV-Studio-Version öffnen.`,
      bericht: [],
    };
  }
  const rawData = info.get(TABLE_PDF_INFO_DATA);
  let table: unknown;
  try {
    table = JSON.parse(rawData ?? '');
  } catch {
    return {
      ok: false,
      fehler: 'LV-Studio-Kennung gefunden, aber die eingebettete Tabelle ist nicht lesbar.',
      bericht: [],
    };
  }
  const t = table as Partial<ConvertedTable>;
  if (
    typeof t?.name !== 'string' ||
    !Array.isArray(t.spalten) ||
    !Array.isArray(t.zeilen) ||
    !Array.isArray(t.hinweise)
  ) {
    return {
      ok: false,
      fehler: 'LV-Studio-Kennung gefunden, aber die eingebettete Tabelle ist unvollständig.',
      bericht: [],
    };
  }
  return {
    ok: true,
    ergebnis: t as ConvertedTable,
    bericht: [
      {
        art: 'info',
        text: `Eigene Tabellen-PDF erkannt (${TABLE_PDF_IDENTIFIER}): Tabelle aus den Dokumentinformationen gelesen, nicht aus dem Seitentext. Wurde die PDF danach bearbeitet, zählt hier der Stand beim Schreiben.`,
      },
    ],
  };
}
