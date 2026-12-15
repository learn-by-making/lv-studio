import { Page, render } from '@lv-studio/pdf';

/**
 * For the tests of „Seiten benennen“ (PW11): a fictional plan set written by the repository's own PDF writer, each sheet
 * with a frame and a title block bottom right whose labels (Plannummer, Planinhalt, Index) stand outside the fields
 * the text is read from. Everything is invented.
 */

/** The three fields of the invented title block on an A3 sheet (page units, y up). */
export const TITLE_FIELDS = {
  plannummer: { x0: 900, y0: 40, x1: 1150, y1: 62 },
  titel: { x0: 900, y0: 68, x1: 1150, y1: 112 },
  index: { x0: 1100, y0: 118, x1: 1150, y1: 140 },
} as const;

/** The box of an A3 sheet, landscape. */
export const A3_BOX = { x0: 0, y0: 0, x1: 1190, y1: 842 } as const;

export interface TitleSheet {
  number?: string;
  /** The title's lines, from top to bottom. */
  title?: string[];
  index?: string;
  /** Width and height in points; A3 landscape when not given. */
  size?: [number, number];
  /** Only lines, no text at all (as a scan has none). */
  noText?: boolean;
}

/**
 * Six sheets: three named in full (the third without an index), one without a Plannummer, one of another size (A4),
 * one without any text.
 */
export const TITLE_SHEETS: readonly TitleSheet[] = [
  { number: 'A-101', title: ['Grundriss', 'Erdgeschoss'], index: 'c' },
  { number: 'A-102', title: ['Grundriss Obergeschoss'], index: 'a' },
  { number: 'A-301', title: ['Schnitt A-A'] },
  { title: ['Ansicht Süd'], index: 'b' },
  { number: 'A-901', title: ['Detail Attika'], size: [595, 842] },
  { noText: true },
];

/** The sheets as one PDF, a page each. */
export function titleBlockSet(sheets: readonly TitleSheet[] = TITLE_SHEETS): Uint8Array {
  const pages = sheets.map((s, i) => {
    const [w, h] = s.size ?? [1190, 842];
    const p = new Page(i + 1, w, h);
    // the writer counts y from the top; the fields are in page units from the bottom
    const at = (x: number, y: number, text: string, size: number) => p.text(x, h - y, text, { size });
    p.line(20, 20, w - 20, 20);
    p.line(20, h - 20, w - 20, h - 20);
    p.line(890, 20, 890, 150);
    if (s.noText) return p;
    at(30, h - 50, 'Bauvorhaben Kita Lerchenbühl (erfunden)', 14);
    at(905, 64, 'Plannummer', 6);
    at(905, 114, 'Planinhalt', 6);
    at(1105, 142, 'Index', 6);
    if (s.number) at(905, 46, s.number, 12);
    for (const [k, line] of (s.title ?? []).entries()) at(905, 96 - k * 16, line, 11);
    if (s.index) at(1108, 124, s.index, 11);
    return p;
  });
  return render(pages, { title: 'Plansatz (erfunden)', producer: 'LV-Studio Test' });
}
