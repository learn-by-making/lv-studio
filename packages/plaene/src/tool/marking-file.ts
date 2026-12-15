import type { Calibration } from '../quantities/calibration.js';
import type { Point } from '../view/types.js';
import { circleWay, isCircleKind } from './circle.js';
import { COLUMN_KINDS, type ColumnKind, columnNameProblem, type MarkupColumn } from './columns.js';
import { COMMENT_KINDS, COMMENT_STATUSES, type CommentKind, type CommentReply, type CommentStatus, marksText, type PageRect, type TextComment } from './comment.js';
import { ALIGNMENT_WAYS, type AlignmentWay, COMPARE_ROLES, MAX_PAIRS, MIN_PAIRS, type PageComparison } from './compare.js';
import type { MarkingState } from './history.js';
import {
  type ColumnValue,
  DEDUCTION_MODES,
  type Deduction,
  foundMarks,
  LINE_KINDS,
  MARK_COLOURS,
  MARKUP_KINDS,
  MARKUP_STATUSES,
  type Markup,
  type MarkupKind,
  type MarkupStatus,
  type QuantityChoice,
  quantityChoices,
  type RoomOrigin,
  STAMP_WORDS,
  type StampWord,
  takesHeight,
} from './markup.js';
import { fieldHasArea, NAME_FIELD_KINDS, NAME_FIELD_WORD, type NameFieldKind, type NameFields, type PageName } from './page-names.js';
import { RECOGNITION_TURNS, type RecognisedPage, type RecognisedWord, type RecognitionTurn } from './recognised.js';
import { markHasArea, type RedactionMark } from './redact.js';
import { hasArea, type Region, regionNameProblem, regionRect, rectsOverlap, regionWord } from './region.js';
import { SNAP_KINDS, type SnapKind } from './snap.js';

/**
 * The marking file of the PDF tool: what the planner drew on one PDF, saved beside it and loaded
 * again — not the project format (that has its own version, `SCHEMA_VERSION`).
 *
 * ```json
 * { "format": "lvstudio-markierungen", "version": 4,
 *   "pdf": { "name": "Grundriss EG.pdf", "pages": 4 },
 *   "calibrations": [{ "page": 1, "kind": "massstab", "metresPerUnit": …, "scale": 100, … }],
 *   "markings": [{ "id": "m1", "page": 1, "kind": "flaeche", "points": [[x, y], …], …,
 *     "deductions": [{ "id": "a1", "points": [[x, y], …], "snap": [null, …], "form": "rechteck",
 *       "mode": "abziehen" }], "height": 0.3, "quantity": "volumen",
 *     "values": { "c1": 0.05, "c2": "Linoleum" }, "status": "offen", "oz": "" },
 *     { "id": "m2", "page": 1, "kind": "strecke", "points": [[x, y], [x, y]], …, "height": 2.75,
 *       "quantity": "wandflaeche", "colour": "rot", "line": "gepunktet", "tool": { "id": "w2", "name": "Wandanstrich" } },
 *     { "id": "m3", "page": 1, "kind": "legende", "points": [[x, y], [x, y]], …, "fromTools": true },
 *     { "id": "m4", "page": 1, "kind": "strecke", …, "fromPdf": "20R" },
 *     { "id": "m5", "page": 1, "kind": "zaehlen", "points": [[x, y], [x, y]], …, "fromSymbolSearch": [true, false] },
 *     { "id": "m6", "page": 1, "kind": "flaeche", …, "fromRoomDetection": { "gap": 1.8, "onPaper": false,
 *       "bridged": [0.885], "arcs": false, "byHand": true } }],
 *   "columns": [{ "id": "c1", "name": "Dicke", "kind": "zahl", "unit": "mm" },
 *     { "id": "c2", "name": "Belag", "kind": "auswahl", "options": ["Linoleum", "Parkett"] },
 *     { "id": "c3", "name": "Fläche Belag", "kind": "formel", "formula": "Wert × 1,05", "unit": "m²" }],
 *   "regions": [{ "id": "r1", "page": 1, "name": "Detail A", "rect": [x0, y0, x1, y1],
 *     "calibration": { "page": 1, "kind": "massstab", "scale": 20, … } }],
 *   "comments": [{ "id": "k1", "number": 1, "kind": "hervorheben", "page": 12,
 *     "quote": "Die CM-Messung …", "rects": [[x0, y0, x1, y1], …], "title": "…", "text": "…",
 *     "initials": "JA", "date": "2026-12-08", "status": "offen",
 *     "replies": [{ "text": "…", "initials": "JA", "date": "2026-12-09" }] },
 *     { "id": "k2", "number": 2, "kind": "notiz", "page": 1, "point": [x, y], …, "fromPdf": "21R" },
 *     { "id": "k3", "number": 3, "kind": "unterstreichen", "page": 3, "quote": "Büro 15,08", …, "fromRecognition": true }],
 *   "comparisons": [{ "id": "v1", "page": 1, "document": "Grundriss EG Index a.pdf", "otherPage": 1, "open": "neu",
 *     "alignment": { "a": 1, "b": 0, "e": 0, "f": 0 }, "by": "punkte",
 *     "pairs": [{ "here": [x, y], "other": [x, y] }, …] }],
 *   "pageNames": [{ "page": 1, "name": "A-101 Grundriss EG · Index c", "number": "A-101", "title": "Grundriss EG",
 *     "index": "c" }],
 *   "nameFields": { "page": 1, "box": [x0, y0, x1, y1], "number": [x0, y0, x1, y1], "title": [x0, y0, x1, y1],
 *     "index": [x0, y0, x1, y1] },
 *   "redactions": [{ "id": "s1", "page": 2, "rect": [x0, y0, x1, y1] }],
 *   "recognisedText": [{ "page": 3, "lines": 12, "turn": 0, "dpi": 200, "engine": "…", "date": "2026-12-10",
 *     "words": [{ "text": "Büro", "rect": [x0, y0, x1, y1], "confidence": 91, "line": 0, "checked": true }, …] }] }
 * ```
 *
 * Field names are English, values German, as in the project format. Points and rectangles are page
 * units (PDF points, y up). The PDF's name and page count let the tool warn when the file belongs to
 * another PDF. A note and free text have a `point` instead of `quote` and `rects`.
 *
 * Version 3 (PW, 9 Dec 2026) adds optional fields: an area's `deductions` (PW1, `mode` „abziehen“ or
 * „übermessen“); the `height` in metres of a Länge, Polylinie or area (one field for all: the measure
 * perpendicular to the plan; there is no `depth`, and a file that carries one is refused), and `quantity`, which
 * quantity counts („laenge“ or „wandflaeche“; „flaeche“ or „volumen“; missing: the measurement) (PW2); the
 * kinds „umfang“ (with `form`, `height` and `quantity` like a Länge), „radius“ and „durchmesser“ (two or three
 * points; how the circle was given follows from their number) (PW3); the planner's own `columns` once per file
 * (`kind` „text“, „zahl“, „auswahl“ with its `options`, „formel“ with its `formula`; „zahl“ and „formel“ may have
 * a `unit`) and each marking's `values` by column id: a number for „zahl“, a text for „text“ and „auswahl“
 * (an option removed since keeps its value), none for „formel“, which is calculated (PW4); a marking's `colour`
 * (a name of `MARK_COLOURS`) and `line` (a name of `LINE_KINDS`), the `tool` it was drawn with (`{ id, name }`),
 * and on a Legende `fromTools: true`: it fills itself from the tools used on its page (PW5); the `regions` once per
 * file, each `{ id, page, name, rect: [x0, y0, x1, y1] }` with its own `calibration` (the shape of an entry of
 * `calibrations`, its `page` the region's) when it has one; a region without area, two regions of one page that
 * overlap (touching edges are allowed) or share a name are refused (PW6).
 *
 * Version 4 (PW session 2, 9 Dec 2026; session 3, 10 Dec 2026, added optional fields to it without a new version; a
 * reader of session 2 passes over the fields it does not know) holds, all optional: once per file `comparisons`, `pageNames`,
 * `nameFields`, `redactions` and `recognisedText`; on a marking `fromPdf`, `fromSymbolSearch` (Zählen) and
 * `fromRoomDetection` (Fläche); on a comment `fromPdf` and `fromRecognition`. In detail:
 * - `comparisons` (PW7): per page at most one, each `{ id, page, document, otherPage, open, alignment: { a, b, e, f },
 *   by, pairs? }` — the page here, the other PDF's name and page, which state the open page is (`open` „neu“ or
 *   „alt“), the similarity transform from the other page onto this one (its scale not 0), how it was found (`by`
 *   „gleiche-groesse“, „punkte“ or „ohne“) and, only by points, the two or three `pairs` `{ here: [x, y], other:
 *   [x, y] }` it came from;
 * - `fromPdf` on a marking and on a comment (PW8): taken over from an annotation of the PDF, pdf.js's id of that
 *   annotation („12R“, a text, not empty);
 * - `pageNames` (PW11), each `{ page, name, number?, title?, index? }` — a page's name (not empty, one per page) and
 *   the Plannummer, Titel and Index it was made of; read back in the order of the pages;
 * - `nameFields` (PW11), the fields the names are read from, `{ page, box: [x0, y0, x1, y1], number?, title?, index? }`:
 *   the page they were drawn on, its box (the fields are read on every page of that size) and each field as a
 *   rectangle with area, at least one;
 * - `redactions` (PW12), each `{ id, page, rect }`: a rectangle marked for blackening and not yet saved as a redacted
 *   PDF, so the planner can go on later. The rectangle only: a mark made for a search term loses its term here (the
 *   term is what is to be hidden; read back, the mark is a plain area), and an entry that carries a `term` is refused;
 * - `fromSymbolSearch` on a Zählen marking (PW13, session 3, optional in version 4 without a new version): per count mark,
 *   in the order of `points`, whether it came from „Gleiche finden“ and was confirmed (`true`) or was set by hand
 *   (`false`); written only when one came from the search. Another kind with it, or a list not as long as the points,
 *   is refused;
 * - `fromRoomDetection` on a Fläche (PW14, session 3, optional in version 4 without a new version): proposed by „Raum per
 *   Klick“ and taken over, `{ gap, onPaper, bridged, arcs, byHand? }` — the gap openings were closed up to (metres, or
 *   with `onPaper` millimetres on paper), the widths of the openings closed in that unit, whether an arc was approximated,
 *   and `byHand: true` once a corner was moved by hand. Another kind with it is refused;
 * - `recognisedText` (PW15, session 3, optional in version 4 without a new version): the text recognised on scanned
 *   pages, each `{ page, words: [{ text, rect: [x0, y0, x1, y1], confidence, line, checked? }], lines, turn, dpi, engine,
 *   date }` — one entry per page; a word's text not empty, its rectangle with area, `confidence` 0 to 100, `checked: true`
 *   once the planner corrected or confirmed it; `turn` 0, 90, 180 or 270. The tool may be told not to save it;
 * - `fromRecognition: true` on a comment that quotes (PW15, session 3, optional in version 4 without a new version): its
 *   quote was taken from recognised text („erkannt, nicht geprüft“). On a note or a free text it is refused.
 *
 * Every optional field is listed with its version in `FIELD_SINCE`, every later marking kind in `KIND_SINCE`; a file
 * of an older version that carries one is refused. Version 2 (WZ3, 8 Dec 2026) gives `comments` their shape. Version 1
 * (WZ2) kept the list as room and always wrote it empty; versions 1 to 3 are still read, their comments by the same
 * strict reader. The example `beispiele/pdf-werkzeug/Grundriss_EG_Messbeispiel.markierungen.json`
 * (`example-plan/example.ts`) is written in version 4: it uses the fields of version 3 but number and formula columns,
 * and of version 4 the `pageNames` and `nameFields`. Every id
 *
 * PF (13 Dec 2026) changes nothing in the file, so its version stays 4: a marking's `status` and `oz` (the LV-Position)
 * are no longer shown, set, exported or summed, but read as before and written back as they came (a new marking writes
 * „offen“ and an empty OZ, as it always did), so a file of an older session keeps them and an older reader reads every
 * new file. The own columns (version 3) and the height (version 3) were there already. (of markings, deductions, comments, regions, comparisons and redactions)
 * stands once in a file.
 *
 * `readMarkingFile` is strict and never throws: another format, another version („dieses Programm liest die
 * Fassungen 1 bis 4“), a field of the wrong kind or newer than the file's version refuses the whole file with one
 * German sentence. A field it does not know at all is passed over, except `depth`, which is named.
 */

