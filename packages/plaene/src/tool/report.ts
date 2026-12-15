import { jpegFrame, PAGE_WIDTH, Page, render, textWidth } from '@lv-studio/pdf';
import type { Point } from '../view/types.js';
import { circleOf, isCircleKind } from './circle.js';
import { cellText, columnTable, type MarkupColumn } from './columns.js';
import { COMMENT_KIND_WORD, type CommentFilter, germanDate, type PageRect, type TextComment } from './comment.js';
import { isMeasuringKind, isQuantityKind, KIND_WORD, type Markup, type MarkupRow, metresText, QUANTITY_WORD, rowValueText } from './markup.js';
import { type GroupSum, groupSums, groupSumText } from './sums.js';

/**
 * „Bericht (PDF)“ (PW9): the markings or the comments the list shows, as a report to print or pass on. Pure: the view
 * hands in the rows, the day (never read from a clock here) and, where it could draw them, a picture of each place
 * (a JPEG of the page around the marking, with the marking drawn on it); the report is written with the own writer
 * `@lv-studio/pdf` (Helvetica, WinAnsi, nothing embedded but the pictures).
 *
 * The layout, A4 portrait with the margins of the LV print:
 * - every page: the report's name, the file and the day at the top, „Seite n von m“ at the foot;
 * - the first page: the head (Datei, Datum, Filter in words with the count, notes such as why there are no pictures);
 * - one block per entry: the picture at the left (a wide picture, as a passage of text gives, above the text) with a
 *   dotted frame around the place, then the number and Betreff, the kind and page, and the fields: for a marking the
 *   value with its unit or „ohne Wert“ with the reason (never 0), the Rechenweg in words, the height and what it makes
 *   of the measurement, Raum, Ebene, the note and the planner's own columns; for a comment the quote, text, initials,
 *   date, status and replies. A block stays together on one page when it fits on a page at all; a longer one runs on
 *   with „(Fortsetzung)“;
 * - for markings at the end the sums per Betreff (`groupSums`, as the view „Summen“ shows them): the sum or why there
 *   is none, the measurements and how many of them have no value, the Rechenweg.
 *
 * Text outside WinAnsi („→“, „≥“, „⁵“) is put in a plain form first (`plainText`), so a marking's text always gets
 * into the report; what has no plain form becomes „?“ as in every PDF of `@lv-studio/pdf`, never dropped silently.
 */

/* ---------- text the own writer can write ---------- */

/** Plain forms for characters Helvetica's WinAnsi has no place for. „²“, „³“, „·“, „×“, „Ø“, „€“ and the German quotes are in WinAnsi and stay. */
const PLAIN_FORMS: Readonly<Record<string, string>> = {
  '→': '->',
  '←': '<-',
  '↔': '<->',
  '⇄': '<->',
  '⇒': '=>',
  '≥': '>=',
  '≤': '<=',
  '≠': '<>',
  '≈': '~',
  '∼': '~',
  '⁰': '^0',
  '⁴': '^4',
  '⁵': '^5',
  '⁶': '^6',
  '⁷': '^7',
  '⁸': '^8',
  '⁹': '^9',
  '⁻': '^-',
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '⌀': 'Ø',
  '∅': 'Ø',
  'μ': 'µ',
  '⋅': '·',
  '∙': '·',
  '⁄': '/',
  '∕': '/',
  '√': 'Wurzel ',
  '∑': 'Summe ',
  'Δ': 'Delta ',
  'π': 'pi',
  '∞': 'unendlich',
  '✓': 'ok',
  '✔': 'ok',
  '✗': 'x',
  '✘': 'x',
  '■': '*',
  '□': '*',
  '●': '*',
  '○': 'o',
  '◆': '*',
  '◇': '*',
  '▲': '*',
  '△': '*',
  '★': '*',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
  ' ': ' ',
  '​': '',
  '­': '',
};

/**
 * A text in forms the PDF's WinAnsi can write: composed (NFC, so a decomposed „ü“ stays one letter), the characters of
 * `PLAIN_FORMS` in their plain form, a character beyond the basic plane as „?“. Line breaks stay.
 */
export function plainText(text: string): string {
  return [...String(text ?? '').normalize('NFC')].map((c) => PLAIN_FORMS[c] ?? (c.length > 1 ? '?' : c)).join('');
}

