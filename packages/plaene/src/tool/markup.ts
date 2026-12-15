import { type XlsxWriteSheet, writeXlsx } from '@lv-studio/datei';
import { distance, gaussArea } from '../view/geometry.js';
import type { Point } from '../view/types.js';
import type { Calibration } from '../quantities/calibration.js';
import { germanNumber } from '../quantities/count.js';
import { bridgesSentence, gapText } from '../quantities/room-detect.js';
import { CIRCLE_WAY_WORD, circleOf, circleWay, isCircleKind } from './circle.js';
import { columnTable, type MarkupColumn } from './columns.js';
import { formulaNumber } from './formula.js';
import { checkDeductions, deductionName } from './deduction.js';
import { type Region, scaleFor } from './region.js';
import type { SnapKind } from './snap.js';

/**
 * Markings of the PDF tool: what the planner draws on a plan and the list they make. Pure: the
 * viewer only collects points; what a marking measures is answered here, with its formula in words.
 *
 * Two families of kinds:
 * - **measuring** (`strecke` = Länge, `polylinie`, `flaeche`, `umfang`, `zaehlen`, `winkel`, `radius`,
 *   `durchmesser`): they yield a value;
 * - **marking** (`text`, `wolke`, `legende`, `stempel`): they say something on the plan and never
 *   carry a quantity.
 *
 * **No calibration, no quantity**, as for every measurement in this package: a length or an area on
 * an uncalibrated page is kept and listed, its value stays empty and the row says why. Missing is
 * never zero. An angle needs no scale (it is the same on the sheet and in the building), a count
 * neither. Which scale holds — the page's, or that of a region (Ausschnitt) holding all the points — is
 * `scaleFor`'s answer (`region.ts`), never decided here; a region's scale names the region in the formula.
 *
 * An **Umfang** (perimeter) is a closed path through its corners, drawn like a Fläche, and a length that
 * counts in the sums; a **Radius** and a **Durchmesser** measure a circle (`circle.ts`: centre and point, two
 * opposite points, or three points on it) and, like an angle, are measured and listed but not summed.
 *
 * An area can carry **deductions** (Abzüge, `deduction.ts`): its value is the net area, gross minus the
 * deductions switched to „abziehen“; the row keeps gross, the sum of deductions and net apart. A
 * deduction that reaches over the edge or overlaps another leaves the net value empty, with the reason.
 *
 * A Länge, Polylinie, Umfang or Fläche can carry a **height** (Höhe, the measure perpendicular to the plan: a
 * wall height, a room height or the thickness of a layer): a line so yields a wall area (Wandfläche, m²), a
 * Fläche a volume (m³, from the net area). The measurement itself stays a value of its own (`grundmass`), the
 * derived one beside it (`abgeleitet`); which of the two counts in the row's value, the sums and the exports
 * is the planner's choice per marking (`menge`). A derived quantity without its height has no value, with the
 * reason — never the measurement in its place.
 */

export type MarkupKind = 'strecke' | 'polylinie' | 'flaeche' | 'umfang' | 'zaehlen' | 'winkel' | 'radius' | 'durchmesser' | 'text' | 'wolke' | 'legende' | 'stempel';

/** Every kind, in the order of the tool strip (marking, then measuring). */
export const MARKUP_KINDS: readonly MarkupKind[] = ['text', 'wolke', 'legende', 'stempel', 'strecke', 'polylinie', 'flaeche', 'umfang', 'zaehlen', 'winkel', 'radius', 'durchmesser'];

/** The kinds that yield a quantity a takeoff hands on (sums, DA11). An angle, a radius and a diameter are measured, but not summed. */
export const QUANTITY_KINDS: readonly MarkupKind[] = ['strecke', 'polylinie', 'flaeche', 'umfang', 'zaehlen'];

/** Whether a marking of this kind yields a quantity for sums and the Aufmaß. */
export const isQuantityKind = (kind: MarkupKind): boolean => QUANTITY_KINDS.includes(kind);

/** Whether a marking of this kind measures at all (a quantity, an angle, a radius or a diameter). */
export const isMeasuringKind = (kind: MarkupKind): boolean => isQuantityKind(kind) || kind === 'winkel' || isCircleKind(kind);

/** The state of a marking in the planner's review. */
export type MarkupStatus = 'offen' | 'geprüft' | 'Frage';
export const MARKUP_STATUSES: readonly MarkupStatus[] = ['offen', 'geprüft', 'Frage'];

/** The words a stamp can carry: a short fixed list. */
export const STAMP_WORDS = ['geprüft', 'Frage', 'entfällt', 'erledigt'] as const;
export type StampWord = (typeof STAMP_WORDS)[number];

/** A stamp's content: its word, the initials of who set it (may be empty) and the day (`YYYY-MM-DD`). */
export interface Stamp {
  wort: StampWord;
  kuerzel: string;
  datum: string;
}

/** How an area or a cloud was drawn: corner by corner, or by two opposite corners. */
export type MarkupForm = 'polygon' | 'rechteck';

/** Whether a deduction is subtracted from its area or measured over: the planner's switch, per deduction. */
export type DeductionMode = 'abziehen' | 'übermessen';
export const DEDUCTION_MODES: readonly DeductionMode[] = ['abziehen', 'übermessen'];

