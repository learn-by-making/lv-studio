import { type DocumentInfo, PAGE_HEIGHT, PAGE_WIDTH, Page, render } from './document.js';
import { textWidth, toWinAnsi, wrap } from './metrics.js';

/**
 * Any table as a clean A4 PDF (0042) — the generic sibling of the LV writer.
 *
 * Portrait or landscape, the header row repeated on every page, „Seite n von
 * m" in the footer. Column widths are measured with the Helvetica metrics
 * before anything is written: a column gets what its widest cell needs, and
 * when the page is too narrow the widest columns give up width first and
 * their cells wrap. Nothing is cut: a word longer than its column is broken
 * hard, the way `wrap()` does it. No font is embedded (docs/invariants.md).
 */

export interface TablePdfColumn {
  label: string;
  /** Numbers right, text left. Default left. */
  align?: 'left' | 'right';
}

export interface TablePdfOptions {
  /** Printed at the top of every page and as the document title. */
  title: string;
  /** Landscape A4. Default portrait. */
  landscape?: boolean;
  /** Lines printed under the title on the first page. */
  hints?: readonly string[];
  /** Already formatted (e.g. „22.10.2026"); absent prints no date — never read from the clock here. */
  date?: string;
  producer: string;
  /** Extra document information entries, e.g. a marker (see `DocumentInfo.extra`). */
  info?: Readonly<Record<string, string>>;
  /** Font size of the cells. Default 8. */
  fontSize?: number;
}

export interface TablePdfResult {
  bytes: Uint8Array;
  pages: number;
  /** Column widths in points, as laid out. */
  widths: number[];
  /** Cells that needed more than one line. */
  wrapped: number;
}

const MARGIN = 40;
const TOP_MARGIN = 46;
const BOTTOM_MARGIN = 44;
const PAD = 3;

/**
 * Widths that fit `verfuegbar`: every column gets what it needs when that
 * fits; otherwise the narrow columns keep their width and the rest is shared
 * equally among the wide ones (water-filling), never below `minimum`.
 */
export function columnWidths(
  needed: readonly number[],
  available: number,
  minimum = 28,
): number[] {
  const neededSum = needed.reduce((a, b) => a + b, 0);
  if (neededSum <= available) {
    // Leftover width goes to the columns in proportion to what they need.
    const factor = neededSum > 0 ? available / neededSum : 1;
    return needed.map((b) => b * factor);
  }
  const widths = needed.map(() => 0);
  let pending = needed.map((_, i) => i);
  let rest = available;
  for (;;) {
    const share = rest / Math.max(pending.length, 1);
    const narrow = pending.filter((i) => (needed[i] as number) <= share);
    if (narrow.length === 0) {
      for (const i of pending) widths[i] = Math.max(share, minimum);
      break;
    }
    for (const i of narrow) {
      widths[i] = needed[i] as number;
      rest -= needed[i] as number;
    }
    pending = pending.filter((i) => !narrow.includes(i));
    if (pending.length === 0) break;
  }
  return widths;
}