export const MARKING_FILE_FORMAT = 'lvstudio-markierungen';
export const MARKING_FILE_VERSION = 4;
/**
 * The versions the reader takes: 1 (no comments yet), 2 (comments), 3 (PW session 1: deductions, height, Umfang, Radius,
 * Durchmesser, columns, tools, regions) and 4 (PW session 2: comparisons with a second page, `fromPdf`, page names and
 * their fields, redactions; PW session 3: count marks from the symbol search, areas from the room detection, recognised
 * text and comments quoting it).
 */
const READ_VERSIONS: readonly number[] = [1, 2, 3, 4];
/**
 * The version each optional field came with. A file of an older version that carries the field is
 * refused (it was not written by this program). A new optional field of version 4 goes here.
 */
const FIELD_SINCE: Readonly<Record<string, number>> = { deductions: 3, height: 3, quantity: 3, columns: 3, values: 3, colour: 3, line: 3, tool: 3, fromTools: 3, regions: 3, comparisons: 4, fromPdf: 4, pageNames: 4, nameFields: 4, redactions: 4, fromSymbolSearch: 4, fromRoomDetection: 4, recognisedText: 4, fromRecognition: 4 };
/** The version each marking kind came with, where it is later than 1; a file of an older version with the kind is refused. */
const KIND_SINCE: Readonly<Partial<Record<MarkupKind, number>>> = { umfang: 3, radius: 3, durchmesser: 3 };
/** The file name's ending, after the PDF's name without `.pdf`. */
export const MARKING_FILE_SUFFIX = '.markierungen.json';

export interface MarkingFile {
  pdf: { name: string; pages: number };
  /** The markings, the calibrations and the text comments. */
  state: MarkingState;
}

export type MarkingFileRead = { ok: true; file: MarkingFile } | { ok: false; reason: string };