/** A deduction (Abzug) of an area: a polygon or rectangle drawn inside it. */
export interface Deduction {
  id: string;
  /** The corners, page units (PDF points, y up), at least three. */
  punkte: Point[];
  /** How each corner was set: snapped (and to what) or free. Same length as `punkte`. */
  fang: (SnapKind | null)[];
  /** Drawn as a polygon or by two corners. */
  form?: MarkupForm;
  /** Missing = `abziehen`. An `übermessen` deduction stays visible and does not count. */
  modus?: DeductionMode;
}

/** A marking's value in one of the planner's own columns: a text or option, or a number. */
export type ColumnValue = string | number;

/**
 * A marking's own colour, by name from the design system's palette of the page (PW5); the layout draws each
 * name with its token, never a colour in the code. Missing = the markings' colour of the layout.
 */
export type MarkColour = 'tinte' | 'blau' | 'rot' | 'grau';
export const MARK_COLOURS: readonly MarkColour[] = ['tinte', 'blau', 'rot', 'grau'];

/** A marking's line, by name (PW5): so two markings differ by more than their colour. Missing = `durchgezogen`. */
export type LineKind = 'durchgezogen' | 'gestrichelt' | 'gepunktet';
export const LINE_KINDS: readonly LineKind[] = ['durchgezogen', 'gestrichelt', 'gepunktet'];

/** The tool (Werkzeugkasten, PW5) a marking was drawn with: its id and its name as they were then. */
export interface ToolRef {
  id: string;
  name: string;
}

export interface Markup {
  id: string;
  seite: number;
  art: MarkupKind;
  /**
   * Page units (PDF points, y up), as the vector model has them. Länge: two points; Polylinie: two or
   * more; Fläche, Umfang and Wolke: the corners; Zählen: one per mark; Winkel: leg, vertex, leg; Radius:
   * centre and a point on the circle, or three points on it; Durchmesser: two opposite points on the
   * circle, or three points on it; Text and Stempel: where they stand; Legende: the arrow's tip, then where
   * its box stands.
   */
  punkte: Point[];
  /** How each point was set: snapped (and to what) or free. Same length as `punkte`. */
  fang: (SnapKind | null)[];
  /** The Betreff, the planner's name for it („Sockelleiste Flur", „Bodentank"). */
  bezeichnung: string;
  /** Free note; a Legende shows it under its Betreff. */
  notiz: string;
  /**
   * The LV position it measures (the link Markup → Position), as typed in an older version. Since PF (13 Dec 2026)
   * neither shown, set, exported nor summed — the OZ shift during a takeoff —, but kept as it came, so a marking file
   * writes it back unchanged.
   */
  oz?: string;
  /** The room or place it belongs to (`0.21`), as the planner typed it. */
  raum?: string;
  /** Count marks: the symbol the planner placed (one of `COUNT_SYMBOLS`); empty = ring. */
  symbol?: string;
  /** The planner's marking layer („Bodenbelag“), free text; empty = none. */
  ebene?: string;
  /** Its review state as set in an older version; missing = `offen`. Since PF neither shown nor set, but kept as it came (like `oz`). */
  status?: MarkupStatus;
  /** Fläche, Umfang and Wolke: drawn as a polygon or by two corners. */
  form?: MarkupForm;
  /** Stempel only. */
  stempel?: Stamp;
  /** Fläche only: its deductions, in the order they were drawn; missing = none. */
  abzuege?: Deduction[];
  /**
   * Länge, Polylinie, Umfang and Fläche only: the height in metres (the measure perpendicular to the plan), as the
   * planner typed it; it makes a wall area of a length and a volume of the net area. Missing = none.
   */
  hoehe?: number;
  /** Länge, Polylinie, Umfang and Fläche: which quantity counts (one of `quantityChoices(art)`); missing = the measurement itself. */
  menge?: QuantityChoice;
  /** The values of the planner's own columns (`MarkingState.columns`), by column id; missing = none given. */
  werte?: Readonly<Record<string, ColumnValue>>;
  /** Its colour from the palette (`MARK_COLOURS`); missing = the layout's colour of markings. */
  farbe?: MarkColour;
  /** Its line (`LINE_KINDS`); missing = solid. */
  linie?: LineKind;
  /** The tool it was drawn with (`toolbox.ts`); missing = drawn without one. */
  werkzeug?: ToolRef;
  /** Legende only: it fills itself from the tools used on its page (`toolLegend`), computed, never stored. */
  ausWerkzeugen?: true;
  /**
   * Taken over from an annotation of the PDF (PW8, `pdf-foreign.ts`): pdf.js's id of that annotation („12R“), so the
   * annotation is not listed again beside the marking made of it. Missing = drawn here.
   */
  ausPdf?: string;
  /**
   * Zählen only (PW13): per count mark, in the order of `punkte`, whether it came from „Gleiche finden“ and was confirmed
   * by the planner (`true`) or was set by hand (`false`). A count can mix both. Missing = every mark set by hand.
   */
  ausSymbolsuche?: boolean[];
  /**
   * Fläche only (PW14): proposed by „Raum per Klick“ (`quantities/room-detect.ts`) and taken over by the planner — what
   * the detection assumed, so the formula and „Eigenschaften“ can say it. Missing = drawn by hand.
   */
  ausRaumerkennung?: RoomOrigin;
}

