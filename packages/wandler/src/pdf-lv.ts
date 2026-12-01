import { isAmbiguousDe, parseDe, round2 } from '@lv-studio/lv-model';
import { textWidth } from '@lv-studio/pdf';
import { plainNumber } from './number-text.js';
import { LV_COLUMNS } from './gaeb.js';
import type { Message, Column, ConvertedTable, ConverterResult, CellValue } from './types.js';

/**
 * An LV printed as PDF → LV table (0042), from the text of its pages.
 *
 * Pure: it takes the pieces of text with their position (what a PDF content
 * stream says: „this string at x, y"), so it can be tested without a file
 * and fed by any reader. `@lv-studio/wandler/drehscheibe` reads the PDF.
 *
 * How a printed LV is read, and what is never guessed:
 *  - Lines are pieces whose baselines lie within 2 pt.
 *  - A line repeated at the same height on at least half of the pages, in the
 *    top fifth or bottom eighth of the page, is a page header or footer and
 *    removed (named once). So are a column-heading row („OZ … Menge … EP")
 *    and anything above it on its page.
 *  - The OZ column is the x where most lines begin with an OZ pattern
 *    (`1.01.0010`, `01.0010`, `02`); a line starts a block only when its first
 *    piece sits there. A date is not an OZ.
 *  - Numbers live right of the number boundary (from the column headings, or
 *    the leftmost number standing alone on a line). Only German numbers are
 *    read (`1.530,39`); a number with a unit is the quantity, a number with
 *    „€" or after the label „EP"/„GP" is a price.
 *  - The Kurztext is the bold text of the OZ line (and the bold lines right
 *    under it) when the reader knows the font, else the OZ line's text — and
 *    the report says which. Everything below is Langtext, lines joined with a
 *    space; a gap more than 1.5 times the document's usual line spacing (on
 *    the same page) starts a new paragraph. With too few lines to know the
 *    usual spacing, nothing is split.
 *  - A block without numbers whose OZ ends a later position's title part is
 *    a title; otherwise a position without quantity (the cell stays empty).
 *  - GP is checked against Menge × EP; a difference is reported, not fixed.
 *  - Carry-overs („Übertrag"), title sums and the summary after
 *    „Zusammenstellung" are left out and counted.
 * Every line that becomes nothing is in the report with its number.
 */

export interface PdfPiece {
  x: number;
  y: number;
  text: string;
  /** Whether the font is bold — `undefined` when the reader cannot tell. */
  fett?: boolean;
  /** Font size in points, where known. */
  groesse?: number;
  /** Measured advance in points, where the font has widths. */
  breite?: number;
}

export interface PdfTextPage {
  /** 1-based page number. */
  nr: number;
  /** Page height in points (for the header/footer bands). */
  hoehe: number;
  stuecke: PdfPiece[];
  /** Why the text of this page is missing or incomplete. */
  probleme: string[];
}

export interface PdfLvOptions {
  /** Name of the table (the file name). */
  name?: string;
}

interface Row {
  seite: number;
  /** 1-based line number over the whole document. */
  nr: number;
  y: number;
  stuecke: PdfPiece[];
  text: string;
}

interface Block {
  oz: string;
  zeile: Row;
  /** The OZ line's text after the OZ, as pieces. */
  zeilen: Row[];
}

const OZ_RE = /^(\d{1,4}(?:\.\d{1,4}){0,4})\.?(?=\s|$)/;
const DATE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;
const NUMBER = String.raw`-?(?:\d{1,3}(?:\.\d{3})+|\d+)(?:,\d+)?`;
const NUMBER_RE = new RegExp(`^(${NUMBER})(?:\\s*(.*))?$`);
const UNIT_RE =
  /^(m|m²|m2|m³|m3|qm|cbm|lfm|lfdm|lm|st|stk|stck|stück|psch|pschl|pausch|pauschal|h|std|kg|t|l|cm|mm|km|kwh|kw|wo|tag|tage|mt|monat|vb|%)\.?$/i;
const MONEY_RE = /^(€|eur|euro)$/i;
const POSITION_KIND_RE =
  /^(?:(?:Bedarfsposition|Eventualposition|Wahlposition|Alternativposition|Grundposition|Wahl-Grundposition|Zulageposition|Stundenlohnposition|Ausführungsbeschreibung)(?![\wäöüß-])|Zulage zu |Ausführung wie AB )/;

