import type { Calibration } from '../quantities/calibration.js';
import type { SnapKind } from '../tool/snap.js';
import type { MarkupColumn } from '../tool/columns.js';
import type { Markup } from '../tool/markup.js';
import type { PageRect } from '../tool/comment.js';
import type { MarkingFile } from '../tool/marking-file.js';
import type { NameFields, PageName } from '../tool/page-names.js';
import type { Region } from '../tool/region.js';
import { type MarkupTool, type ToolSet, toolFromMarkup } from '../tool/toolbox.js';
import type { Point } from '../view/types.js';
import { PT_PER_MM, rounded } from './pdf-writer.js';
import { COLUMN, DETAIL_FRAME_MM, DOORS, detailPoint, MAT, planPoint, SHAFT, SHEET, sheetPdf, sheetPoint, TABLE, type Rect } from './sheet.js';

/**
 * The example of the PDF tool (PW, session 1), shipped so the standalone tool can open it with one click
 * („Beispiel öffnen“): the sheet of `sheet.ts` — Familienzentrum Am Kiesweg, Grundriss Erdgeschoss 1:50 with Detail A
 * 1:20, A2 landscape — and the marking file and tool set that go with it. The same files lie in
 * `beispiele/pdf-werkzeug/` (`example.test.ts` keeps them identical to this generator:
 * `PLAENE_FIXTURE_SCHREIBEN=1 npx vitest run packages/plaene/src/example-plan/example.test.ts`).
 *
 * Every measuring point lies on the drawn geometry (a corner of a wall's outline, a jamb, an arc's end), so what
 * the tool measures is what the plan says: the net area of 0.04 Gruppenraum is the area in its stamp (28,06 m²: the
 * shaft deducted, the column measured over), the Umfang of 0.03 Büro is the U in its stamp (16,04 m).
 * Everything is invented: the building, the client, the office, the people, the numbers.
 */

/** The PDF's file name; the marking file names it, so the tool can say when it is loaded on another PDF. */
export const EXAMPLE_PDF_NAME = 'Grundriss_EG_Messbeispiel.pdf';
/** The marking file's name beside it. */
export const EXAMPLE_MARKINGS_NAME = 'Grundriss_EG_Messbeispiel.markierungen.json';
/** The tool set's name; its file is `Ausbau EG.werkzeuge.json`. */
export const EXAMPLE_SET_NAME = 'Ausbau EG';

/** The example sheet as a vector PDF (built on each call; about 100 KB). */
export const examplePdf = (): Uint8Array => sheetPdf();

/** Metres per page unit at 1:1. */
const UNIT = 0.0254 / 72;

const scale = (n: number): Calibration => ({
  art: 'massstab',
  seite: 1,
  meterJeEinheit: UNIT * n,
  massstab: n,
  quelle: 'planer',
  bestaetigt: true,
  satz: `Maßstab 1:${n} (vom Planer angegeben)`,
});

/** The planner's own column of the example: the floor covering, a choice (PF: no „Verschnitt“, no LV-Position, no Status). */
export const EXAMPLE_COLUMNS: readonly MarkupColumn[] = [{ id: 'c2', name: 'Belag', art: 'auswahl', optionen: ['Linoleum', 'Kautschuk', 'Parkett'] }];

const frame = DETAIL_FRAME_MM;
const frameA = sheetPoint(frame.x0, frame.y0);
const frameB = sheetPoint(frame.x1, frame.y1);
/** Detail A: the frame drawn around the detail, with its own scale 1:20. */
export const EXAMPLE_REGION: Region = { id: 'r1', seite: 1, name: 'Detail A', rechteck: { x0: frameA.x, y0: frameA.y, x1: frameB.x, y1: frameB.y }, kalibrierung: scale(20) };

const LINOLEUM = { id: 'w1', name: 'Linoleum' };
const PAINT = { id: 'w2', name: 'Wandanstrich' };

/** The four corners of a rectangle of the plan, counter-clockwise from the lower left. */
const corners = (r: Rect): Point[] => [planPoint(r[0], r[1]), planPoint(r[2], r[1]), planPoint(r[2], r[3]), planPoint(r[0], r[3])];
const snapped = (points: readonly Point[], kind: SnapKind | null = 'endpunkt'): (SnapKind | null)[] => points.map(() => kind);