/** Where an area from „Raum per Klick“ came from (PW14): numbers and switches only, said in words by `roomOriginWords`. */
export interface RoomOrigin {
  /** The gap openings were closed up to: metres in the building, or (`aufPapier`) millimetres on paper. */
  luecke: number;
  /** The gap was given on paper (no confirmed scale held at the click). */
  aufPapier: boolean;
  /** The widths of the openings closed on the boundary, in the gap's unit, in order along it. */
  ueberbrueckt: number[];
  /** A side (or a deduction taken with it) follows an arc, approximated as straight pieces. */
  bogen: boolean;
  /** A corner was moved, or the area moved, by hand after it was taken over. Missing = as detected. */
  vonHand?: true;
}

/** „aus Raumerkennung, 2 Öffnungen überbrückt: 88,5 cm und 1,01 m (Lücke bis 1,20 m); Bögen als Vieleck angenähert; Ecken von Hand geändert“. */
export function roomOriginWords(o: RoomOrigin): string {
  const parts = [`aus Raumerkennung, ${bridgesSentence(o.ueberbrueckt, o.aufPapier)} (Lücke bis ${gapText(o.luecke, o.aufPapier)})`];
  if (o.bogen) parts.push('Bögen als Vieleck angenähert');
  if (o.vonHand) parts.push('Ecken von Hand geändert');
  return parts.join('; ');
}

/** The marking as moved by hand: an area from „Raum per Klick“ remembers that it no longer stands as detected. */
export function movedByHand(m: Markup): Markup {
  return m.ausRaumerkennung && !m.ausRaumerkennung.vonHand ? { ...m, ausRaumerkennung: { ...m.ausRaumerkennung, vonHand: true } } : m;
}

/** How many count marks of a Zählen marking came from the symbol search (confirmed); 0 for any other kind. */
export function foundMarks(m: Pick<Markup, 'art' | 'punkte' | 'ausSymbolsuche'>): number {
  if (m.art !== 'zaehlen' || !m.ausSymbolsuche) return 0;
  return m.ausSymbolsuche.slice(0, m.punkte.length).filter((x) => x).length;
}

/**
 * Which quantity of a marking counts: the measurement itself (`laenge`, `flaeche`) or what its height makes
 * of it (`wandflaeche` from Länge, Polylinie or Umfang, `volumen` from Fläche). An Umfang's
 * measurement is its length (`laenge`).
 */
export type QuantityChoice = 'laenge' | 'wandflaeche' | 'flaeche' | 'volumen';
export const QUANTITY_CHOICES: readonly QuantityChoice[] = ['laenge', 'wandflaeche', 'flaeche', 'volumen'];

export const QUANTITY_WORD: Record<QuantityChoice, string> = { laenge: 'Länge', wandflaeche: 'Wandfläche', flaeche: 'Fläche', volumen: 'Volumen' };

/** The two quantities a kind offers, the measurement first; `null` for a kind without a choice. */
export function quantityChoices(kind: MarkupKind): readonly [QuantityChoice, QuantityChoice] | null {
  if (kind === 'strecke' || kind === 'polylinie' || kind === 'umfang') return ['laenge', 'wandflaeche'];
  if (kind === 'flaeche') return ['flaeche', 'volumen'];
  return null;
}

/** Whether a kind takes a height to make its derived quantity: Länge, Polylinie, Umfang (Wandfläche) and Fläche (Volumen). */
export const takesHeight = (kind: MarkupKind): boolean => quantityChoices(kind) !== null;

/** The marking with its height set (metres) or, with `null`, without it; a kind that takes none is returned as it is. */
export function withMeasure(m: Markup, value: number | null): Markup {
  if (!takesHeight(m.art)) return m;
  if (value !== null) return m.hoehe === value ? m : { ...m, hoehe: value };
  if (m.hoehe === undefined) return m;
  const { hoehe: _, ...without } = m;
  return without;
}

/** The marking with `choice` counting; the measurement itself is the default and writes no field. A choice the kind does not offer changes nothing. */
export function withQuantity(m: Markup, choice: QuantityChoice): Markup {
  const choices = quantityChoices(m.art);
  if (!choices?.includes(choice)) return m;
  if (choice === choices[0]) {
    if (m.menge === undefined) return m;
    const { menge: _, ...without } = m;
    return without;
  }
  return m.menge === choice ? m : { ...m, menge: choice };
}

/** One deduction of an area's row: its number, its switch, its size in m² and what is wrong with it. */
export interface DeductionRow {
  id: string;
  /** 1, 2, … („Abzug 2“). */
  nr: number;
  modus: DeductionMode;
  /** m²; `null` without a usable scale or without area. */
  wert: number | null;
  /** What is wrong with it (over the edge, overlapping, no area), in German; `null` when nothing. */
  problem: string | null;
}

/** The units a marking's row can have. */
export type MarkupUnit = 'm' | 'm²' | 'm³' | 'St' | '°' | '';

