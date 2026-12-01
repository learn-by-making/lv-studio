import {
  csvToTable,
  excelToTable,
  type Column,
  type ConvertedTable,
  type CellValue,
} from '@lv-studio/wandler';
import { ozFromComment } from './oz.js';
import { pdfDate } from './pdf/text.js';
import type { ReadResult, ReadComment, Meldung } from './types.js';

/**
 * Comments from an exported annotation list (Acrobat, Bluebeam and the like:
 * `OZ;Seite;Kommentar;Verfasser;Datum`), read through `@lv-studio/wandler`.
 *
 * Columns are recognised by exact heading after normalisation (lower case,
 * no punctuation), never by a substring. Only the comment column is required;
 * a missing one is `ok: false`. A row without comment text is left out and
 * reported with its file row.
 */

export const COMMENT_SYNONYMS = {
  oz: ['oz', 'pos', 'position', 'ordnungszahl', 'posnr', 'positionsnummer'],
  seite: ['seite', 'page', 'seitenzahl', 'seitennummer'],
  text: [
    'kommentar',
    'kommentare',
    'inhalt',
    'comment',
    'comments',
    'contents',
    'text',
    'anmerkung',
    'hinweis',
    'bemerkung',
  ],
  verfasser: ['verfasser', 'autor', 'author', 'erstelltvon', 'von'],
  datum: [
    'datum',
    'date',
    'erstellt',
    'erstelltam',
    'creationdate',
    'geaendert',
    'modified',
    'datumuhrzeit',
  ],
} as const;

type CommentField = keyof typeof COMMENT_SYNONYMS;

export function standardHeading(label: string): string {
  return label
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]/g, '');
}

function assign(columns: readonly Column[]): Partial<Record<CommentField, Column>> {
  const out: Partial<Record<CommentField, Column>> = {};
  for (const field of Object.keys(COMMENT_SYNONYMS) as CommentField[]) {
    const synonyms: readonly string[] = COMMENT_SYNONYMS[field];
    const s = columns.find((columnIndex) => synonyms.includes(standardHeading(columnIndex.label)));
    if (s) out[field] = s;
  }
  return out;
}

function text(w: CellValue | undefined): string {
  return w === null || w === undefined ? '' : String(w).trim();
}

/** `15.10.2026`, `15.10.2026 14:30`, ISO, or a PDF date → ISO; else `null`. */
export function readDate(raw: string): string | null {
  const t = raw.trim();
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(t);
  if (de) {
    const [, d, m, j, h, mi, s] = de;
    if (Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > 31) return null;
    const date = `${j}-${m!.padStart(2, '0')}-${d!.padStart(2, '0')}`;
    return h === undefined ? date : `${date}T${h.padStart(2, '0')}:${mi}:${s ?? '00'}`;
  }
  if (/^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(t)) return t;
  if (/^D:\d{4}/.test(t)) return pdfDate(t);
  return null;
}

