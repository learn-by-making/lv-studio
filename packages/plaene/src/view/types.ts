import type { Message } from '@lv-studio/wandler';

/**
 * The render model of one PDF page — what the app draws as SVG and what the
 * measuring works on. Every coordinate is in the page's default user space
 * (PDF points, y upwards, origin where the page's own coordinates put it),
 * with the current transformation matrix already applied. Rotation and the
 * MediaBox offset are *not* applied to coordinates; `ansichtsMatrix()` gives
 * the one transform the viewer needs.
 */

/** `[a b c d e f]` as in PDF: x' = a·x + c·y + e, y' = b·x + d·y + f. */
export type Matrix = [number, number, number, number, number, number];

export interface Point {
  x: number;
  y: number;
}

export type Segment =
  | { art: 'linie'; von: Point; bis: Point }
  /** A cubic Bézier, control points exact as written (after the CTM). */
  | { art: 'kurve'; von: Point; k1: Point; k2: Point; bis: Point };

export interface Subpath {
  start: Point;
  segmente: Segment[];
  /** Closed by `h`, `s`, `b`, `b*` or `re` — not by a fill alone. */
  geschlossen: boolean;
}

export interface Colour {
  raum: 'grau' | 'rgb' | 'cmyk' | 'unbekannt';
  werte: number[];
  /** CSS colour for the viewer; `null` when the colour space is not read. */
  css: string | null;
}

export interface Frame {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Path {
  /** 1-based in drawing order on this page — the number a formula names. */
  id: number;
  teilpfade: Subpath[];
  strich: boolean;
  fuellung: boolean;
  fuellregel: 'nonzero' | 'evenodd' | null;
  /** Line width in page units (width × √|det CTM|). */
  linienbreite: number;
  strichfarbe: Colour | null;
  fuellfarbe: Colour | null;
  /** Dash array in page units, `null` for a solid line. */
  strichelung: number[] | null;
  rahmen: Frame;
  /** The block (form XObject instance) the path was drawn in, if any. */
  block: number | null;
}

export interface PlanTextRun {
  id: number;
  /** Origin of the first glyph in page units. */
  x: number;
  y: number;
  text: string;
  /** Font resource name (`F1`). */
  schrift: string;
  /** The font's `/BaseFont` (`ABCDEF+Arial-BoldMT`), `null` when it has none. */
  basisSchrift: string | null;
  /** Font size in page units (Tf size × text and graphics scaling). */
  groesse: number;
  /** Baseline angle in degrees, counter-clockwise. */
  winkel: number;
  /** Advance in page units when the font has widths, else `null`. */
  breite: number | null;
  kodierung: 'ToUnicode' | 'WinAnsiEncoding' | 'Differences' | 'ASCII';
  block: number | null;
}

/** Text the page holds but that cannot be read honestly. */
export interface UnreadableText {
  x: number;
  y: number;
  schrift: string;
  grund: string;
}

export interface RasterImage {
  id: number;
  /** XObject resource name, or `inline`. */
  name: string;
  /** The four corners of the image's unit square after the CTM. */
  ecken: [Point, Point, Point, Point];
  rahmen: Frame;
  breitePx: number | null;
  hoehePx: number | null;
  hinweis: 'Rasterbild, nicht messbar';
  block: number | null;
}

/** One use of a form XObject (a „Block" in CAD terms). */
export interface PlanBlockInstance {
  id: number;
  /** Resource name (`BA`). */
  name: string;
  /** Indirect object number of the XObject, when it is one. */
  objekt: number | null;
  /** CTM at the `Do`, including the form's `/Matrix`. */
  matrix: Matrix;
  /** Nesting depth (1 = called from the page). */
  tiefe: number;
  /** Enclosing block, for nested forms. */
  eltern: number | null;
}

export interface PageModel {
  /** 1-based page number. */
  seite: number;
  /** MediaBox as `[x0 y0 x1 y1]`. */
  mediaBox: [number, number, number, number];
  /** CropBox if given, else the MediaBox. */
  sichtbar: [number, number, number, number];
  breite: number;
  hoehe: number;
  /** `/Rotate`, normalised to 0, 90, 180 or 270. */
  drehung: 0 | 90 | 180 | 270;
  /** Length of one page unit in metres on paper (1/72 inch × `/UserUnit`). */
  einheitMeter: number;
  pfade: Path[];
  texte: PlanTextRun[];
  unlesbareTexte: UnreadableText[];
  bilder: RasterImage[];
  bloecke: PlanBlockInstance[];
  /** Operators read but not carried out, with their count. Never empty silently. */
  nichtAusgewertet: Record<string, number>;
  bericht: Message[];
}