/** One quantity of a row: its value, unit, formula in words and, without a value, why. */
export interface RowQuantity {
  wert: number | null;
  einheit: MarkupUnit;
  formel: string;
  grund: string | null;
}

export interface MarkupRow {
  id: string;
  seite: number;
  art: MarkupKind;
  bezeichnung: string;
  /** Count marks: their number; otherwise 1. */
  anzahl: number;
  /**
   * The quantity that counts (for Länge, Polylinie, Umfang and Fläche the one `menge` names): what the list shows,
   * the sums add and the exports write. `null`: not measurable (no calibration, too few points, no height for
   * a derived quantity) or nothing to measure — the reason is in `grund`.
   */
  wert: number | null;
  einheit: MarkupUnit;
  formel: string;
  grund: string | null;
  /** Länge, Polylinie, Umfang, Fläche: which quantity counts (`wert` is it); `null` for the other kinds. */
  menge: QuantityChoice | null;
  /** Länge, Polylinie, Umfang, Fläche: the height in metres as typed (`null` when none, and for the other kinds). */
  hoehe: number | null;
  /** Länge, Polylinie, Umfang, Fläche: the measurement itself — the length in m, the net area in m²; `null` for the other kinds. */
  grundmass: RowQuantity | null;
  /** Länge, Polylinie, Umfang, Fläche: the wall area in m² (length × height) or the volume in m³ (net area × height); `null` for the other kinds. */
  abgeleitet: RowQuantity | null;
  notiz: string;
  oz: string;
  raum: string;
  ebene: string;
  status: MarkupStatus;
  /** A Fläche's perimeter in metres (`null` without a usable scale or for other kinds). */
  umfang: number | null;
  /** A Fläche's or Umfang's number of corners (`null` for other kinds). */
  eckpunkte: number | null;
  /** A Fläche's gross area in m², before its deductions (`null` without a usable scale or for other kinds). */
  brutto: number | null;
  /**
   * A Fläche's sum of the deductions that count (`abziehen`) in m²; 0 when none counts. `null` without a
   * usable scale, while a deduction has a problem, or for other kinds. The net area is `grundmass.wert`.
   */
  abzug: number | null;
  /** A Fläche's deductions, each with its value (empty for other kinds and an area without any). */
  abzuege: DeductionRow[];
  /** The marking's values of the planner's own columns, by column id (`columns.ts` calculates the formulas from them). */
  werte: Readonly<Record<string, ColumnValue>>;
}

export const KIND_WORD: Record<MarkupKind, string> = {
  strecke: 'Länge',
  polylinie: 'Polylinie',
  flaeche: 'Fläche',
  umfang: 'Umfang',
  zaehlen: 'Zählen',
  winkel: 'Winkel',
  radius: 'Radius',
  durchmesser: 'Durchmesser',
  text: 'Text',
  wolke: 'Wolke',
  legende: 'Legende',
  stempel: 'Stempel',
};

/** The fewest points a marking of each kind needs before it is finished. */
export const MIN_POINTS: Record<MarkupKind, number> = {
  strecke: 2,
  polylinie: 2,
  flaeche: 3,
  umfang: 3,
  zaehlen: 1,
  winkel: 3,
  radius: 2,
  durchmesser: 2,
  text: 1,
  wolke: 3,
  legende: 2,
  stempel: 1,
};

function snapSentence(m: Markup): string {
  const n = m.fang.filter((f) => f !== null).length;
  if (m.punkte.length === 0) return '';
  if (n === m.punkte.length) return '; alle Punkte gefangen';
  if (n === 0) return '; Punkte frei gesetzt, nicht gefangen';
  return `; ${n} von ${m.punkte.length} Punkten gefangen`;
}

/** The length of a path through `pts`, closed back to the first point when `closed`. */
export function pathLength(pts: readonly Point[], closed = false): number {
  let s = 0;
  for (let i = 1; i < pts.length; i += 1) s += distance(pts[i - 1] as Point, pts[i] as Point);
  if (closed && pts.length > 2) s += distance(pts[pts.length - 1] as Point, pts[0] as Point);
  return s;
}

/** The angle at `vertex` between the legs to `a` and `b`, in degrees (0–180); `null` when a leg has no length. */
export function angleDegrees(a: Point, vertex: Point, b: Point): number | null {
  const ux = a.x - vertex.x;
  const uy = a.y - vertex.y;
  const vx = b.x - vertex.x;
  const vy = b.y - vertex.y;
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  if (!(lu > 0) || !(lv > 0)) return null;
  const c = Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv)));
  return (Math.acos(c) * 180) / Math.PI;
}

/** The marking's words for its kind and form: „Fläche · Polygon“, „Stempel · geprüft“, „Radius · Mittelpunkt und Punkt“. */
export function kindLine(m: Markup): string {
  if ((m.art === 'flaeche' || m.art === 'umfang' || m.art === 'wolke') && m.form) return `${KIND_WORD[m.art]} · ${m.form === 'rechteck' ? 'Rechteck' : 'Polygon'}`;
  const way = circleWay(m.art, m.punkte.length);
  if (way) return `${KIND_WORD[m.art]} · ${CIRCLE_WAY_WORD[way]}`;
  if (m.art === 'stempel' && m.stempel) return `${KIND_WORD[m.art]} · ${m.stempel.wort}`;
  return KIND_WORD[m.art];
}

