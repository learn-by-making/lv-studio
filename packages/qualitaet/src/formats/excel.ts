/**
 * Excel-LV: with or without long texts, priced or to be priced.
 *
 * An unpriced LV goes out to be filled in and comes back, so it carries a
 * marker line (docs/invariants.md: „A file this app wrote must be readable by this app
 * without guessing"): `# lv-studio-Vorlage lv-export/1 · lv-preise · <Name>`.
 * Same family as wandler's marker (`# lv-studio-Vorlage wandler/1`) with its own
 * version: wandler's `erkenneVorlage()` recognises the family and takes the
 * first row below that is not a `#` note as the header — which is ours, so
 * the table goes back through the Wandler without column guessing;
 * `lvExportErkennen()` here checks the exact version. The priced LV is information going out,
 * not a form; it carries no marker.
 */

import { type XlsxWriteSheet, type XlsxCell, writeXlsx } from '@lv-studio/datei';
import { NO_GAEB_HINT, type LvData, type LvExportOptions, lvRows } from './lv-table.js';

export const LV_EXPORT_MARKER = '# lv-studio-Vorlage';
export const LV_EXPORT_VERSION = 'lv-export/1';
export const LV_EXPORT_KIND = 'lv-preise';

export function lvExportMarker(name: string): string {
  return [`${LV_EXPORT_MARKER} ${LV_EXPORT_VERSION}`, LV_EXPORT_KIND, name.trim()]
    .filter((s) => s !== '')
    .join(' · ');
}

/** Column keys, stable across versions of `lv-export/1`: the way back reads by key. */
export const LV_EXPORT_COLUMNS = [
  'OZ',
  'Kurztext',
  'Langtext',
  'Menge',
  'Einheit',
  'EP',
  'GP',
  'Positionsart',
  'Verweis',
] as const;

export interface ExcelLvResult {
  blatt: XlsxWriteSheet;
  bytes: Uint8Array;
  /** Whether a marker line was written (unpriced = to be filled in). */
  mitMarker: boolean;
  hinweise: string[];
}

export function excelLvSheet(
  lv: LvData,
  options: LvExportOptions = {},
): {
  blatt: XlsxWriteSheet;
  mitMarker: boolean;
  hinweise: string[];
} {
  const longTexts = options.langtexte !== false;
  const prices = options.preise ?? 'ohne';
  const withMarker = prices === 'ohne';
  const columns = LV_EXPORT_COLUMNS.filter((s) => longTexts || s !== 'Langtext');
  const lines: XlsxCell[][] = [];
  if (withMarker) lines.push([lvExportMarker(lv.name)]);
  lines.push([`# ${NO_GAEB_HINT}`]);
  if (withMarker)
    lines.push([
      '# Einheitspreise in Spalte EP eintragen; GP bleibt leer. Zeilen und OZ nicht ändern.',
    ]);
  const headerIndex = lines.length + 1;
  lines.push([...columns]);

  const hints: string[] = [];
  let withoutQuantity = 0;
  let withoutPrice = 0;
  for (const z of lvRows(lv)) {
    const values: Record<(typeof LV_EXPORT_COLUMNS)[number], XlsxCell> = {
      OZ: z.oz,
      Kurztext: z.kurztext,
      Langtext: z.langtext,
      Menge: z.art === 'titel' ? null : !z.mitMengeUndPreis ? '—' : (z.menge ?? 'fehlt'),
      Einheit: z.einheit,
      EP: prices === 'mit' ? z.ep : null,
      GP: prices === 'mit' ? (z.gpVermerk === 'ohne GP' ? 'ohne GP' : z.gp) : null,
      Positionsart: [
        z.positionsart,
        z.gpVermerk === 'nicht in der Summe' ? 'GP nicht in der Summe' : '',
      ]
        .filter(Boolean)
        .join(' · '),
      Verweis: z.verweis,
    };
    if (z.art === 'position' && z.mitMengeUndPreis && z.menge == null) withoutQuantity += 1;
    if (z.art === 'position' && z.mitMengeUndPreis && prices === 'mit' && z.ep == null)
      withoutPrice += 1;
    lines.push(columns.map((s) => values[s]));
  }
  if (withoutQuantity > 0)
    hints.push(`${withoutQuantity} Position(en) ohne Menge — als „fehlt" geschrieben.`);
  if (withoutPrice > 0) hints.push(`${withoutPrice} Position(en) ohne Einheitspreis — Zelle leer.`);

  const fmt = columns.map((s) =>
    s === 'Menge' || s === 'EP' || s === 'GP' ? ('zwei-dezimalen' as const) : undefined,
  );
  const widths = columns.map((s) => (s === 'Langtext' ? 70 : s === 'Kurztext' ? 45 : undefined));
  return {
    blatt: {
      name: 'LV',
      zeilen: lines,
      kopfzeile: headerIndex,
      spaltenformate: fmt,
      spaltenbreiten: widths,
    },
    mitMarker: withMarker,
    hinweise: hints,
  };
}

export function excelLv(lv: LvData, options: LvExportOptions = {}): ExcelLvResult {
  const { blatt: sheet, mitMarker: withMarker, hinweise: hints } = excelLvSheet(lv, options);
  return { blatt: sheet, bytes: writeXlsx([sheet]), mitMarker: withMarker, hinweise: hints };
}

/** The marker in the first rows of a table that came back, or `null`. */
export function detectLvExport(
  lines: readonly (readonly unknown[])[],
  until = 8,
): { version: string; art: string; name: string; zeilenIndex: number } | null {
  for (let i = 0; i < Math.min(lines.length, until); i += 1) {
    const first = String(lines[i]?.[0] ?? '').trim();
    if (!first.startsWith(`${LV_EXPORT_MARKER} ${LV_EXPORT_VERSION}`)) continue;
    const parts = first.split('·').map((s) => s.trim());
    return {
      version: LV_EXPORT_VERSION,
      art: parts[1] ?? '',
      name: parts.slice(2).join(' · '),
      zeilenIndex: i,
    };
  }
  return null;
}
