import { readXlsx } from '@lv-studio/import';
import {
  csvToTable,
  excelToTable,
  errorText,
  type Message,
  type ConvertedTable,
  type ConverterResult,
} from '@lv-studio/wandler';

/**
 * File → tables, through `@lv-studio/wandler`. The required fields' spellings
 * go to the converter as `erwarteteFelder`, so its header detection prefers
 * the row that names them and reports which it found.
 */
export async function readTables<F extends string>(
  bytes: Uint8Array,
  fileName: string,
  synonyms: Record<F, readonly string[]>,
  required: readonly F[],
  sheet?: string | number,
): Promise<ConverterResult<ConvertedTable[]>> {
  const expectedFields = Object.fromEntries(required.map((field) => [field, synonyms[field]]));
  if (/\.csv$/i.test(fileName)) {
    const r = csvToTable(bytes, fileName, { erwarteteFelder: expectedFields });
    if (!r.ok) return r;
    return {
      ok: true,
      ergebnis: [r.ergebnis],
      bericht: r.bericht.map((m) => ({ ...m, text: `„${r.ergebnis.name}“: ${m.text}` })),
    };
  }
  let sheets: { name: string; rows: string[][] }[];
  try {
    sheets = readXlsx(bytes).sheets;
  } catch (error) {
    return { ok: false, fehler: errorText(error), bericht: [] };
  }
  const indices =
    sheet === undefined
      ? sheets.map((_, i) => i)
      : [typeof sheet === 'number' ? sheet : sheets.findIndex((b) => b.name === sheet)];
  const tables: ConvertedTable[] = [];
  const report: Message[] = [];
  for (const i of indices) {
    const b = sheets[i];
    if (!b) {
      return {
        ok: false,
        fehler: `Blatt „${String(sheet)}“ nicht gefunden. Vorhanden: ${sheets.map((x) => x.name).join(', ')}.`,
        bericht: report,
      };
    }
    if (b.rows.every((r) => r.every((c) => c.trim() === ''))) continue;
    const r = await excelToTable(bytes, { blatt: i, erwarteteFelder: expectedFields });
    if (!r.ok) {
      report.push({ art: 'verworfen', text: `Blatt „${b.name}“ nicht gelesen: ${r.fehler}` });
      continue;
    }
    // „Weitere Blätter nicht übernommen" is not true here: every sheet is read.
    report.push(
      ...r.bericht
        .filter((m) => sheet !== undefined || !m.text.startsWith('Weitere Blätter'))
        .map((m) => ({ ...m, text: `„${b.name}“: ${m.text}` })),
    );
    tables.push(r.ergebnis);
  }
  if (tables.length === 0) {
    return { ok: false, fehler: `„${fileName}“: kein Blatt lesbar.`, bericht: report };
  }
  return { ok: true, ergebnis: tables, bericht: report };
}

/** The texts of the rows above the header of one sheet, as the converter reported them. */
export function headerTexts(report: readonly Message[], sheet: string): string[] {
  return report
    .filter((m) => m.art === 'verworfen' && m.text.startsWith(`„${sheet}“:`))
    .map((m) => m.text);
}
