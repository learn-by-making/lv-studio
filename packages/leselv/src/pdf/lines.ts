import { PdfDocument, PdfError } from './document.js';
import type { PdfDict } from './objects.js';
import { pageText, type TextChunk } from './page-text.js';

/**
 * The text of every page as lines — for reading a data sheet, not for layout.
 *
 * Built on `seitentext()` and inherits its limits (no `cm`, no form XObjects,
 * composite fonts not read — such a page is reported, never guessed). Pieces
 * whose baselines lie within `toleranz` points form one line, top to bottom,
 * left to right. Widths are unknown, so pieces are joined with one space: a
 * word split across two `Tj` can come out as „Rutsch hemmung". A line is a
 * best effort; the page number is exact.
 */

export interface PdfPageData {
  /** 1-based page number in document order. */
  nr: number;
  zeilen: string[];
  /** Why the text is missing or incomplete; empty when it was read. */
  probleme: string[];
}

export type PdfPagesResult =
  | { ok: true; seiten: PdfPageData[] }
  | { ok: false; fehler: string; seiten: [] };

/** Pieces of one page → lines (top to bottom, left to right). */
export function linesFromChunks(chunks: readonly TextChunk[], tolerance = 2): string[] {
  const sorted = [...chunks].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: TextChunk[][] = [];
  for (const s of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs((last[0] as TextChunk).y - s.y) <= tolerance) last.push(s);
    else groups.push([s]);
  }
  return groups
    .map((g) =>
      g
        .sort((a, b) => a.x - b.x)
        .map((s) => s.text)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((z) => z !== '');
}

/** Every page of a PDF as lines. Async because compressed streams are inflated by the platform. */
export async function pdfPageLines(bytes: Uint8Array): Promise<PdfPagesResult> {
  let doc: PdfDocument;
  let pages: PdfDict[];
  try {
    doc = await PdfDocument.laden(bytes);
    pages = await doc.seiten();
  } catch (error) {
    return {
      ok: false,
      fehler: error instanceof PdfError || error instanceof Error ? error.message : String(error),
      seiten: [],
    };
  }
  const out: PdfPageData[] = [];
  for (const [i, page] of pages.entries()) {
    const t = await pageText(doc, page);
    const lines = linesFromChunks(t.stuecke);
    const problems = [...t.probleme];
    if (lines.length === 0 && problems.length === 0) problems.push('Kein Text auf der Seite.');
    out.push({ nr: i + 1, zeilen: lines, probleme: problems });
  }
  return { ok: true, seiten: out };
}
