import type { FormSheet, FormSheetCollectionData } from './types.js';
import { FORM_SHEET_FORMAT } from './types.js';

/**
 * Fictional example forms, to try the tool. They are **not** official forms,
 * carry no official number and say so in their name and description: which
 * forms an award needs is the office's business, and a form recalled from
 * memory and named like an official one would be trusted as complete.
 */

const HINT = 'Beispiel (fiktiv) — kein amtliches Formblatt; zum Ausprobieren.';

export function exampleFormSheets(): FormSheet[] {
  return [
    {
      id: 'beispiel-angebotsaufforderung',
      name: 'Anschreiben Angebotsaufforderung (Beispiel)',
      kennung: 'B-1',
      beschreibung: HINT,
      herkunft: 'beispiel',
      felder: [
        {
          name: 'Vergabenummer',
          quelle: { art: 'daten', key: 'vergabenummer' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Bauvorhaben',
          quelle: { art: 'daten', key: 'bauvorhaben' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Leistung',
          quelle: { art: 'daten', key: 'gewerk' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Auftraggeber',
          quelle: { art: 'daten', key: 'auftraggeber' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Vergabestelle',
          quelle: { art: 'daten', key: 'vergabestelle' },
          pflicht: false,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Ablauf der Angebotsfrist',
          quelle: { art: 'daten', key: 'angebotsfrist' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Ausführung von',
          quelle: { art: 'daten', key: 'ausfuehrungBeginn' },
          pflicht: false,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Ausführung bis',
          quelle: { art: 'daten', key: 'ausfuehrungEnde' },
          pflicht: false,
          zuordnung: 'bestaetigt',
        },
        { name: 'Unterschrift', quelle: { art: 'hand' }, pflicht: false, zuordnung: 'bestaetigt' },
      ],
    },
    {
      id: 'beispiel-vergabevermerk',
      name: 'Vergabevermerk Kurzfassung (Beispiel)',
      kennung: 'B-2',
      beschreibung: HINT,
      herkunft: 'beispiel',
      felder: [
        {
          name: 'Vergabenummer',
          quelle: { art: 'daten', key: 'vergabenummer' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Maßnahme',
          quelle: { art: 'daten', key: 'bauvorhaben' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Gewerk',
          quelle: { art: 'daten', key: 'gewerk' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Vergabeart',
          quelle: { art: 'daten', key: 'vergabeart' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Geschätzter Auftragswert netto',
          quelle: { art: 'daten', key: 'lvNetto' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Anzahl Positionen',
          quelle: { art: 'daten', key: 'lvPositionen' },
          pflicht: false,
          zuordnung: 'bestaetigt',
        },
        {
          name: 'Bearbeitet von',
          quelle: { art: 'daten', key: 'bearbeiter' },
          pflicht: true,
          zuordnung: 'bestaetigt',
        },
        { name: 'Unterschrift', quelle: { art: 'hand' }, pflicht: false, zuordnung: 'bestaetigt' },
      ],
    },
  ];
}

export function exampleCollection(): FormSheetCollectionData {
  return { format: FORM_SHEET_FORMAT, formblaetter: exampleFormSheets(), eigeneFelder: [] };
}

/* ------------------------------------------------- a fictional fillable PDF */

const ENC = new TextEncoder();

export interface ExamplePdfOptions {
  /** Write the cross-reference as a stream (PDF 1.5) instead of a table. */
  xrefStream?: boolean;
}

/**
 * A small fillable PDF (one A4 page, AcroForm) with text fields, a checkbox,
 * a signature field and a nested field name — fictional, for the example
 * folder and the tests. Built by hand so every offset is known.
 */
export function exampleFormPdf(options: ExamplePdfOptions = {}): Uint8Array {
  const rows: [string, number][] = [
    ['Vergabevermerk Kurzfassung (Beispiel, fiktiv)', 790],
    ['Vergabe-Nr.:', 740],
    ['Massnahme:', 710],
    ['Auftraggeber:', 680],
    ['Ablauf der Angebotsfrist:', 650],
    ['Kostenschaetzung netto:', 620],
    ['Oeffentliche Ausschreibung:', 590],
    ['Unterschrift:', 540],
  ];
  const content = rows
    .map(([t, y], i) => `BT /F1 ${i === 0 ? 14 : 10} Tf 50 ${y} Td (${t}) Tj ET`)
    .join('\n');
  const field = (no: number, t: string, ft: string, y: number, more = '') =>
    `${no} 0 obj\n<</Type /Annot /Subtype /Widget /FT /${ft} /T (${t}) /Rect [220 ${y - 4} 520 ${y + 12}] /P 3 0 R /F 4${more}>>\nendobj\n`;
  const objects: string[] = [
    '1 0 obj\n<</Type /Catalog /Pages 2 0 R /AcroForm 5 0 R>>\nendobj\n',
    '2 0 obj\n<</Type /Pages /Kids [3 0 R] /Count 1>>\nendobj\n',
    '3 0 obj\n<</Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources <</Font <</F1 4 0 R>>>> /Contents 6 0 R /Annots [8 0 R 9 0 R 10 0 R 11 0 R 12 0 R 13 0 R 14 0 R]>>\nendobj\n',
    '4 0 obj\n<</Type /Font /Subtype /Type1 /BaseFont /Helvetica>>\nendobj\n',
    '5 0 obj\n<</Fields [7 0 R 10 0 R 11 0 R 12 0 R 13 0 R 14 0 R] /DA (/Helv 0 Tf 0 g)>>\nendobj\n',
    `6 0 obj\n<</Length ${ENC.encode(content).length}>>\nstream\n${content}\nendstream\nendobj\n`,
    '7 0 obj\n<</T (Kopf) /Kids [8 0 R 9 0 R]>>\nendobj\n',
    field(8, 'Vergabenummer', 'Tx', 740, ' /Parent 7 0 R'),
    field(9, 'Massnahme', 'Tx', 710, ' /Parent 7 0 R'),
    field(10, 'Auftraggeber', 'Tx', 680),
    field(11, 'Angebotsfrist', 'Tx', 650),
    field(12, 'Kostenschaetzung', 'Tx', 620),
    field(
      13,
      'Oeffentliche_Ausschreibung',
      'Btn',
      590,
      ' /V /Off /AS /Off /AP <</N <</Ja 15 0 R /Off 15 0 R>>>>',
    ),
    field(14, 'Unterschrift', 'Sig', 540),
    '15 0 obj\n<</Type /XObject /Subtype /Form /BBox [0 0 16 16] /Length 0>>\nstream\n\nendstream\nendobj\n',
  ];
  let text = '%PDF-1.7\n%âãÏÓ\n';
  const header = ENC.encode(text).length;
  const offsets: number[] = [];
  let pos = header;
  for (const o of objects) {
    offsets.push(pos);
    pos += ENC.encode(o).length;
  }
  text += objects.join('');
  const size = objects.length + 1;
  if (!options.xrefStream) {
    let x = `xref\n0 ${size}\n0000000000 65535 f\r\n`;
    for (const off of offsets) x += `${String(off).padStart(10, '0')} 00000 n\r\n`;
    text += `${x}trailer\n<</Size ${size} /Root 1 0 R>>\nstartxref\n${pos}\n%%EOF\n`;
    return ENC.encode(text);
  }
  // Cross-reference stream: object `size`, W [1 4 2], uncompressed.
  const no = size;
  const entries = [[0, 0, 65535], ...offsets.map((o) => [1, o, 0]), [1, pos, 0]] as [
    number,
    number,
    number,
  ][];
  const data = new Uint8Array(entries.length * 7);
  entries.forEach(([type, off, g], i) => {
    const o = i * 7;
    data.set(
      [
        type,
        (off >>> 24) & 255,
        (off >>> 16) & 255,
        (off >>> 8) & 255,
        off & 255,
        (g >>> 8) & 255,
        g & 255,
      ],
      o,
    );
  });
  const a = ENC.encode(
    `${text}${no} 0 obj\n<</Type /XRef /Size ${no + 1} /W [1 4 2] /Root 1 0 R /Length ${data.length}>>\nstream\n`,
  );
  const b = ENC.encode(`\nendstream\nendobj\nstartxref\n${pos}\n%%EOF\n`);
  const out = new Uint8Array(a.length + data.length + b.length);
  out.set(a, 0);
  out.set(data, a.length);
  out.set(b, a.length + data.length);
  return out;
}