export function buildTablePdf(
  columns: readonly TablePdfColumn[],
  rows: readonly (readonly string[])[],
  options: TablePdfOptions,
): TablePdfResult {
  const pageWidth = options.landscape ? PAGE_HEIGHT : PAGE_WIDTH;
  const pageHeight = options.landscape ? PAGE_WIDTH : PAGE_HEIGHT;
  const fontSize = options.fontSize ?? 8;
  const rowHeight = fontSize * 1.3;
  const available = pageWidth - 2 * MARGIN;
  const bottom = pageHeight - BOTTOM_MARGIN - 16;

  const needed = columns.map((column, i) => {
    let w = textWidth(column.label, true, fontSize);
    for (const row of rows) {
      for (const part of String(row[i] ?? '').split(/\r?\n/)) {
        w = Math.max(w, textWidth(part, false, fontSize));
      }
    }
    return w + 2 * PAD;
  });
  const widths = columnWidths(needed, available);
  const xs: number[] = [];
  let x = MARGIN;
  for (const b of widths) {
    xs.push(x);
    x += b;
  }

  const cellLines = (text: string, i: number, isBold: boolean): string[] =>
    String(text)
      .split(/\r?\n/)
      .flatMap((part) => wrap(part, (widths[i] as number) - 2 * PAD, isBold, fontSize));

  const pages: Page[] = [];
  let page = new Page(1, pageWidth, pageHeight);
  let y = 0;
  let wrapped = 0;

  const drawHeader = () => {
    page.text(MARGIN, TOP_MARGIN - 18, options.title, { bold: true, size: 9 });
    let at = TOP_MARGIN;
    if (pages.length === 1) {
      for (const hint of options.hints ?? []) {
        for (const z of wrap(hint, available, false, 7.5)) {
          page.text(MARGIN, at, z, { size: 7.5, muted: true });
          at += 9.5;
        }
      }
      if ((options.hints ?? []).length > 0) at += 6;
    }
    const headerLines = columns.map((s, i) => cellLines(s.label, i, true));
    const n = Math.max(1, ...headerLines.map((z) => z.length));
    page.line(MARGIN, at - fontSize - 2, MARGIN + available, at - fontSize - 2, { width: 0.8 });
    headerLines.forEach((cellRows, i) => {
      cellRows.forEach((z, k) => {
        const alignRight = columns[i]?.align === 'right';
        const xi = alignRight
          ? (xs[i] as number) + (widths[i] as number) - PAD
          : (xs[i] as number) + PAD;
        page.text(xi, at + k * rowHeight, z, {
          bold: true,
          size: fontSize,
          align: alignRight ? 'right' : 'left',
        });
      });
    });
    at += (n - 1) * rowHeight + 4;
    page.line(MARGIN, at, MARGIN + available, at, { width: 0.8 });
    y = at + rowHeight;
  };

  const newPage = () => {
    page = new Page(pages.length + 1, pageWidth, pageHeight);
    pages.push(page);
    drawHeader();
  };
  pages.push(page);
  drawHeader();

  for (const row of rows) {
    const cells = columns.map((_, i) => cellLines(String(row[i] ?? ''), i, false));
    wrapped += cells.filter(
      (z, i) => z.length > String(row[i] ?? '').split(/\r?\n/).length,
    ).length;
    const n = Math.max(1, ...cells.map((z) => z.length));
    // A row moves to the next page whole, unless it is taller than a page.
    if (y + (n - 1) * rowHeight > bottom && y > TOP_MARGIN + 3 * rowHeight) newPage();
    for (let k = 0; k < n; k += 1) {
      if (y > bottom) newPage();
      cells.forEach((cellRows, i) => {
        const z = cellRows[k];
        if (z === undefined || z === '') return;
        const alignRight = columns[i]?.align === 'right';
        const xi = alignRight
          ? (xs[i] as number) + (widths[i] as number) - PAD
          : (xs[i] as number) + PAD;
        page.text(xi, y, z, { size: fontSize, align: alignRight ? 'right' : 'left' });
      });
      y += rowHeight;
    }
    page.line(MARGIN, y - rowHeight + 3.5, MARGIN + available, y - rowHeight + 3.5, {
      width: 0.25,
    });
    y += 3;
  }

  for (const s of pages) {
    s.line(MARGIN, pageHeight - BOTTOM_MARGIN + 2, MARGIN + available, pageHeight - BOTTOM_MARGIN + 2, { width: 0.6 });
    if (options.date)
      s.text(MARGIN, pageHeight - BOTTOM_MARGIN + 16, options.date, { size: 7.5, muted: true });
    s.text(MARGIN + available, pageHeight - BOTTOM_MARGIN + 16, `Seite ${s.number} von ${pages.length}`, {
      bold: true,
      size: 7.5,
      align: 'right',
    });
  }

  const info: DocumentInfo = {
    title: options.title,
    producer: options.producer,
    ...(options.info ? { extra: options.info } : {}),
  };
  return { bytes: render(pages, info), pages: pages.length, widths, wrapped };
}

/** Characters the WinAnsi encoding has no place for (printed as „?"), in order of appearance. */
export function unrepresentable(text: string): string[] {
  // toWinAnsi maps one UTF-16 unit to one byte, so the two line up unit by unit.
  const codeUnits = String(text ?? '');
  const encodedText = toWinAnsi(codeUnits);
  const out: string[] = [];
  for (let i = 0; i < codeUnits.length; i += 1) {
    const c = codeUnits[i] as string;
    if (encodedText[i] === '?' && c !== '?' && !out.includes(c)) out.push(c);
  }
  return out;
}