function markup(id: string, art: Markup['art'], punkte: Point[], rest: Partial<Markup>): Markup {
  return { id, seite: 1, art, punkte, fang: snapped(punkte), bezeichnung: '', notiz: '', ...rest };
}

/** 0.04 Gruppenraum and 0.03 Büro, their clear rectangles (Rohbau). */
const GROUP_ROOM: Rect = [0.24, 5.49, 7.375, 9.5];
const OFFICE: Rect = [0.24, 0.24, 3.25, 5.25];

/** The WC door's swing (T 0.06): its hinge and the leaf's tip, as the arc is drawn. */
function wcSwing(): [Point, Point] {
  const d = DOORS.find((x) => x.tag === 'T 0.06') as (typeof DOORS)[number];
  const hinge = planPoint(d.to, d.faces[1]);
  const r = rounded((d.to - d.from) * 20 * PT_PER_MM);
  return [hinge, { x: hinge.x, y: rounded(hinge.y + r) }];
}

/** Three points on the round table (its arcs' ends at 0°, 90° and 180°). */
function tablePoints(): Point[] {
  const c = planPoint(TABLE.x, TABLE.y);
  const r = rounded(TABLE.r * 20 * PT_PER_MM);
  return [
    { x: rounded(c.x + r), y: c.y },
    { x: c.x, y: rounded(c.y + r) },
    { x: rounded(c.x - r), y: c.y },
  ];
}

/** The inner doors' openings, one count mark each in the middle of the opening. */
function doorMarks(): Point[] {
  return DOORS.filter((d) => d.faces[0] >= 0).map((d) => {
    const along = (d.from + d.to) / 2;
    const across = (d.faces[0] + d.faces[1]) / 2;
    return d.wall === 'h' ? planPoint(along, across) : planPoint(across, along);
  });
}

/** The markings of the example, in the order they were drawn. */
export function exampleMarkups(): Markup[] {
  const room = corners(GROUP_ROOM);
  const shaft = corners(SHAFT);
  const column = corners(COLUMN);
  const office = corners(OFFICE);
  const doors = doorMarks();
  const [hinge, tip] = wcSwing();
  const table = tablePoints();
  const matFrom = detailPoint(MAT.x0, 0);
  const matTo = detailPoint(MAT.x1, 0);
  const cloud = corners([6.45, 8.55, 7.6, 9.62]);
  return [
    markup('m1', 'flaeche', room, {
      bezeichnung: 'Linoleum',
      notiz: 'Schacht abgezogen, Stütze übermessen: so von der Planerin entschieden. Netto wie im Raumstempel.',
      raum: '0.04',
      ebene: 'Boden',
      form: 'rechteck',
      abzuege: [
        { id: 'a1', punkte: shaft, fang: snapped(shaft), form: 'rechteck', modus: 'abziehen' },
        { id: 'a2', punkte: column, fang: snapped(column), form: 'rechteck', modus: 'übermessen' },
      ],
      werte: { c2: 'Linoleum' },
      farbe: 'blau',
      linie: 'gestrichelt',
      werkzeug: LINOLEUM,
    }),
    markup('m2', 'flaeche', office, {
      bezeichnung: 'Linoleum',
      raum: '0.03',
      ebene: 'Boden',
      form: 'rechteck',
      werte: { c2: 'Linoleum' },
      farbe: 'blau',
      linie: 'gestrichelt',
      werkzeug: LINOLEUM,
    }),
    markup('m3', 'strecke', [planPoint(0.24, 0.24), planPoint(0.24, 5.25)], {
      bezeichnung: 'Wandanstrich',
      raum: '0.03',
      ebene: 'Wand',
      hoehe: 2.75,
      menge: 'wandflaeche',
      farbe: 'rot',
      linie: 'gepunktet',
      werkzeug: PAINT,
    }),
    markup('m4', 'flaeche', office, { bezeichnung: 'Zementestrich', raum: '0.03', ebene: 'Boden', form: 'rechteck', hoehe: 0.065, menge: 'volumen' }),
    markup('m5', 'umfang', office, { bezeichnung: 'Sockelleiste', raum: '0.03', ebene: 'Wand', form: 'rechteck' }),
    markup('m6', 'radius', [hinge, tip], { bezeichnung: 'Türflügel T 0.06', raum: '0.02' }),
    markup('m7', 'durchmesser', table, { bezeichnung: 'Tisch rund', raum: '0.04' }),
    markup('m8', 'zaehlen', doors, { bezeichnung: 'Innentür', ebene: 'Türen', symbol: '■', fang: snapped(doors, 'mitte') }),
    markup('m9', 'strecke', [matFrom, matTo], { bezeichnung: 'Sauberlaufmatte', raum: '0.01', ebene: 'Boden' }),
    markup('m10', 'strecke', [detailPoint(-0.24, 0), planPoint(3.99, 0.24)], {
      bezeichnung: 'Sauberlaufmatte',
      notiz: 'Absichtlich über die Grenze von Detail A gezogen: ohne Wert, mit Grund.',
      raum: '0.01',
      ebene: 'Boden',
    }),
    markup('m11', 'legende', [planPoint(1.2, 8.7), sheetPoint(28, 388)], { bezeichnung: 'Legende', ausWerkzeugen: true, fang: [null, null] }),
    markup('m12', 'wolke', cloud, { bezeichnung: 'Index a', notiz: 'Schacht ergänzt (Index a vom 04.12.2026); in der Fläche von 0.04 abgezogen.', form: 'rechteck', fang: snapped(cloud, null) }),
    markup('m13', 'stempel', [sheetPoint(250, 392)], { stempel: { wort: 'geprüft', kuerzel: 'MK', datum: '2026-12-04' }, fang: [null] }),
  ];
}