/** A stamp's line on the plan: „GEPRÜFT · JA · 08.12.2026“ (the initials only when there are some). */
export function stampLine(s: Stamp): string {
  const [y, mo, d] = s.datum.split('-');
  const day = y && mo && d ? `${d}.${mo}.${y}` : s.datum;
  return [s.wort.toUpperCase(), s.kuerzel.trim(), day].filter((x) => x !== '').join(' · ');
}

/**
 * The value of one marking on its page's calibration and the page's regions (`scaleFor` says which scale holds):
 * the measurement, and for Länge, Polylinie, Umfang and Fläche the quantity chosen to count. Computed each time,
 * never stored.
 */
export function markupRow(m: Markup, cal: Calibration | null | undefined, regions: readonly Region[] = []): MarkupRow {
  return withDerived(m, measuredRow(m, cal, regions));
}

/** The row of the measurement itself (a length, the net area, a perimeter, a count, an angle, a radius, a diameter). */
function measuredRow(m: Markup, pageCal: Calibration | null | undefined, regions: readonly Region[]): MarkupRow {
  const base = {
    id: m.id,
    seite: m.seite,
    art: m.art,
    bezeichnung: m.bezeichnung,
    notiz: m.notiz,
    oz: m.oz ?? '',
    raum: m.raum ?? '',
    ebene: m.ebene ?? '',
    status: m.status ?? 'offen',
    umfang: null,
    eckpunkte: null,
    brutto: null,
    abzug: null,
    abzuege: [],
    menge: null,
    hoehe: null,
    grundmass: null,
    abgeleitet: null,
    werte: m.werte ?? {},
  };
  if (!isMeasuringKind(m.art)) return { ...base, anzahl: 1, wert: null, einheit: '', formel: `${KIND_WORD[m.art]}, keine Menge`, grund: null };
  if (m.art === 'zaehlen') {
    const n = m.punkte.length;
    const found = foundMarks(m);
    // a mark from „Gleiche finden“ counts like one set by hand (the planner confirmed it); the formula says how many
    const origin = found > 0 ? `, davon ${found} aus Symbolsuche (bestätigt)` : '';
    return { ...base, anzahl: n, wert: n, einheit: 'St', formel: `${n} Zählmarken auf Seite ${m.seite}${origin}`, grund: null };
  }
  if (m.art === 'winkel') {
    const [a, s, b] = m.punkte;
    const deg = a && s && b ? angleDegrees(a, s, b) : null;
    if (deg === null) return { ...base, anzahl: 1, wert: null, einheit: '°', formel: '', grund: 'Ein Winkel braucht drei Punkte: Schenkel, Scheitel, Schenkel.' };
    return { ...base, anzahl: 1, wert: deg, einheit: '°', formel: `Winkel am Scheitelpunkt, Seite ${m.seite}, ohne Maßstab gemessen${snapSentence(m)}`, grund: null };
  }
  if (isCircleKind(m.art)) return circleRow(m, pageCal, regions, base);
  if (m.art === 'umfang') return perimeterRow(m, pageCal, regions, base);
  const area = m.art === 'flaeche';
  const checks = area ? checkDeductions(m) : [];
  const problems = [...new Set(checks.flatMap((c) => c.problems))];
  const corners = area ? { eckpunkte: m.punkte.length } : {};
  const deductionRows = (scale: number | null): DeductionRow[] =>
    checks.map((c) => ({ id: c.id, nr: c.nr, modus: c.modus, wert: scale === null || c.flaeche === null ? null : c.flaeche * scale * scale, problem: c.problems.length > 0 ? c.problems.join(' ') : null }));
  // without a scale the row says so first; a deduction's problem is said as well, so it can be fixed before
  const without = (reason: string): MarkupRow => ({
    ...base,
    ...corners,
    abzuege: deductionRows(null),
    anzahl: 1,
    wert: null,
    einheit: area ? 'm²' : 'm',
    formel: '',
    grund: problems.length > 0 ? `${reason} ${problems.join(' ')}` : reason,
  });
  const scale = scaleFor(m, pageCal, regions);
  if (!scale.ok) return without(scale.grund);
  const cal = scale.cal;
  if (!area) {
    if (m.punkte.length < 2) return without(`Eine ${KIND_WORD[m.art]} braucht mindestens zwei Punkte.`);
    const value = pathLength(m.punkte) * cal.meterJeEinheit;
    return {
      ...base,
      anzahl: 1,
      wert: value,
      einheit: 'm',
      formel: `${KIND_WORD[m.art]} über ${m.punkte.length} Punkte, Seite ${m.seite}, ${cal.satz}${snapSentence(m)}`,
      grund: null,
    };
  }
  if (m.punkte.length < 3) return without('Eine Fläche braucht mindestens drei Punkte.');
  const gross = Math.abs(gaussArea(m.punkte)) * cal.meterJeEinheit * cal.meterJeEinheit;
  const rows = deductionRows(cal.meterJeEinheit);
  const origin = m.ausRaumerkennung ? `; ${roomOriginWords(m.ausRaumerkennung)}` : '';
  const how = `Fläche aus ${m.punkte.length} Eckpunkten (Gaußsche Trapezformel), Seite ${m.seite}, ${cal.satz}${snapSentence(m)}${origin}`;
  const measured = { ...base, anzahl: 1, einheit: 'm²' as const, umfang: pathLength(m.punkte, true) * cal.meterJeEinheit, eckpunkte: m.punkte.length, brutto: gross, abzuege: rows };
  if (problems.length > 0) {
    // never clipped silently: the gross area stands, the net stays empty until the deductions are fixed
    return { ...measured, wert: null, abzug: null, formel: `brutto ${m2(gross)}: ${how}`, grund: `${problems.join(' ')} Die Fläche bleibt ohne Menge, bis das bereinigt ist.` };
  }
  const counted = rows.filter((r) => r.modus === 'abziehen');
  const over = rows.filter((r) => r.modus === 'übermessen');
  const deducted = counted.reduce((s, r) => s + (r.wert ?? 0), 0);
  const net = gross - deducted;
  return { ...measured, wert: net, abzug: deducted, formel: rows.length === 0 ? how : `${deductionFormula(gross, counted, over, net)}; brutto: ${how}`, grund: null };
}

