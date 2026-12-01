import type { GaebPhase, GaebVersion } from '@lv-studio/gaeb';
import { eur, fmt, type Position, type Title } from '@lv-studio/lv-model';
import { buildLvPdf } from '@lv-studio/pdf';
import {
  type DocxBlock,
  docxLv,
  writeDocx,
  detectFormat,
  type LvData,
  textLv,
} from '@lv-studio/qualitaet';
import { readAvaFile } from '@lv-studio/rueckimport';
import {
  csvToTable,
  excelToTable,
  gaebToTable,
  ifcToTable,
  LV_COLUMNS,
  lvTemplate,
  lvToTable,
  type Message,
  checkReport,
  TABLE_PDF_INFO_DATA,
  TABLE_PDF_INFO_MARKER,
  TABLE_PDF_IDENTIFIER,
  type ConvertedTable,
  tableToCsv,
  tableToGaeb,
  tableToLv,
  tableToPdf,
  tableToText,
  tableToXlsx,
  headingOf,
  type ConverterResult,
  wordToTable,
  type CellValue,
} from '@lv-studio/wandler';
import { type FileFormat, FORMAT_NAME, conversion } from './matrix.js';
import { pdfToTable } from './pdf-read.js';
import { readProject, tableToProject } from './project.js';

/**
 * `konvertiere(von, nach, datei, optionen)` — the Wandler as a hub (0042).
 *
 * Every conversion is a chain through one `Tabelle` (and, where the target is
 * an LV document, through lv-model positions): read → Tabelle → write. Each
 * step's report is kept and tagged with the step (`Meldung.schritt`), and the
 * reports are concatenated in order — nothing a step dropped disappears in the
 * next. Which pairs exist is `KONVERTIERUNGEN`'s answer; a refused pair comes
 * back as `ok: false` with that reason, before anything is read.
 */

export type ConversionInput = { name: string; inhalt: Uint8Array | string } | { tabelle: ConvertedTable };

export interface ConversionOptions {
  /** Excel: sheet by name or 0-based index. */
  blatt?: string | number;
  /** Word: 0-based table. */
  wordTabelle?: number;
  /** IFC: `raeume` (default) or an IFC class (`IFCDOOR`); to Excel without it, every table as a sheet. */
  ifcTabelle?: string;
  /** PDF output in landscape (table PDF; default by width). */
  quer?: boolean;
  /** Date printed on PDFs and used for the project's log line. Required for PDF output. */
  datum?: Date;
  /** VAT for a priced LV PDF. Default 19 (the standard rate) — said in the report. */
  mwst?: number;
  /** GAEB output phase; default X82 with prices, X83 without. X81 only when asked for. */
  phase?: GaebPhase;
  version?: GaebVersion;
  /** LV documents (Word, text, PDF): with or without prices. Default: with, when any EP is known. */
  preise?: 'mit' | 'ohne';
  /** Word/text LV: long texts. Default true. */
  langtexte?: boolean;
}

export interface OutputFile {
  name: string;
  inhalt: Uint8Array | string;
  mime: string;
}

export interface ConversionResult {
  /** The written file; `null` when the target is the table itself. */
  datei: OutputFile | null;
  /** The table every chain passes through (the block puts it on its list port). */
  tabelle: ConvertedTable;
  /** The steps that ran. */
  kette: string[];
  /**
   * When the target is GAEB: the check list (CSV) to hand over next to it —
   * a GAEB file has no place for what was unclear (`pruefbericht()`).
   */
  pruefbericht?: OutputFile;
}

const MIME: Readonly<Record<FileFormat, string>> = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
  pdf: 'application/pdf',
  gaeb: 'application/xml',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ifc: 'application/x-step',
  json: 'application/json',
  txt: 'text/plain;charset=utf-8',
};

function marked(report: readonly Message[], step: string): Message[] {
  return report.map((m) => ({ ...m, schritt: m.schritt ?? step }));
}

function bytesOf(content: Uint8Array | string): Uint8Array {
  return typeof content === 'string' ? new TextEncoder().encode(content) : content;
}