/** A `Tabelle` (annotation export) → comments. */
export function commentsFromTable(table: ConvertedTable): ReadResult {
  const report: Meldung[] = [];
  const z = assign(table.spalten);
  if (!z.text) {
    return {
      ok: false,
      fehler: `„${table.name}“: keine Spalte für den Kommentar gefunden (erwartet z. B. „Kommentar“, „Inhalt“, „Comment“). Vorhanden: ${table.spalten.map((s) => `„${s.label}“`).join(', ')}.`,
      bericht: report,
    };
  }
  const assigned = (Object.entries(z) as [CommentField, Column][]).map(([f, s]) => `${s.label} → ${f}`);
  report.push({ art: 'info', text: `Spalten erkannt: ${assigned.join(', ')}.` });
  for (const f of ['oz', 'seite', 'verfasser', 'datum'] as CommentField[]) {
    if (!z[f])
      report.push({
        art: 'info',
        text: `Keine Spalte für ${f === 'oz' ? 'OZ' : f[0]!.toUpperCase() + f.slice(1)} — bleibt leer.`,
      });
  }
  const used = new Set(Object.values(z).map((s) => s.key));
  const free = table.spalten.filter((s) => !used.has(s.key));
  if (free.length > 0) {
    report.push({
      art: 'info',
      text: `Nicht verwendete Spalten: ${free.map((s) => `„${s.label}“`).join(', ')}.`,
    });
  }

  const comments: ReadComment[] = [];
  table.zeilen.forEach((row, i) => {
    const line = table.zeilennummern?.[i] ?? i + 2;
    const content = text(row[z.text!.key]);
    if (content === '') {
      const rest = Object.values(row).filter((v) => v !== null && String(v).trim() !== '');
      if (rest.length > 0) {
        report.push({
          art: 'verworfen',
          text: `Zeile ${line}: ohne Kommentartext — nicht übernommen.`,
          zeile: line,
        });
      }
      return;
    }
    const ozColumn = z.oz ? text(row[z.oz.key]) : '';
    const pageRaw = z.seite ? row[z.seite.key] : null;
    let page: number | null = null;
    if (pageRaw !== null && pageRaw !== undefined && String(pageRaw).trim() !== '') {
      const n = Number(String(pageRaw).trim());
      if (Number.isInteger(n) && n > 0) page = n;
      else
        report.push({
          art: 'unklar',
          text: `Zeile ${line}: Seite „${String(pageRaw)}“ nicht lesbar — leer gelassen.`,
          zeile: line,
        });
    }
    const dateRaw = z.datum ? text(row[z.datum.key]) : '';
    const date = dateRaw === '' ? null : readDate(dateRaw);
    if (dateRaw !== '' && date === null) {
      report.push({
        art: 'unklar',
        text: `Zeile ${line}: Datum „${dateRaw}“ nicht lesbar — roh übernommen.`,
        zeile: line,
      });
    }
    const k: ReadComment = {
      id: `tabelle:${line}`,
      quelle: 'tabelle',
      art: null,
      seite: page,
      text: content,
      verfasser: z.verfasser ? text(row[z.verfasser.key]) || null : null,
      datum: date,
      datumRoh: dateRaw !== '' && date === null ? dateRaw : null,
      rect: null,
      oz: null,
      ozHerkunft: null,
      ozHinweis: '',
    };
    const fromText = ozFromComment(content);
    if (ozColumn !== '') {
      k.oz = ozColumn;
      k.ozHerkunft = 'tabelle';
      k.ozHinweis = 'aus der OZ-Spalte';
      if (fromText && fromText !== ozColumn) {
        report.push({
          art: 'unklar',
          text: `Zeile ${line}: OZ-Spalte „${ozColumn}“, Kommentar beginnt mit „${fromText}“ — OZ-Spalte übernommen, bitte prüfen.`,
          zeile: line,
        });
      }
    } else if (fromText) {
      k.oz = fromText;
      k.ozHerkunft = 'kommentartext';
      k.ozHinweis = 'aus dem Kommentartext';
    } else {
      k.ozHinweis = 'keine OZ in der Tabelle';
    }
    comments.push(k);
  });
  report.push({
    art: 'info',
    text: `${comments.length} Kommentar(e) gelesen, ${comments.filter((k) => k.oz !== null).length} mit OZ.`,
  });
  return { ok: true, ergebnis: { kommentare: comments, bericht: report } };
}

function withReport(
  r:
    | { ok: true; ergebnis: ConvertedTable; bericht: Meldung[] }
    | { ok: false; fehler: string; bericht: Meldung[] },
): ReadResult {
  if (!r.ok) return { ok: false, fehler: r.fehler, bericht: r.bericht };
  const k = commentsFromTable(r.ergebnis);
  if (!k.ok) return { ok: false, fehler: k.fehler, bericht: [...r.bericht, ...k.bericht] };
  return {
    ok: true,
    ergebnis: { kommentare: k.ergebnis.kommentare, bericht: [...r.bericht, ...k.ergebnis.bericht] },
  };
}

/** CSV export of an annotation list → comments. OZ stay text (`01.0010`). */
export function commentsFromCsv(bytes: Uint8Array, name: string): ReadResult {
  return withReport(csvToTable(bytes, name, { zahlenErkennen: false }));
}

/** XLSX export of an annotation list → comments. */
export async function commentsFromExcel(bytes: Uint8Array): Promise<ReadResult> {
  return withReport(await excelToTable(bytes, { zahlenErkennen: false }));
}