type RowBase = Omit<MarkupRow, 'anzahl' | 'wert' | 'einheit' | 'formel' | 'grund'>;

/** An Umfang: the closed path through its corners, in m. */
function perimeterRow(m: Markup, pageCal: Calibration | null | undefined, regions: readonly Region[], base: RowBase): MarkupRow {
  const row = { ...base, eckpunkte: m.punkte.length, anzahl: 1, einheit: 'm' as const };
  const scale = scaleFor(m, pageCal, regions);
  if (!scale.ok) return { ...row, wert: null, formel: '', grund: scale.grund };
  const cal = scale.cal;
  if (m.punkte.length < 3) return { ...row, wert: null, formel: '', grund: 'Ein Umfang braucht mindestens drei Eckpunkte.' };
  const value = pathLength(m.punkte, true) * cal.meterJeEinheit;
  return { ...row, wert: value, formel: `Umfang über ${m.punkte.length} Eckpunkte, geschlossen, Seite ${m.seite}, ${cal.satz}${snapSentence(m)}`, grund: null };
}

/**
 * A Radius or Durchmesser in m, from the circle its points give (`circleOf`). Without a usable scale the row
 * says so first, and a circle that cannot be given is said as well; never a value of 0.
 */
function circleRow(m: Markup, pageCal: Calibration | null | undefined, regions: readonly Region[], base: RowBase): MarkupRow {
  const diameter = m.art === 'durchmesser';
  const row = { ...base, anzahl: 1, einheit: 'm' as const, formel: '' };
  const circle = circleOf(m);
  const scale = scaleFor(m, pageCal, regions, diameter ? 'kein Durchmesser' : 'kein Radius');
  if (!scale.ok) return { ...row, wert: null, grund: circle.ok ? scale.grund : `${scale.grund} ${circle.reason}` };
  const cal = scale.cal;
  if (!circle.ok) return { ...row, wert: null, grund: circle.reason };
  const value = (diameter ? 2 * circle.radius : circle.radius) * cal.meterJeEinheit;
  const how =
    circle.way === 'mittelpunkt'
      ? 'Radius vom Mittelpunkt zum Punkt auf dem Kreis'
      : circle.way === 'gegenueber'
        ? 'Durchmesser zwischen zwei gegenüberliegenden Punkten auf dem Kreis'
        : diameter
          ? `Durchmesser (2 × Radius ${germanNumber(circle.radius * cal.meterJeEinheit, 2)} m) des Kreises durch drei Punkte`
          : 'Radius des Kreises durch drei Punkte';
  return { ...row, wert: value, formel: `${how}, Seite ${m.seite}, ${cal.satz}${snapSentence(m)}`, grund: null };
}

const m2 = (v: number | null): string => `${germanNumber(v ?? 0, 2)} m²`;
const deductionsWord = (n: number): string => (n === 1 ? '1 Abzug' : `${n} Abzüge`);

/** „24,60 m² − 2 Abzüge (1,89 m² + 2,10 m²) = 20,61 m²“, then what is measured over („übermessen: Abzug 3 (0,40 m²)“). */
function deductionFormula(gross: number, counted: readonly DeductionRow[], over: readonly DeductionRow[], net: number): string {
  const sum = counted.length > 0 ? `${m2(gross)} − ${deductionsWord(counted.length)} (${counted.map((r) => m2(r.wert)).join(' + ')}) = ${m2(net)}` : `${m2(gross)} ohne Abzug = ${m2(net)}`;
  const kept = over.length > 0 ? `; übermessen, nicht abgezogen: ${over.map((r) => `${deductionName(r.nr)} (${m2(r.wert)})`).join(', ')}` : '';
  return `${sum}${kept}`;
}

/** A height in words: two decimals, three when it has a millimetre („2,75 m“, „0,125 m“). */
export const metresText = (v: number): string => `${germanNumber(v, Math.abs(v * 100 - Math.round(v * 100)) > 1e-6 ? 3 : 2)} m`;