function textOf(content: Uint8Array | string): string {
  if (typeof content === 'string') return content;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(content);
  } catch {
    return new TextDecoder('windows-1252').decode(content);
  }
}

interface ReadContent {
  tabellen: ConvertedTable[];
  /** Positions and titles, when the source is a project (keeps manual values and missing quantities). */
  lv?: { name: string; titel: Title[]; positionen: Position[] };
}

/* ------------------------------------------------------------------ *
 * Reading
 * ------------------------------------------------------------------ */

function readGaeb(name: string, content: Uint8Array | string): ConverterResult<ReadContent> {
  const xml = textOf(content);
  const detected = detectFormat(name, xml);
  if (detected.format === 'gaeb-90' || detected.format === 'gaeb-2000') {
    return { ok: false, fehler: detected.meldung, bericht: [] };
  }
  const phase =
    /<(?:[\w-]+:)?DP>\s*(\d+)\s*</.exec(xml)?.[1] ?? /\.x(8\d)$/i.exec(name)?.[1] ?? null;
  if (phase === '84' || phase === '86') {
    const ava = readAvaFile(xml, name);
    if (!ava.ok) return ava;
    const comments = ava.datei.positionen.some((p) => p.bieterkommentar !== null);
    const table = lvTemplate(ava.datei.name || name);
    if (comments) table.spalten.push({ key: 'bieterkommentar', label: 'Bieterkommentar' });
    table.hinweise = [`Aus ${name} (X${phase}) — ${ava.datei.hinweis}`];
    table.zeilen = ava.datei.positionen.map((p) => {
      const row: Record<string, CellValue> = {
        oz: p.oz,
        titelpfad: null,
        kurztext: p.kurztext || null,
        langtext: p.langtext || null,
        menge: p.menge,
        einheit: p.einheit || null,
        ep: p.ep,
        gp: p.gp,
      };
      if (comments) row.bieterkommentar = p.bieterkommentar;
      return row;
    });
    return {
      ok: true,
      ergebnis: { tabellen: [table] },
      bericht: [
        ...ava.bericht,
        {
          art: 'verworfen',
          text: 'Titelbezeichnungen liest der Rückläufer-Leser nicht; die Spalte Titelpfad bleibt leer.',
        },
      ],
    };
  }
  // X81 goes through the GAEB reader like X83 (no prices); X85 is not read.
  if (phase === '85') {
    return {
      ok: false,
      fehler: `X${phase} wird nicht gelesen: der GAEB-Leser kennt X81, X82 und X83, der Rückläufer-Leser X84 und X86.`,
      bericht: [],
    };
  }
  const r = gaebToTable(xml, name);
  if (!r.ok) return r;
  return { ok: true, ergebnis: { tabellen: [r.ergebnis.tabelle] }, bericht: r.bericht };
}

