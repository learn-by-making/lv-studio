import type { Point } from '../view/types.js';
import { Pen, PT_PER_MM, pagesPdf, type PdfPage } from './pdf-writer.js';

/**
 * The second example of the PDF tool (PF, 13 Dec 2026): a small set of plans with seven visibly different pages, so
 * „Seiten“ can be tried — reordering, turning, deleting, taking pages out, splitting, naming them from the title block.
 * Offered beside the measuring example under „Beispiel öffnen“; it opens without markings.
 *
 * The pages: a cover sheet (A4 portrait), five plans in A4 landscape with the same title block (site plan, ground
 * floor, upper floor, section, elevation), and a door list (A4 portrait). Each page carries its number large, so its
 * place in a new order is seen at once in the small pictures. Simple vector drawings, Helvetica, no picture, no font
 * embedded: a few kilobytes. Everything is invented: the building, the client, the office, the numbers.
 */

/** The PDF's file name. */
export const EXAMPLE_PAGES_PDF_NAME = 'Plansatz_Beispiel_7_Seiten.pdf';

const MM = PT_PER_MM;
const A4 = { w: 210, h: 297 };
const at = (x: number, y: number): Point => ({ x: x * MM, y: y * MM });

/** The plans of the set: Plannummer, Planinhalt, Index (the title block of pages 2 to 6). */
export const EXAMPLE_PAGES_PLANS = [
  { nummer: 'B-0-LP-001', titel: 'Lageplan', index: '-' },
  { nummer: 'B-1-GR-EG-01', titel: 'Grundriss Erdgeschoss', index: 'b' },
  { nummer: 'B-1-GR-OG-01', titel: 'Grundriss Obergeschoss', index: 'a' },
  { nummer: 'B-2-SN-AA-01', titel: 'Schnitt A-A', index: '-' },
  { nummer: 'B-3-AN-S-01', titel: 'Ansicht Süd', index: '-' },
] as const;

/** A frame 10 mm inside the sheet, and the page's number large in its upper right corner. */
function frame(pen: Pen, w: number, h: number, page: number): void {
  pen.lineWidth(0.7).grey(0);
  pen.rect({ x0: 10 * MM, y0: 10 * MM, x1: (w - 10) * MM, y1: (h - 10) * MM }).stroke();
  pen.text((w - 16) * MM, (h - 34) * MM, String(page), 48, { font: 'F2', align: 'right' });
  pen.text((w - 16) * MM, (h - 40) * MM, `Seite ${page} von 7`, 8, { align: 'right' });
  pen.text(14 * MM, 13 * MM, 'Beispiel des PDF-Werkzeugs · alle Angaben erfunden', 6);
}

/** The title block of a plan (A4 landscape), with the fields „Seiten benennen“ reads. */
function titleBlock(pen: Pen, w: number, plan: (typeof EXAMPLE_PAGES_PLANS)[number]): void {
  const x0 = w - 10 - 95;
  const x1 = w - 10;
  pen.lineWidth(0.5).grey(0);
  pen.rect({ x0: x0 * MM, y0: 10 * MM, x1: x1 * MM, y1: 42 * MM }).stroke();
  pen.segments([
    [at(x0, 32), at(x1, 32)],
    [at(x0, 21), at(x1, 21)],
    [at(x1 - 20, 10), at(x1 - 20, 21)],
  ]);
  pen.text((x0 + 2) * MM, 39 * MM, 'Bauvorhaben', 5);
  pen.text((x0 + 2) * MM, 34 * MM, 'Wohnhaus Am Weidenhang (erfunden)', 7.5, { font: 'F2' });
  pen.text((x0 + 2) * MM, 29 * MM, 'Planinhalt', 5);
  pen.text((x0 + 2) * MM, 23.5 * MM, plan.titel, 9, { font: 'F2' });
  pen.text((x0 + 2) * MM, 18.5 * MM, 'Plannummer', 5);
  pen.text((x0 + 2) * MM, 13 * MM, plan.nummer, 9, { font: 'F2' });
  pen.text((x1 - 18) * MM, 18.5 * MM, 'Index', 5);
  pen.text((x1 - 18) * MM, 13 * MM, plan.index, 9, { font: 'F2' });
}

function rects(pen: Pen, list: readonly [number, number, number, number][]): void {
  for (const [x0, y0, x1, y1] of list) pen.rect({ x0: x0 * MM, y0: y0 * MM, x1: x1 * MM, y1: y1 * MM }).stroke();
}

