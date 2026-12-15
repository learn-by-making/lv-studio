import type { PagePoint, PdfAnnotationDraft, StrokeLook } from '@lv-studio/pdf-aendern';
import type { Point } from '../view/types.js';
import { circleOf } from './circle.js';
import { COMMENT_KIND_WORD, type CommentKind, type TextComment } from './comment.js';
import type { MarkingState } from './history.js';
import { isMeasuringKind, KIND_WORD, type Markup, type MarkupKind, type MarkupRow, markupRow, metresText, QUANTITY_WORD, rowValueText, stampLine } from './markup.js';
import { PDF_AREA_OPACITY, PDF_COMMENT_COLOUR, PDF_DASH, PDF_HIGHLIGHT, PDF_LINE_WIDTH, PDF_MARK_COLOUR, PDF_MARKING_DEFAULT, PDF_NOTE } from './pdf-look.js';
import { regionsOf } from './region.js';
import { toolLegend } from './toolbox.js';

/**
 * „Als PDF mit Markierungen speichern“ (PW8): the markings and comments of one PDF as plain annotation drafts, which
 * `@lv-studio/pdf-aendern` writes into a new copy of the PDF. Pure: the author (the person's initials) and the day
 * are handed in, never read here.
 *
 * Which annotation each kind becomes (ISO 32000-1, Table 169), and what the text of each says:
 *
 * | Marking / comment | Annotation |
 * |---|---|
 * | Länge | Line |
 * | Polylinie, Winkel | PolyLine (a Winkel: leg, vertex, leg) |
 * | Fläche | Polygon; its deductions are part of its appearance (a hole, or dashed when measured over) and of its text |
 * | Umfang | Polygon without fill |
 * | Wolke | Polygon with the cloudy border effect (`BE` C, `IT` PolygonCloud) |
 * | Radius, Durchmesser | Circle around the circle measured; a circle that cannot be given: PolyLine through its points |
 * | Zählen | one Circle per mark, the marks after the first grouped with it (`IRT`, `RT` Group) |
 * | Text | FreeText |
 * | Legende | FreeText as a callout (`IT` FreeTextCallout, `CL` from the arrow's tip to the box) |
 * | Stempel | Stamp |
 * | Hervorheben, Unterstreichen, Durchstreichen | Highlight, Underline, StrikeOut over the passage's rectangles |
 * | Notiz | Text (a note) |
 * | Text (comment) | FreeText |
 * | a reply | Text in reply to its comment (`IRT`, `RT` R) |
 *
 * **The text of a measurement says its value**: the value with its unit, the formula in words (Rechenweg), the height,
 * Raum, Ebene and the note — and without a value „ohne Wert“ with the reason, never a zero (no OZ and no Status since
 * PF, 13 Dec 2026). No measure dictionary
 * (`/Measure`) is written: another program's own measuring is not ours to set. Every annotation is named
 * `lvstudio:` and the id of its marking or comment (a count mark after `#` its number, a reply after `/antwort-`), so
 * the tool knows its own annotations when it reads the PDF again (`ownAnnotationId`).
 */

export const OWN_ANNOTATION_PREFIX = 'lvstudio:';

export interface PdfExportOptions {
  /** The person's initials (Einstellungen); `''` when none are set: then no author is written. */
  author: string;
  /** Today, `YYYY-MM-DD`: the date of the markings (a comment and a stamp keep their own). */
  day: string;
}

export interface PdfExport {
  drafts: PdfAnnotationDraft[];
  /** How many markings and comments went into drafts. */
  markings: number;
  comments: number;
}

/** The id of the marking or comment an annotation of ours was written from (its `NM`), or `null` when it is not ours. */
export function ownAnnotationId(name: string | null | undefined): string | null {
  if (!name?.startsWith(OWN_ANNOTATION_PREFIX)) return null;
  const id = name.slice(OWN_ANNOTATION_PREFIX.length).split(/[#/]/)[0] ?? '';
  return id === '' ? null : id;
}

const pt = (p: Point): PagePoint => ({ x: p.x, y: p.y });

function markLook(m: Markup): StrokeLook {
  // no Status for now (PF): it no longer colours a marking, here as on the screen
  const colour = m.farbe ? PDF_MARK_COLOUR[m.farbe] : PDF_MARKING_DEFAULT;
  return { colour, width: PDF_LINE_WIDTH, dash: [...PDF_DASH[m.linie ?? 'durchgezogen']] };
}

/** The middle of a path along its length. */
function middleOf(pts: readonly Point[]): Point {
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) total += Math.hypot((pts[i] as Point).x - (pts[i - 1] as Point).x, (pts[i] as Point).y - (pts[i - 1] as Point).y);
  let rest = total / 2;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1] as Point;
    const b = pts[i] as Point;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l >= rest && l > 0) return { x: a.x + ((b.x - a.x) * rest) / l, y: a.y + ((b.y - a.y) * rest) / l };
    rest -= l;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