/** A rectangle of the sheet (millimetres) in page units. */
const sheetRect = (x0: number, y0: number, x1: number, y1: number): PageRect => {
  const a = sheetPoint(x0, y0);
  const b = sheetPoint(x1, y1);
  return { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
};

/**
 * „Seiten benennen“ (PW11): the three fields around the values of the title block — Plannummer, Planinhalt (its first
 * line, the title) and Index — without their labels, on the A2 sheet.
 */
export const EXAMPLE_NAME_FIELDS: NameFields = {
  seite: 1,
  box: sheetRect(0, 0, SHEET.width, SHEET.height),
  plannummer: sheetRect(404.5, 11, 539.5, 20),
  titel: sheetRect(404.5, 56, 583.5, 63),
  index: sheetRect(540.5, 11, 583.5, 20),
};

/** The name of the sheet as read from those fields (`example.test.ts` reads it from the PDF). */
export const EXAMPLE_PAGE_NAME: PageName = { seite: 1, name: 'A-5-GR-EG-001 Grundriss Erdgeschoss · Index a', plannummer: 'A-5-GR-EG-001', titel: 'Grundriss Erdgeschoss', index: 'a' };

/** The marking file of the example (written in version 4: every field of PW1–PW6 in use, and the page's name of PW11). */
export function exampleMarkingFile(): MarkingFile {
  return {
    pdf: { name: EXAMPLE_PDF_NAME, pages: 1 },
    state: {
      markups: exampleMarkups(),
      calibrations: new Map([[1, scale(50)]]),
      comments: [],
      columns: EXAMPLE_COLUMNS,
      regions: [EXAMPLE_REGION],
      pageNames: [EXAMPLE_PAGE_NAME],
      nameFields: EXAMPLE_NAME_FIELDS,
    },
  };
}

/** The tool set the two tools of the example stand in, made from the markings they drew. */
export function exampleToolSet(): ToolSet {
  const markups = exampleMarkups();
  const from = (ref: { id: string; name: string }): MarkupTool => {
    const m = markups.find((x) => x.werkzeug?.id === ref.id) as Markup;
    return { ...toolFromMarkup(m, EXAMPLE_COLUMNS, ref.id), name: ref.name };
  };
  return { id: 'satz', name: EXAMPLE_SET_NAME, werkzeuge: [from(LINOLEUM), from(PAINT)] };
}
