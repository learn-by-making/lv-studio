/**
 * Candidate values from a data sheet — PDF, plain text or a workbook.
 *
 * The reading is `kennwerteLesen()`'s, unchanged: only what is written is read.
 * What this adds is the **location**: file, page (PDF), sheet (XLSX) and line,
 * so every value in the matrix can be found again by the planner. PDF text
 * comes from `@lv-studio/leselv` (`pdfSeitenzeilen`) and has its limits — a
 * page whose text cannot be read is reported by number, never guessed. Every
 * value starts unconfirmed.
 */

import { readXlsx } from '@lv-studio/import';
import { pdfPageLines } from '@lv-studio/leselv';
import type { Message } from '@lv-studio/wandler';
import { readKeyFigures } from './key-figures.js';
import type { CandidateValue } from './matrix.js';

export interface DatasheetOptions {
  /** File name, shown as the source. */
  datei: string;
  /** `datenblatt` (default) or `herstellertext` (a text pasted or dropped as such). */
  art?: 'datenblatt' | 'herstellertext';
  /** ISO date the file was read or dated; `null` when unknown. */
  datum?: string | null;
  /** Keep colour and consumption values too (default: criteria only). */
  alle?: boolean;
}

export interface DatasheetResult {
  werte: CandidateValue[];
  meldungen: Message[];
}

export interface DatasheetPage {
  /** 1-based page, `null` for a file without pages. */
  seite: number | null;
  /** Sheet name of a workbook. */
  blatt?: string | null;
  zeilen: readonly string[];
  /** 1-based number of the first line (a sheet row can start later). */
  ersteZeile?: number;
  /** Explicit line numbers, one per line, where they are not consecutive. */
  zeilennummern?: readonly number[];
}

/** Pages (or one text) → values with page and line. */
export function datasheetFromPages(
  pages: readonly DatasheetPage[],
  options: DatasheetOptions,
): DatasheetResult {
  const values: CandidateValue[] = [];
  const messages: Message[] = [];
  for (const s of pages) {
    const text = s.zeilen.join('\n');
    const starts: number[] = [];
    let p = 0;
    for (const z of s.zeilen) {
      starts.push(p);
      p += z.length + 1;
    }
    for (const k of readKeyFigures(text)) {
      if (!k.kriterium && !options.alle) continue;
      let index = 0;
      while (index + 1 < starts.length && (starts[index + 1] as number) <= k.von) index += 1;
      const line = s.zeilennummern?.[index] ?? (s.ersteZeile ?? 1) + index;
      values.push({
        merkmal: k.merkmal,
        wert: k.wert,
        zahl: k.zahl,
        einheit: k.einheit,
        quelle: {
          art: options.art ?? 'datenblatt',
          datei: options.datei,
          blatt: s.blatt ?? null,
          seite: s.seite,
          zeile: line,
          url: null,
          fundstelle: k.fundstelle,
          datum: options.datum ?? null,
        },
        bestaetigt: false,
      });
    }
  }
  if (values.length === 0) {
    messages.push({ art: 'unklar', text: `${options.datei}: keine Kennwerte gelesen.` });
  } else {
    messages.push({
      art: 'info',
      text: `${options.datei}: ${values.length} Kennwert(e) gelesen, unbestätigt.`,
    });
  }
  return { werte: values, meldungen: messages };
}

/** Plain text (`.txt`, pasted manufacturer text) → values with line numbers. */
export function datasheetFromText(text: string, options: DatasheetOptions): DatasheetResult {
  return datasheetFromPages(
    [{ seite: null, zeilen: text.replace(/\r\n?/g, '\n').split('\n') }],
    options,
  );
}

/** A PDF → values with page and line. Pages without readable text are reported. */
export async function datasheetFromPdf(
  bytes: Uint8Array,
  options: DatasheetOptions,
): Promise<DatasheetResult> {
  const r = await pdfPageLines(bytes);
  if (!r.ok) {
    return { werte: [], meldungen: [{ art: 'verworfen', text: `${options.datei}: ${r.fehler}` }] };
  }
  const result = datasheetFromPages(
    r.seiten.map((s) => ({ seite: s.nr, zeilen: s.zeilen })),
    options,
  );
  const problems: Message[] = r.seiten.flatMap((s) =>
    s.probleme.map((p) => ({
      art: 'unklar' as const,
      text: `${options.datei} Seite ${s.nr}: ${p}`,
    })),
  );
  return { werte: result.werte, meldungen: [...problems, ...result.meldungen] };
}

/**
 * A workbook → values with sheet and row. A row with exactly two filled cells
 * is read as „Merkmal: Wert"; any other row as its cells joined by spaces.
 */
export function datasheetFromXlsx(
  bytes: Uint8Array,
  options: DatasheetOptions,
): DatasheetResult {
  let sheets: { name: string; rows: string[][] }[];
  try {
    sheets = readXlsx(bytes).sheets;
  } catch (error) {
    return {
      werte: [],
      meldungen: [
        {
          art: 'verworfen',
          text: `${options.datei}: ${error instanceof Error ? error.message : String(error)}`,
        },
      ],
    };
  }
  const pages: DatasheetPage[] = sheets.map((s) => {
    const rows: string[] = [];
    const numbers: number[] = [];
    s.rows.forEach((row, i) => {
      const full = row.map((c) => String(c ?? '').trim()).filter((c) => c !== '');
      if (full.length === 0) return;
      rows.push(full.length === 2 ? `${full[0]}: ${full[1]}` : full.join(' '));
      numbers.push(i + 1);
    });
    return { seite: null, blatt: s.name, zeilen: rows, zeilennummern: numbers };
  });
  return datasheetFromPages(pages, options);
}