const centroid = (pts: readonly Point[]): Point => ({ x: pts.reduce((s, p) => s + p.x, 0) / (pts.length || 1), y: pts.reduce((s, p) => s + p.y, 0) / (pts.length || 1) });

/** The lines of a marking's text: Betreff, the value or why there is none, the Rechenweg, the height and what it makes, Raum, Ebene, the note. */
export function markingText(m: Markup, row: MarkupRow, legend: readonly string[] = []): string[] {
  const lines: string[] = [m.art === 'stempel' && m.stempel ? stampLine(m.stempel) : m.bezeichnung.trim() || KIND_WORD[m.art]];
  if (m.art === 'legende') lines.push(...legend);
  if (isMeasuringKind(m.art)) {
    const word = row.menge ? QUANTITY_WORD[row.menge] : KIND_WORD[m.art];
    const value = rowValueText(row);
    lines.push(value ? `${word}: ${value}` : `${word}: ohne Wert, ${row.grund ?? 'kein Grund genannt'}`);
    if (row.formel) lines.push(`Rechenweg: ${row.formel}`);
    // a wall area or a volume counts: the measurement itself stands beside it
    if ((row.menge === 'wandflaeche' || row.menge === 'volumen') && row.grundmass) {
      const measured = rowValueText(row.grundmass);
      lines.push(`${row.menge === 'volumen' ? 'Fläche' : 'Länge'}: ${measured ?? `ohne Wert, ${row.grundmass.grund ?? 'kein Grund genannt'}`}`);
    }
  }
  // the height, and what it makes of the measurement while the measurement counts
  if (row.hoehe !== null) {
    lines.push(`Höhe: ${metresText(row.hoehe)}`);
    if (row.abgeleitet && row.menge !== 'wandflaeche' && row.menge !== 'volumen') lines.push(`${m.art === 'flaeche' ? 'Volumen' : 'Wandfläche'}: ${rowValueText(row.abgeleitet) ?? `ohne Wert, ${row.abgeleitet.grund ?? 'kein Grund genannt'}`}`);
  }
  // no OZ and no Status (PF, 13 Dec 2026): not shown for now, so not written either
  if (row.raum) lines.push(`Raum: ${row.raum}`);
  if (row.ebene) lines.push(`Ebene: ${row.ebene}`);
  if (m.notiz.trim() !== '') lines.push(m.notiz.trim());
  return lines;
}

/** The value written on the plan beside a measurement („12,40 m“, „r = 1,25 m“, „Ø 2,50 m“), or none. */
function valueLabel(m: Markup, row: MarkupRow): string | null {
  const v = rowValueText(row);
  if (!v || m.art === 'zaehlen') return null;
  return m.art === 'radius' ? `r = ${v}` : m.art === 'durchmesser' ? `Ø ${v}` : v;
}

function markingDrafts(m: Markup, row: MarkupRow, state: MarkingState, o: PdfExportOptions): PdfAnnotationDraft[] {
  const pts = m.punkte;
  const legend = m.art === 'legende' && m.ausWerkzeugen ? toolLegend(state.markups, state.calibrations, m.seite, regionsOf(state)).map((e) => e.text) : [];
  const base = {
    name: `${OWN_ANNOTATION_PREFIX}${m.id}`,
    page: m.seite,
    contents: markingText(m, row, legend),
    author: m.art === 'stempel' && m.stempel?.kuerzel ? m.stempel.kuerzel : o.author,
    subject: KIND_WORD[m.art],
    day: m.art === 'stempel' && m.stempel ? m.stempel.datum : o.day,
    stroke: markLook(m),
  };
  const text = valueLabel(m, row);
  const at = (p: Point) => (text ? { label: { text, at: pt(p) } } : {});
  const kind: MarkupKind = m.art;
  switch (kind) {
    case 'strecke':
      return [{ ...base, subtype: 'Line', points: pts.slice(0, 2).map(pt), ...at(middleOf(pts)) }];
    case 'polylinie':
      return [{ ...base, subtype: 'PolyLine', points: pts.map(pt), ...at(middleOf(pts)) }];
    case 'winkel':
      return [{ ...base, subtype: 'PolyLine', points: pts.map(pt), ...at(pts[1] ?? centroid(pts)) }];
    case 'flaeche':
      return [
        {
          ...base,
          subtype: 'Polygon',
          points: pts.map(pt),
          fill: { colour: base.stroke.colour, opacity: PDF_AREA_OPACITY },
          inner: (m.abzuege ?? []).map((d) => ({ points: d.punkte.map(pt), hole: (d.modus ?? 'abziehen') === 'abziehen' })),
          ...at(centroid(pts)),
        },
      ];
    case 'umfang':
      return [{ ...base, subtype: 'Polygon', points: pts.map(pt), ...at(middleOf([...pts, pts[0] as Point])) }];
    case 'wolke':
      return [{ ...base, subtype: 'Polygon', points: pts.map(pt), cloud: true }];
    case 'radius':
    case 'durchmesser': {
      const c = circleOf(m);
      if (!c.ok) return [{ ...base, subtype: 'PolyLine', points: pts.map(pt) }];
      return [{ ...base, subtype: 'Circle', points: [], box: { x0: c.mitte.x - c.radius, y0: c.mitte.y - c.radius, x1: c.mitte.x + c.radius, y1: c.mitte.y + c.radius }, ...at(c.mitte) }];
    }
    case 'zaehlen':
      // one mark each, the later ones grouped with the first: the group shares the first one's text
      return pts.map((p, i) => ({
        ...base,
        ...(i > 0 ? { name: `${base.name}#${i + 1}`, groupWith: base.name } : {}),
        subtype: 'Circle' as const,
        points: [],
        box: { x0: p.x - 5, y0: p.y - 5, x1: p.x + 5, y1: p.y + 5 },
      }));
    case 'text':
      return [{ ...base, subtype: 'FreeText', points: pts.slice(0, 1).map(pt), text: { lines: [m.bezeichnung.trim() || KIND_WORD.text], size: 10 } }];
    case 'legende': {
      const [tip, box] = pts;
      const lines = m.ausWerkzeugen ? [...(m.bezeichnung.trim() ? [m.bezeichnung] : []), ...legend] : [m.bezeichnung, m.notiz].filter((x) => x.trim() !== '');
      if (!tip || !box) return [];
      return [{ ...base, subtype: 'FreeText', points: [pt(box)], calloutTip: pt(tip), text: { lines: lines.length > 0 ? lines : [KIND_WORD.legende], size: 9, boldFirst: true } }];
    }
    case 'stempel':
      return [{ ...base, subtype: 'Stamp', points: pts.slice(0, 1).map(pt), text: { lines: [m.stempel ? stampLine(m.stempel) : KIND_WORD.stempel], size: 10 } }];
  }
  return [];
}

