import { Page, render } from '@lv-studio/pdf';

/**
 * A printed LV as another office's program would print it, for „LV aus PDF lesen“: the example
 * `beispiele/LV_Kita_Lerchenbuehl_gedruckt.pdf` (`printed-lv.test.ts` keeps file and generator
 * equal) and the tests' fixture. Everything in it is invented: the project, the office, the
 * positions and the prices.
 *
 * What the reader has to deal with, on purpose:
 *  - a page head and a page foot on both pages (removed and named once);
 *  - the title „Leistungsverzeichnis“ above the column headings on page 1 (not taken);
 *  - a note between the column headings and the first title (a line that becomes nothing);
 *  - a carry-over, two title sums and the summary at the end (left out and counted);
 *  - Kurztexts in bold, Langtexts in the regular face;
 *  - 01.0040, whose GP is not Menge × EP (reported, never fixed);
 *  - 02.0030 without quantity, unit and prices (kept, its quantity missing).
 */

const OZ_X = 50;
const TEXT_X = 105;
const QUANTITY_RIGHT = 385;
const UNIT_X = 392;
const EP_RIGHT = 485;
const GP_RIGHT = 550;

/** A position row: OZ, Kurztext, and the figures as printed (null: the cell is blank). */
interface Row {
  oz: string;
  short: string;
  long: string[];
  quantity: string | null;
  unit: string | null;
  ep: string | null;
  gp: string | null;
}

const TITLE_1: Row[] = [
  {
    oz: '01.0010',
    short: 'Baustelle einrichten',
    long: ['Einrichten und Räumen der Baustelle für die', 'Estricharbeiten, einschließlich Wasseranschluss.'],
    quantity: '1,000',
    unit: 'psch',
    ep: '850,00',
    gp: '850,00',
  },
  {
    oz: '01.0020',
    short: 'Trennlage PE-Folie',
    long: ['Trennlage aus PE-Folie, d = 0,2 mm, Stöße', '10 cm überlappt, an den Wänden hochgezogen.'],
    quantity: '412,50',
    unit: 'm²',
    ep: '1,80',
    gp: '742,50',
  },
  {
    oz: '01.0030',
    short: 'Zementestrich CT-C25-F4, d = 50 mm',
    long: ['Schwimmender Zementestrich auf Dämmung,', 'Oberfläche geglättet, belegreif.'],
    quantity: '412,50',
    unit: 'm²',
    ep: '24,60',
    gp: '10.147,50',
  },
  {
    oz: '01.0040',
    short: 'Randdämmstreifen',
    long: ['Randdämmstreifen aus PE-Schaum, h = 100 mm.'],
    quantity: '286,00',
    unit: 'm',
    ep: '1,20',
    // Printed wrong on purpose: 286,00 × 1,20 = 343,20.
    gp: '350,00',
  },
];

const TITLE_2: Row[] = [
  {
    oz: '02.0010',
    short: 'Grundierung Epoxidharz',
    long: ['Grundierung auf Zementestrich, abgesandet.'],
    quantity: '96,40',
    unit: 'm²',
    ep: '6,50',
    gp: '626,60',
  },
  {
    oz: '02.0020',
    short: 'Beschichtung Technikraum',
    long: ['Epoxidharzbeschichtung, rutschhemmend R10,', 'Farbton nach Wahl des Auftraggebers.'],
    quantity: '96,40',
    unit: 'm²',
    ep: '31,80',
    gp: '3.065,52',
  },
  {
    oz: '02.0030',
    short: 'Ausgleichsspachtel bis 5 mm',
    long: ['Menge nach Aufmaß; nur auf Anordnung.'],
    quantity: null,
    unit: null,
    ep: null,
    gp: null,
  },
];

function head(page: Page, nr: number, pages: number): void {
  page.text(OZ_X, 40, 'Kita Lerchenbühl, Neubau', { size: 8 });
  page.text(GP_RIGHT, 40, 'LV 034 Estrich und Beschichtung', { size: 8, align: 'right' });
  page.text(OZ_X, 815, 'Atelier Wendrich Architekten', { size: 8 });
  page.text(GP_RIGHT, 815, `Seite ${nr} von ${pages}`, { size: 8, align: 'right' });
}