/**
 * A text broken into lines of at most `width` points, in plain forms (the page encodes them once); a line break in the
 * text starts a new line, a word longer than a line is cut rather than run off the page.
 */
export function wrapPlain(text: string, width: number, bold: boolean, size: number): string[] {
  const out: string[] = [];
  for (const paragraph of plainText(text).split(/\r?\n/)) {
    let line = '';
    for (const raw of paragraph.replace(/\p{Cc}/gu, ' ').split(' ')) {
      let word = raw;
      if (word === '') continue;
      while (textWidth(word, bold, size) > width && word.length > 1) {
        let cut = word.length - 1;
        while (cut > 1 && textWidth(word.slice(0, cut), bold, size) > width) cut -= 1;
        if (line !== '') {
          out.push(line);
          line = '';
        }
        out.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const next = line === '' ? word : `${line} ${word}`;
      if (line !== '' && textWidth(next, bold, size) > width) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

/** A one-line text cut to `width` points with „…“ where it is longer. */
function fit(text: string, width: number, bold: boolean, size: number): string {
  const plain = plainText(text).replace(/\p{Cc}/gu, ' ');
  if (textWidth(plain, bold, size) <= width) return plain;
  let cut = plain.length;
  while (cut > 1 && textWidth(`${plain.slice(0, cut)}…`, bold, size) > width) cut -= 1;
  return `${plain.slice(0, cut)}…`;
}

/* ---------- the place of an entry on its page ---------- */

const boxOf = (pts: readonly Point[]): PageRect | null => {
  if (pts.length === 0) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
};

/** Where a marking stands on its page (page units, y up): the box around its points and its deductions, for a Radius or Durchmesser around its circle. `null` without points. */
export function markupBounds(m: Pick<Markup, 'art' | 'punkte' | 'abzuege'>): PageRect | null {
  const pts: Point[] = [...m.punkte, ...(m.abzuege ?? []).flatMap((d) => d.punkte)];
  if (isCircleKind(m.art)) {
    const c = circleOf(m);
    if (c.ok) pts.push({ x: c.mitte.x - c.radius, y: c.mitte.y - c.radius }, { x: c.mitte.x + c.radius, y: c.mitte.y + c.radius });
  }
  return boxOf(pts);
}

/** Where a comment stands on its page: the box around its passage's rectangles, or its point. `null` when it has neither. */
export function commentBounds(c: Pick<TextComment, 'rechtecke' | 'punkt'>): PageRect | null {
  const pts = c.rechtecke.flatMap((r) => [
    { x: r.x0, y: r.y0 },
    { x: r.x1, y: r.y1 },
  ]);
  if (c.punkt) pts.push(c.punkt);
  return boxOf(pts);
}

/** The smallest piece of a page a picture shows (points), so a single point has its surroundings. */
export const CROP_MIN_WIDTH = 160;
export const CROP_MIN_HEIGHT = 120;
/** The margin around the place: a fifth of its size, at least this many points. */
export const CROP_MIN_MARGIN = 24;

/**
 * The piece of the page a picture of `bounds` shows (page units): the place with a margin (a fifth of its width and
 * height, at least 24 points), grown to at least 160 × 120 points around its middle, and kept on the page `page`
 * (`[x0, y0, x1, y1]`, the page's box): shifted inside where it reaches over an edge, cut where the page is smaller.
 */
export function cropAround(bounds: PageRect, page: readonly [number, number, number, number]): PageRect {
  const w = Math.abs(bounds.x1 - bounds.x0);
  const h = Math.abs(bounds.y1 - bounds.y0);
  const mx = Math.max(CROP_MIN_MARGIN, w / 5);
  const my = Math.max(CROP_MIN_MARGIN, h / 5);
  const cx = (bounds.x0 + bounds.x1) / 2;
  const cy = (bounds.y0 + bounds.y1) / 2;
  const half = (size: number, min: number) => Math.max(size, min) / 2;
  const along = (centre: number, halfSize: number, lo: number, hi: number): [number, number] => {
    let a = centre - halfSize;
    let b = centre + halfSize;
    if (b - a >= hi - lo) return [lo, hi];
    if (a < lo) [a, b] = [lo, lo + (b - a)];
    if (b > hi) [a, b] = [hi - (b - a), hi];
    return [a, b];
  };
  const [px0, py0, px1, py1] = [Math.min(page[0], page[2]), Math.min(page[1], page[3]), Math.max(page[0], page[2]), Math.max(page[1], page[3])];
  const [x0, x1] = along(cx, half(w + 2 * mx, CROP_MIN_WIDTH), px0, px1);
  const [y0, y1] = along(cy, half(h + 2 * my, CROP_MIN_HEIGHT), py0, py1);
  return { x0, y0, x1, y1 };
}

/** A rectangle in a picture as fractions of its width and height (0…1), from its top left corner. */
export interface PictureFrame {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Where `place` lies in the picture of `crop`, as fractions from the picture's top left: both rectangles in the
 * picture's own coordinates (pixels or points of the drawn view, y down), in any corner order. Clamped to the picture.
 */
export function pictureFrame(crop: PageRect, place: PageRect): PictureFrame {
  const cx0 = Math.min(crop.x0, crop.x1);
  const cy0 = Math.min(crop.y0, crop.y1);
  const cw = Math.abs(crop.x1 - crop.x0) || 1;
  const ch = Math.abs(crop.y1 - crop.y0) || 1;
  const f = (v: number) => Math.max(0, Math.min(1, v));
  return {
    x0: f((Math.min(place.x0, place.x1) - cx0) / cw),
    y0: f((Math.min(place.y0, place.y1) - cy0) / ch),
    x1: f((Math.max(place.x0, place.x1) - cx0) / cw),
    y1: f((Math.max(place.y0, place.y1) - cy0) / ch),
  };
}

/** A picture wider than this (width ÷ height) stands above its entry's text across the page; a narrower one at its left. */
export const REPORT_WIDE_ASPECT = 2.4;
/** The longer side of a picture in pixels: beside the text, and across the page. */
export const REPORT_PICTURE_PIXELS = 640;
export const REPORT_WIDE_PIXELS = 1100;
/** At most this many pixels per point of the page (288 dpi), so a small place is not drawn larger than useful. */
export const REPORT_MAX_SCALE = 4;

/**
 * The size in pixels a picture of a piece `width` × `height` points is drawn at, and its scale (pixels per point): its
 * longer side 640 pixels (1100 for a wide one, which stands across the page), never more than 4 pixels per point. A
 * picture beside the text is 176 points wide in the report, so 640 pixels give about 260 dpi on paper.
 */
export function reportPictureSize(width: number, height: number): { width: number; height: number; scale: number } {
  const wide = width / Math.max(height, 1e-9) > REPORT_WIDE_ASPECT;
  const side = wide ? REPORT_WIDE_PIXELS : REPORT_PICTURE_PIXELS;
  const scale = Math.min(side / Math.max(width, height, 1e-9), REPORT_MAX_SCALE);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)), scale };
}

/* ---------- the report as plain entries ---------- */

/** The picture of an entry's place: a JPEG (grey or RGB, as a canvas gives it) and where the place is in it. */
export interface ReportPicture {
  jpeg: Uint8Array;
  frame?: PictureFrame | null;
}

/** One field of an entry: its label and its value in words; `strong` sets the value bold (a missing value). */
export interface ReportField {
  label: string;
  value: string;
  strong?: boolean;
}

export interface ReportEntry {
  /** The number before the title („3“). */
  number: string;
  title: string;
  /** The kind and page in words („Fläche · Seite 1“). */
  kind: string;
  fields: ReportField[];
  picture?: ReportPicture | null;
}

/** The sums at the end of a report of markings. */
export interface ReportSums {
  heading: string;
  intro: string;
  groups: readonly GroupSum[];
  /** Grouped by OZ with an LV at hand: Kurztext and the position's unit are said. */
  withLv: boolean;
  /** The head of the group column („Betreff“); missing: „LV-Position“. */
  groupHead?: string;
}

export interface ReportInput {
  /** „Bericht Markierungen“: the title of every page and of the document. */
  title: string;
  fileName: string;
  /** The day of the report, `YYYY-MM-DD` (passed in, never read from a clock). */
  day: string;
  /** The filter in words, with the count. */
  filter: string;
  /** Further lines of the head („Hinweis“). */
  notes?: readonly string[];
  entries: readonly ReportEntry[];
  /** Pictures were asked for: an entry without one says „kein Bildausschnitt“. */
  pictures?: boolean;
  sums?: ReportSums | null;
}

export interface ReportResult {
  bytes: Uint8Array;
  pages: number;
}

/** A missing text in a field. */
const NONE = '–';

/** The proposed name of a report: never the PDF's own name. */
export function reportFileName(pdfName: string, kind: 'markierungen' | 'kommentare'): string {
  return `${pdfName.replace(/\.pdf$/i, '')}_Bericht_${kind === 'markierungen' ? 'Markierungen' : 'Kommentare'}.pdf`;
}

const count = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/**
 * The filter of the list „Markierungen“ in words, with the count: „alle Markierungen (13)“, or „Ebene „Boden“: 5 von
 * 13 Markierungen“ (`layer` `''`: the markings without a layer; `null`: no filter).
 */
export function markingFilterWords(layer: string | null, shown: number, all: number): string {
  if (layer === null) return `alle Markierungen (${all})`;
  return `${layer === '' ? 'ohne Ebene' : `Ebene „${layer}“`}: ${shown} von ${count(all, 'Markierung', 'Markierungen')}`;
}

/** The filter of „Kommentare“ in words: „alle Kommentare (7)“, or „Status „offen“: 3 von 7 Kommentaren“. */
export function commentFilterWords(filter: CommentFilter, shown: number, all: number): string {
  if (filter === 'alle') return `alle Kommentare (${all})`;
  return `Status „${filter}“: ${shown} von ${count(all, 'Kommentar', 'Kommentaren')}`;
}

/**
 * The entries of a report of markings, one per row in the order given: Betreff, kind and page; the value with its unit
 * or „ohne Wert“ and why; the Rechenweg; for a wall area or a volume the measurement it comes from; the height and,
 * where the measurement counts, what the height makes of it; Raum, Ebene, the note; the planner's own columns, a
 * formula with its Rechenweg or why it has no value. No LV-Position and no Status (PF, 13 Dec 2026).
 */
export function markingReportEntries(rows: readonly MarkupRow[], columns: readonly MarkupColumn[] = []): ReportEntry[] {
  const cells = columnTable(rows, columns);
  return rows.map((z, i) => {
    const fields: ReportField[] = [];
    if (isMeasuringKind(z.art)) {
      const word = z.menge ? QUANTITY_WORD[z.menge] : KIND_WORD[z.art];
      const value = rowValueText(z);
      if (value) fields.push({ label: 'Messung', value: `${word}: ${value}` });
      else {
        fields.push({ label: 'Messung', value: `${word}: ohne Wert`, strong: true });
        fields.push({ label: 'Grund', value: z.grund ?? 'kein Grund genannt' });
      }
      if (z.formel) fields.push({ label: 'Rechenweg', value: z.formel });
      if ((z.menge === 'wandflaeche' || z.menge === 'volumen') && z.grundmass) {
        const measured = rowValueText(z.grundmass);
        fields.push({ label: 'Gemessen', value: `${z.menge === 'volumen' ? 'Fläche' : 'Länge'}: ${measured ?? `ohne Wert, ${z.grundmass.grund ?? 'kein Grund genannt'}`}`, strong: measured === null });
      }
      if (z.hoehe !== null) fields.push({ label: 'Höhe', value: metresText(z.hoehe) });
      // the measurement counts and a height is given: what the height makes of it stands beside it
      if (z.hoehe !== null && z.abgeleitet && z.menge !== 'wandflaeche' && z.menge !== 'volumen') {
        const derived = rowValueText(z.abgeleitet);
        fields.push({ label: z.art === 'flaeche' ? 'Volumen' : 'Wandfläche', value: derived ?? `ohne Wert, ${z.abgeleitet.grund ?? 'kein Grund genannt'}`, strong: derived === null });
      }
    } else fields.push({ label: 'Messung', value: z.formel || `${KIND_WORD[z.art]}, keine Menge` });
    fields.push({ label: 'Raum', value: z.raum || NONE });
    fields.push({ label: 'Ebene', value: z.ebene || NONE });
    if (z.notiz.trim() !== '') fields.push({ label: 'Notiz', value: z.notiz.trim() });
    columns.forEach((c, k) => {
      const cell = cells[i]?.[k];
      // a marking that measures nothing (a Text, a Wolke) has no formula to fill: its empty columns are left out
      if (!cell || (!isMeasuringKind(z.art) && cell.wert === null)) return;
      const label = c.einheit?.trim() ? `${c.name} (${c.einheit.trim()})` : c.name;
      const text = cellText(cell);
      if (cell.art === 'formel') fields.push(text === null ? { label, value: `ohne Wert: ${cell.grund ?? 'kein Grund genannt'}`, strong: true } : { label, value: cell.formel || text });
      else fields.push({ label, value: text ?? NONE });
    });
    return { number: String(i + 1), title: z.bezeichnung.trim() || KIND_WORD[z.art], kind: `${KIND_WORD[z.art]} · Seite ${z.seite}`, fields };
  });
}

/** One reply in words: „JA, 09.12.2026: Text“ (without initials: „09.12.2026: Text“). */
const replyWords = (r: TextComment['antworten'][number]): string => `${[r.kuerzel, germanDate(r.datum)].filter((x) => x !== '').join(', ')}: ${r.text}`;

/** The entries of a report of comments, in the order given: number, title, kind and page, quote, text, initials, date, status, replies. */
export function commentReportEntries(comments: readonly TextComment[]): ReportEntry[] {
  return comments.map((c) => {
    const fields: ReportField[] = [];
    if (c.zitat.trim() !== '') fields.push({ label: 'Zitat', value: `„${c.zitat.trim()}“` });
    fields.push({ label: 'Text', value: c.text.trim() || NONE });
    fields.push({ label: 'Kürzel', value: c.kuerzel || NONE });
    fields.push({ label: 'Datum', value: germanDate(c.datum) || NONE });
    fields.push({ label: 'Status', value: c.status });
    if (c.antworten.length === 0) fields.push({ label: 'Antworten', value: 'keine' });
    for (const [i, r] of c.antworten.entries()) fields.push({ label: i === 0 ? 'Antworten' : '', value: replyWords(r) });
    return { number: String(c.nummer), title: c.titel.trim() || COMMENT_KIND_WORD[c.art], kind: `${COMMENT_KIND_WORD[c.art]} · Seite ${c.seite}`, fields };
  });
}

export interface MarkingReportInput {
  fileName: string;
  /** `YYYY-MM-DD`. */
  day: string;
  /** The filter in words (`markingFilterWords`). */
  filter: string;
  /** The rows the list shows, in its order. */
  rows: readonly MarkupRow[];
  columns?: readonly MarkupColumn[];
  /** The picture of each marking by its id; absent: a report without pictures (its head should say why, `notes`). */
  pictures?: ReadonlyMap<string, ReportPicture | null> | null;
  notes?: readonly string[];
}

/** The report of markings: the entries, then the sums per Betreff of the same rows. */
export function markingReport(input: MarkingReportInput): ReportResult {
  const entries = markingReportEntries(input.rows, input.columns ?? []).map((e, i) => ({ ...e, picture: input.pictures?.get((input.rows[i] as MarkupRow).id) ?? null }));
  const counted = input.rows.filter((z) => isQuantityKind(z.art));
  return reportPdf({
    title: 'Bericht Markierungen',
    fileName: input.fileName,
    day: input.day,
    filter: input.filter,
    ...(input.notes ? { notes: input.notes } : {}),
    entries,
    pictures: !!input.pictures,
    sums: {
      heading: 'Summen je Betreff',
      intro:
        counted.length === 0
          ? 'Keine Markierung im Bericht hat eine Menge, die summiert wird (Länge, Polylinie, Fläche, Umfang, Zählen).'
          : 'Wie in „Summen“: die Menge jeder Messung im Bericht, gruppiert nach Betreff. Addiert werden nur gleiche Einheiten; eine Messung ohne Wert wird gezählt, nie als 0 addiert.',
      groups: groupSums(input.rows, 'betreff'),
      withLv: false,
      groupHead: 'Betreff',
    },
  });
}

export interface CommentReportInput {
  fileName: string;
  day: string;
  filter: string;
  /** The comments the list shows, in its order. */
  comments: readonly TextComment[];
  pictures?: ReadonlyMap<string, ReportPicture | null> | null;
  notes?: readonly string[];
}

/** The report of comments. */
export function commentReport(input: CommentReportInput): ReportResult {
  const entries = commentReportEntries(input.comments).map((e, i) => ({ ...e, picture: input.pictures?.get((input.comments[i] as TextComment).id) ?? null }));
  return reportPdf({ title: 'Bericht Kommentare', fileName: input.fileName, day: input.day, filter: input.filter, ...(input.notes ? { notes: input.notes } : {}), entries, pictures: !!input.pictures });
}

/* ---------- laying out the pages ---------- */

const LEFT = 56;
const RIGHT = 540;
/** The first baseline under a page's head line, and the last baseline above its foot line. */
const TOP = 106;
const LIMIT = 780;
/** A picture beside the text, and one across the page (points). */
const PICTURE_WIDTH = 176;
const PICTURE_HEIGHT = 132;
const WIDE_HEIGHT = 150;
const GAP = 12;
/** How far the dotted frame stands off the place, in points of the report. */
const FRAME_PAD = 4;

interface TextLine {
  x: number;
  /** The baseline from the top of the text block. */
  y: number;
  text: string;
  size: number;
  bold: boolean;
  muted: boolean;
}

/** An entry's text at `x`, `width` points wide: the number and title, the kind, then the fields with their labels. */
function entryText(e: ReportEntry, x: number, width: number, withPictureNote: boolean): { lines: TextLine[]; height: number } {
  const lines: TextLine[] = [];
  let h = 0;
  const add = (lx: number, text: string, size: number, lineHeight: number, bold: boolean, muted: boolean) => {
    lines.push({ x: lx, y: h + lineHeight - 3, text, size, bold, muted });
    h += lineHeight;
  };
  // the number in a column of its own before the title
  const numberWidth = Math.max(22, textWidth(e.number, true, 10) + 8);
  lines.push({ x, y: 10, text: e.number, size: 10, bold: true, muted: false });
  for (const l of wrapPlain(e.title, width - numberWidth, true, 10)) add(x + numberWidth, l, 10, 13, true, false);
  for (const l of wrapPlain(e.kind, width, false, 8)) add(x, l, 8, 11, false, true);
  h += 3;
  const labelWidth = width > 350 ? 78 : 64;
  const fields = withPictureNote ? [...e.fields, { label: 'Bild', value: 'kein Bildausschnitt' }] : e.fields;
  for (const f of fields) {
    const top = h;
    for (const l of wrapPlain(f.value, width - labelWidth, f.strong === true, 9)) add(x + labelWidth, l, 9, 11.5, f.strong === true, false);
    // a long label (a column's name) wraps in its own column, at most three lines
    const labels = f.label === '' ? [] : wrapPlain(f.label, labelWidth - 6, false, 8);
    const shown = labels.length > 3 ? [...labels.slice(0, 2), fit(labels.slice(2).join(' '), labelWidth - 6, false, 8)] : labels;
    for (const [k, l] of shown.entries()) lines.push({ x, y: top + (k + 1) * 11.5 - 3, text: l, size: 8, bold: false, muted: true });
    h = Math.max(h, top + shown.length * 11.5) + 1.5;
  }
  // in reading order: a label after the first line of its value, both on one baseline
  lines.sort((a, b) => a.y - b.y);
  return { lines, height: h };
}

/** The size a picture takes in the report (points) and whether it stands across the page. */
function pictureBox(e: ReportEntry): { w: number; h: number; wide: boolean } | null {
  const frame = e.picture ? jpegFrame(e.picture.jpeg) : null;
  if (!frame || (frame.components !== 1 && frame.components !== 3)) return null;
  const wide = frame.width / frame.height > REPORT_WIDE_ASPECT;
  const s = wide ? Math.min((RIGHT - LEFT) / frame.width, WIDE_HEIGHT / frame.height) : Math.min(PICTURE_WIDTH / frame.width, PICTURE_HEIGHT / frame.height);
  return { w: frame.width * s, h: frame.height * s, wide };
}

function drawPicture(page: Page, x: number, top: number, box: { w: number; h: number }, picture: ReportPicture): void {
  page.image(x, top, box.w, box.h, { jpeg: picture.jpeg });
  const edge = (x1: number, y1: number, x2: number, y2: number) => page.line(x1, y1, x2, y2, { width: 0.4 });
  edge(x, top, x + box.w, top);
  edge(x + box.w, top, x + box.w, top + box.h);
  edge(x + box.w, top + box.h, x, top + box.h);
  edge(x, top + box.h, x, top);
  const f = picture.frame;
  // a place that is one point (a Text, a Stempel) is the picture's middle: a frame around it would only hide what stands there
  if (!f || (f.x1 - f.x0 < 0.01 && f.y1 - f.y0 < 0.01)) return;
  const fx0 = Math.max(x + 1, x + f.x0 * box.w - FRAME_PAD);
  const fy0 = Math.max(top + 1, top + f.y0 * box.h - FRAME_PAD);
  const fx1 = Math.min(x + box.w - 1, x + f.x1 * box.w + FRAME_PAD);
  const fy1 = Math.min(top + box.h - 1, top + f.y1 * box.h + FRAME_PAD);
  const dotted = (x1: number, y1: number, x2: number, y2: number) => page.line(x1, y1, x2, y2, { dashed: true, width: 1.2 });
  dotted(fx0, fy0, fx1, fy0);
  dotted(fx1, fy0, fx1, fy1);
  dotted(fx1, fy1, fx0, fy1);
  dotted(fx0, fy1, fx0, fy0);
}

/** Columns of the sums table (points): the group, the sum's right edge, the counts' right edges, the text. */
const SUM_NAME_WIDTH = 96;
const SUM_QUANTITY_RIGHT = 236;
const SUM_COUNT_RIGHT = 286;
const SUM_MISSING_RIGHT = 334;
const SUM_TEXT_X = 346;

/** The report as a PDF: A4 portrait, the head on the first page, a block per entry, the sums, „Seite n von m“ on each page. */
export function reportPdf(input: ReportInput): ReportResult {
  const pages: Page[] = [];
  let page = new Page(0);
  let y = TOP;
  const day = germanDate(input.day);

  const newPage = () => {
    page = new Page(pages.length + 1);
    pages.push(page);
    page.text(PAGE_WIDTH / 2, 60, input.title, { bold: true, size: 9, align: 'center' });
    const right = `Stand ${day}`;
    page.text(RIGHT, 80, right, { size: 8.5, align: 'right' });
    page.text(LEFT, 80, fit(input.fileName, RIGHT - LEFT - textWidth(right, false, 8.5) - 16, true, 8.5), { bold: true, size: 8.5 });
    page.line(LEFT, 86, RIGHT, 86, { width: 0.8 });
    y = TOP;
  };

  // the head
  newPage();
  page.text(LEFT, y + 6, input.title, { bold: true, size: 14 });
  y += 26;
  const headX = LEFT + 70;
  const head: [string, string][] = [['Datei', input.fileName], ['Datum', day], ['Filter', input.filter], ['Einträge', String(input.entries.length)], ...(input.notes ?? []).map((n): [string, string] => ['Hinweis', n])];
  for (const [label, value] of head) {
    const lines = wrapPlain(value, RIGHT - headX, false, 9);
    page.text(LEFT, y, label, { size: 8, muted: true });
    for (const [i, l] of lines.entries()) page.text(headX, y + i * 11.5, l, { size: 9 });
    y += lines.length * 11.5 + 2;
  }
  y += 4;
  page.line(LEFT, y, RIGHT, y, { width: 0.6 });
  y += 18;

  // the entries
  if (input.entries.length === 0) {
    page.text(LEFT, y, 'Keine Einträge.', { size: 9 });
    y += 20;
  }
  for (const e of input.entries) {
    const box = pictureBox(e);
    const note = input.pictures === true && box === null;
    const side = box !== null && !box.wide;
    const text = side ? entryText(e, LEFT + PICTURE_WIDTH + GAP, RIGHT - LEFT - PICTURE_WIDTH - GAP, note) : entryText(e, LEFT, RIGHT - LEFT, note);
    // the block from the top of its picture or first line to the baseline of its last line
    const height = side ? Math.max((box as { h: number }).h, text.height) : (box ? box.h + 10 : 0) + text.height;
    const top = y - 10;
    if (top + height > LIMIT && y > TOP) newPage();
    const start = y - 10;
    if (start + height <= LIMIT) {
      if (box && e.picture) drawPicture(page, LEFT, start, box, e.picture);
      const textTop = side || !box ? start : start + box.h + 10;
      for (const l of text.lines) page.text(l.x, textTop + l.y, l.text, { size: l.size, bold: l.bold, muted: l.muted });
      y = start + height + 10;
    } else {
      // longer than a page: the picture above, the text across the page and on to the next pages
      let at = start;
      if (box && e.picture) {
        const across = box.wide ? box : { w: box.w, h: box.h, wide: false };
        drawPicture(page, LEFT, at, across, e.picture);
        at += across.h + 10;
      }
      const flow = entryText(e, LEFT, RIGHT - LEFT, note);
      let base = at;
      for (const l of flow.lines) {
        if (base + l.y > LIMIT) {
          newPage();
          page.text(LEFT, y, fit(`${e.number}   ${e.title} (Fortsetzung)`, RIGHT - LEFT, true, 9), { bold: true, size: 9 });
          base = y + 16 - l.y + 8.5;
        }
        page.text(l.x, base + l.y, l.text, { size: l.size, bold: l.bold, muted: l.muted });
        y = base + l.y + 10;
      }
    }
    page.line(LEFT, y, RIGHT, y, { width: 0.3 });
    y += 22;
  }

  // the sums
  const sums = input.sums;
  if (sums) {
    const intro = wrapPlain(sums.intro, RIGHT - LEFT, false, 8);
    const tableHead = () => {
      page.text(LEFT, y, sums.groupHead ?? 'LV-Position', { size: 7.5, muted: true });
      page.text(SUM_QUANTITY_RIGHT, y, 'Menge', { size: 7.5, muted: true, align: 'right' });
      page.text(SUM_COUNT_RIGHT, y, 'Messungen', { size: 7.5, muted: true, align: 'right' });
      page.text(SUM_MISSING_RIGHT, y, 'ohne Wert', { size: 7.5, muted: true, align: 'right' });
      page.text(SUM_TEXT_X, y, 'Rechenweg, Hinweis', { size: 7.5, muted: true });
      page.line(LEFT, y + 5, RIGHT, y + 5, { width: 0.6 });
      y += 18;
    };
    const rows = sums.groups.map((g) => {
      const name = wrapPlain(g.name, SUM_NAME_WIDTH, true, 9);
      const words = [
        ...(sums.withLv && g.lv?.gefunden ? [`Kurztext: ${g.lv.kurztext || NONE}`, `Einheit im LV: ${g.lv.einheit || NONE}`] : []),
        g.formel,
        g.grund ?? '',
        g.lv?.hinweis ?? '',
      ].filter((x) => x !== '');
      const text = words.flatMap((w) => wrapPlain(w, RIGHT - SUM_TEXT_X, false, 8));
      return { g, name, text, height: Math.max(name.length * 11.5, text.length * 10) + 6 };
    });
    // the whole table on one page when it fits on one, else at least its head and first row
    const whole = 24 + intro.length * 10 + 18 + rows.reduce((s, r) => s + r.height + 6, 0);
    const first = rows[0]?.height ?? 0;
    if ((y + whole > LIMIT && whole <= LIMIT - TOP) || y + 24 + intro.length * 10 + 18 + first > LIMIT) newPage();
    page.text(LEFT, y, sums.heading, { bold: true, size: 11 });
    y += 16;
    for (const l of intro) {
      page.text(LEFT, y, l, { size: 8, muted: true });
      y += 10;
    }
    y += 8;
    if (rows.length > 0) tableHead();
    for (const r of rows) {
      if (y + r.height - 10 > LIMIT) {
        newPage();
        page.text(LEFT, y, `${sums.heading} (Fortsetzung)`, { bold: true, size: 9 });
        y += 18;
        tableHead();
      }
      const quantity = groupSumText(r.g);
      for (const [i, l] of r.name.entries()) page.text(LEFT, y + i * 11.5, l, { bold: true, size: 9 });
      page.text(SUM_QUANTITY_RIGHT, y, quantity ?? 'keine Summe', { bold: true, size: 9, align: 'right' });
      page.text(SUM_COUNT_RIGHT, y, String(r.g.messungen), { size: 9, align: 'right' });
      page.text(SUM_MISSING_RIGHT, y, String(r.g.ohneWert), { size: 9, bold: r.g.ohneWert > 0, align: 'right' });
      for (const [i, l] of r.text.entries()) page.text(SUM_TEXT_X, y + i * 10, l, { size: 8 });
      y += r.height;
      page.line(LEFT, y - 8, RIGHT, y - 8, { width: 0.3 });
      y += 6;
    }
  }

  for (const sheet of pages) {
    sheet.line(LEFT, 794, RIGHT, 794, { width: 0.8 });
    sheet.text(LEFT, 810, input.title, { size: 8, muted: true });
    sheet.text(RIGHT, 810, `${day} · Seite ${sheet.number} von ${pages.length}`, { bold: true, size: 8, align: 'right' });
  }
  return { bytes: render(pages, { title: plainText(`${input.title} ${input.fileName}`), producer: 'PDF-Werkzeug' }), pages: pages.length };
}
