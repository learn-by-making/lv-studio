import type { Position, Title } from '@lv-studio/lv-model';
import { type ConvertedTable, type ConverterResult, type Message, tableToLv } from '@lv-studio/wandler';
import { OCR_HINT, pdfToTable } from './pdf-read.js';

/**
 * A printed LV as PDF → titles and positions, for the block „LV aus PDF lesen“.
 *
 * Nothing new is read here: the page text goes through the Wandler's PDF reader (`pdfToTable`,
 * which calls `pdfPagesToLv` with its rules), and the table becomes an LV the way the Wandler
 * turns any LV table into one (`tableToLv`). A missing quantity stays missing (`quantityMissing`);
 * a position printed without quantity has no unit either, and is kept with an empty unit rather
 * than left out. Every message of both steps is kept, tagged with its step. A PDF that gives no LV
 * (a scan, no OZ column) is `ok: false` with one German sentence (`pdfLvRefusal`).
 */

export interface PdfLv {
  /** The file name without `.pdf`. */
  name: string;
  titel: Title[];
  positionen: Position[];
  /** The table the reader made, as the Wandler would show it. */
  tabelle: ConvertedTable;
}

/** The two steps, as the report names them. */
export const PDF_LV_STEPS = { read: 'PDF → Tabelle', lv: 'Tabelle → LV' } as const;

/**
 * Why a PDF gives no LV, in one German sentence: a scan (no text), a PDF without an OZ column (a
 * plan, a letter), or the reader's own reason. The reader's report stays beside it.
 */
export function pdfLvRefusal(fileName: string, reason: string): string {
  if (reason.startsWith(OCR_HINT) || reason.startsWith('Die PDF enthält keinen lesbaren Text')) {
    return `„${fileName}“ enthält keinen lesbaren Text (ein Scan wird nicht gelesen), daraus entsteht kein LV.`;
  }
  if (reason.startsWith('Keine OZ am Zeilenanfang')) {
    return `In „${fileName}“ steht keine OZ-Spalte, daraus entsteht kein LV.`;
  }
  return `Aus „${fileName}“ entsteht kein LV: ${reason.replace(/[.\s]+$/, '')}.`;
}

function marked(report: readonly Message[], step: string): Message[] {
  return report.map((m) => ({ ...m, schritt: m.schritt ?? step }));
}

export async function pdfToLv(bytes: Uint8Array, fileName: string): Promise<ConverterResult<PdfLv>> {
  const read = await pdfToTable(bytes, fileName);
  const report = marked(read.bericht, PDF_LV_STEPS.read);
  if (!read.ok) return { ok: false, fehler: pdfLvRefusal(fileName, read.fehler), bericht: report };
  const table = read.ergebnis;
  const lv = tableToLv(table, { mengeFehltErlaubt: true, einheitFehltBeiFehlenderMenge: true });
  report.push(...marked(lv.bericht, PDF_LV_STEPS.lv));
  if (!lv.ok) return { ok: false, fehler: pdfLvRefusal(fileName, lv.fehler), bericht: report };
  return {
    ok: true,
    ergebnis: { name: table.name, titel: lv.ergebnis.titel, positionen: lv.ergebnis.positionen, tabelle: table },
    bericht: report,
  };
}