/** The file name for the markings of `pdfName`: „Grundriss EG.markierungen.json“. */
export const markingFileName = (pdfName: string): string => `${pdfName.replace(/\.pdf$/i, '')}${MARKING_FILE_SUFFIX}`;

/* ---------- writing ---------- */

const pointOut = (p: Point): [number, number] => [p.x, p.y];

function calibrationOut(c: Calibration): Record<string, unknown> {
  return {
    page: c.seite,
    kind: c.art,
    metresPerUnit: c.meterJeEinheit,
    scale: c.massstab,
    source: c.quelle,
    confirmed: c.bestaetigt,
    ...(c.punkte ? { points: c.punkte.map(pointOut) } : {}),
    ...(c.strecke !== undefined ? { distance: c.strecke } : {}),
    sentence: c.satz,
  };
}

function deductionOut(d: Deduction): Record<string, unknown> {
  return { id: d.id, points: d.punkte.map(pointOut), snap: d.fang, ...(d.form ? { form: d.form } : {}), mode: d.modus ?? 'abziehen' };
}

function markingOut(m: Markup): Record<string, unknown> {
  return {
    id: m.id,
    page: m.seite,
    kind: m.art,
    points: m.punkte.map(pointOut),
    snap: m.fang,
    subject: m.bezeichnung,
    note: m.notiz,
    layer: m.ebene ?? '',
    status: m.status ?? 'offen',
    oz: m.oz ?? '',
    room: m.raum ?? '',
    ...(m.symbol ? { symbol: m.symbol } : {}),
    ...(m.form ? { form: m.form } : {}),
    ...(m.stempel ? { stamp: { word: m.stempel.wort, initials: m.stempel.kuerzel, date: m.stempel.datum } } : {}),
    ...(m.abzuege && m.abzuege.length > 0 ? { deductions: m.abzuege.map(deductionOut) } : {}),
    ...(m.hoehe !== undefined ? { height: m.hoehe } : {}),
    ...(m.menge !== undefined ? { quantity: m.menge } : {}),
    ...(m.werte && Object.keys(m.werte).length > 0 ? { values: { ...m.werte } } : {}),
    ...(m.farbe ? { colour: m.farbe } : {}),
    ...(m.linie ? { line: m.linie } : {}),
    ...(m.werkzeug ? { tool: { id: m.werkzeug.id, name: m.werkzeug.name } } : {}),
    ...(m.ausWerkzeugen ? { fromTools: true } : {}),
    ...(m.ausPdf ? { fromPdf: m.ausPdf } : {}),
    ...(m.art === 'zaehlen' && foundMarks(m) > 0 ? { fromSymbolSearch: m.punkte.map((_, i) => m.ausSymbolsuche?.[i] === true) } : {}),
    ...(m.art === 'flaeche' && m.ausRaumerkennung ? { fromRoomDetection: roomOriginOut(m.ausRaumerkennung) } : {}),
  };
}

function roomOriginOut(o: RoomOrigin): Record<string, unknown> {
  return { gap: o.luecke, onPaper: o.aufPapier, bridged: [...o.ueberbrueckt], arcs: o.bogen, ...(o.vonHand ? { byHand: true } : {}) };
}

function columnOut(c: MarkupColumn): Record<string, unknown> {
  return {
    id: c.id,
    name: c.name,
    kind: c.art,
    ...(c.art === 'auswahl' ? { options: [...(c.optionen ?? [])] } : {}),
    ...(c.art === 'formel' ? { formula: c.formel ?? '' } : {}),
    ...(c.einheit?.trim() ? { unit: c.einheit } : {}),
  };
}

const rectOut = (r: PageRect): [number, number, number, number] => [r.x0, r.y0, r.x1, r.y1];

function regionOut(r: Region): Record<string, unknown> {
  return { id: r.id, page: r.seite, name: r.name, rect: rectOut(r.rechteck), ...(r.kalibrierung ? { calibration: calibrationOut(r.kalibrierung) } : {}) };
}

function comparisonOut(c: PageComparison): Record<string, unknown> {
  const t = c.ausrichtung;
  return {
    id: c.id,
    page: c.seite,
    document: c.dokument,
    otherPage: c.andereSeite,
    open: c.offen,
    alignment: { a: t.a, b: t.b, e: t.e, f: t.f },
    by: c.wie,
    ...(c.paare && c.paare.length > 0 ? { pairs: c.paare.map((p) => ({ here: pointOut(p.hier), other: pointOut(p.dort) })) } : {}),
  };
}

/** The file's keys of the three fields (PW11), in English as every key. */
const FIELD_KEY: Readonly<Record<NameFieldKind, string>> = { plannummer: 'number', titel: 'title', index: 'index' };

function pageNameOut(n: PageName): Record<string, unknown> {
  const out: Record<string, unknown> = { page: n.seite, name: n.name };
  for (const k of NAME_FIELD_KINDS) if (n[k] !== undefined) out[FIELD_KEY[k]] = n[k];
  return out;
}

function nameFieldsOut(f: NameFields): Record<string, unknown> {
  const out: Record<string, unknown> = { page: f.seite, box: rectOut(f.box) };
  for (const k of NAME_FIELD_KINDS) {
    const r = f[k];
    if (r) out[FIELD_KEY[k]] = rectOut(r);
  }
  return out;
}

function commentOut(c: TextComment): Record<string, unknown> {
  return {
    id: c.id,
    number: c.nummer,
    kind: c.art,
    page: c.seite,
    ...(marksText(c.art) ? { quote: c.zitat, rects: c.rechtecke.map(rectOut) } : {}),
    ...(c.punkt ? { point: pointOut(c.punkt) } : {}),
    title: c.titel,
    text: c.text,
    initials: c.kuerzel,
    date: c.datum,
    status: c.status,
    replies: c.antworten.map((r) => ({ text: r.text, initials: r.kuerzel, date: r.datum })),
    ...(c.ausPdf ? { fromPdf: c.ausPdf } : {}),
    ...(c.ausErkennung ? { fromRecognition: true } : {}),
  };
}

/**
 * The recognised text (PW15) as the file keeps it, written compactly: a page's fields on one line and each word on a
 * line of its own (a scan of 50 pages has some 20 000 words; one number per line would make the file about three times
 * as large). It is JSON all the same.
 */
function recognisedOut(pages: readonly RecognisedPage[]): string {
  const page = (p: RecognisedPage): string => {
    const head = JSON.stringify({ page: p.seite, lines: p.zeilen, turn: p.drehung, dpi: p.dpi, engine: p.verfahren, date: p.datum }).slice(0, -1);
    const words = p.woerter.map((w) => `      ${JSON.stringify({ text: w.text, rect: rectOut(w.rechteck), confidence: w.sicherheit, line: w.zeile, ...(w.geprueft ? { checked: true } : {}) })}`);
    return words.length === 0 ? `    ${head},"words":[]}` : `    ${head},"words":[\n${words.join(',\n')}\n    ]}`;
  };
  return `[\n${pages.map(page).join(',\n')}\n  ]`;
}

