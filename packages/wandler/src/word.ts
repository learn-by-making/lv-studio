import { textFrom, readZip } from '@lv-studio/datei';
import { sheetToTable } from './table.js';
import {
  errorText,
  type Message,
  type ConvertedTable,
  type ConverterResult,
  type CellValue,
} from './types.js';

/**
 * Word (.docx) tables → Tabelle, and Tabelle → plain text.
 *
 * Only tables are read: a Word document's paragraphs have no columns, and
 * turning prose into rows would be a guess. Paragraphs outside the tables are
 * counted in the report. Several tables with the same header row (one per
 * title, as the Word LV of `packages/qualitaet` writes them without long
 * texts) are joined; a table with a different header is named and left out.
 * Merged cells are reported, never filled: a horizontal span keeps its value
 * in the first column, a vertical continuation stays empty.
 */

export interface WordOptions {
  /** 0-based table to read; default the first, joined with every table of the same header. */
  tabelle?: number;
}

function xmlText(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(Number.parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

/** Top-level elements `<w:NAME …>…</w:NAME>` in `xml`, respecting nesting. */
function elements(xml: string, name: string): { start: number; ende: number; inhalt: string }[] {
  const out: { start: number; ende: number; inhalt: string }[] = [];
  const re = new RegExp(`<w:${name}(?=[\\s>/])[^>]*?(/?)>|</w:${name}>`, 'g');
  let depth = 0;
  let start = -1;
  let inside = -1;
  for (let m = re.exec(xml); m !== null; m = re.exec(xml)) {
    const to = m[0].startsWith('</');
    if (!to && m[1] === '/') {
      if (depth === 0) out.push({ start: m.index, ende: re.lastIndex, inhalt: '' });
      continue;
    }
    if (!to) {
      if (depth === 0) {
        start = m.index;
        inside = re.lastIndex;
      }
      depth += 1;
    } else {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        out.push({ start, ende: re.lastIndex, inhalt: xml.slice(inside, m.index) });
        start = -1;
      }
    }
  }
  return out;
}

function cellText(xml: string): string {
  const paragraphs = elements(xml, 'p').map((p) =>
    p.inhalt
      .replace(/<w:tab\/>/g, ' ')
      .replace(/<w:br\/>/g, '\n')
      .replace(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<[^>]+>/g, (_, t: string | undefined) =>
        t === undefined ? '' : xmlText(t),
      ),
  );
  return paragraphs.join('\n').trim();
}

interface WordTable {
  zeilen: string[][];
  verbunden: string[];
}

function readTable(xml: string, nr: number): WordTable {
  const lines: string[][] = [];
  const connected: string[] = [];
  elements(xml, 'tr').forEach((tr, r) => {
    const line: string[] = [];
    for (const tc of elements(tr.inhalt, 'tc')) {
      const span = Number(/<w:gridSpan\s+w:val="(\d+)"/.exec(tc.inhalt)?.[1] ?? '1');
      const vm = /<w:vMerge(?:\s+w:val="(\w+)")?\s*\/>/.exec(tc.inhalt);
      const continuation = vm !== null && vm[1] !== 'restart';
      line.push(continuation ? '' : cellText(tc.inhalt));
      if (continuation) {
        connected.push(
          `Tabelle ${nr + 1}, Zeile ${r + 1}, Spalte ${line.length}: senkrecht verbunden, Zelle bleibt leer`,
        );
      }
      for (let i = 1; i < span; i += 1) line.push('');
      if (span > 1) {
        connected.push(
          `Tabelle ${nr + 1}, Zeile ${r + 1}: Zelle über ${span} Spalten, Wert nur in der ersten`,
        );
      }
    }
    lines.push(line);
  });
  return { zeilen: lines, verbunden: connected };
}

/** The tables of a `.docx` → one `Tabelle`. */
export async function wordToTable(
  bytes: Uint8Array,
  name: string,
  settings: WordOptions = {},
): Promise<ConverterResult<ConvertedTable>> {
  let xml: string | null;
  try {
    xml = textFrom(await readZip(bytes), 'word/document.xml');
  } catch (error) {
    return { ok: false, fehler: `Keine Word-Datei (.docx): ${errorText(error)}`, bericht: [] };
  }
  if (xml === null) {
    return { ok: false, fehler: 'Keine Word-Datei (.docx): word/document.xml fehlt.', bericht: [] };
  }
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  const tbl = elements(body, 'tbl');
  const report: Message[] = [];
  // Paragraphs outside every table.
  let outside = body;
  for (const t of [...tbl].reverse())
    outside = outside.slice(0, t.start) + outside.slice(t.ende);
  const paragraphs = elements(outside, 'p').filter(
    (p) => cellText(`<w:p>${p.inhalt}</w:p>`) !== '',
  );
  if (tbl.length === 0) {
    return {
      ok: false,
      fehler: `Die Word-Datei enthält keine Tabelle (${paragraphs.length} Absätze). Gelesen werden nur Tabellen; Fließtext hat keine Spalten.`,
      bericht: report,
    };
  }
  if (paragraphs.length > 0) {
    report.push({
      art: 'verworfen',
      text: `${paragraphs.length} Absatz/Absätze außerhalb der Tabellen nicht übernommen (z. B. „${cellText(`<w:p>${paragraphs[0]?.inhalt ?? ''}</w:p>`).slice(0, 80)}“).`,
    });
  }
  const tables = tbl.map((t, i) => readTable(t.inhalt, i));
  const choice = settings.tabelle ?? 0;
  const firstOne = tables[choice];
  if (!firstOne) {
    return {
      ok: false,
      fehler: `Tabelle ${choice + 1} gibt es nicht; die Datei hat ${tables.length}.`,
      bericht: report,
    };
  }
  const headRow = (firstOne.zeilen[0] ?? []).join('\u0001');
  const lines: string[][] = [...firstOne.zeilen];
  const connected = [...firstOne.verbunden];
  const taken = [choice + 1];
  const gone: number[] = [];
  tables.forEach((t, i) => {
    if (i === choice) return;
    if (settings.tabelle === undefined && (t.zeilen[0] ?? []).join('\u0001') === headRow) {
      lines.push(...t.zeilen.slice(1));
      connected.push(...t.verbunden);
      taken.push(i + 1);
    } else gone.push(i + 1);
  });
  if (taken.length > 1) {
    report.push({
      art: 'info',
      text: `Tabellen ${taken.join(', ')} mit gleicher Kopfzeile zu einer zusammengefügt.`,
    });
  }
  if (gone.length > 0) {
    report.push({
      art: 'verworfen',
      text: `Tabelle(n) ${gone.join(', ')} nicht übernommen (andere Kopfzeile oder nicht gewählt).`,
    });
  }
  for (const v of connected) report.push({ art: 'unklar', text: `Verbundene Zellen: ${v}.` });
  const result = sheetToTable(lines, name.replace(/\.docx$/i, ''));
  return { ...result, bericht: [...report, ...result.bericht] };
}

/** One block of a Word document, in reading order: a paragraph's text, or a table's rows of cell texts. */
export type WordBlock = { art: 'absatz'; text: string } | { art: 'tabelle'; zeilen: string[][] };

/**
 * The paragraphs and tables of a `.docx` in the order they stand, as plain text: a reading of the
 * document, not a picture of it (no fonts, no page breaks, no pictures). Empty paragraphs are left out.
 * For a preview; `wordToTable` reads the tables into a `Tabelle`.
 */
export async function wordBlocks(bytes: Uint8Array): Promise<ConverterResult<WordBlock[]>> {
  let xml: string | null;
  try {
    xml = textFrom(await readZip(bytes), 'word/document.xml');
  } catch (error) {
    return { ok: false, fehler: `Keine Word-Datei (.docx): ${errorText(error)}`, bericht: [] };
  }
  if (xml === null) {
    return { ok: false, fehler: 'Keine Word-Datei (.docx): word/document.xml fehlt.', bericht: [] };
  }
  const body = /<w:body>([\s\S]*)<\/w:body>/.exec(xml)?.[1] ?? xml;
  const tables = elements(body, 'tbl');
  const inTable = (at: number) => tables.some((t) => at >= t.start && at < t.ende);
  const found: { start: number; block: WordBlock }[] = tables.map((t, i) => ({
    start: t.start,
    block: { art: 'tabelle', zeilen: readTable(t.inhalt, i).zeilen },
  }));
  for (const p of elements(body, 'p')) {
    if (inTable(p.start)) continue;
    const text = cellText(`<w:p>${p.inhalt}</w:p>`);
    if (text !== '') found.push({ start: p.start, block: { art: 'absatz', text } });
  }
  found.sort((a, b) => a.start - b.start);
  return { ok: true, ergebnis: found.map((f) => f.block), bericht: [] };
}

/* ------------------------------------------------------------------ *
 * Tabelle → plain text
 * ------------------------------------------------------------------ */

function textCell(valueText: CellValue | undefined): string {
  if (valueText == null) return '';
  if (typeof valueText === 'number') return String(valueText).replace('.', ',');
  return valueText;
}

/**
 * A table as tab-separated plain text (UTF-8, CRLF): notes as `#` lines,
 * then the header `Label [Einheit]`, then the rows. Tabs and line breaks
 * inside a cell would break the columns; they become spaces and are counted.
 */
export function tableToText(
  table: ConvertedTable,
): ConverterResult<{ text: string; dateiname: string }> {
  const report: Message[] = [];
  let replaced = 0;
  const smooth = (s: string) => {
    if (/[\t\r\n]/.test(s)) replaced += 1;
    return s.replace(/[\t\r\n]+/g, ' ');
  };
  const lines = [
    ...table.hinweise.map((h) => `# ${smooth(h)}`),
    table.spalten.map((s) => smooth(s.einheit ? `${s.label} [${s.einheit}]` : s.label)).join('\t'),
    ...table.zeilen.map((row) =>
      table.spalten.map((s) => smooth(textCell(row[s.key]))).join('\t'),
    ),
  ];
  if (replaced > 0) {
    report.push({
      art: 'unklar',
      text: `${replaced} Zelle(n) mit Tabulator oder Zeilenumbruch: im Text durch Leerzeichen ersetzt.`,
    });
  }
  const base =
    table.name
      .trim()
      .replace(/[^\wäöüÄÖÜß-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Tabelle';
  return { ok: true, ergebnis: { text: lines.join('\r\n'), dateiname: `${base}.txt` }, bericht: report };
}