const COMMENT_SUBTYPE: Readonly<Record<CommentKind, PdfAnnotationDraft['subtype']>> = {
  hervorheben: 'Highlight',
  unterstreichen: 'Underline',
  durchstreichen: 'StrikeOut',
  notiz: 'Text',
  text: 'FreeText',
};

/** The lines of a comment's text: its title, its text, the quote, and its status when it is done. */
export function commentText(c: TextComment): string[] {
  return [c.titel, c.text, c.zitat ? `„${c.zitat}“` : '', c.status === 'erledigt' ? 'Status: erledigt' : ''].filter((x) => x.trim() !== '');
}

function commentDrafts(c: TextComment): PdfAnnotationDraft[] {
  const name = `${OWN_ANNOTATION_PREFIX}${c.id}`;
  const colour = PDF_COMMENT_COLOUR[c.status];
  const base = { name, page: c.seite, contents: commentText(c), author: c.kuerzel, subject: COMMENT_KIND_WORD[c.art], day: c.datum, stroke: { colour, width: 1, dash: [] } };
  const subtype = COMMENT_SUBTYPE[c.art];
  const point = c.punkt ? [pt(c.punkt)] : [];
  const own: PdfAnnotationDraft =
    c.art === 'notiz'
      ? { ...base, subtype, points: point, fill: { colour: PDF_NOTE, opacity: 1 } }
      : c.art === 'text'
        ? { ...base, subtype, points: point, text: { lines: (c.text.trim() || c.titel).split(/\r?\n/), size: 10 } }
        : { ...base, subtype, points: [], boxes: c.rechtecke.map((r) => ({ ...r })), ...(c.art === 'hervorheben' ? { fill: { colour: PDF_HIGHLIGHT, opacity: 1 } } : {}) };
  // a reply stands where its comment stands, as a note in reply to it
  const anchor = c.punkt ?? (c.rechtecke[0] ? { x: Math.max(c.rechtecke[0].x0, c.rechtecke[0].x1), y: Math.max(c.rechtecke[0].y0, c.rechtecke[0].y1) } : { x: 0, y: 0 });
  const replies = c.antworten.map(
    (r, i): PdfAnnotationDraft => ({ name: `${name}/antwort-${i + 1}`, page: c.seite, contents: [r.text], author: r.kuerzel, subject: 'Antwort', day: r.datum, stroke: base.stroke, subtype: 'Text', points: [pt(anchor)], fill: { colour: PDF_NOTE, opacity: 1 }, replyTo: name }),
  );
  return [own, ...replies];
}

/** Every marking and comment of `state` as annotation drafts, in the order they were made (a group's first mark and a comment before what refers to it). */
export function pdfAnnotationDrafts(state: MarkingState, o: PdfExportOptions): PdfExport {
  const regions = regionsOf(state);
  const drafts: PdfAnnotationDraft[] = [];
  let markings = 0;
  for (const m of state.markups) {
    const out = markingDrafts(m, markupRow(m, state.calibrations.get(m.seite), regions), state, o);
    if (out.length > 0) markings += 1;
    drafts.push(...out);
  }
  for (const c of state.comments) drafts.push(...commentDrafts(c));
  return { drafts, markings, comments: state.comments.length };
}
