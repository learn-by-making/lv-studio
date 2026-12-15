import { isDict, isString, PdfDocument, type PdfValue, pdfText } from '@lv-studio/leselv';
import { pageModel, type PlanTextRun } from '@lv-studio/plaene';
import {
  type Message,
  type PdfPiece,
  type PdfTextPage,
  pdfPagesToLv,
  pdfRows,
  type ConvertedTable,
  tableFromPdfInfo,
  type ConverterResult,
} from '@lv-studio/wandler';

/**
 * Reading a PDF for the Wandler.
 *
 * The page text comes from the PDF tool's content interpreter
 * (`seitenmodell()` in packages/plaene) — one interpreter for both, so a PDF
 * the plan view can read, the Wandler can read too: composite (Type0) fonts
 * through their ToUnicode map, `cm` and form XObjects carried out. That is
 * how Word, AVA programs and Acrobat write text; the earlier walk of its own
 * skipped all of it.
 *
 * What this file adds for an LV: the weight from the font's `/BaseFont` (the
 * Kurztext is the bold line), runs a generator split glyph by glyph joined
 * back by their measured width, rotated text (margin notes) left out and
 * counted. A font that cannot be decoded is reported per page, never guessed.
 */

const BOLD = /bold|black|heavy|semibold|demi/i;

/** Runs closer than this share of the font size are one word (a generator split it). */
const GAP_IN_WORD = 0.1;

/** Same baseline within this many points (as `pdfZeilen` groups lines). */
const ROW_PT = 2;

function pieceOf(t: PlanTextRun, dx: number, dy: number): PdfPiece {
  return {
    x: t.x - dx,
    y: t.y - dy,
    text: t.text,
    ...(t.basisSchrift !== null ? { fett: BOLD.test(t.basisSchrift) } : {}),
    groesse: t.groesse,
    ...(t.breite !== null ? { breite: t.breite } : {}),
  };
}

/**
 * Runs of one line whose gap is (almost) nothing are one piece: some
 * generators place every glyph or syllable on its own. Only with measured
 * widths, the same weight and the same size — a column gap is far wider, and
 * a bold OZ next to a plain text stays two pieces.
 */
export function joinPieces(pieceList: readonly PdfPiece[]): PdfPiece[] {
  const sorted = [...pieceList].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfPiece[][] = [];
  for (const s of sorted) {
    const z = lines[lines.length - 1];
    if (z && Math.abs((z[0] as PdfPiece).y - s.y) <= ROW_PT) z.push(s);
    else lines.push([s]);
  }
  const out: PdfPiece[] = [];
  for (const z of lines) {
    z.sort((a, b) => a.x - b.x);
    const line: PdfPiece[] = [];
    for (const s of z) {
      const before = line[line.length - 1];
      if (
        before &&
        before.breite !== undefined &&
        s.breite !== undefined &&
        before.fett === s.fett &&
        Math.abs((before.groesse ?? 0) - (s.groesse ?? 0)) < 0.5 &&
        s.x - (before.x + before.breite) < GAP_IN_WORD * (s.groesse ?? 0)
      ) {
        line[line.length - 1] = { ...before, text: before.text + s.text, breite: s.x + s.breite - before.x };
      } else line.push({ ...s });
    }
    out.push(...line);
  }
  return out;
}

export interface ReadPdf {
  seiten: PdfTextPage[];
  /** Pages that show an image and have no text: scans. */
  rasterSeiten: number[];
  /** The document information entries as text. */
  info: Map<string, string>;
  bericht: Message[];
}

function infoText(w: PdfValue): string | null {
  if (!isString(w)) return null;
  const b = w.b;
  // Our own entries are UTF-8 hex strings; a UTF-16 BOM or PDFDocEncoding otherwise.
  if (b[0] === 0xfe && b[1] === 0xff) return pdfText(b).text;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return pdfText(b).text;
  }
}