function columnHeadings(page: Page, y: number): void {
  page.text(OZ_X, y, 'OZ', { bold: true });
  page.text(TEXT_X, y, 'Leistungsbeschreibung', { bold: true });
  page.text(345, y, 'Menge', { bold: true });
  page.text(UNIT_X, y, 'ME', { bold: true });
  page.text(455, y, 'EP', { bold: true });
  page.text(525, y, 'GP', { bold: true });
  page.line(OZ_X, y + 4, GP_RIGHT, y + 4);
}

/** A position; returns the y below it. */
function position(page: Page, y: number, r: Row): number {
  page.text(OZ_X, y, r.oz);
  page.text(TEXT_X, y, r.short, { bold: true });
  if (r.quantity !== null) page.text(QUANTITY_RIGHT, y, r.quantity, { align: 'right' });
  if (r.unit !== null) page.text(UNIT_X, y, r.unit);
  if (r.ep !== null) page.text(EP_RIGHT, y, r.ep, { align: 'right' });
  if (r.gp !== null) page.text(GP_RIGHT, y, r.gp, { align: 'right' });
  let at = y;
  for (const line of r.long) {
    at += 11;
    page.text(TEXT_X, at, line);
  }
  return at + 20;
}

function title(page: Page, y: number, oz: string, name: string): number {
  page.text(OZ_X, y, oz, { bold: true });
  page.text(TEXT_X, y, name, { bold: true });
  return y + 20;
}

function sum(page: Page, y: number, label: string, amount: string): number {
  page.text(TEXT_X, y, label);
  page.text(GP_RIGHT, y, amount, { align: 'right' });
  return y + 24;
}

/** The printed LV as PDF bytes: two pages, fixed, so the example does not churn. */
export function printedLvPdf(): Uint8Array {
  const one = new Page(1);
  head(one, 1, 2);
  one.text(OZ_X, 70, 'Leistungsverzeichnis', { bold: true, size: 14 });
  columnHeadings(one, 100);
  one.text(TEXT_X, 118, 'Hinweis: Mengen nach Plan, Stand Index B');
  let y = title(one, 140, '01', 'Estricharbeiten');
  for (const r of TITLE_1) y = position(one, y, r);
  y = sum(one, y, 'Summe 01 Estricharbeiten', '12.090,00');
  one.text(TEXT_X, 780, 'Übertrag');
  one.text(GP_RIGHT, 780, '12.090,00', { align: 'right' });

  const two = new Page(2);
  head(two, 2, 2);
  columnHeadings(two, 100);
  y = title(two, 124, '02', 'Bodenbeschichtung');
  for (const r of TITLE_2) y = position(two, y, r);
  y = sum(two, y, 'Summe 02 Bodenbeschichtung', '3.692,12');
  y += 10;
  two.text(OZ_X, y, 'Zusammenstellung', { bold: true });
  two.text(OZ_X, y + 16, '01');
  two.text(TEXT_X, y + 16, 'Estricharbeiten');
  two.text(GP_RIGHT, y + 16, '12.090,00', { align: 'right' });
  two.text(OZ_X, y + 28, '02');
  two.text(TEXT_X, y + 28, 'Bodenbeschichtung');
  two.text(GP_RIGHT, y + 28, '3.692,12', { align: 'right' });
  two.text(TEXT_X, y + 44, 'Summe netto', { bold: true });
  two.text(GP_RIGHT, y + 44, '15.782,12', { align: 'right', bold: true });

  return render([one, two], { title: 'LV 034 Estrich und Beschichtung', producer: 'Beispiel, erfunden' });
}

/** A PDF with text but no LV in it (a short invented letter): no OZ column. */
export function letterPdf(): Uint8Array {
  const p = new Page(1);
  p.text(50, 80, 'Atelier Wendrich Architekten', { bold: true });
  p.text(50, 120, 'Kita Lerchenbühl, Neubau');
  p.text(50, 150, 'Sehr geehrte Damen und Herren,');
  p.text(50, 165, 'anbei die Unterlagen zur Bemusterung der Bodenbeläge.');
  p.text(50, 180, 'Mit freundlichen Grüßen');
  return render([p], { title: 'Anschreiben', producer: 'Beispiel, erfunden' });
}

/** A scan: one page that shows an image and has no text. */
export function scannedPdf(): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im1 5 0 R >> >> /Contents 4 0 R >>',
    '<< /Length 33 >>\nstream\nq 500 0 0 700 40 60 cm /Im1 Do Q\nendstream',
    '<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\nstream\n\x80\nendstream',
  ];
  let out = '%PDF-1.4\n';
  const places: number[] = [];
  objects.forEach((o, i) => {
    places.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of places) out += `${String(o).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0) & 255);
}