/** The marking file as text (JSON, two spaces). */
export function writeMarkingFile(file: MarkingFile): string {
  const calibrations = [...file.state.calibrations.values()].sort((a, b) => a.seite - b.seite).map(calibrationOut);
  const recognised = file.state.recognised && file.state.recognised.length > 0 ? file.state.recognised : null;
  const text = JSON.stringify(
    {
      format: MARKING_FILE_FORMAT,
      version: MARKING_FILE_VERSION,
      pdf: { name: file.pdf.name, pages: file.pdf.pages },
      calibrations,
      markings: file.state.markups.map(markingOut),
      comments: file.state.comments.map(commentOut),
      ...(file.state.columns && file.state.columns.length > 0 ? { columns: file.state.columns.map(columnOut) } : {}),
      ...(file.state.regions && file.state.regions.length > 0 ? { regions: file.state.regions.map(regionOut) } : {}),
      ...(file.state.comparisons && file.state.comparisons.length > 0 ? { comparisons: file.state.comparisons.map(comparisonOut) } : {}),
      ...(file.state.pageNames && file.state.pageNames.length > 0 ? { pageNames: file.state.pageNames.map(pageNameOut) } : {}),
      ...(file.state.nameFields ? { nameFields: nameFieldsOut(file.state.nameFields) } : {}),
      // the rectangles only, never the term a mark was made for; a hit without a place for a bar (`ohne-ort`) not at all
      ...(file.state.redactions?.some((r) => r.ort !== 'ohne-ort') ? { redactions: file.state.redactions.filter((r) => r.ort !== 'ohne-ort').map((r) => ({ id: r.id, page: r.seite, rect: rectOut(r.rechteck) })) } : {}),
    },
    null,
    2,
  );
  // the recognised text last, in its compact form (PW15)
  return `${recognised ? `${text.slice(0, -2)},\n  "recognisedText": ${recognisedOut(recognised)}\n}` : text}\n`;
}

/* ---------- reading ---------- */

/** A refusal on the way: the reader stops at the first and says it. */
class Refused extends Error {}

const refuse = (reason: string): never => {
  throw new Refused(reason);
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown, what: string): Obj => (isObj(v) ? v : refuse(`${what} ist kein Eintrag mit Feldern.`));
const text = (o: Obj, key: string, what: string, optional = false): string => {
  const v = o[key];
  if (v === undefined && optional) return '';
  return typeof v === 'string' ? v : refuse(`${what}: „${key}“ ist kein Text.`);
};
const num = (o: Obj, key: string, what: string): number => {
  const v = o[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : refuse(`${what}: „${key}“ ist keine Zahl.`);
};
const page = (o: Obj, what: string): number => {
  const v = num(o, 'page', what);
  return Number.isInteger(v) && v >= 1 ? v : refuse(`${what}: die Seite ${v} gibt es nicht.`);
};
function oneOf<T extends string>(o: Obj, key: string, list: readonly T[], what: string, fallback?: T): T {
  const v = o[key];
  if (v === undefined && fallback !== undefined) return fallback;
  return typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : refuse(`${what}: „${String(v)}“ ist als ${key} unbekannt.`);
}
function pointIn(v: unknown, what: string): Point {
  if (Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n))) return { x: v[0] as number, y: v[1] as number };
  return refuse(`${what}: ein Punkt ist nicht [x, y].`);
}
/** Whether the optional field `key` is there; in a file older than the field's version it refuses the file. */
function present(o: Obj, key: string, version: number, what: string): boolean {
  if (o[key] === undefined) return false;
  const since = FIELD_SINCE[key] ?? 1;
  return version >= since ? true : refuse(`${what}: „${key}“ gibt es erst ab Fassung ${since}, die Datei hat Fassung ${version}.`);
}
/** The points and their snaps (`snap` may be missing: then none was snapped). */
function pointsIn(o: Obj, what: string): { punkte: Point[]; fang: (SnapKind | null)[] } {
  if (!Array.isArray(o.points) || o.points.length === 0) refuse(`${what}: „points“ ist keine Liste von Punkten.`);
  const punkte = (o.points as unknown[]).map((p) => pointIn(p, what));
  const snapRaw = o.snap === undefined ? punkte.map(() => null) : o.snap;
  if (!Array.isArray(snapRaw) || snapRaw.length !== punkte.length) refuse(`${what}: „snap“ passt nicht zu den Punkten.`);
  const fang = (snapRaw as unknown[]).map((f): SnapKind | null =>
    f === null ? null : typeof f === 'string' && (SNAP_KINDS as readonly string[]).includes(f) ? (f as SnapKind) : refuse(`${what}: „${String(f)}“ ist als Fang unbekannt.`),
  );
  return { punkte, fang };
}

function calibrationIn(v: unknown, what: string): Calibration {
  const o = obj(v, what);
  const kind = oneOf(o, 'kind', ['zwei-punkte', 'massstab'] as const, what);
  const metres = num(o, 'metresPerUnit', what);
  const scale = num(o, 'scale', what);
  if (!(metres > 0) || !(scale > 0)) refuse(`${what}: der Maßstab ist nicht größer als 0.`);
  const confirmed = o.confirmed;
  if (typeof confirmed !== 'boolean') refuse(`${what}: „confirmed“ ist weder ja noch nein.`);
  let points: [Point, Point] | undefined;
  if (o.points !== undefined) {
    if (!Array.isArray(o.points) || o.points.length !== 2) refuse(`${what}: „points“ sind nicht zwei Punkte.`);
    const [a, b] = (o.points as unknown[]).map((p) => pointIn(p, what));
    points = [a as Point, b as Point];
  }
  const distance = o.distance === undefined ? undefined : num(o, 'distance', what);
  return {
    art: kind,
    seite: page(o, what),
    meterJeEinheit: metres,
    massstab: scale,
    quelle: oneOf(o, 'source', ['planer', 'plankopf'] as const, what),
    bestaetigt: confirmed as boolean,
    ...(points ? { punkte: points } : {}),
    ...(distance !== undefined ? { strecke: distance } : {}),
    satz: text(o, 'sentence', what),
  };
}

function deductionIn(v: unknown, k: number, marking: string): Deduction {
  const what = `${marking}, Abzug ${k + 1}`;
  const o = obj(v, what);
  const id = text(o, 'id', what);
  if (id === '') refuse(`${what} hat keine Kennung.`);
  const { punkte, fang } = pointsIn(o, what);
  if (punkte.length < 3) refuse(`${what} hat weniger als drei Punkte.`);
  return {
    id,
    punkte,
    fang,
    ...(o.form !== undefined ? { form: oneOf(o, 'form', ['polygon', 'rechteck'] as const, what) } : {}),
    modus: oneOf(o, 'mode', DEDUCTION_MODES, what, 'abziehen'),
  };
}