function normalText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function isOz(text: string): string | null {
  const m = OZ_RE.exec(text.trim());
  if (!m) return null;
  const oz = m[1] as string;
  const d = DATE_RE.exec(oz);
  if (d && Number(d[1]) <= 31 && Number(d[2]) <= 12 && Number(d[3]) >= 1900) return null;
  return oz;
}

function ozParts(oz: string): number[] {
  return oz.split('.').map(Number);
}

function endsWithWord(whole: readonly number[], piece: readonly number[]): boolean {
  if (piece.length === 0 || piece.length > whole.length) return false;
  const off = whole.length - piece.length;
  return piece.every((t, i) => whole[off + i] === t);
}

function mode(valueList: readonly number[]): number | null {
  const n = new Map<number, number>();
  for (const w of valueList) n.set(w, (n.get(w) ?? 0) + 1);
  let best: number | null = null;
  let bestN = 0;
  for (const [w, c] of [...n].sort((a, b) => a[0] - b[0])) {
    if (c > bestN) {
      best = w;
      bestN = c;
    }
  }
  return best;
}

/** Pieces of all pages → lines, numbered over the document. */
export function pdfRows(pages: readonly PdfTextPage[]): Row[] {
  const out: Row[] = [];
  let nr = 0;
  for (const page of pages) {
    const sorted = [...page.stuecke]
      .filter((s) => s.text.trim() !== '')
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const groups: PdfPiece[][] = [];
    for (const s of sorted) {
      const last = groups[groups.length - 1];
      if (last && Math.abs((last[0] as PdfPiece).y - s.y) <= 2) last.push(s);
      else groups.push([s]);
    }
    for (const g of groups) {
      const pieceList = g.sort((a, b) => a.x - b.x);
      nr += 1;
      out.push({
        seite: page.nr,
        nr,
        y: (pieceList[0] as PdfPiece).y,
        stuecke: pieceList,
        text: normalText(pieceList.map((s) => s.text).join(' ')),
      });
    }
  }
  return out;
}

type ColumnRole = 'oz' | 'text' | 'menge' | 'einheit' | 'ep' | 'gp';

function headerRole(text: string): ColumnRole | null {
  const t = normalText(text);
  if (/^(OZ|Pos\.?|Pos\.-?Nr\.?|Position|Ordnungszahl)$/i.test(t)) return 'oz';
  if (/^(EP|Einheitspreis|EP \[?€\]?)$/i.test(t)) return 'ep';
  if (/^(GP|Gesamtpreis|Gesamtbetrag|GP \[?€\]?)$/i.test(t)) return 'gp';
  if (/^Menge\b/i.test(t)) return 'menge';
  if (/^(Einheit|ME|EH)$/i.test(t)) return 'einheit';
  if (/^(Leistungsbeschreibung|Kurztext|Text|Bezeichnung|Leistung)$/i.test(t)) return 'text';
  return null;
}

/** A column-heading row: an OZ heading plus at least one other known heading. */
function headerRowOf(line: Row): Map<ColumnRole, number> | null {
  const roles = new Map<ColumnRole, number>();
  for (const s of line.stuecke) {
    const r = headerRole(s.text);
    if (r && !roles.has(r)) roles.set(r, s.x);
  }
  if (!roles.has('oz') || roles.size < 2) return null;
  return roles;
}

type Token =
  | { art: 'zahl'; wert: number; roh: string; einheit: string | null; geld: boolean; s: PdfPiece }
  | { art: 'einheit'; einheit: string }
  | { art: 'label'; feld: 'ep' | 'gp' }
  | { art: 'leer'; feld: 'ep' | 'gp' }
  | { art: 'ohnePreis' };

function token(s: PdfPiece): Token | null {
  const t = normalText(s.text);
  if (/^(EP|GP)$/i.test(t)) return { art: 'label', feld: t.toLowerCase() as 'ep' | 'gp' };
  const empty = /^(EP|GP)?\s*[._]{3,}$/i.exec(t);
  if (empty) return { art: 'leer', feld: (empty[1] ?? 'EP').toLowerCase() as 'ep' | 'gp' };
  if (/^ohne Preis$/i.test(t)) return { art: 'ohnePreis' };
  if (UNIT_RE.test(t)) return { art: 'einheit', einheit: t };
  const m = NUMBER_RE.exec(t);
  if (m) {
    const raw = m[1] as string;
    const rest = (m[2] ?? '').trim();
    const valueText = parseDe(raw);
    if (valueText === null) return null;
    if (rest === '') return { art: 'zahl', wert: valueText, roh: raw, einheit: null, geld: false, s };
    if (MONEY_RE.test(rest)) return { art: 'zahl', wert: valueText, roh: raw, einheit: null, geld: true, s };
    if (UNIT_RE.test(rest) || (/^\S{1,6}$/.test(rest) && !/\d/.test(rest))) {
      return { art: 'zahl', wert: valueText, roh: raw, einheit: rest, geld: false, s };
    }
  }
  return null;
}