function cover(): PdfPage {
  const pen = new Pen();
  pen.note('Plansatz Beispiel, Deckblatt');
  frame(pen, A4.w, A4.h, 1);
  pen.text(25 * MM, 230 * MM, 'Wohnhaus Am Weidenhang', 22, { font: 'F2' });
  pen.text(25 * MM, 218 * MM, 'Plansatz Entwurf · Leistungsphase 3', 12);
  pen.text(25 * MM, 208 * MM, 'Bauherrin: Familie Lindqvist (erfunden)', 9);
  pen.lineWidth(0.4);
  pen.segment(at(25, 200), at(185, 200));
  pen.text(25 * MM, 190 * MM, 'Inhalt', 11, { font: 'F2' });
  const rows = [['1', 'Deckblatt'], ...EXAMPLE_PAGES_PLANS.map((p, i) => [String(i + 2), `${p.nummer}  ${p.titel}`]), ['7', 'Türliste']];
  rows.forEach(([nr, what], i) => {
    pen.text(25 * MM, (180 - i * 8) * MM, `Seite ${nr}`, 9);
    pen.text(50 * MM, (180 - i * 8) * MM, what ?? '', 9);
  });
  // a small sketch of the house: a box and its roof
  pen.lineWidth(1.2);
  pen.polygon([at(70, 40), at(140, 40), at(140, 80), at(70, 80)]);
  pen.polygon([at(65, 80), at(105, 105), at(145, 80)]);
  return { content: pen.content(), width: A4.w * MM, height: A4.h * MM };
}

/** A plan page in A4 landscape: frame, title block, `draw` for the drawing. */
function plan(page: number, which: number, draw: (pen: Pen) => void): PdfPage {
  const w = A4.h;
  const h = A4.w;
  const pen = new Pen();
  const p = EXAMPLE_PAGES_PLANS[which] as (typeof EXAMPLE_PAGES_PLANS)[number];
  pen.note(`Plansatz Beispiel, ${p.nummer}`);
  frame(pen, w, h, page);
  titleBlock(pen, w, p);
  pen.text(20 * MM, (h - 22) * MM, p.titel, 14, { font: 'F2' });
  draw(pen);
  return { content: pen.content(), width: w * MM, height: h * MM };
}

function sitePlan(pen: Pen): void {
  pen.lineWidth(0.4).dash([6, 3]);
  pen.polygon([at(30, 30), at(170, 40), at(160, 160), at(25, 150)]);
  pen.dash(null).lineWidth(1.4);
  pen.polygon([at(70, 70), at(120, 70), at(120, 110), at(70, 110)]);
  pen.lineWidth(0.3).grey(0.5);
  pen.circle(at(140, 130), 6 * MM).stroke();
  pen.circle(at(45, 60), 8 * MM).stroke();
  pen.grey(0).lineWidth(0.8);
  pen.segment(at(240, 150), at(240, 175));
  pen.polygon([at(236, 168), at(240, 177), at(244, 168)], 'fill');
  pen.text(240 * MM, 142 * MM, 'N', 10, { font: 'F2', align: 'center' });
  pen.text(95 * MM, 88 * MM, 'Wohnhaus', 9, { align: 'center' });
  pen.text(30 * MM, 24 * MM, 'Flurstück 112/4 (erfunden) · M 1:500', 7);
}

function groundFloor(pen: Pen): void {
  pen.lineWidth(1.6);
  rects(pen, [[40, 40, 200, 150]]);
  pen.lineWidth(0.6);
  rects(pen, [
    [40, 40, 110, 100],
    [110, 40, 160, 100],
    [160, 40, 200, 100],
    [40, 100, 130, 150],
    [130, 100, 200, 150],
  ]);
  const names: [number, number, string][] = [
    [75, 70, 'Wohnen 26,1 m²'],
    [135, 70, 'Küche 14,2 m²'],
    [180, 70, 'WC 4,0 m²'],
    [85, 125, 'Flur 9,8 m²'],
    [165, 125, 'Arbeiten 12,6 m²'],
  ];
  for (const [x, y, s] of names) pen.text(x * MM, y * MM, s, 8, { align: 'center' });
}

function upperFloor(pen: Pen): void {
  pen.lineWidth(1.6);
  rects(pen, [[40, 40, 200, 150]]);
  pen.lineWidth(0.6);
  rects(pen, [
    [40, 40, 120, 95],
    [120, 40, 200, 95],
    [40, 95, 90, 150],
    [90, 95, 150, 150],
    [150, 95, 200, 150],
  ]);
  const names: [number, number, string][] = [
    [80, 67, 'Schlafen 18,4 m²'],
    [160, 67, 'Kind 1 15,0 m²'],
    [65, 122, 'Bad 9,2 m²'],
    [120, 122, 'Flur 7,5 m²'],
    [175, 122, 'Kind 2 12,1 m²'],
  ];
  for (const [x, y, s] of names) pen.text(x * MM, y * MM, s, 8, { align: 'center' });
  // the stair: parallel treads
  pen.lineWidth(0.3);
  for (let i = 0; i < 8; i += 1) pen.segment(at(95 + i * 5, 100), at(95 + i * 5, 115));
}