function columnIn(v: unknown, i: number, before: readonly MarkupColumn[]): MarkupColumn {
  const what = `Spalte ${i + 1}`;
  const o = obj(v, what);
  const id = text(o, 'id', what);
  if (id === '') refuse(`${what} hat keine Kennung.`);
  if (before.some((c) => c.id === id)) refuse(`Die Kennung „${id}“ steht für zwei Spalten.`);
  const name = text(o, 'name', what);
  const problem = columnNameProblem(before, name);
  if (problem) refuse(`${what}: ${problem}`);
  const kind: ColumnKind = oneOf(o, 'kind', COLUMN_KINDS, what);
  const c: MarkupColumn = { id, name: name.trim(), art: kind };
  if (o.options !== undefined) {
    if (kind !== 'auswahl') refuse(`${what}: nur eine Auswahlspalte hat „options“.`);
    if (!Array.isArray(o.options) || !o.options.every((x) => typeof x === 'string')) refuse(`${what}: „options“ ist keine Liste von Texten.`);
  }
  if (kind === 'auswahl') {
    if (o.options === undefined) refuse(`${what}: eine Auswahlspalte ohne „options“.`);
    c.optionen = [...(o.options as string[])];
  }
  if (o.formula !== undefined && kind !== 'formel') refuse(`${what}: nur eine Formelspalte hat „formula“.`);
  if (kind === 'formel') c.formel = text(o, 'formula', what);
  if (o.unit !== undefined) {
    if (kind !== 'zahl' && kind !== 'formel') refuse(`${what}: nur eine Zahl- oder Formelspalte hat „unit“.`);
    const unit = text(o, 'unit', what);
    if (unit.trim() !== '') c.einheit = unit;
  }
  return c;
}

/** A marking's values of the planner's columns: each by the id of a column of the file, of that column's kind. */
function valuesIn(o: Obj, what: string, columns: readonly MarkupColumn[]): Record<string, ColumnValue> {
  const values = obj(o.values, `${what}, „values“`);
  const out: Record<string, ColumnValue> = {};
  for (const [id, v] of Object.entries(values)) {
    const c = columns.find((x) => x.id === id);
    if (!c) refuse(`${what}: „values“ nennt die Spalte „${id}“, die die Datei nicht hat.`);
    const column = c as MarkupColumn;
    if (column.art === 'formel') refuse(`${what}: die Formelspalte „${column.name}“ hat keinen eingetragenen Wert; sie wird berechnet.`);
    if (column.art === 'zahl' ? typeof v !== 'number' || !Number.isFinite(v) : typeof v !== 'string')
      refuse(`${what}: der Wert der Spalte „${column.name}“ ist ${column.art === 'zahl' ? 'keine Zahl' : 'kein Text'}.`);
    if (v !== '') out[id] = v as ColumnValue;
  }
  return out;
}

function markingIn(v: unknown, i: number, version: number, columns: readonly MarkupColumn[] = []): Markup {
  const what = `Markierung ${i + 1}`;
  const o = obj(v, what);
  const id = text(o, 'id', what);
  if (id === '') refuse(`${what} hat keine Kennung.`);
  const kind: MarkupKind = oneOf(o, 'kind', MARKUP_KINDS, what);
  const since = KIND_SINCE[kind] ?? 1;
  if (version < since) refuse(`${what}: die Art „${kind}“ gibt es erst ab Fassung ${since}, die Datei hat Fassung ${version}.`);
  const { punkte, fang } = pointsIn(o, what);
  if (isCircleKind(kind) && !circleWay(kind, punkte.length)) refuse(`${what}: ein ${kind === 'radius' ? 'Radius' : 'Durchmesser'} hat zwei oder drei Punkte, nicht ${punkte.length}.`);
  const status: MarkupStatus = oneOf(o, 'status', MARKUP_STATUSES, what, 'offen');
  const m: Markup = {
    id,
    seite: page(o, what),
    art: kind,
    punkte,
    fang,
    bezeichnung: text(o, 'subject', what, true),
    notiz: text(o, 'note', what, true),
  };
  // a Status other than „offen“ (from an older session) is kept as it came; „offen“ is what every marking writes (PF)
  if (status !== 'offen') m.status = status;
  const layer = text(o, 'layer', what, true);
  if (layer) m.ebene = layer;
  const oz = text(o, 'oz', what, true);
  if (oz) m.oz = oz;
  const room = text(o, 'room', what, true);
  if (room) m.raum = room;
  const symbol = text(o, 'symbol', what, true);
  if (symbol) m.symbol = symbol;
  if (o.form !== undefined) m.form = oneOf(o, 'form', ['polygon', 'rechteck'] as const, what);
  if (o.stamp !== undefined) {
    const s = obj(o.stamp, `${what}, Stempel`);
    const word: StampWord = oneOf(s, 'word', STAMP_WORDS, what);
    const date = text(s, 'date', what);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) refuse(`${what}: das Datum des Stempels ist nicht JJJJ-MM-TT.`);
    m.stempel = { wort: word, kuerzel: text(s, 'initials', what, true), datum: date };
  }
  if (kind === 'stempel' && !m.stempel) refuse(`${what} ist ein Stempel ohne Inhalt.`);
  if (present(o, 'deductions', version, what)) {
    if (kind !== 'flaeche') refuse(`${what}: nur eine Fläche hat Abzüge.`);
    if (!Array.isArray(o.deductions)) refuse(`${what}: „deductions“ ist keine Liste.`);
    const list = (o.deductions as unknown[]).map((d, k) => deductionIn(d, k, what));
    if (list.length > 0) m.abzuege = list;
  }
  // a height as the planner typed it (one not above 0 stays, and the row says so); which quantity counts.
  // Unknown fields are otherwise passed over; `depth` is named, so an area's height is never lost without a word
  if (o.depth !== undefined) refuse(`${what}: das Feld „depth“ gibt es nicht; die Höhe einer Fläche steht wie die einer Länge in „height“.`);
  if (present(o, 'height', version, what)) {
    if (!takesHeight(kind)) refuse(`${what}: nur eine Länge, eine Polylinie, ein Umfang oder eine Fläche hat eine Höhe.`);
    m.hoehe = num(o, 'height', what);
  }
  if (present(o, 'quantity', version, what)) {
    const choices = quantityChoices(kind);
    if (!choices) refuse(`${what}: nur Länge, Polylinie, Umfang und Fläche haben eine Wahl der Menge.`);
    m.menge = oneOf(o, 'quantity', choices as readonly QuantityChoice[], what);
  }
  if (present(o, 'values', version, what)) {
    const values = valuesIn(o, what, columns);
    if (Object.keys(values).length > 0) m.werte = values;
  }
  // its look and the tool it was drawn with (PW5)
  if (present(o, 'colour', version, what)) m.farbe = oneOf(o, 'colour', MARK_COLOURS, what);
  if (present(o, 'line', version, what)) m.linie = oneOf(o, 'line', LINE_KINDS, what);
  if (present(o, 'tool', version, what)) {
    const t = obj(o.tool, `${what}, „tool“`);
    const id = text(t, 'id', `${what}, „tool“`);
    if (id === '') refuse(`${what}: das Werkzeug hat keine Kennung.`);
    m.werkzeug = { id, name: text(t, 'name', `${what}, „tool“`) };
  }
  if (present(o, 'fromTools', version, what)) {
    if (kind !== 'legende') refuse(`${what}: nur eine Legende füllt sich aus Werkzeugen.`);
    if (o.fromTools !== true) refuse(`${what}: „fromTools“ ist nicht ja.`);
    m.ausWerkzeugen = true;
  }
  const fromPdf = fromPdfIn(o, version, what);
  if (fromPdf) m.ausPdf = fromPdf;
  // per count mark: from „Gleiche finden“, confirmed (PW13)
  if (present(o, 'fromSymbolSearch', version, what)) {
    if (kind !== 'zaehlen') refuse(`${what}: nur Zählmarken können aus der Symbolsuche stammen.`);
    const list = o.fromSymbolSearch;
    if (!Array.isArray(list) || list.length !== punkte.length || !list.every((x) => typeof x === 'boolean')) refuse(`${what}: „fromSymbolSearch“ ist nicht je Zählmarke ja oder nein.`);
    if ((list as boolean[]).some((x) => x)) m.ausSymbolsuche = [...(list as boolean[])];
  }
  // an area from „Raum per Klick“ (PW14)
  if (present(o, 'fromRoomDetection', version, what)) {
    if (kind !== 'flaeche') refuse(`${what}: nur eine Fläche kann aus der Raumerkennung stammen.`);
    m.ausRaumerkennung = roomOriginIn(o.fromRoomDetection, what);
  }
  return m;
}

