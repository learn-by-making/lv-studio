/**
 * The matrix out of the app and back: an XLSX with the `# lv-studio-Vorlage`
 * marker (wandler/1, art `produktmatrix`), and a print-friendly table model.
 *
 * On the way back only what the planner may decide is read: a typed value
 * (becomes source „Planer", confirmed), a changed verdict, „ja" under
 * „bestätigt", and the weights. Columns are found by their headings below the
 * marker, never guessed; a row or column that does not belong to the matrix is
 * reported, not dropped silently.
 */

import { sheetName, type XlsxWriteSheet, type XlsxCell, writeXlsx } from '@lv-studio/datei';
import { readXlsx } from '@lv-studio/import';
import { detectTemplate, type Message, markerRow } from '@lv-studio/wandler';
import {
  requirementText,
  type ProductCandidate,
  type PlannerEntry,
  type ProductMatrix,
  SOURCE_WORD,
  type CandidateSource,
  VERDICT_WORD,
  type MatrixVerdict,
  type Cell,
  numberText,
} from './matrix.js';

export const MATRIX_TEMPLATE_KIND = 'produktmatrix';

function dateText(iso: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** A source in one line: „Datenblatt belag.pdf S. 2 Z. 7 · 20.10.2026". */
export function sourceShort(q: CandidateSource | null): string {
  if (!q) return '';
  const place = [
    q.datei,
    q.blatt ? `Blatt ${q.blatt}` : null,
    q.seite !== null ? `S. ${q.seite}` : null,
    q.zeile !== null ? `Z. ${q.zeile}` : null,
  ]
    .filter((t): t is string => t !== null && t !== '')
    .join(' ');
  return [SOURCE_WORD[q.art] + (place ? ` ${place}` : ''), dateText(q.datum)]
    .filter((t) => t !== '')
    .join(' · ');
}

const HEADER_FIXED = ['ID', 'Merkmal', 'Anforderung', 'Pflicht', 'Gewicht'] as const;
const COLUMNS_PER_CANDIDATE = ['Wert', 'Urteil', 'Quelle', 'bestätigt'] as const;

function candidateColumn(k: ProductCandidate, part: (typeof COLUMNS_PER_CANDIDATE)[number]): string {
  return `${k.id} · ${part}`;
}

/** The matrix as workbook sheets: Produktmatrix (with marker), Kandidaten, Quellen. */
export function matrixSheets(matrix: ProductMatrix, title = 'Produktmatrix'): XlsxWriteSheet[] {
  const header: string[] = [
    ...HEADER_FIXED,
    ...matrix.kandidaten.flatMap((k) => COLUMNS_PER_CANDIDATE.map((t) => candidateColumn(k, t))),
  ];
  const rows: XlsxCell[][] = [
    [markerRow(MATRIX_TEMPLATE_KIND, title)],
    [
      '# Zeilen mit # werden beim Einlesen übersprungen. Geändert werden dürfen: Wert (gilt dann als Wert des Planers), Urteil (erfüllt / nicht erfüllt / unklar), bestätigt (ja) und Gewicht. Recherche- und KI-Werte gelten erst mit „ja" unter „bestätigt".',
    ],
    header,
  ];
  matrix.kriterien.forEach((k, i) => {
    const row: XlsxCell[] = [
      k.id,
      k.merkmal,
      requirementText(k.anforderung),
      k.pflicht ? 'Pflicht' : 'Wunsch',
      k.gewicht,
    ];
    for (const z of matrix.zellen[i] ?? []) {
      row.push(z.wert, VERDICT_WORD[z.urteil], sourceShort(z.quelle), z.bestaetigt ? 'ja' : '');
    }
    rows.push(row);
  });
  rows.push([]);
  rows.push(['# Zusammenfassung (keine Rangfolge ohne Gewichte)']);
  matrix.zusammenfassung.forEach((s, j) => {
    const k = matrix.kandidaten[j] as ProductCandidate;
    rows.push([`# ${k.hersteller} ${k.produkt}: ${s.text}`]);
  });

  const candidates: XlsxCell[][] = [
    ['ID', 'Hersteller', 'Produkt', 'Quelle', 'URL (nur als Text)'],
    ...matrix.kandidaten.map((k) => [k.id, k.hersteller, k.produkt, k.quelle, k.url]),
  ];
  const sources: XlsxCell[][] = [
    [
      'Kriterium',
      'Kandidat',
      'Urteil',
      'Grund',
      'Quelle',
      'Datei',
      'Seite',
      'Zeile',
      'URL',
      'Fundstelle',
      'Datum',
      'bestätigt',
    ],
  ];
  matrix.kriterien.forEach((k, i) => {
    for (const z of matrix.zellen[i] ?? []) {
      const q = z.quelle;
      sources.push([
        k.id,
        z.kandidatId,
        VERDICT_WORD[z.urteil],
        z.grund,
        q ? SOURCE_WORD[q.art] : '',
        q?.datei ?? null,
        q?.seite ?? null,
        q?.zeile ?? null,
        q?.url ?? null,
        q?.fundstelle ?? null,
        q?.datum ?? null,
        z.bestaetigt ? 'ja' : '',
      ]);
    }
  });
  const assigned = new Set<string>();
  return [
    { name: sheetName(title, assigned), zeilen: rows, kopfzeile: 3 },
    { name: sheetName('Kandidaten', assigned), zeilen: candidates },
    { name: sheetName('Quellen', assigned), zeilen: sources },
  ];
}

/** The matrix as `.xlsx` bytes. */
export function matrixXlsx(matrix: ProductMatrix, title = 'Produktmatrix'): Uint8Array {
  return writeXlsx(matrixSheets(matrix, title));
}

/* ---------- back in ---------- */

export interface MatrixReimport {
  planer: PlannerEntry[];
  /** Changed weights by criterion id (`null` = weight removed). */
  gewichte: Record<string, number | null>;
  meldungen: Message[];
}

function verdictFrom(text: string): MatrixVerdict | null {
  const t = text.trim().toLowerCase();
  if (t === 'erfüllt' || t === 'erfuellt') return 'erfuellt';
  if (t === 'nicht erfüllt' || t === 'nicht erfuellt' || t === 'nicht-erfuellt')
    return 'nicht-erfuellt';
  if (t === 'unklar') return 'unklar';
  return null;
}

function weightFrom(text: string): number | null | undefined {
  const t = text.trim();
  if (t === '') return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/**
 * Rows of a returned sheet → the planner's entries. Only rows below the marker
 * are read; `datum` stamps every entry (the day the file came back).
 */
export function matrixFromRows(
  matrix: ProductMatrix,
  rows: readonly (readonly string[])[],
  date: string,
): MatrixReimport | null {
  const marker = detectTemplate(rows);
  if (!marker || marker.art !== MATRIX_TEMPLATE_KIND) return null;
  const messages: Message[] = [];
  const planner: PlannerEntry[] = [];
  const weights: Record<string, number | null> = {};
  let headerIndex = marker.zeilenIndex + 1;
  while (headerIndex < rows.length && (rows[headerIndex]?.[0] ?? '').trim().startsWith('#'))
    headerIndex += 1;
  const header = (rows[headerIndex] ?? []).map((h) => h.trim());
  const column = (name: string) => header.indexOf(name);
  const iId = column('ID');
  const iWeight = column('Gewicht');
  if (iId < 0) {
    return {
      planer: planner,
      gewichte: weights,
      meldungen: [{ art: 'verworfen', text: 'Spalte „ID" fehlt — nichts gelesen.' }],
    };
  }
  const known = new Set(matrix.kandidaten.map((k) => k.id));
  for (const h of header) {
    const m = /^(.+) · (Wert|Urteil|Quelle|bestätigt)$/.exec(h);
    if (m && !known.has(m[1] as string)) {
      messages.push({
        art: 'verworfen',
        text: `Spalte „${h}": Kandidat nicht in der Matrix.`,
        spalte: h,
      });
    }
  }

  for (let r = headerIndex + 1; r < rows.length; r += 1) {
    const row = rows[r] ?? [];
    const id = (row[iId] ?? '').trim();
    if (id === '' || id.startsWith('#')) continue;
    const i = matrix.kriterien.findIndex((k) => k.id === id);
    const k = matrix.kriterien[i];
    if (!k) {
      messages.push({
        art: 'verworfen',
        text: `Kriterium „${id}" nicht in der Matrix.`,
        zeile: r + 1,
      });
      continue;
    }
    if (iWeight >= 0) {
      const g = weightFrom(row[iWeight] ?? '');
      if (g === undefined) {
        messages.push({
          art: 'unklar',
          text: `${id}: Gewicht „${row[iWeight]}" nicht lesbar.`,
          zeile: r + 1,
        });
      } else if (g !== k.gewicht) weights[id] = g;
    }
    matrix.kandidaten.forEach((cand, j) => {
      const z = matrix.zellen[i]?.[j] as Cell;
      const cell = (part: (typeof COLUMNS_PER_CANDIDATE)[number]) => {
        const c = column(candidateColumn(cand, part));
        return c < 0 ? null : (row[c] ?? '').trim();
      };
      const entry: PlannerEntry = { kriteriumId: id, kandidatId: cand.id, datum: date };
      const value = cell('Wert');
      if (value !== null && value !== '' && value !== (z.wert ?? '')) entry.wert = value;
      if (value === '' && z.wert !== null) {
        messages.push({
          art: 'unklar',
          text: `${id} / ${cand.id}: Wert geleert — ein leerer Wert ist kein „nein", nichts übernommen.`,
          zeile: r + 1,
        });
      }
      const verdict = cell('Urteil');
      if (verdict !== null && verdict !== VERDICT_WORD[z.urteil]) {
        const u = verdictFrom(verdict);
        if (u) entry.urteil = u;
        else if (verdict !== '') {
          messages.push({
            art: 'unklar',
            text: `${id} / ${cand.id}: Urteil „${verdict}" nicht lesbar.`,
            zeile: r + 1,
          });
        }
      }
      const best = cell('bestätigt');
      if (best !== null && /^(ja|j|x|✓)$/i.test(best) && !z.bestaetigt) entry.bestaetigt = true;
      if (entry.wert !== undefined || entry.urteil !== undefined || entry.bestaetigt)
        planner.push(entry);
    });
  }
  messages.push({
    art: 'info',
    text: `Produktmatrix zurückgelesen: ${planner.length} Eintrag/Einträge des Planers, ${Object.keys(weights).length} Gewicht(e) geändert.`,
  });
  return { planer: planner, gewichte: weights, meldungen: messages };
}

/** A returned `.xlsx` → the planner's entries (sheet with the marker). */
export function matrixFromXlsx(
  matrix: ProductMatrix,
  bytes: Uint8Array,
  date: string,
): MatrixReimport | null {
  let sheets: { name: string; rows: string[][] }[];
  try {
    sheets = readXlsx(bytes).sheets;
  } catch {
    return null;
  }
  for (const s of sheets) {
    const r = matrixFromRows(matrix, s.rows, date);
    if (r) return r;
  }
  return null;
}

/* ---------- print ---------- */

export interface PrintCell {
  /** Status as a word, never colour alone. */
  urteil: string;
  wert: string;
  /** Footnote number into `quellen`, `null` without a source. */
  fussnote: number | null;
  bestaetigt: boolean;
}

export interface PrintRow {
  id: string;
  merkmal: string;
  anforderung: string;
  pflicht: string;
  gewicht: string;
  zellen: PrintCell[];
}

export interface MatrixPrint {
  titel: string;
  /** Column heads: Merkmal, Anforderung, Pflicht, Gewicht, one per candidate. */
  kopf: string[];
  zeilen: PrintRow[];
  /** One line per candidate. */
  zusammenfassung: string[];
  /** Numbered sources: „[1] Datenblatt … · Fundstelle". */
  quellen: string[];
  legende: string;
}

/** A print-friendly model: a table, words for status, sources as footnotes. */
export function matrixPrint(matrix: ProductMatrix, title = 'Produktmatrix'): MatrixPrint {
  const sources: string[] = [];
  const number = new Map<string, number>();
  const rows: PrintRow[] = matrix.kriterien.map((k, i) => ({
    id: k.id,
    merkmal: k.merkmal,
    anforderung: requirementText(k.anforderung),
    pflicht: k.pflicht ? 'Pflicht' : 'Wunsch',
    gewicht: k.gewicht === null ? '' : numberText(k.gewicht),
    zellen: (matrix.zellen[i] ?? []).map((z) => {
      let footnote: number | null = null;
      if (z.quelle) {
        const text = `${sourceShort(z.quelle)}${z.quelle.url ? ` · ${z.quelle.url}` : ''}${z.quelle.fundstelle ? ` · „${z.quelle.fundstelle}"` : ''}`;
        footnote = number.get(text) ?? null;
        if (footnote === null) {
          sources.push(`[${sources.length + 1}] ${text}`);
          footnote = sources.length;
          number.set(text, footnote);
        }
      }
      return {
        urteil:
          VERDICT_WORD[z.urteil] + (z.bestaetigt ? '' : z.wert !== null ? ' (unbestätigt)' : ''),
        wert: z.wert ?? '—',
        fussnote: footnote,
        bestaetigt: z.bestaetigt,
      };
    }),
  }));
  return {
    titel: title,
    kopf: [
      'Merkmal',
      'Anforderung',
      'Pflicht',
      'Gewicht',
      ...matrix.kandidaten.map((k) => `${k.hersteller} ${k.produkt}`.trim()),
    ],
    zeilen: rows,
    zusammenfassung: matrix.zusammenfassung.map((s, j) => {
      const k = matrix.kandidaten[j] as ProductCandidate;
      return `${k.hersteller} ${k.produkt}: ${s.text}`;
    }),
    quellen: sources,
    legende:
      '„unklar" heißt: kein Wert oder nicht vergleichbar — nicht „nein". „unbestätigt": Wert aus Datenblatt, Recherche oder KI-Vorschlag, vom Planer noch nicht bestätigt. Keine Rangfolge ohne Gewichte des Planers.',
  };
}
