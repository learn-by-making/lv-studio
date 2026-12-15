import type { Rgb } from '@lv-studio/pdf-aendern';
import type { CommentStatus } from './comment.js';
import type { LineKind, MarkColour } from './markup.js';

/**
 * The look of markings and comments as numbers, for the annotations written into a PDF (PW8). A PDF needs a colour
 * as three numbers and a dashed line as a dash array; on screen the layout draws each palette name with its token
 * (`data-plan-colour`, `data-plan-line`) and the code holds no colour. **This is the one place outside the layout
 * where concrete colours live** (a recorded exception of the design rules): the day values of the
 * skin „Standard“ (`apps/frame/src/skin-standard.css`), because a sheet stays light in the evening and a PDF leaves
 * the program. A change of those tokens is followed here by hand.
 */

const hex = (h: string): Rgb => {
  const n = Number.parseInt(h.slice(1), 16);
  const c = (v: number) => Math.round((v / 255) * 1000) / 1000;
  return [c((n >> 16) & 255), c((n >> 8) & 255), c(n & 255)];
};

/** A marking's colour by its palette name (`--fr-dokument-tinte`, `-erledigt`, `-offen`, `-leise`). */
export const PDF_MARK_COLOUR: Readonly<Record<MarkColour, Rgb>> = {
  tinte: hex('#25282b'),
  blau: hex('#3d6fa8'),
  rot: hex('#b3261e'),
  grau: hex('#6a6f74'),
};

/** A marking without a colour of its own: the markings' colour of the layout (`--fr-wahl-linie`, the same blue). */
export const PDF_MARKING_DEFAULT: Rgb = PDF_MARK_COLOUR.blau;
/** A marking with the status „Frage“ and no colour of its own (`--fr-fehlt`). */
export const PDF_QUESTION: Rgb = hex('#b3261e');
/** A comment by its status (`--fr-dokument-offen`, `--fr-dokument-erledigt`). */
export const PDF_COMMENT_COLOUR: Readonly<Record<CommentStatus, Rgb>> = { offen: hex('#b3261e'), erledigt: hex('#3d6fa8') };
/** The marker under highlighted text (`--fr-dokument-markierung`). */
export const PDF_HIGHLIGHT: Rgb = hex('#fbe9a6');
/** A note's sheet (`--fr-dokument-notiz`). */
export const PDF_NOTE: Rgb = hex('#fff8d6');

/** A line's dashes in points, by its name (the screen's `8 4` and `1.5 3.5` at the page's scale); solid = none. */
export const PDF_DASH: Readonly<Record<LineKind, readonly number[]>> = {
  durchgezogen: [],
  gestrichelt: [6, 3],
  gepunktet: [1, 2.5],
};

/** The width of a marking's line in points. */
export const PDF_LINE_WIDTH = 1.5;
/** How strongly an area is filled (the screen's 0.12). */
export const PDF_AREA_OPACITY = 0.12;