/** Where an area from „Raum per Klick“ came from: the gap (a number ab 0) and its unit, the widths closed, arcs, by hand. */
function roomOriginIn(v: unknown, marking: string): RoomOrigin {
  const what = `${marking}, „fromRoomDetection“`;
  const o = obj(v, what);
  const luecke = num(o, 'gap', what);
  if (luecke < 0) refuse(`${what}: die Lücke ist kleiner als 0.`);
  if (typeof o.onPaper !== 'boolean') refuse(`${what}: „onPaper“ ist weder ja noch nein.`);
  if (!Array.isArray(o.bridged) || !o.bridged.every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0)) refuse(`${what}: „bridged“ ist keine Liste von Breiten über 0.`);
  if (typeof o.arcs !== 'boolean') refuse(`${what}: „arcs“ ist weder ja noch nein.`);
  if (o.byHand !== undefined && o.byHand !== true) refuse(`${what}: „byHand“ ist nicht ja.`);
  return { luecke, aufPapier: o.onPaper as boolean, ueberbrueckt: [...(o.bridged as number[])], bogen: o.arcs as boolean, ...(o.byHand === true ? { vonHand: true as const } : {}) };
}

/** Where a marking or comment was taken over from (PW8): pdf.js's id of the PDF's annotation, a text not empty. */
function fromPdfIn(o: Obj, version: number, what: string): string | null {
  if (!present(o, 'fromPdf', version, what)) return null;
  const id = text(o, 'fromPdf', what);
  return id.trim() === '' ? refuse(`${what}: „fromPdf“ ist leer.`) : id;
}

const day = (o: Obj, what: string): string => {
  const v = text(o, 'date', what);
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : refuse(`${what}: das Datum ist nicht JJJJ-MM-TT.`);
};

function rectIn(v: unknown, what: string): PageRect {
  if (Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    const [x0, y0, x1, y1] = v as number[];
    return { x0: x0 as number, y0: y0 as number, x1: x1 as number, y1: y1 as number };
  }
  return refuse(`${what}: ein Rechteck ist nicht [x0, y0, x1, y1].`);
}

function replyIn(v: unknown, what: string): CommentReply {
  const o = obj(v, `${what}, Antwort`);
  return { text: text(o, 'text', `${what}, Antwort`), kuerzel: text(o, 'initials', `${what}, Antwort`, true), datum: day(o, `${what}, Antwort`) };
}

function commentIn(v: unknown, i: number, version: number): TextComment {
  const what = `Kommentar ${i + 1}`;
  const o = obj(v, what);
  const id = text(o, 'id', what);
  if (id === '') refuse(`${what} hat keine Kennung.`);
  const nummer = num(o, 'number', what);
  if (!Number.isInteger(nummer) || nummer < 1) refuse(`${what}: die Nummer ${nummer} ist keine ganze Zahl über 0.`);
  const kind: CommentKind = oneOf(o, 'kind', COMMENT_KINDS, what);
  const status: CommentStatus = oneOf(o, 'status', COMMENT_STATUSES, what);
  let zitat = '';
  let rechtecke: PageRect[] = [];
  let punkt: Point | undefined;
  if (marksText(kind)) {
    zitat = text(o, 'quote', what);
    if (!Array.isArray(o.rects) || o.rects.length === 0) refuse(`${what}: „rects“ ist keine Liste von Rechtecken.`);
    rechtecke = (o.rects as unknown[]).map((r) => rectIn(r, what));
  } else {
    if (o.point === undefined) refuse(`${what}: eine ${kind === 'notiz' ? 'Notiz' : 'Textstelle'} ohne „point“.`);
    punkt = pointIn(o.point, what);
  }
  const replies = o.replies === undefined ? [] : o.replies;
  if (!Array.isArray(replies)) refuse(`${what}: „replies“ ist keine Liste.`);
  const fromPdf = fromPdfIn(o, version, what);
  const fromRecognition = present(o, 'fromRecognition', version, what);
  if (fromRecognition && (o.fromRecognition !== true || !marksText(kind))) refuse(`${what}: „fromRecognition“ ist nicht ja oder steht an einem Kommentar ohne Zitat.`);
  return {
    id,
    nummer,
    art: kind,
    seite: page(o, what),
    zitat,
    rechtecke,
    ...(punkt ? { punkt } : {}),
    titel: text(o, 'title', what, true),
    text: text(o, 'text', what, true),
    kuerzel: text(o, 'initials', what, true),
    datum: day(o, what),
    status,
    antworten: (replies as unknown[]).map((r) => replyIn(r, what)),
    ...(fromPdf ? { ausPdf: fromPdf } : {}),
    ...(fromRecognition ? { ausErkennung: true as const } : {}),
  };
}

/** A page's recognised text (PW15), checked against the pages read before it: one entry per page, words with text and area. */
function recognisedIn(v: unknown, i: number, before: readonly RecognisedPage[]): RecognisedPage {
  const what = `Erkannter Text ${i + 1}`;
  const o = obj(v, what);
  const seite = page(o, what);
  if (before.some((p) => p.seite === seite)) refuse(`Seite ${seite} hat zweimal erkannten Text.`);
  if (!Array.isArray(o.words)) refuse(`${what}: „words“ ist keine Liste.`);
  const woerter = (o.words as unknown[]).map((x, k): RecognisedWord => {
    const wWhat = `${what}, Wort ${k + 1}`;
    const w = obj(x, wWhat);
    const t = text(w, 'text', wWhat).trim();
    if (t === '') refuse(`${wWhat}: der Text ist leer.`);
    const r = rectIn(w.rect, wWhat);
    if (!(r.x1 > r.x0 && r.y1 > r.y0)) refuse(`${wWhat}: das Rechteck hat keine Fläche.`);
    const sicherheit = num(w, 'confidence', wWhat);
    if (sicherheit < 0 || sicherheit > 100) refuse(`${wWhat}: „confidence“ liegt nicht zwischen 0 und 100.`);
    const zeile = num(w, 'line', wWhat);
    if (!Number.isInteger(zeile) || zeile < 0) refuse(`${wWhat}: „line“ ist keine ganze Zahl ab 0.`);
    if (w.checked !== undefined && w.checked !== true) refuse(`${wWhat}: „checked“ ist nicht ja.`);
    return { text: t, rechteck: r, sicherheit, zeile, ...(w.checked === true ? { geprueft: true as const } : {}) };
  });
  const zeilen = num(o, 'lines', what);
  if (!Number.isInteger(zeilen) || zeilen < 0) refuse(`${what}: „lines“ ist keine ganze Zahl ab 0.`);
  const turn = num(o, 'turn', what);
  if (!(RECOGNITION_TURNS as readonly number[]).includes(turn)) refuse(`${what}: die Drehung ${turn} ist nicht 0, 90, 180 oder 270.`);
  const dpi = num(o, 'dpi', what);
  if (!(dpi > 0)) refuse(`${what}: „dpi“ ist nicht größer als 0.`);
  return { seite, woerter, zeilen, drehung: turn as RecognitionTurn, dpi, verfahren: text(o, 'engine', what), datum: day(o, what) };
}