/** „keine Wandfläche“, „kein Volumen“. */
const noneOf = (c: QuantityChoice): string => `${c === 'volumen' ? 'kein' : 'keine'} ${QUANTITY_WORD[c]}`;

/**
 * The row with its measurement as `grundmass`, its derived quantity as `abgeleitet` and the chosen one as
 * its value. Wandfläche = Länge × Höhe; Volumen = net Fläche × Höhe (the deductions act on the area before
 * the height). Without the measurement, without the height, or with one not above 0, the derived quantity
 * has no value, and its reason names each thing that is missing — never the measurement instead.
 */
function withDerived(m: Markup, row: MarkupRow): MarkupRow {
  const choices = quantityChoices(m.art);
  if (!choices) return row;
  const [baseChoice, derivedChoice] = choices;
  const factor = m.hoehe;
  const unit: MarkupUnit = derivedChoice === 'volumen' ? 'm³' : 'm²';
  const grundmass: RowQuantity = { wert: row.wert, einheit: row.einheit, formel: row.formel, grund: row.grund };
  const reasons: string[] = [];
  if (row.wert === null) reasons.push(row.grund ?? `Ohne ${QUANTITY_WORD[baseChoice]} ${noneOf(derivedChoice)}.`);
  if (factor === undefined) reasons.push(`Die Höhe fehlt; ohne Höhe ${noneOf(derivedChoice)}.`);
  else if (!(factor > 0)) reasons.push(`Die Höhe ist nicht größer als 0; ${noneOf(derivedChoice)}.`);
  let abgeleitet: RowQuantity = { wert: null, einheit: unit, formel: '', grund: reasons.join(' ') };
  if (reasons.length === 0 && row.wert !== null && factor !== undefined) {
    const value = row.wert * factor;
    abgeleitet = {
      wert: value,
      einheit: unit,
      formel: `${QUANTITY_WORD[derivedChoice]}: ${germanNumber(row.wert, 2)} ${row.einheit} × ${metresText(factor)} = ${germanNumber(value, 2)} ${unit}; ${QUANTITY_WORD[baseChoice]}: ${row.formel}`,
      grund: null,
    };
  }
  const menge = m.menge !== undefined && choices.includes(m.menge) ? m.menge : baseChoice;
  return {
    ...row,
    menge,
    hoehe: factor ?? null,
    grundmass,
    abgeleitet,
    ...(menge === derivedChoice ? abgeleitet : {}),
  };
}

/** The rows of all markings, each on its page's calibration and the regions (`MarkingState.regions`). */
export function markupRows(markups: readonly Markup[], calibrations: ReadonlyMap<number, Calibration>, regions: readonly Region[] = []): MarkupRow[] {
  return markups.map((m) => markupRow(m, calibrations.get(m.seite), regions));
}

/** A row's value (or one quantity of it) in words with its unit („38,20 m²“, „6,18 m³“, „3 St“, „90,0°“); `null` when it has none. */
export function rowValueText(z: Pick<MarkupRow, 'wert' | 'einheit'>): string | null {
  if (z.wert === null) return null;
  if (z.einheit === 'St') return `${germanNumber(z.wert, 0)} St`;
  if (z.einheit === '°') return `${germanNumber(z.wert, 1)}°`;
  return `${germanNumber(z.wert, 2)} ${z.einheit}`;
}

/**
 * Sums per name and unit — what a takeoff hands on, of the quantity each row counts (a Länge counted as
 * Wandfläche adds to m², never to m). Rows without a value are counted apart; only quantity kinds count.
 */
export function markupSums(lines: readonly MarkupRow[]): { bezeichnung: string; einheit: string; summe: number; zeilen: number; ohneWert: number }[] {
  const m = new Map<string, { bezeichnung: string; einheit: string; summe: number; zeilen: number; ohneWert: number }>();
  for (const z of lines) {
    if (!isQuantityKind(z.art)) continue;
    const k = `${z.bezeichnung}|${z.einheit}`;
    const e = m.get(k) ?? { bezeichnung: z.bezeichnung, einheit: z.einheit, summe: 0, zeilen: 0, ohneWert: 0 };
    e.zeilen += 1;
    if (z.wert === null) e.ohneWert += 1;
    else e.summe += z.wert;
    m.set(k, e);
  }
  return [...m.values()];
}

/**
 * The list's columns. The LV-Position (OZ) and the Status are not written (PF, 13 Dec 2026: the OZ shift during a
 * takeoff, so a marking is not linked to one for now); a marking that carries them from an older file keeps them.
 */
const HEADER = [
  'Nr.',
  'Seite',
  'Art',
  'Bezeichnung',
  'Raum',
  'Ebene',
  'Anzahl',
  'Menge',
  'Einheit',
  'Brutto m²',
  'Abzüge m²',
  'Netto m²',
  'Länge m',
  'Höhe m',
  'Wandfläche m²',
  'Volumen m³',
  'Rechenweg',
  'Warum keine Menge',
  'Notiz',
] as const;

/** The columns that carry a measured value (three decimals); the other numbers are counts. */
const QUANTITY_COLUMNS: ReadonlySet<number> = new Set(
  ['Menge', 'Brutto m²', 'Abzüge m²', 'Netto m²', 'Länge m', 'Höhe m', 'Wandfläche m²', 'Volumen m³'].map((h) => HEADER.indexOf(h as (typeof HEADER)[number])),
);

