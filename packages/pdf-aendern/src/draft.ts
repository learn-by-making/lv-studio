/**
 * What this package writes into an existing PDF, as plain data: one annotation per draft, in page units
 * (PDF points, default user space, y up — the units of the PDF tool's vector model). The package knows no
 * markings and no comments; whoever hands in a draft has said in it what is to be drawn and written. So
 * the mapping marking → annotation stays with the markings (`@lv-studio/plaene`), and this is the one place
 * that turns plain data into PDF objects.
 *
 * Every key a draft becomes is taken from ISO 32000-1 (the tables named at each dictionary in
 * `write.ts`), never from memory; the tests read each written file back with pdf.js.
 */

export interface PagePoint {
  x: number;
  y: number;
}

/** A rectangle of a page: left, bottom, right, top. */
export interface PageBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A colour as three numbers 0…1 (DeviceRGB). */
export type Rgb = readonly [number, number, number];

/**
 * The annotation types this package writes (ISO 32000-1, Table 169: the value of `Subtype`). Reading
 * knows more (`@lv-studio/plaene`'s reader of pdf.js's annotations).
 */
export type AnnotationSubtype = 'Text' | 'FreeText' | 'Line' | 'PolyLine' | 'Polygon' | 'Square' | 'Circle' | 'Highlight' | 'Underline' | 'StrikeOut' | 'Stamp';

export const ANNOTATION_SUBTYPES: readonly AnnotationSubtype[] = ['Text', 'FreeText', 'Line', 'PolyLine', 'Polygon', 'Square', 'Circle', 'Highlight', 'Underline', 'StrikeOut', 'Stamp'];

/** How a line is drawn: its colour, its width in points and its dashes (empty: solid). */
export interface StrokeLook {
  colour: Rgb;
  width: number;
  dash: readonly number[];
}

/** Text drawn into the appearance: its lines (the first one bold when `boldFirst`), the size in points. */
export interface DraftText {
  lines: readonly string[];
  size: number;
  boldFirst?: boolean;
  /** A frame around the text (a Stempel, a Legende's box). */
  frame?: boolean;
}

export interface PdfAnnotationDraft {
  /**
   * The annotation's name (`NM`, ISO 32000-1 Table 164): unique among the annotations of its page. The PDF
   * tool writes its own as `lvstudio:` and the id of the marking or comment, so it knows them again.
   */
  name: string;
  /** 1, 2, … */
  page: number;
  subtype: AnnotationSubtype;
  /** The text of the annotation (`Contents`): lines, joined by a CARRIAGE RETURN as the specification asks for paragraphs. */
  contents: readonly string[];
  /** Who wrote it (`T`); `''`: nobody named, and no `T` is written (never made up). */
  author: string;
  /** A short subject (`Subj`, Table 170): the kind in words („Länge“, „Hervorheben“). */
  subject: string;
  /** The day, `YYYY-MM-DD` (`CreationDate` and `M`); passed in, never read from a clock here. */
  day: string;
  stroke: StrokeLook;
  /**
   * The geometry: Line two points; PolyLine two or more; Polygon three or more; Text and Stamp and a plain
   * FreeText one point (where it stands: a note's middle, a text's left middle, a stamp's middle); Square and
   * Circle none (their `box`).
   */
  points: readonly PagePoint[];
  /** Square, Circle: the rectangle the shape is inscribed in. */
  box?: PageBox;
  /** Highlight, Underline, StrikeOut: one rectangle per line of text (written as `QuadPoints`). */
  boxes?: readonly PageBox[];
  /** A fill drawn into the appearance under the outline (an area), and its opacity 0…1. */
  fill?: { colour: Rgb; opacity: number };
  /** Outlines drawn into the appearance inside a Polygon (an area's deductions): a hole in the fill when `hole`, dashed when not. */
  inner?: readonly { points: readonly PagePoint[]; hole: boolean }[];
  /** Polygon: drawn as a revision cloud (`BE` with style C, `IT` PolygonCloud). */
  cloud?: boolean;
  /** A value written beside the drawing in the appearance („12,40 m“). */
  label?: { text: string; at: PagePoint };
  /** FreeText and Stamp: the text they show. */
  text?: DraftText;
  /** FreeText as a callout (a Legende): the arrow's tip; the text box stands at `points[0]`. */
  calloutTip?: PagePoint;
  /** In reply to the draft named so on the same page (`IRT` with `RT` R, Table 170). */
  replyTo?: string;
  /** Grouped with the draft named so on the same page (`IRT` with `RT` Group, Table 170): count marks of one marking. */
  groupWith?: string;
}

/** A day `YYYY-MM-DD` as a PDF date (ISO 32000-1, 7.9.4): „D:20261209“; `null` for anything else. */
export function pdfDate(day: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? `D:${m[1]}${m[2]}${m[3]}` : null;
}