/** Measured where the reader knew the widths, else estimated with Helvetica metrics. */
function rightEdge(s: PdfPiece): number {
  return s.x + (s.breite ?? textWidth(s.text, s.fett === true, s.groesse ?? 9));
}

export function pdfPagesToLv(
  pages: readonly PdfTextPage[],
  settings: PdfLvOptions = {},
): ConverterResult<ConvertedTable> {
  const name = settings.name ?? 'PDF-LV';
  const report: Message[] = [];
  for (const page of pages) {
    for (const p of page.probleme) {
      report.push({ art: 'unklar', text: `Seite ${page.nr}: ${p}` });
    }
  }
  const all = pdfRows(pages);
  if (all.length === 0) {
    return { ok: false, fehler: 'Die PDF enthält keinen lesbaren Text.', bericht: report };
  }
  const height = new Map(pages.map((s) => [s.nr, s.hoehe]));
  const boldKnown = pages.some((s) => s.stuecke.some((p) => p.fett !== undefined));

  /* --- page headers and footers ---------------------------------- */
  const excluded = new Set<Row>();
  const pageCount = new Set(all.map((z) => z.seite)).size;
  const inMargin = (z: Row) => {
    const h = height.get(z.seite) ?? 842;
    return z.y > 0.8 * h || z.y < 0.12 * h;
  };
  const keyText = (z: Row) => `${Math.round(z.y)}|${z.text.replace(/\d/g, '#')}`;
  if (pageCount >= 2) {
    const onPages = new Map<string, Set<number>>();
    for (const z of all) {
      if (!inMargin(z)) continue;
      const k = keyText(z);
      const set = onPages.get(k) ?? new Set<number>();
      set.add(z.seite);
      onPages.set(k, set);
    }
    const limit = Math.max(2, Math.ceil(pageCount / 2));
    const named = new Set<string>();
    for (const z of all) {
      if (!inMargin(z)) continue;
      const k = keyText(z);
      const n = onPages.get(k)?.size ?? 0;
      if (n < limit) continue;
      excluded.add(z);
      if (!named.has(k)) {
        named.add(k);
        report.push({
          art: 'info',
          text: `Kopf-/Fußzeile auf ${n} Seiten entfernt: „${z.text}“.`,
        });
      }
    }
  }

  /* --- column headings ------------------------------------------- */
  let anchor: Map<ColumnRole, number> | null = null;
  const headerPages = new Map<number, number>();
  for (const z of all) {
    if (excluded.has(z) && !headerRowOf(z)) continue;
    const k = headerRowOf(z);
    if (!k) continue;
    anchor ??= k;
    excluded.add(z);
    if (!headerPages.has(z.seite)) headerPages.set(z.seite, z.y);
  }
  if (anchor) {
    report.push({
      art: 'info',
      text: `Spaltenköpfe erkannt (${[...anchor.keys()].join(', ')}); die Kopfzeile wird je Seite entfernt.`,
    });
    const above: string[] = [];
    for (const z of all) {
      const y = headerPages.get(z.seite);
      if (y !== undefined && z.y > y + 1 && !excluded.has(z)) {
        excluded.add(z);
        if (!above.includes(z.text)) above.push(z.text);
      }
    }
    if (above.length > 0) {
      report.push({
        art: 'info',
        text: `Seitenkopf über der Spaltenzeile nicht übernommen: ${above.map((t) => `„${t}“`).join(', ')}.`,
      });
    }
  }
  const lines = all.filter((z) => !excluded.has(z));

  /* --- OZ column, text column, number boundary --------------------- */
  const ozXe: number[] = [];
  const textXe: number[] = [];
  for (const z of lines) {
    const firstItem = z.stuecke[0] as PdfPiece;
    if (isOz(firstItem.text) !== null) {
      ozXe.push(Math.round(firstItem.x));
      const secondOne = z.stuecke[1];
      if (secondOne && firstItem.text.trim() === isOz(firstItem.text)) textXe.push(Math.round(secondOne.x));
    }
  }
  const ozX = mode(ozXe);
  if (ozX === null) {
    return {
      ok: false,
      fehler:
        'Keine OZ am Zeilenanfang erkannt — die PDF ist kein LV in Textform, oder ihr Aufbau wird nicht erkannt.',
      bericht: report,
    };
  }
  const textX = mode(textXe) ?? ozX + 40;
  let numberX = Number.POSITIVE_INFINITY;
  if (anchor) {
    const xs = (['menge', 'einheit', 'ep', 'gp'] as const)
      .map((r) => anchor?.get(r))
      .filter((x): x is number => x !== undefined);
    if (xs.length > 0) numberX = Math.min(...xs) - 15;
  }
  if (!Number.isFinite(numberX)) {
    const candidates: number[] = [];
    for (const z of lines) {
      const right = z.stuecke.filter((s) => s.x > textX + 60);
      if (right.length > 0 && right.every((s) => token(s) !== null)) {
        for (const s of right) candidates.push(s.x);
      }
    }
    if (candidates.length > 0) numberX = Math.min(...candidates) - 2;
  }
  report.push({
    art: 'info',
    text: `OZ-Spalte bei x ≈ ${ozX} pt, Text ab x ≈ ${textX} pt, Zahlen ${
      Number.isFinite(numberX) ? `ab x ≈ ${Math.round(numberX)} pt` : 'nicht gefunden'
    }.`,
  });

  /* --- blocks ------------------------------------------------------ */
  const blocks: Block[] = [];
  let summary = 0;
  let carryOvers = 0;
  let sums = 0;
  let inSummary = false;
  for (const z of lines) {
    if (inSummary) {
      summary += 1;
      continue;
    }
    const firstItem = z.stuecke[0] as PdfPiece;
    if (/^Zusammenstellung\b/i.test(z.text)) {
      inSummary = true;
      summary += 1;
      continue;
    }
    const numberInRange = z.stuecke.some((s) => s.x >= numberX && token(s)?.art === 'zahl');
    if (/^Übertrag\b/i.test(z.text) || z.stuecke.some((s) => /^Übertrag$/i.test(s.text.trim()))) {
      carryOvers += 1;
      continue;
    }
    // A sum line has its amount — or, in a blank LV, is the line a bidder writes the amount on:
    // „Summe 01 Estricharbeiten, netto“ with nothing behind it.
    if (
      /^(Summe|Zwischensumme|Gesamtsumme|Gesamtbetrag|Titelsumme)\b/i.test(z.text) &&
      (numberInRange || /,\s*netto\s*$/i.test(z.text))
    ) {
      sums += 1;
      continue;
    }
    const oz = Math.abs(firstItem.x - ozX) <= 6 ? isOz(firstItem.text) : null;
    if (oz !== null) {
      blocks.push({ oz, zeile: z, zeilen: [z] });
      continue;
    }
    const block = blocks[blocks.length - 1];
    if (block) {
      block.zeilen.push(z);
      continue;
    }
    report.push({
      art: 'verworfen',
      text: `Zeile ${z.nr} (Seite ${z.seite}): keine OZ erkannt, vor der ersten Position: „${z.text}“.`,
      zeile: z.nr,
    });
  }
  if (carryOvers > 0) {
    report.push({ art: 'info', text: `${carryOvers} Übertrag-Zeile(n) nicht übernommen.` });
  }
  if (sums > 0) {
    report.push({
      art: 'info',
      text: `${sums} Summenzeile(n) nicht übernommen (Summen ergeben sich aus den Positionen).`,
    });
  }
  if (summary > 0) {
    report.push({
      art: 'info',
      text: `Zusammenstellung (${summary} Zeilen) nicht übernommen.`,
    });
  }

  /* --- read each block ------------------------------------------- */
  interface ReadContent {
    block: Block;
    textzeilen: { text: string; fett: boolean | undefined; zeile: Row }[];
    tokens: Token[];
    hatZahlen: boolean;
  }
  let foundations = 0;
  const readResult: ReadContent[] = blocks.map((block) => {
    const textLines: ReadContent['textzeilen'] = [];
    const tokens: Token[] = [];
    block.zeilen.forEach((z, i) => {
      const pieces: PdfPiece[] = [];
      z.stuecke.forEach((s, j) => {
        let text = s.text;
        if (i === 0 && j === 0)
          text = text
            .trim()
            .slice(block.oz.length)
            .replace(/^\.?\s*/, '');
        if (text.trim() === '') return;
        if (s.x >= numberX) {
          const t = token({ ...s, text });
          if (t) {
            tokens.push(t);
            return;
          }
        }
        pieces.push({ ...s, text });
      });
      const text = normalText(pieces.map((s) => s.text).join(' '));
      if (text === '') return;
      if (/^Grundlage:/.test(text)) {
        foundations += 1;
        return;
      }
      const bold = pieces.every((s) => s.fett === undefined)
        ? undefined
        : pieces.every((s) => s.fett === true);
      textLines.push({ text, fett: bold, zeile: z });
    });
    return {
      block,
      textzeilen: textLines,
      tokens,
      hatZahlen: tokens.some((t) => t.art !== 'einheit'),
    };
  });
  if (foundations > 0) {
    report.push({
      art: 'info',
      text: `${foundations} Zeile(n) „Grundlage: …“ (Rechenbasis einer Pauschale) nicht übernommen.`,
    });
  }

  // Which right edge is the GP column: where two unlabelled amounts stand, the right one.
  const totalPriceEdges: number[] = [];
  for (const g of readResult) {
    const free = g.tokens.filter(
      (t): t is Extract<Token, { art: 'zahl' }> => t.art === 'zahl' && t.einheit === null,
    );
    if (free.length >= 2) totalPriceEdges.push(rightEdge((free[free.length - 1] as { s: PdfPiece }).s));
  }
  const totalPriceEdge = totalPriceEdges.length > 0 ? Math.max(...totalPriceEdges) : null;

  // The usual line spacing inside long texts: the median gap between neighbouring lines.
  const spacings = readResult
    .flatMap((g) => g.textzeilen.slice(1).map((t, i) => [g.textzeilen[i] as ReadContent['textzeilen'][number], t] as const))
    .filter(([a, b]) => a.zeile.seite === b.zeile.seite && a.zeile.y > b.zeile.y)
    .map(([a, b]) => a.zeile.y - b.zeile.y)
    .sort((a, b) => a - b);
  const lineSpacing = spacings.length >= 3 ? (spacings[Math.floor(spacings.length / 2)] as number) : null;
  let paragraphs = 0;
  /** Lines → Langtext: a space between wrapped lines, a line break where the gap says paragraph. */
  const longTextFrom = (lines: ReadContent['textzeilen']): string =>
    lines
      .map((t, i) => {
        const before = lines[i - 1];
        if (!before) return t.text;
        const fresh =
          lineSpacing !== null && before.zeile.seite === t.zeile.seite && before.zeile.y - t.zeile.y > 1.5 * lineSpacing;
        if (fresh) paragraphs += 1;
        return `${fresh ? '\n' : ' '}${t.text}`;
      })
      .join('');

  /* --- titles and positions --------------------------------------- */
  const title: { oz: string; teile: number[]; name: string }[] = [];
  const linesOut: Record<string, CellValue>[] = [];
  const numbers: number[] = [];
  let withKind = false;
  let shortFromFirstRow = false;
  let sharedShortTexts = 0;

  readResult.forEach((g, index) => {
    const { block } = g;
    const pieces = ozParts(block.oz);
    const place = `Zeile ${block.zeile.nr} (Seite ${block.zeile.seite})`;
    const textLines = [...g.textzeilen];

    // Title: no numbers, and a later position belongs to it.
    if (!g.hatZahlen) {
      const later = readResult
        .slice(index + 1)
        .some((h) => h.hatZahlen && endsWithWord(ozParts(h.block.oz).slice(0, -1), pieces));
      if (later) {
        const name = textLines[0]?.text ?? '';
        const existing = title.find((t) => t.oz === block.oz);
        if (existing) {
          if (existing.name !== name) {
            report.push({
              art: 'unklar',
              text: `${place}: Titel ${block.oz} heißt hier „${name}“, vorher „${existing.name}“; übernommen wird „${existing.name}“.`,
              zeile: block.zeile.nr,
              oz: block.oz,
            });
          }
        } else {
          title.push({ oz: block.oz, teile: pieces, name });
        }
        if (textLines.length > 1) {
          report.push({
            art: 'verworfen',
            text: `${place}: Text unter Titel ${block.oz} hat keine Spalte und wird nicht übernommen: „${textLines
              .slice(1)
              .map((t) => t.text)
              .join(' ')}“.`,
            zeile: block.zeile.nr,
            oz: block.oz,
          });
        }
        return;
      }
    }

    // Positionsart word above the short text.
    let kindWord: string | null = null;
    // Our PDF also prints „Zulage zu …" / „Ausführung wie AB …" below it (0047).
    while (textLines[0] && POSITION_KIND_RE.test(textLines[0].text)) {
      const line = (textLines.shift() as { text: string }).text;
      kindWord = kindWord === null ? line : `${kindWord} · ${line}`;
      withKind = true;
    }
    // Short text: the bold lines from the top, or the first line.
    let short: string[] = [];
    if (boldKnown && textLines[0]?.fett === true) {
      while (textLines[0]?.fett === true) short.push((textLines.shift() as { text: string }).text);
      if (short.length > 1) sharedShortTexts += 1;
    } else if (textLines[0]) {
      short = [(textLines.shift() as { text: string }).text];
      shortFromFirstRow = true;
    }
    const shortText = short.join(' ');
    const longText = longTextFrom(textLines);
    if (shortText === '') {
      report.push({
        art: 'unklar',
        text: `${place}: OZ ${block.oz} ohne Text.`,
        zeile: block.zeile.nr,
        oz: block.oz,
      });
    }
    if (/^\(entfallen\)/.test(shortText)) {
      report.push({
        art: 'unklar',
        text: `${place}: OZ ${block.oz} ist als entfallen gedruckt; als Zeile übernommen.`,
        zeile: block.zeile.nr,
        oz: block.oz,
      });
    }

    // Numbers.
    let quantity: number | null = null;
    let unit: string | null = null;
    let ep: number | null = null;
    let gp: number | null = null;
    let expected: 'ep' | 'gp' | null = null;
    let openQuantity: Extract<Token, { art: 'zahl' }> | null = null;
    let withoutPrice = false;
    const free: Extract<Token, { art: 'zahl' }>[] = [];
    const remaining: string[] = [];
    for (const t of g.tokens) {
      if (t.art === 'label') expected = t.feld;
      else if (t.art === 'leer')
        continue; // a blank price line ("EP ......")
      else if (t.art === 'ohnePreis') withoutPrice = true;
      else if (t.art === 'einheit') {
        if (openQuantity && quantity === null) {
          quantity = openQuantity.wert;
          unit = t.einheit;
          openQuantity = null;
        } else if (quantity !== null && unit === null) unit = t.einheit;
        else remaining.push(t.einheit);
      } else if (expected) {
        if (expected === 'ep') ep = t.wert;
        else gp = t.wert;
        expected = null;
      } else if (t.einheit !== null) {
        if (quantity === null) {
          quantity = t.wert;
          unit = t.einheit;
          if (isAmbiguousDe(t.roh)) {
            report.push({
              art: 'unklar',
              text: `${place}: Menge „${t.roh}“ als ${plainNumber(t.wert)} gelesen (deutscher Tausenderpunkt).`,
              zeile: block.zeile.nr,
              oz: block.oz,
            });
          }
        } else remaining.push(`${t.roh} ${t.einheit}`);
      } else if (!t.geld && quantity === null && openQuantity === null && free.length === 0) {
        openQuantity = t;
      } else free.push(t);
    }
    if (openQuantity && quantity === null) {
      quantity = openQuantity.wert;
      report.push({
        art: 'unklar',
        text: `${place}: OZ ${block.oz}: Menge ${openQuantity.roh} ohne Einheit gelesen; die Einheit bleibt leer.`,
        zeile: block.zeile.nr,
        oz: block.oz,
      });
    }
    if (free.length >= 2) {
      ep ??= (free[0] as { wert: number }).wert;
      gp ??= (free[1] as { wert: number }).wert;
      for (const t of free.slice(2)) remaining.push(t.roh);
    } else if (free.length === 1) {
      const t = free[0] as Extract<Token, { art: 'zahl' }>;
      let asTotalPrice: boolean;
      const epX = anchor?.get('ep');
      const gpX = anchor?.get('gp');
      if (epX !== undefined && gpX !== undefined) {
        asTotalPrice = Math.abs(rightEdge(t.s) - gpX) < Math.abs(t.s.x - epX);
      } else asTotalPrice = totalPriceEdge !== null && Math.abs(rightEdge(t.s) - totalPriceEdge) <= 12;
      if (asTotalPrice && gp === null) gp = t.wert;
      else if (ep === null) ep = t.wert;
      else remaining.push(t.roh);
      report.push({
        art: 'unklar',
        text: `${place}: OZ ${block.oz}: eine Zahl (${t.roh}) ohne Beschriftung als ${asTotalPrice ? 'GP' : 'EP'} gelesen.`,
        zeile: block.zeile.nr,
        oz: block.oz,
      });
    }
    if (remaining.length > 0) {
      report.push({
        art: 'verworfen',
        text: `${place}: OZ ${block.oz}: Werte ohne Spalte nicht übernommen: ${remaining.join(', ')}.`,
        zeile: block.zeile.nr,
        oz: block.oz,
      });
    }
    if (quantity === null) {
      report.push({
        art: 'unklar',
        text: `${place}: OZ ${block.oz}: keine Menge erkannt; die Zelle bleibt leer.`,
        zeile: block.zeile.nr,
        oz: block.oz,
      });
    }
    if (quantity !== null && ep !== null && gp !== null && Math.abs(round2(quantity * ep) - gp) > 0.011) {
      report.push({
        art: 'unklar',
        text: `${place}: OZ ${block.oz}: GP ${gp} weicht von Menge × EP = ${round2(quantity * ep)} ab; beide Werte wie gedruckt übernommen.`,
        zeile: block.zeile.nr,
        oz: block.oz,
      });
    }
    if (withoutPrice && ep === null) {
      report.push({
        art: 'info',
        text: `${place}: OZ ${block.oz} „ohne Preis“ gedruckt; EP bleibt leer.`,
        zeile: block.zeile.nr,
        oz: block.oz,
      });
    }

    const parent = pieces.slice(0, -1);
    const t = [...title].reverse().find((x) => endsWithWord(parent, x.teile));
    linesOut.push({
      oz: block.oz,
      titelpfad: t ? t.name || null : null,
      kurztext: shortText || null,
      langtext: longText || null,
      menge: quantity,
      einheit: unit,
      ep,
      gp,
      ...(kindWord ? { positionsart: kindWord } : {}),
    });
    numbers.push(block.zeile.nr);
  });

  if (linesOut.length === 0) {
    return {
      ok: false,
      fehler: `Keine Position erkannt (${title.length} Titel, aber keine Zeile mit Menge oder Text darunter).`,
      bericht: report,
    };
  }
  if (boldKnown) {
    report.push({
      art: 'info',
      text: 'Kurztext = fette Zeilen unter der OZ (Schriftschnitt aus der PDF gelesen).',
    });
    if (sharedShortTexts > 0) {
      report.push({
        art: 'info',
        text: `${sharedShortTexts} Kurztext(e) über mehrere Zeilen umbrochen und wieder zusammengesetzt.`,
      });
    }
  }
  if (shortFromFirstRow) {
    report.push({
      art: 'unklar',
      text: 'Schriftschnitt nicht erkennbar: Kurztext = erste Textzeile unter der OZ. Ein umbrochener Kurztext landet zum Teil im Langtext.',
    });
  }
  report.push({
    art: 'info',
    text:
      lineSpacing === null
        ? 'Langtext-Zeilen mit Leerzeichen verbunden; zu wenige Zeilen, um Absätze am Zeilenabstand zu erkennen.'
        : `Langtext-Zeilen mit Leerzeichen verbunden; ${paragraphs} Absatz/Absätze am größeren Zeilenabstand erkannt (mehr als das 1,5-Fache von ${round2(lineSpacing)} pt).`,
  });
  report.push({
    art: 'info',
    text: `${linesOut.length} Positionen und ${title.length} Titel aus ${pageCount} Seite(n) gelesen.`,
  });

  const columns: Column[] = LV_COLUMNS.map((s) => ({ ...s }));
  if (withKind) columns.push({ key: 'positionsart', label: 'Positionsart' });
  return {
    ok: true,
    ergebnis: {
      name,
      spalten: columns,
      zeilen: linesOut,
      hinweise: [`Aus ${name} (PDF, Seitentext) gelesen.`],
      zeilennummern: numbers,
    },
    bericht: report,
  };
}