/** A region (PW6), checked against the regions read before it: an id, a name free on its page, area, no overlap, its calibration of its page. */
function regionIn(v: unknown, i: number, before: readonly Region[]): Region {
  const what = `Ausschnitt ${i + 1}`;
  const o = obj(v, what);
  const id = text(o, 'id', what);
  if (id === '') refuse(`${what} hat keine Kennung.`);
  if (before.some((r) => r.id === id)) refuse(`Die Kennung „${id}“ steht für zwei Ausschnitte.`);
  const seite = page(o, what);
  const name = text(o, 'name', what);
  const nameProblem = regionNameProblem(before, seite, name);
  if (nameProblem) refuse(`${what}: ${nameProblem}`);
  const raw = rectIn(o.rect, what);
  const r: Region = { id, seite, name: name.trim(), rechteck: regionRect({ x: raw.x0, y: raw.y0 }, { x: raw.x1, y: raw.y1 }) };
  if (!hasArea(r.rechteck)) refuse(`${what}: ${regionWord(r)} hat keine Fläche.`);
  const other = before.find((x) => x.seite === seite && rectsOverlap(x.rechteck, r.rechteck));
  if (other) refuse(`${regionWord(other)} und ${regionWord(r)} auf Seite ${seite} überlappen sich; Ausschnitte dürfen sich nur an den Kanten berühren.`);
  if (o.calibration !== undefined) {
    const cal = calibrationIn(o.calibration, `${what}, Maßstab`);
    if (cal.seite !== seite) refuse(`${what}: der Maßstab nennt Seite ${cal.seite}, der Ausschnitt liegt auf Seite ${seite}.`);
    r.kalibrierung = cal;
  }
  return r;
}

/** A comparison with a second page (PW7), checked against those read before it: an id, one per page, a transform that can be undone, pairs only by points. */
function comparisonIn(v: unknown, i: number, before: readonly PageComparison[]): PageComparison {
  const what = `Vergleich ${i + 1}`;
  const o = obj(v, what);
  const id = text(o, 'id', what);
  if (id === '') refuse(`${what} hat keine Kennung.`);
  if (before.some((c) => c.id === id)) refuse(`Die Kennung „${id}“ steht für zwei Vergleiche.`);
  const seite = page(o, what);
  if (before.some((c) => c.seite === seite)) refuse(`Seite ${seite} hat zwei Vergleiche; eine Seite wird mit höchstens einer zweiten verglichen.`);
  const dokument = text(o, 'document', what);
  if (dokument.trim() === '') refuse(`${what} nennt keine zweite PDF.`);
  const other = num(o, 'otherPage', what);
  if (!Number.isInteger(other) || other < 1) refuse(`${what}: die zweite Seite ${other} gibt es nicht.`);
  const t = obj(o.alignment, `${what}, „alignment“`);
  const ausrichtung = { a: num(t, 'a', `${what}, „alignment“`), b: num(t, 'b', `${what}, „alignment“`), e: num(t, 'e', `${what}, „alignment“`), f: num(t, 'f', `${what}, „alignment“`) };
  if (!(Math.hypot(ausrichtung.a, ausrichtung.b) > 0)) refuse(`${what}: die Ausrichtung hat keinen Maßstab.`);
  const wie: AlignmentWay = oneOf(o, 'by', ALIGNMENT_WAYS, what);
  const c: PageComparison = { id, seite, dokument, andereSeite: other, offen: oneOf(o, 'open', COMPARE_ROLES, what), ausrichtung, wie };
  if (o.pairs !== undefined) {
    if (wie !== 'punkte') refuse(`${what}: nur ein Vergleich, der an Punkten ausgerichtet ist, hat „pairs“.`);
    if (!Array.isArray(o.pairs)) refuse(`${what}: „pairs“ ist keine Liste.`);
    c.paare = (o.pairs as unknown[]).map((p, k) => {
      const pair = obj(p, `${what}, Punktpaar ${k + 1}`);
      return { hier: pointIn(pair.here, `${what}, Punktpaar ${k + 1}`), dort: pointIn(pair.other, `${what}, Punktpaar ${k + 1}`) };
    });
  }
  if (wie === 'punkte' && (!c.paare || c.paare.length < MIN_PAIRS || c.paare.length > MAX_PAIRS)) refuse(`${what}: an Punkten ausgerichtet, aber nicht mit zwei oder drei Punktpaaren.`);
  return c;
}

/** A page's name (PW11), checked against the names read before it: a page, a name that is not empty, one per page. */
function pageNameIn(v: unknown, i: number, before: readonly PageName[]): PageName {
  const what = `Seitenname ${i + 1}`;
  const o = obj(v, what);
  const seite = page(o, what);
  if (before.some((n) => n.seite === seite)) refuse(`Seite ${seite} hat zwei Namen.`);
  const name = text(o, 'name', what).trim();
  if (name === '') refuse(`${what}: der Name ist leer.`);
  const n: PageName = { seite, name };
  for (const k of NAME_FIELD_KINDS) {
    if (o[FIELD_KEY[k]] === undefined) continue;
    const part = text(o, FIELD_KEY[k], what).trim();
    if (part !== '') n[k] = part;
  }
  return n;
}

/** The fields of the title block (PW11): a page, its box and at least one field, each a rectangle with area. */
function nameFieldsIn(v: unknown): NameFields {
  const what = '„nameFields“';
  const o = obj(v, what);
  const box = rectIn(o.box, `${what}, „box“`);
  if (!fieldHasArea(box)) refuse(`${what}: die Seite hat keine Fläche.`);
  const f: NameFields = { seite: page(o, what), box };
  for (const k of NAME_FIELD_KINDS) {
    if (o[FIELD_KEY[k]] === undefined) continue;
    const r = rectIn(o[FIELD_KEY[k]], `${what}, „${FIELD_KEY[k]}“`);
    if (!fieldHasArea(r)) refuse(`${what}: das Feld „${NAME_FIELD_WORD[k]}“ hat keine Fläche.`);
    f[k] = r;
  }
  if (NAME_FIELD_KINDS.every((k) => f[k] === undefined)) refuse(`${what} nennt kein Feld.`);
  return f;
}

/** A mark to blacken (PW12): an id, a page, a rectangle with area; read as a plain area (a file never holds a term). */
function redactionIn(v: unknown, i: number): RedactionMark {
  const what = `Schwärzung ${i + 1}`;
  const o = obj(v, what);
  const id = text(o, 'id', what);
  if (id === '') refuse(`${what} hat keine Kennung.`);
  if (o.term !== undefined) refuse(`${what}: ein Suchbegriff wird nie in der Datei gespeichert.`);
  const r = rectIn(o.rect, what);
  const rechteck = { x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) };
  if (!markHasArea(rechteck)) refuse(`${what} hat keine Fläche.`);
  return { id, seite: page(o, what), rechteck };
}