async function reading(
  from: FileFormat,
  inputFile: { name: string; inhalt: Uint8Array | string },
  settings: ConversionOptions,
  to: FileFormat | 'tabelle',
): Promise<ConverterResult<ReadContent>> {
  const { name, inhalt: content } = inputFile;
  const one = (r: ConverterResult<ConvertedTable>): ConverterResult<ReadContent> =>
    r.ok ? { ok: true, ergebnis: { tabellen: [r.ergebnis] }, bericht: r.bericht } : r;
  switch (from) {
    case 'xlsx':
      return one(
        await excelToTable(bytesOf(content), {
          ...(settings.blatt === undefined ? {} : { blatt: settings.blatt }),
        }),
      );
    case 'csv':
      return one(csvToTable(bytesOf(content), name.replace(/\.csv$/i, '')));
    case 'pdf':
      return one(await pdfToTable(bytesOf(content), name));
    case 'gaeb':
      return readGaeb(name, content);
    case 'docx':
      return one(
        await wordToTable(bytesOf(content), name, {
          ...(settings.wordTabelle === undefined ? {} : { tabelle: settings.wordTabelle }),
        }),
      );
    case 'ifc': {
      const r = ifcToTable(textOf(content), name);
      if (!r.ok) return r;
      const all = [r.ergebnis.raeume, ...r.ergebnis.elemente];
      const report = [...r.bericht];
      if (settings.ifcTabelle === undefined && to === 'xlsx') {
        report.push({ art: 'info', text: `${all.length} Tabellen, je ein Blatt.` });
        return { ok: true, ergebnis: { tabellen: all }, bericht: report };
      }
      const choice = settings.ifcTabelle ?? 'raeume';
      const table =
        choice === 'raeume'
          ? r.ergebnis.raeume
          : r.ergebnis.elemente.find(
              (t) =>
                t.name.toUpperCase() === choice.toUpperCase() ||
                t.name.toUpperCase().includes(choice.replace(/^ifc/i, '').toUpperCase()),
            );
      if (!table) {
        return {
          ok: false,
          fehler: `„${choice}“ kommt im Modell nicht vor. Vorhanden: Räume, ${r.ergebnis.elemente.map((t) => t.name).join(', ')}.`,
          bericht: report,
        };
      }
      const others = all.filter((t) => t !== table).map((t) => t.name);
      if (others.length > 0) {
        report.push({
          art: 'verworfen',
          text: `Nur „${table.name}“ gewandelt; nicht gewählt: ${others.join(', ')}.`,
        });
      }
      return { ok: true, ergebnis: { tabellen: [table] }, bericht: report };
    }
    case 'json': {
      const lv = readProject(textOf(content));
      if (!lv.ok) return lv;
      const t = lvToTable(lv.ergebnis.name, lv.ergebnis.titel, lv.ergebnis.positionen);
      if (!t.ok) return t;
      return {
        ok: true,
        ergebnis: { tabellen: [t.ergebnis], lv: lv.ergebnis },
        bericht: [...lv.bericht, ...t.bericht],
      };
    }
    case 'txt':
      return { ok: false, fehler: conversionReason(from, to), bericht: [] };
  }
}

function conversionReason(from: FileFormat, to: FileFormat | 'tabelle'): string {
  if (to === 'tabelle') return 'Text hat keine Spalten.';
  const k = conversion(from, to);
  return k.verfuegbar ? '' : k.grund;
}

/* ------------------------------------------------------------------ *
 * Writing
 * ------------------------------------------------------------------ */

function hasPrices(lv: { positionen: readonly Position[] }): boolean {
  return lv.positionen.some((p) => p.unitPrice !== null);
}

/** The LV behind a table, when there is one (titles, positions; missing quantities kept as missing). */
function lvOf(
  readResult: ReadContent,
): { lv: { name: string; titel: Title[]; positionen: Position[] }; bericht: Message[] } | null {
  if (readResult.lv) return { lv: readResult.lv, bericht: [] };
  const table = readResult.tabellen[0];
  if (!table) return null;
  const r = tableToLv(table, { mengeFehltErlaubt: true });
  if (!r.ok) return null;
  return {
    lv: { name: table.name, titel: r.ergebnis.titel, positionen: r.ergebnis.positionen },
    bericht: r.bericht,
  };
}

function cellText(valueText: CellValue | undefined, money: boolean): string {
  if (valueText == null) return '';
  if (typeof valueText === 'number')
    return money ? eur(valueText).replace(' €', '') : fmt(valueText).replace(/,00$/, '');
  return valueText;
}

function tableAsDocx(table: ConvertedTable): DocxBlock[] {
  const money = table.spalten.map((s) => /^(€|eur)$/i.test(s.einheit ?? ''));
  return [
    { art: 'ueberschrift', ebene: 1, text: table.name },
    ...table.hinweise.map((h) => ({ art: 'absatz' as const, text: h })),
    {
      art: 'tabelle',
      kopf: table.spalten.map(headingOf),
      zeilen: table.zeilen.map((row) =>
        table.spalten.map((s, i) => {
          const w = row[s.key];
          if (typeof w === 'number' && !money[i]) return String(w).replace('.', ',');
          return cellText(w, money[i] === true);
        }),
      ),
    },
  ];
}