/**
 * An area's gross, deductions and net, a Länge's, Polylinie's or Umfang's length, the height, and what the height
 * makes of the measurement (a wall area, a volume): the measurement stands beside „Menge“, which holds the quantity
 * that counts. Empty for the other kinds (and where a value is missing: without a height no wall area, never 0).
 */
const measureCells = (z: MarkupRow, value: (v: number | null) => number | null): (number | null)[] => {
  const area = z.art === 'flaeche';
  const line = z.art === 'strecke' || z.art === 'polylinie' || z.art === 'umfang';
  const base = z.grundmass?.wert ?? null;
  const derived = z.abgeleitet?.wert ?? null;
  return [area ? value(z.brutto) : null, area ? value(z.abzug) : null, area ? value(base) : null, line ? value(base) : null, value(z.hoehe), line ? value(derived) : null, area ? value(derived) : null];
};

const rowCells = (z: MarkupRow, i: number, value: (v: number | null) => number | null): (string | number | null)[] => [
  i + 1,
  z.seite,
  KIND_WORD[z.art],
  z.bezeichnung,
  z.raum,
  z.ebene,
  z.anzahl,
  value(z.wert),
  z.einheit,
  ...measureCells(z, value),
  z.formel,
  z.grund ?? '',
  z.notiz,
];

const rounded = (v: number | null): number | null => (v === null ? null : Math.round(v * 1000) / 1000);

/** The headings of the planner's own columns: one each („Belag“, „Fläche Belag (m²)“), a formula column also its „Rechenweg“. */
function columnHeads(columns: readonly MarkupColumn[]): string[] {
  return columns.flatMap((c) => {
    const head = c.einheit?.trim() ? `${c.name} (${c.einheit.trim()})` : c.name;
    return c.art === 'formel' ? [head, `${c.name}: Rechenweg`] : [head];
  });
}

/**
 * The cells of the planner's own columns for each row: a text or option as it stands, a number (`csv`: in
 * German, a formula's with three decimals, a typed number as typed), a formula's Rechenweg or why it has none.
 */
function columnRows(lines: readonly MarkupRow[], columns: readonly MarkupColumn[], csv: boolean): (string | number | null)[][] {
  return columnTable(lines, columns).map((cells) =>
    cells.flatMap((cell) => {
      const v = cell.wert;
      const shown = typeof v !== 'number' ? v : !csv ? (cell.art === 'formel' ? rounded(v) : v) : cell.art === 'formel' ? germanNumber(v, 3) : formulaNumber(v);
      return cell.art === 'formel' ? [shown, cell.grund ? `ohne Wert: ${cell.grund}` : cell.formel] : [shown];
    }),
  );
}

/**
 * The marking list as an Excel workbook: one sheet „Markups", one „Summen". Empty values stay empty; an area
 * has gross, deductions and net, a length its length, and the height stands where it is given. The
 * planner's own columns follow at the end, a formula column with its Rechenweg.
 */
export function markupsXlsx(lines: readonly MarkupRow[], fileName: string, columns: readonly MarkupColumn[] = []): Uint8Array {
  const own = columnRows(lines, columns, false);
  const list: XlsxWriteSheet = {
    name: 'Markups',
    zeilen: [[`Markups aus ${fileName}`], [...HEADER, ...columnHeads(columns)], ...lines.map((z, i) => [...rowCells(z, i, rounded), ...(own[i] ?? [])])],
    kopfzeile: 2,
  };
  const sums: XlsxWriteSheet = {
    name: 'Summen',
    zeilen: [
      ['Bezeichnung', 'Summe', 'Einheit', 'Markups', 'davon ohne Menge'],
      ...markupSums(lines).map((s) => [s.bezeichnung, Math.round(s.summe * 1000) / 1000, s.einheit, s.zeilen, s.ohneWert]),
    ],
  };
  return writeXlsx([list, sums]);
}

/** A CSV field: quoted where it holds a semicolon, a quote or a line break. */
export const csvField = (s: string): string => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

/** The same as CSV (semicolon, decimal comma), for programs that read no Excel; the planner's own columns at the end. */
export function markupsCsv(lines: readonly MarkupRow[], columns: readonly MarkupColumn[] = []): string {
  // the quantities with three decimals and a decimal comma; Nr., Seite and Anzahl are counts, written whole
  // („1“, never „1,000“, which a German reader takes for a thousand)
  const field = (v: string | number | null, column: number) => {
    if (v === null) return '';
    return csvField(typeof v === 'number' ? (QUANTITY_COLUMNS.has(column) ? germanNumber(v, 3) : String(Math.round(v))) : v);
  };
  const own = columnRows(lines, columns, true);
  const header = [...HEADER, ...columnHeads(columns)].map(csvField).join(';');
  const rows = lines.map((z, i) => [...rowCells(z, i, (v) => v).map(field), ...(own[i] ?? []).map((v) => (v === null ? '' : csvField(String(v))))].join(';'));
  return `\uFEFF${[header, ...rows].join('\r\n')}\r\n`;
}