/** Every page as pieces with font weight, size and width, plus the document information. */
export async function readPdf(bytes: Uint8Array): Promise<ConverterResult<ReadPdf>> {
  let doc: PdfDocument;
  let count: number;
  try {
    doc = await PdfDocument.laden(bytes);
    count = (await doc.seiten()).length;
  } catch (error) {
    return {
      ok: false,
      fehler: `PDF nicht lesbar: ${error instanceof Error ? error.message : String(error)}`,
      bericht: [],
    };
  }
  const report: Message[] = [...doc.bericht];
  const info = new Map<string, string>();
  const infoDict = await doc.objekt(doc.trailer.d.get('Info'));
  if (isDict(infoDict)) {
    for (const [k, v] of infoDict.d) {
      const t = infoText(await doc.objekt(v));
      if (t !== null) info.set(k, t);
    }
  }

  const out: PdfTextPage[] = [];
  const rasterPages: number[] = [];
  let rotated = 0;
  let unknown = 0;
  for (let nr = 1; nr <= count; nr += 1) {
    const problems: string[] = [];
    let m: Awaited<ReturnType<typeof pageModel>>;
    try {
      m = await pageModel(doc, nr);
    } catch (error) {
      m = { ok: false, fehler: error instanceof Error ? error.message : String(error), bericht: [] };
    }
    if (!m.ok) {
      out.push({ nr, hoehe: 842, stuecke: [], probleme: [`Seite nicht lesbar: ${m.fehler}`] });
      continue;
    }
    const s = m.ergebnis;
    // A content stream that could not be inflated is a hole in the text, not a drawing detail.
    for (const b of s.bericht) {
      if (b.art === 'verworfen' && b.text.startsWith('Ein Teil des Seiteninhalts')) problems.push(b.text);
    }
    const [x0, y0] = s.sichtbar;
    const horizontal = s.texte.filter((t) => {
      if (t.text.trim() === '') return false;
      if (Math.abs(t.winkel) < 1) return true;
      rotated += 1;
      return false;
    });
    for (const t of horizontal) unknown += [...t.text].filter((c) => c === '�').length;
    const pieceList = joinPieces(horizontal.map((t) => pieceOf(t, x0, y0)));
    for (const reason of new Set(s.unlesbareTexte.map((u) => u.grund))) {
      problems.push(`Text nicht lesbar: ${reason}.`);
    }
    if (pieceList.length === 0 && s.bilder.length > 0) rasterPages.push(nr);
    out.push({ nr, hoehe: s.hoehe, stuecke: pieceList, probleme: problems });
  }
  if (rotated > 0) {
    report.push({
      art: 'verworfen',
      text: `${rotated} gedrehte Textläufe (z. B. Randvermerke) nicht übernommen.`,
    });
  }
  if (unknown > 0) {
    report.push({
      art: 'unklar',
      text: `${unknown} Zeichen ohne bekannte Bedeutung als „�“ übernommen — Text an diesen Stellen prüfen.`,
    });
  }
  return { ok: true, ergebnis: { seiten: out, rasterSeiten: rasterPages, info, bericht: report }, bericht: report };
}

export const OCR_HINT = 'Rasterbild, kein Text — OCR nicht eingebaut';

/**
 * A PDF → table. Our own table PDF is read from its marker; any other PDF is
 * read as an LV from its page text. A scan is refused, never guessed at.
 */
export async function pdfToTable(
  bytes: Uint8Array,
  name: string,
): Promise<ConverterResult<ConvertedTable>> {
  const readResult = await readPdf(bytes);
  if (!readResult.ok) return readResult;
  const { seiten: pages, rasterSeiten: rasterPages, info, bericht: report } = readResult.ergebnis;

  const own = tableFromPdfInfo(info);
  if (own) return { ...own, bericht: [...report, ...own.bericht] };

  const withText = pages.filter((s) => s.stuecke.length > 0);
  if (withText.length === 0) {
    if (rasterPages.length > 0) {
      return {
        ok: false,
        fehler: `${OCR_HINT} (${rasterPages.length} von ${pages.length} Seite(n) nur Bild).`,
        bericht: report,
      };
    }
    const reason = pages.flatMap((s) => s.probleme)[0];
    return {
      ok: false,
      fehler: `Die PDF enthält keinen lesbaren Text${reason ? `: ${reason}` : '.'}`,
      bericht: report,
    };
  }
  for (const nr of rasterPages) {
    report.push({
      art: 'verworfen',
      text: `Seite ${nr}: ${OCR_HINT}; die Seite wird nicht gelesen.`,
    });
  }
  const lv = pdfPagesToLv(
    pages.map((s) => (rasterPages.includes(s.nr) ? { ...s, probleme: [] } : s)),
    { name: name.replace(/\.pdf$/i, '') },
  );
  return { ...lv, bericht: [...report, ...lv.bericht] };
}

/**
 * The text of a PDF as lines, page after page (an empty line between two pages), in the order the LV
 * reader sees them (`pdfRows`): what a preview shows of a PDF that could not be read as an LV.
 */
export async function pdfTextLines(bytes: Uint8Array): Promise<ConverterResult<{ zeilen: string[]; seiten: number }>> {
  const r = await readPdf(bytes);
  if (!r.ok) return r;
  const lines: string[] = [];
  let page = 0;
  for (const row of pdfRows(r.ergebnis.seiten)) {
    if (page !== 0 && row.seite !== page) lines.push('');
    page = row.seite;
    lines.push(row.text);
  }
  return { ok: true, ergebnis: { zeilen: lines, seiten: r.ergebnis.seiten.length }, bericht: r.bericht };
}