function fileBase(name: string): string {
  return (
    name
      .trim()
      .replace(/\.[a-z0-9]{2,5}$/i, '')
      .replace(/[^\wäöüÄÖÜß-]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'Tabelle'
  );
}

async function writing(
  to: FileFormat,
  readResult: ReadContent,
  settings: ConversionOptions,
): Promise<ConverterResult<{ datei: OutputFile; schritt: string }>> {
  const table = readResult.tabellen[0] as ConvertedTable;
  const inputFile = (name: string, content: Uint8Array | string) => ({
    name,
    inhalt: content,
    mime: MIME[to],
  });
  switch (to) {
    case 'xlsx': {
      const r = tableToXlsx(readResult.tabellen);
      if (!r.ok) return r;
      return {
        ok: true,
        ergebnis: {
          datei: inputFile(r.ergebnis.dateiname, r.ergebnis.bytes),
          schritt: 'Tabelle → Excel',
        },
        bericht: r.bericht,
      };
    }
    case 'csv': {
      const r = tableToCsv(table);
      if (!r.ok) return r;
      return {
        ok: true,
        ergebnis: { datei: inputFile(r.ergebnis.dateiname, r.ergebnis.text), schritt: 'Tabelle → CSV' },
        bericht: r.bericht,
      };
    }
    case 'gaeb': {
      const r = tableToGaeb(table, {
        ...(settings.phase ? { phase: settings.phase } : {}),
        ...(settings.version ? { version: settings.version } : {}),
      });
      if (!r.ok) return r;
      return {
        ok: true,
        ergebnis: {
          datei: inputFile(r.ergebnis.dateiname, r.ergebnis.xml),
          schritt: 'LV-Tabelle → GAEB',
        },
        bericht: r.bericht,
      };
    }
    case 'json': {
      const r = tableToProject(table, settings.datum ? { datum: settings.datum } : {});
      if (!r.ok) return r;
      return {
        ok: true,
        ergebnis: {
          datei: inputFile(r.ergebnis.dateiname, r.ergebnis.text),
          schritt: 'LV-Tabelle → Projekt',
        },
        bericht: r.bericht,
      };
    }
    case 'pdf': {
      if (!settings.datum) {
        return {
          ok: false,
          fehler:
            'Für eine PDF wird das Datum übergeben (es steht auf jeder Seite und wird nie aus der Uhr gelesen).',
          bericht: [],
        };
      }
      const lv = lvOf(readResult);
      // The LV print has no way to say „Menge fehlt" (it would print 0,00), so
      // an LV with a missing quantity goes out as a table, where the cell is empty.
      const withoutQuantity =
        lv?.lv.positionen.filter((p) => p.quantityMissing === true).map((p) => p.oz) ?? [];
      if (!lv || withoutQuantity.length > 0) {
        const r = tableToPdf(table, {
          datum: settings.datum,
          ...(settings.quer === undefined ? {} : { quer: settings.quer }),
        });
        if (!r.ok) return r;
        return {
          ok: true,
          ergebnis: {
            datei: inputFile(r.ergebnis.dateiname, r.ergebnis.bytes),
            schritt: 'Tabelle → PDF',
          },
          bericht: [
            ...(lv ? lv.bericht : []),
            lv
              ? {
                  art: 'unklar',
                  text: `${withoutQuantity.length} Position(en) ohne Menge (${withoutQuantity.join(', ')}): der LV-Druck würde 0,00 drucken, darum als Tabellen-PDF mit leerer Zelle geschrieben.`,
                }
              : { art: 'info', text: 'Keine LV-Tabelle: als Tabellen-PDF geschrieben.' },
            ...r.bericht,
          ],
        };
      }
      const report = [...lv.bericht];
      const prices = settings.preise ? settings.preise === 'mit' : hasPrices(lv.lv);
      const vat = settings.mwst ?? 19;
      if (prices && settings.mwst === undefined) {
        report.push({
          art: 'info',
          text: 'MwSt. 19 % (Regelsatz) für die Bruttosumme angenommen; ein anderer Satz ist eine Option.',
        });
      }
      const ozTitle = new Set(lv.lv.positionen.map((p) => p.title));
      const title = lv.lv.titel.filter((t) => ozTitle.has(t.key));
      for (const key of ozTitle) {
        if (!title.some((t) => t.key === key)) title.push({ key, name: '' });
      }
      const pdf = buildLvPdf(
        title.map((t) => ({ oz: t.key, name: t.name })),
        lv.lv.positionen,
        {
          projectName: lv.lv.name,
          withPrices: prices,
          vat: vat,
          date: settings.datum,
          producer: 'LV-Studio Wandler',
          info: {
            [TABLE_PDF_INFO_MARKER]: `${TABLE_PDF_IDENTIFIER} · ${table.name}`,
            [TABLE_PDF_INFO_DATA]: JSON.stringify(table),
          },
        },
      );
      if (prices && pdf.unpriced.length > 0) {
        report.push({
          art: 'info',
          text: `${pdf.unpriced.length} Position(en) ohne Preis gedruckt (${pdf.unpriced.join(', ')}); sie zählen in keiner Summe.`,
        });
      }
      report.push({
        art: 'info',
        text: `LV als PDF (${pdf.pages} Seiten, ${prices ? 'mit' : 'ohne'} Preise). Kennung ${TABLE_PDF_IDENTIFIER} mit der LV-Tabelle in den Dokumentinformationen.`,
      });
      return {
        ok: true,
        ergebnis: { datei: inputFile(`${fileBase(lv.lv.name)}.pdf`, pdf.bytes), schritt: 'LV → PDF' },
        bericht: report,
      };
    }
    case 'docx':
    case 'txt': {
      const lv = lvOf(readResult);
      if (!lv) {
        if (to === 'txt') {
          const r = tableToText(table);
          if (!r.ok) return r;
          return {
            ok: true,
            ergebnis: {
              datei: inputFile(r.ergebnis.dateiname, r.ergebnis.text),
              schritt: 'Tabelle → Text',
            },
            bericht: r.bericht,
          };
        }
        return {
          ok: true,
          ergebnis: {
            datei: inputFile(
              `${fileBase(table.name)}.docx`,
              writeDocx(tableAsDocx(table)),
            ),
            schritt: 'Tabelle → Word',
          },
          bericht: [{ art: 'info', text: 'Keine LV-Tabelle: als Word-Tabelle geschrieben.' }],
        };
      }
      const rawData: LvData = { name: lv.lv.name, titles: lv.lv.titel, positions: lv.lv.positionen };
      const prices = settings.preise ?? (hasPrices(lv.lv) ? 'mit' : 'ohne');
      const opt = { preise: prices, langtexte: settings.langtexte !== false };
      const report: Message[] = [
        ...lv.bericht,
        {
          art: 'info',
          text: `LV als ${to === 'docx' ? 'Word-Dokument' : 'Text'} (${prices} Preise${opt.langtexte ? ', mit Langtexten' : ''}); die Datei sagt selbst, dass sie kein GAEB ist. Sie geht hinaus zum Lesen und trägt keine Kennung.`,
        },
      ];
      if (to === 'docx') {
        return {
          ok: true,
          ergebnis: {
            datei: inputFile(`${fileBase(lv.lv.name)}.docx`, docxLv(rawData, opt)),
            schritt: 'LV → Word',
          },
          bericht: report,
        };
      }
      return {
        ok: true,
        ergebnis: {
          datei: inputFile(`${fileBase(lv.lv.name)}.txt`, textLv(rawData, opt)),
          schritt: 'LV → Text',
        },
        bericht: report,
      };
    }
    case 'ifc':
      return { ok: false, fehler: conversionReason('xlsx', 'ifc'), bericht: [] };
  }
}

/* ------------------------------------------------------------------ *
 * Entry point
 * ------------------------------------------------------------------ */

const READ_STEP: Readonly<Record<FileFormat, string>> = {
  xlsx: 'Excel → Tabelle',
  csv: 'CSV → Tabelle',
  pdf: 'PDF → Tabelle',
  gaeb: 'GAEB → Tabelle',
  docx: 'Word → Tabelle',
  ifc: 'IFC → Tabelle',
  json: 'Projekt → Tabelle',
  txt: 'Text → Tabelle',
};

/**
 * Convert a file (or a table) from one format into another. `nach: 'tabelle'`
 * stops after reading. Never throws for a bad file.
 */
export async function convertFile(
  from: FileFormat | 'tabelle',
  to: FileFormat | 'tabelle',
  inputFile: ConversionInput,
  settings: ConversionOptions = {},
): Promise<ConverterResult<ConversionResult>> {
  if (from !== 'tabelle' && to !== 'tabelle') {
    const k = conversion(from, to);
    if (!k.verfuegbar) {
      return {
        ok: false,
        fehler: `${FORMAT_NAME[from]} → ${FORMAT_NAME[to]}: ${k.grund}`,
        bericht: [],
      };
    }
  }
  if (to === 'ifc') {
    return { ok: false, fehler: conversionReason('xlsx', 'ifc'), bericht: [] };
  }
  const report: Message[] = [];
  const chain: string[] = [];
  let readResult: ReadContent;
  if ('tabelle' in inputFile) {
    if (from !== 'tabelle') {
      return {
        ok: false,
        fehler: `Erwartet wird eine ${FORMAT_NAME[from]}-Datei, angekommen ist eine Tabelle.`,
        bericht: report,
      };
    }
    readResult = { tabellen: [inputFile.tabelle] };
  } else {
    if (from === 'tabelle') {
      return {
        ok: false,
        fehler: 'Erwartet wird eine Tabelle, angekommen ist eine Datei.',
        bericht: report,
      };
    }
    try {
      const r = await reading(from, inputFile, settings, to);
      report.push(...marked(r.bericht, READ_STEP[from]));
      if (!r.ok) return { ok: false, fehler: r.fehler, bericht: report };
      readResult = r.ergebnis;
    } catch (error) {
      return {
        ok: false,
        fehler: `${READ_STEP[from]}: ${error instanceof Error ? error.message : String(error)}`,
        bericht: report,
      };
    }
    chain.push(READ_STEP[from]);
  }
  const table = readResult.tabellen[0];
  if (!table) return { ok: false, fehler: 'Keine Tabelle gelesen.', bericht: report };
  if (to === 'tabelle') {
    return { ok: true, ergebnis: { datei: null, tabelle: table, kette: chain }, bericht: report };
  }
  try {
    const w = await writing(to, readResult, settings);
    const step = w.ok ? w.ergebnis.schritt : `Tabelle → ${FORMAT_NAME[to]}`;
    report.push(...marked(w.bericht, step));
    if (!w.ok) return { ok: false, fehler: `${step}: ${w.fehler}`, bericht: report };
    chain.push(step);
    const source = 'tabelle' in inputFile ? `${table.name}.tabelle` : inputFile.name;
    const list = to === 'gaeb' ? tableToCsv(checkReport(table, report, source)) : null;
    return {
      ok: true,
      ergebnis: {
        datei: w.ergebnis.datei,
        tabelle: table,
        kette: chain,
        ...(list?.ok
          ? { pruefbericht: { name: list.ergebnis.dateiname, inhalt: list.ergebnis.text, mime: MIME.csv } }
          : {}),
      },
      bericht: report,
    };
  } catch (error) {
    return {
      ok: false,
      fehler: `Tabelle → ${FORMAT_NAME[to]}: ${error instanceof Error ? error.message : String(error)}`,
      bericht: report,
    };
  }
}

/** The LV columns a table needs for GAEB or the project file, for the apps' hint. */
export const LV_REQUIRED_COLUMNS = LV_COLUMNS.filter((s) =>
  ['oz', 'kurztext', 'menge', 'einheit'].includes(s.key),
).map((s) => s.label);