function section(pen: Pen): void {
  pen.lineWidth(1.4);
  pen.segment(at(30, 50), at(230, 50));
  pen.segment(at(50, 80), at(210, 80));
  pen.segment(at(50, 110), at(210, 110));
  pen.polygon([at(40, 110), at(130, 160), at(220, 110)]);
  pen.segment(at(50, 50), at(50, 110));
  pen.segment(at(210, 50), at(210, 110));
  pen.lineWidth(0.3);
  const levels: [number, string][] = [
    [50, '±0,00'],
    [80, '+2,90'],
    [110, '+5,80'],
  ];
  for (const [y, s] of levels) pen.text(232 * MM, y * MM, s, 8);
  pen.text(130 * MM, 64 * MM, 'EG', 10, { font: 'F2', align: 'center' });
  pen.text(130 * MM, 94 * MM, 'OG', 10, { font: 'F2', align: 'center' });
}

function elevation(pen: Pen): void {
  pen.lineWidth(1.4);
  pen.polygon([at(50, 50), at(210, 50), at(210, 115), at(50, 115)]);
  pen.polygon([at(40, 115), at(130, 165), at(220, 115)]);
  pen.lineWidth(0.6);
  // the windows: two rows of four, and the door
  for (let r = 0; r < 2; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      if (r === 0 && c === 1) continue;
      const x = 65 + c * 38;
      const y = 60 + r * 30;
      rects(pen, [[x, y, x + 18, y + 18]]);
      pen.segment(at(x + 9, y), at(x + 9, y + 18));
    }
  }
  rects(pen, [[103, 50, 117, 76]]);
  pen.lineWidth(0.3);
  pen.segment(at(30, 50), at(230, 50));
}

function doorList(): PdfPage {
  const pen = new Pen();
  pen.note('Plansatz Beispiel, Türliste');
  frame(pen, A4.w, A4.h, 7);
  pen.text(20 * MM, 262 * MM, 'Türliste', 16, { font: 'F2' });
  pen.text(20 * MM, 254 * MM, 'Wohnhaus Am Weidenhang (erfunden)', 9);
  const head = ['Nr.', 'Raum', 'Breite', 'Höhe', 'Art'];
  const xs = [20, 40, 95, 125, 150];
  const rows = [
    ['T 0.01', 'Flur', '1,01', '2,135', 'Haustür'],
    ['T 0.02', 'Wohnen', '0,885', '2,01', 'Innentür'],
    ['T 0.03', 'Küche', '0,885', '2,01', 'Innentür'],
    ['T 0.04', 'WC', '0,76', '2,01', 'Innentür'],
    ['T 0.05', 'Arbeiten', '0,885', '2,01', 'Innentür'],
    ['T 1.01', 'Schlafen', '0,885', '2,01', 'Innentür'],
    ['T 1.02', 'Kind 1', '0,885', '2,01', 'Innentür'],
    ['T 1.03', 'Kind 2', '0,885', '2,01', 'Innentür'],
    ['T 1.04', 'Bad', '0,76', '2,01', 'Innentür'],
  ];
  pen.lineWidth(0.6);
  for (const [i, s] of head.entries()) pen.text((xs[i] ?? 0) * MM, 240 * MM, s, 9, { font: 'F2' });
  pen.segment(at(20, 237), at(190, 237));
  pen.lineWidth(0.2);
  for (const [k, r] of rows.entries()) {
    const y = 230 - k * 8;
    for (const [i, s] of r.entries()) pen.text((xs[i] ?? 0) * MM, y * MM, s, 9);
    pen.segment(at(20, y - 3), at(190, y - 3));
  }
  return { content: pen.content(), width: A4.w * MM, height: A4.h * MM };
}

/** The set of plans as a vector PDF of seven pages (built on each call; a few kilobytes). */
export function examplePagesPdf(): Uint8Array {
  return pagesPdf([cover(), plan(2, 0, sitePlan), plan(3, 1, groundFloor), plan(4, 2, upperFloor), plan(5, 3, section), plan(6, 4, elevation), doorList()]);
}