/** The marking file from its text, or the one reason it is refused. Never throws. */
export function readMarkingFile(raw: string): MarkingFileRead {
  let data: unknown;
  try {
    data = JSON.parse(raw.replace(/^﻿/, ''));
  } catch {
    return { ok: false, reason: 'Die Datei ist kein lesbares JSON.' };
  }
  try {
    const o = obj(data, 'Die Datei');
    if (o.format !== MARKING_FILE_FORMAT) return { ok: false, reason: 'Die Datei ist keine Markierungsdatei des PDF-Werkzeugs.' };
    if (typeof o.version !== 'number' || !READ_VERSIONS.includes(o.version)) {
      return { ok: false, reason: `Die Markierungsdatei hat die Fassung ${String(o.version)}; dieses Programm liest die Fassungen 1 bis ${MARKING_FILE_VERSION}.` };
    }
    const version = o.version;
    const pdf = obj(o.pdf, '„pdf“');
    const pages = num(pdf, 'pages', '„pdf“');
    if (!Number.isInteger(pages) || pages < 1) refuse('„pdf“: die Seitenzahl ist keine ganze Zahl über 0.');
    if (!Array.isArray(o.calibrations)) refuse('„calibrations“ ist keine Liste.');
    if (!Array.isArray(o.markings)) refuse('„markings“ ist keine Liste.');
    const comments = o.comments === undefined ? [] : o.comments;
    if (!Array.isArray(comments)) refuse('„comments“ ist keine Liste.');
    const calibrations = new Map<number, Calibration>();
    (o.calibrations as unknown[]).forEach((c, i) => {
      const cal = calibrationIn(c, `Maßstab ${i + 1}`);
      if (calibrations.has(cal.seite)) refuse(`Seite ${cal.seite} hat zwei Maßstäbe.`);
      calibrations.set(cal.seite, cal);
    });
    const columns: MarkupColumn[] = [];
    if (present(o, 'columns', version, 'Die Datei')) {
      if (!Array.isArray(o.columns)) refuse('„columns“ ist keine Liste.');
      for (const [i, c] of (o.columns as unknown[]).entries()) columns.push(columnIn(c, i, columns));
    }
    const regions: Region[] = [];
    if (present(o, 'regions', version, 'Die Datei')) {
      if (!Array.isArray(o.regions)) refuse('„regions“ ist keine Liste.');
      for (const [i, r] of (o.regions as unknown[]).entries()) regions.push(regionIn(r, i, regions));
    }
    const comparisons: PageComparison[] = [];
    if (present(o, 'comparisons', version, 'Die Datei')) {
      if (!Array.isArray(o.comparisons)) refuse('„comparisons“ ist keine Liste.');
      for (const [i, c] of (o.comparisons as unknown[]).entries()) comparisons.push(comparisonIn(c, i, comparisons));
    }
    const pageNames: PageName[] = [];
    if (present(o, 'pageNames', version, 'Die Datei')) {
      if (!Array.isArray(o.pageNames)) refuse('„pageNames“ ist keine Liste.');
      for (const [i, n] of (o.pageNames as unknown[]).entries()) pageNames.push(pageNameIn(n, i, pageNames));
      pageNames.sort((a, b) => a.seite - b.seite);
    }
    const nameFields = present(o, 'nameFields', version, 'Die Datei') ? nameFieldsIn(o.nameFields) : undefined;
    const redactions: RedactionMark[] = [];
    if (present(o, 'redactions', version, 'Die Datei')) {
      if (!Array.isArray(o.redactions)) refuse('„redactions“ ist keine Liste.');
      for (const [i, r] of (o.redactions as unknown[]).entries()) redactions.push(redactionIn(r, i));
    }
    const recognised: RecognisedPage[] = [];
    if (present(o, 'recognisedText', version, 'Die Datei')) {
      if (!Array.isArray(o.recognisedText)) refuse('„recognisedText“ ist keine Liste.');
      for (const [i, r] of (o.recognisedText as unknown[]).entries()) recognised.push(recognisedIn(r, i, recognised));
      recognised.sort((a, b) => a.seite - b.seite);
    }
    const markups = (o.markings as unknown[]).map((m, i) => markingIn(m, i, version, columns));
    const notes = (comments as unknown[]).map((c, i) => commentIn(c, i, version));
    const ids = new Set<string>();
    for (const m of [...markups, ...markups.flatMap((x) => x.abzuege ?? []), ...notes, ...regions, ...comparisons, ...redactions]) {
      if (ids.has(m.id)) refuse(`Die Kennung „${m.id}“ steht zweimal in der Datei.`);
      ids.add(m.id);
    }
    const numbers = new Set<number>();
    for (const c of notes) {
      if (numbers.has(c.nummer)) refuse(`Die Kommentarnummer ${c.nummer} steht zweimal in der Datei.`);
      numbers.add(c.nummer);
    }
    return {
      ok: true,
      file: { pdf: { name: text(pdf, 'name', '„pdf“'), pages }, state: { markups, calibrations, comments: notes, ...(columns.length > 0 ? { columns } : {}), ...(regions.length > 0 ? { regions } : {}), ...(comparisons.length > 0 ? { comparisons } : {}), ...(pageNames.length > 0 ? { pageNames } : {}), ...(nameFields ? { nameFields } : {}), ...(redactions.length > 0 ? { redactions } : {}), ...(recognised.length > 0 ? { recognised } : {}) } },
    };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, reason: e.message };
    return { ok: false, reason: 'Die Markierungsdatei ließ sich nicht lesen.' };
  }
}

/**
 * Whether a marking file belongs to the open PDF: the sentences that say where it differs (empty when
 * the name and the page count match). Markings on pages the open PDF does not have are counted.
 */
export function markingFileMismatch(file: MarkingFile, pdfName: string, pages: number): string[] {
  const out: string[] = [];
  if (file.pdf.name !== pdfName) out.push(`Die Markierungen gehören zu „${file.pdf.name}“, geöffnet ist „${pdfName}“.`);
  if (file.pdf.pages !== pages) out.push(`Die Datei kennt ${file.pdf.pages === 1 ? 'eine Seite' : `${file.pdf.pages} Seiten`}, diese PDF hat ${pages === 1 ? 'eine' : pages}.`);
  const beyond = file.state.markups.filter((m) => m.seite > pages).length;
  if (beyond > 0) out.push(`${beyond === 1 ? 'Eine Markierung liegt' : `${beyond} Markierungen liegen`} auf Seiten, die diese PDF nicht hat; sie bleiben erhalten, werden aber nicht gezeigt.`);
  const notesBeyond = file.state.comments.filter((c) => c.seite > pages).length;
  if (notesBeyond > 0) out.push(`${notesBeyond === 1 ? 'Ein Kommentar liegt' : `${notesBeyond} Kommentare liegen`} auf Seiten, die diese PDF nicht hat; sie bleiben erhalten, werden aber nicht gezeigt.`);
  return out;
}
