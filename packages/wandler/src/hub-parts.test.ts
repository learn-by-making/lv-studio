import { readFileSync } from 'node:fs';
import { writeZip } from '@lv-studio/datei';
import { buildTablePdf, columnWidths, textWidth } from '@lv-studio/pdf';
import { describe, expect, it } from 'vitest';
import {
  gaebToTable,
  LV_COLUMNS,
  lvToTable,
  type PdfPiece,
  type PdfTextPage,
  pdfPagesToLv,
  type ConvertedTable,
  tableFromPdfInfo,
  tableToGaeb,
  tableToLv,
  tableToPdf,
  tableToText,
  CONVERTERS,
  wordToTable,
} from './index.js';

/**
 * The pure parts of the conversion hub: the PDF-LV reader on pieces of
 * text, the table PDF, Word tables, plain text and the LV path behind GAEB and
 * the project file. Reading actual PDF files is tested in `@lv-studio/drehscheibe`.
 */

function ok<T>(result: { ok: true; ergebnis: T } | { ok: false; fehler: string }): T {
  if (!result.ok) throw new Error(result.fehler);
  return result.ergebnis;
}

const latin1 = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

/** A page of another AVA's LV: one line per position, numbers on the OZ line, no font info. */
function foreignSide(nr: number, lines: [number, number, string][]): PdfTextPage {
  const pieceList: PdfPiece[] = [
    { x: 40, y: 810, text: 'Musterbau GmbH · Leistungsverzeichnis Rohbau' },
    { x: 40, y: 30, text: `Seite ${nr}` },
    ...lines.map(([x, y, text]) => ({ x, y, text })),
  ];
  return { nr, hoehe: 842, stuecke: pieceList, probleme: [] };
}

const FOREIGN: PdfTextPage[] = [
  foreignSide(1, [
    [40, 760, 'Vorbemerkung: alle Maße am Bau prüfen.'],
    [40, 730, '01'],
    [90, 730, 'Erdarbeiten'],
    [40, 700, '01.0010'],
    [90, 700, 'Oberboden abtragen'],
    [400, 700, '1.250,000 m²'],
    [470, 700, '3,20'],
    [530, 700, '4.000,00'],
    [90, 688, 'Oberboden abtragen und seitlich lagern,'],
    [90, 676, 'Dicke im Mittel 20 cm.'],
    [40, 650, '01.0020'],
    [90, 650, 'Baugrube ausheben'],
    [400, 650, '320,500 m³'],
    [470, 650, '18,00'],
    [530, 650, '5.700,00'],
    [90, 638, 'Boden Klasse 3-5, Aushub seitlich lagern.'],
    [300, 100, 'Übertrag'],
    [530, 100, '9.700,00'],
  ]),
  foreignSide(2, [
    [40, 760, '01.0030'],
    [90, 760, 'Verbau'],
    [400, 760, '12 psch'],
    [90, 748, 'Verbau nach Wahl des AN, 12.10.2026 abgestimmt.'],
    [40, 720, '12.10.2026'],
    [40, 700, '02'],
    [90, 700, 'Beton'],
    [40, 680, '02.0010'],
    [90, 680, 'Fundamentbeton C25/30'],
    [400, 680, '48,000 m³'],
    [470, 680, '150,00'],
    [90, 668, 'Unbewehrt, in Schalung.'],
  ]),
];

describe('PDF → LV table from page pieces', () => {
  it('reads positions, numbers, titles and long texts of a one-line layout', () => {
    const r = pdfPagesToLv(FOREIGN, { name: 'Rohbau' });
    const t = ok(r);
    expect(t.spalten.map((s) => s.key)).toEqual(LV_COLUMNS.map((s) => s.key));
    expect(t.zeilen.map((z) => z.oz)).toEqual(['01.0010', '01.0020', '01.0030', '02.0010']);
    const z1 = t.zeilen[0] as Record<string, unknown>;
    expect(z1).toMatchObject({
      titelpfad: 'Erdarbeiten',
      kurztext: 'Oberboden abtragen',
      langtext: 'Oberboden abtragen und seitlich lagern, Dicke im Mittel 20 cm.',
      menge: 1250,
      einheit: 'm²',
      ep: 3.2,
      gp: 4000,
    });
    expect(t.zeilen[3]).toMatchObject({ titelpfad: 'Beton', menge: 48, einheit: 'm³' });
  });

  it('removes the repeated page header and footer and names them once', () => {
    const r = pdfPagesToLv(FOREIGN);
    const texts = r.bericht.map((m) => m.text);
    expect(texts.filter((t) => t.includes('Musterbau GmbH'))).toHaveLength(1);
    expect(texts.some((t) => t.includes('„Seite 1“'))).toBe(true);
    expect(ok(r).zeilen.some((z) => String(z.langtext ?? '').includes('Musterbau'))).toBe(false);
  });

  it('reports a line before the first OZ with its line number, and drops the carry-over', () => {
    const r = pdfPagesToLv(FOREIGN);
    const preamble = r.bericht.find((m) => m.text.includes('Vorbemerkung'));
    expect(preamble?.art).toBe('verworfen');
    expect(preamble?.text).toMatch(/^Zeile \d+ \(Seite 1\): keine OZ erkannt/);
    expect(r.bericht.some((m) => m.text.includes('1 Übertrag-Zeile'))).toBe(true);
  });

  it('never reads a date as an OZ', () => {
    const t = ok(pdfPagesToLv(FOREIGN));
    expect(t.zeilen.some((z) => z.oz === '12.10.2026')).toBe(false);
    // the date line sits inside 01.0030 and ends up in its long text, not as a position
    expect(String(t.zeilen[2]?.langtext)).toContain('12.10.2026');
  });

  it('a position without price keeps an empty EP, a single unlabelled amount is reported', () => {
    const t = pdfPagesToLv(FOREIGN);
    const z = ok(t);
    expect(z.zeilen[2]).toMatchObject({ menge: 12, einheit: 'psch', ep: null, gp: null });
    const concrete = z.zeilen[3] as Record<string, unknown>;
    expect(concrete.ep === 150 || concrete.gp === 150).toBe(true);
    expect(t.bericht.some((m) => m.art === 'unklar' && m.text.includes('ohne Beschriftung'))).toBe(
      true,
    );
  });

  it('reports GP ≠ Menge × EP and keeps both as printed', () => {
    const page = foreignSide(1, [
      [40, 700, '1.1.10'],
      [90, 700, 'Schalung'],
      [400, 700, '10,000 m²'],
      [470, 700, '20,00'],
      [530, 700, '250,00'],
    ]);
    const r = pdfPagesToLv([page]);
    expect(ok(r).zeilen[0]).toMatchObject({ ep: 20, gp: 250 });
    expect(r.bericht.some((m) => m.text.includes('weicht von Menge × EP = 200 ab'))).toBe(true);
  });

  it('with font info the bold lines make the short text, split lines are joined', () => {
    const page: PdfTextPage = {
      nr: 1,
      hoehe: 842,
      probleme: [],
      stuecke: [
        { x: 56, y: 700, text: '1.01.0010', fett: true, groesse: 9.5 },
        { x: 108, y: 700, text: 'Zementestrich CT-C25-F4, d = 65', fett: true, groesse: 9.5 },
        { x: 108, y: 688, text: 'mm', fett: true, groesse: 9.5 },
        { x: 108, y: 676, text: 'Langtext Zeile eins', fett: false, groesse: 9 },
        { x: 331, y: 650, text: '688,80 m²', fett: true, groesse: 9 },
        { x: 380, y: 650, text: 'EP', fett: false, groesse: 9 },
        { x: 410, y: 650, text: '28,50 €', fett: false, groesse: 9 },
        { x: 452, y: 650, text: 'GP', fett: false, groesse: 9 },
        { x: 492, y: 650, text: '19.630,80 €', fett: false, groesse: 9 },
      ],
    };
    const t = ok(pdfPagesToLv([page]));
    expect(t.zeilen[0]).toMatchObject({
      kurztext: 'Zementestrich CT-C25-F4, d = 65 mm',
      langtext: 'Langtext Zeile eins',
      menge: 688.8,
      ep: 28.5,
      gp: 19630.8,
    });
  });

  it('a block without numbers is a position without quantity unless a position follows under it', () => {
    const page = foreignSide(1, [
      [40, 700, '01'],
      [90, 700, 'Hinweise'],
      [40, 680, '01.0005'],
      [90, 680, 'Hinweis: Baustelle ist bewohnt'],
      [40, 660, '01.0010'],
      [90, 660, 'Schutzabdeckung'],
      [400, 660, '20,000 m²'],
    ]);
    const r = pdfPagesToLv([page]);
    const t = ok(r);
    expect(t.zeilen.map((z) => z.oz)).toEqual(['01.0005', '01.0010']);
    expect(t.zeilen[0]).toMatchObject({ menge: null, einheit: null, titelpfad: 'Hinweise' });
    expect(r.bericht.some((m) => m.text.includes('01.0005: keine Menge erkannt'))).toBe(true);
  });

  it('refuses a PDF without any OZ, with the reason', () => {
    const r = pdfPagesToLv([foreignSide(1, [[40, 700, 'Nur ein Brief ohne Positionen.']])]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toContain('Keine OZ am Zeilenanfang');
  });
});

/* ------------------------------------------------------------------ */

const LIST: ConvertedTable = {
  name: 'Türliste EG',
  spalten: [
    { key: 'nr', label: 'Nr' },
    { key: 'raum', label: 'Raum' },
    { key: 'breite', label: 'Breite', einheit: 'm' },
    { key: 'preis', label: 'Preis', einheit: '€' },
    { key: 'bemerkung', label: 'Bemerkung' },
  ],
  zeilen: Array.from({ length: 140 }, (_, i) => ({
    nr: `T${i + 1}`,
    raum: `0.${String(i % 12).padStart(2, '0')}`,
    breite: i % 7 === 0 ? null : 0.885,
    preis: 1234.5,
    bemerkung:
      i === 3
        ? 'Sehr lange Bemerkung, die in einer schmalen Spalte umbrechen muss und dabei nichts verlieren darf, auch nicht das letzte Wort Schlusswort'
        : 'Pfeil → rechts',
  })),
  hinweise: ['Stand 22.10.2026'],
};

describe('Tabelle → PDF', () => {
  it('writes A4 pages with a repeated header, page numbers and no embedded font', () => {
    const r = tableToPdf(LIST, { datum: new Date(2026, 9, 22) });
    const pdf = ok(r);
    expect(pdf.seiten).toBeGreaterThan(1);
    const text = latin1(pdf.bytes);
    expect(text).not.toContain('FontFile');
    expect(text).toContain('/BaseFont /Helvetica');
    expect(text).toContain(`(Seite 1 von ${pdf.seiten})`);
    expect(text).toContain(`(Seite ${pdf.seiten} von ${pdf.seiten})`);
    expect(text.match(/\(Bemerkung\)/g)?.length).toBe(pdf.seiten);
    expect(text).toContain('(22.10.2026)');
    expect(text).toContain('/MediaBox [0 0 595 842]');
  });

  it('landscape swaps the page size; nothing is cut, the last word of a long cell is printed', () => {
    const pdf = ok(tableToPdf(LIST, { quer: true }));
    const text = latin1(pdf.bytes);
    expect(text).toContain('/MediaBox [0 0 842 595]');
    expect(text).toContain('Schlusswort');
  });

  it('reports characters the PDF font cannot show, and keeps them in the embedded table', () => {
    const r = tableToPdf(LIST);
    expect(r.bericht.some((m) => m.art === 'unklar' && m.text.includes('„→“'))).toBe(true);
  });

  it('carries the marker and the table, read back exactly from the document information', () => {
    const pdf = ok(tableToPdf(LIST));
    const text = latin1(pdf.bytes);
    const hex = (key: string) => {
      const m = new RegExp(`/${key} <([0-9A-F]+)>`).exec(text);
      const h = m?.[1] ?? '';
      const bytes = new Uint8Array(h.length / 2);
      for (let i = 0; i < bytes.length; i += 1)
        bytes[i] = Number.parseInt(h.slice(2 * i, 2 * i + 2), 16);
      return new TextDecoder().decode(bytes);
    };
    const info = new Map([
      ['LVStudio', hex('LVStudio')],
      ['LVStudioTabelle', hex('LVStudioTabelle')],
    ]);
    expect(info.get('LVStudio')).toBe('tabelle-pdf/1 · Türliste EG');
    expect(ok(tableFromPdfInfo(info) ?? { ok: false, fehler: 'kein Marker' })).toEqual(LIST);
    expect(tableFromPdfInfo(new Map())).toBeNull();
    const newer = tableFromPdfInfo(new Map([['LVStudio', 'tabelle-pdf/9 · x']]));
    expect(newer?.ok).toBe(false);
  });

  it('column widths: what fits keeps its need, the widest columns share the rest', () => {
    expect(columnWidths([100, 100], 400)).toEqual([200, 200]);
    const b = columnWidths([40, 60, 900, 700], 515);
    expect(b[0]).toBe(40);
    expect(b[1]).toBe(60);
    expect(Math.round((b[2] as number) + (b[3] as number))).toBe(415);
    const r = buildTablePdf([{ label: 'A' }], [['x'.repeat(400)]], { title: 'T', producer: 'p' });
    expect(r.wrapped).toBe(1);
    expect(textWidth('x', false, 8)).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ */

function docx(body: string): Uint8Array {
  return writeZip([
    {
      name: 'word/document.xml',
      daten: `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`,
    },
  ]);
}

const cellEntry = (t: string, extra = '') =>
  `<w:tc>${extra}<w:p><w:r><w:t>${t}</w:t></w:r></w:p></w:tc>`;
const rowEntry = (...z: string[]) => `<w:tr>${z.join('')}</w:tr>`;

describe('Word → Tabelle, Tabelle → Text', () => {
  it('reads a Word table, joins tables with the same header, counts the prose', async () => {
    const headRow = rowEntry(cellEntry('OZ'), cellEntry('Kurztext'), cellEntry('Menge'), cellEntry('Einheit'));
    const body = [
      '<w:p><w:r><w:t>Leistungsverzeichnis</w:t></w:r></w:p>',
      `<w:tbl>${headRow}${rowEntry(cellEntry('01.0010'), cellEntry('Wand &amp; Decke'), cellEntry('12,5'), cellEntry('m²'))}</w:tbl>`,
      '<w:p><w:r><w:t>02 Decken</w:t></w:r></w:p>',
      `<w:tbl>${headRow}${rowEntry(cellEntry('02.0010'), cellEntry('Decke'), cellEntry('3'), cellEntry('St'))}</w:tbl>`,
    ].join('');
    const r = await wordToTable(docx(body), 'LV.docx');
    const t = ok(r);
    expect(t.zeilen).toHaveLength(2);
    expect(t.zeilen[0]).toMatchObject({ oz: '01.0010', kurztext: 'Wand & Decke', menge: 12.5 });
    expect(r.bericht.some((m) => m.art === 'verworfen' && m.text.includes('2 Absatz'))).toBe(true);
    expect(r.bericht.some((m) => m.text.includes('Tabellen 1, 2'))).toBe(true);
    // and it is an LV table: GAEB accepts it
    expect(tableToGaeb(t).ok).toBe(true);
  });

  it('reports merged cells and does not fill them; a document without table is refused', async () => {
    const body = `<w:tbl>${rowEntry(cellEntry('A'), cellEntry('B'), cellEntry('C'))}${rowEntry(
      cellEntry('lang', '<w:tcPr><w:gridSpan w:val="2"/></w:tcPr>'),
      cellEntry('x'),
    )}${rowEntry(cellEntry('', '<w:tcPr><w:vMerge/></w:tcPr>'), cellEntry('y'), cellEntry('z'))}</w:tbl>`;
    const r = await wordToTable(docx(body), 'T.docx');
    const t = ok(r);
    expect(t.zeilen[0]).toMatchObject({ a: 'lang', b: null, c: 'x' });
    expect(t.zeilen[1]).toMatchObject({ a: null });
    expect(r.bericht.filter((m) => m.text.startsWith('Verbundene Zellen'))).toHaveLength(2);
    const lacking = await wordToTable(docx('<w:p><w:r><w:t>nur Text</w:t></w:r></w:p>'), 'x.docx');
    expect(lacking.ok).toBe(false);
    if (!lacking.ok) expect(lacking.fehler).toContain('keine Tabelle');
  });

  it('writes tab-separated text, numbers German, line breaks reported', () => {
    const t: ConvertedTable = {
      name: 'Kurz',
      spalten: [
        { key: 'a', label: 'A' },
        { key: 'b', label: 'B', einheit: 'm' },
      ],
      zeilen: [
        { a: 'eins\nzwei', b: 1.5 },
        { a: 'drei', b: null },
      ],
      hinweise: ['Notiz'],
    };
    const r = tableToText(t);
    expect(ok(r).text).toBe('# Notiz\r\nA\tB [m]\r\neins zwei\t1,5\r\ndrei\t');
    expect(r.bericht[0]?.text).toContain('1 Zelle');
  });
});

/* ------------------------------------------------------------------ */

describe('LV path shared by GAEB, project and documents', () => {
  const xml = readFileSync(
    new URL('../../../beispiele/feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83', import.meta.url),
    'utf8',
  );

  it('a row without quantity is left out for GAEB, kept as „Menge fehlt" for documents', () => {
    const t = ok(gaebToTable(xml, '01.X83')).tabelle;
    const lacking: ConvertedTable = {
      ...t,
      zeilen: t.zeilen.map((z, i) => (i === 0 ? { ...z, menge: null } : z)),
    };
    const gaeb = tableToLv(lacking);
    expect(ok(gaeb).positionen).toHaveLength(t.zeilen.length - 1);
    const doc = tableToLv(lacking, { mengeFehltErlaubt: true });
    const p = ok(doc).positionen[0];
    expect(p?.quantityMissing).toBe(true);
    expect(
      doc.bericht.some((m) => m.text.includes('als „Menge fehlt“ übernommen')),
    ).toBe(true);
    // and back to a table: the cell is empty again, never 0
    const backwards = ok(lvToTable('x', ok(doc).titel, ok(doc).positionen));
    expect(backwards.zeilen[0]?.menge).toBeNull();
    expect(backwards.zeilen[0]?.gp).toBeNull();
  });

  it('a row without quantity and unit is kept only when asked („LV aus PDF lesen“), its unit empty', () => {
    const t = ok(gaebToTable(xml, '01.X83')).tabelle;
    const lacking: ConvertedTable = {
      ...t,
      zeilen: t.zeilen.map((z, i) => (i === 0 ? { ...z, menge: null, einheit: null } : z)),
    };
    expect(ok(tableToLv(lacking, { mengeFehltErlaubt: true })).positionen).toHaveLength(t.zeilen.length - 1);
    const kept = tableToLv(lacking, { mengeFehltErlaubt: true, einheitFehltBeiFehlenderMenge: true });
    const p = ok(kept).positionen[0];
    expect(p).toMatchObject({ quantityMissing: true, unit: '' });
    expect(kept.bericht.some((m) => m.text.includes('ohne Menge und ohne Einheit — als „Menge fehlt“ übernommen'))).toBe(true);
    // A quantity without unit is still left out: only a missing quantity excuses the unit.
    const noUnit: ConvertedTable = { ...t, zeilen: t.zeilen.map((z, i) => (i === 0 ? { ...z, einheit: null } : z)) };
    expect(ok(tableToLv(noUnit, { mengeFehltErlaubt: true, einheitFehltBeiFehlenderMenge: true })).positionen).toHaveLength(t.zeilen.length - 1);
  });

  it('the catalogue lists every new converter with its entry point', () => {
    const ids = CONVERTERS.map((w) => w.id);
    for (const id of [
      'pdf-zu-tabelle',
      'tabelle-zu-pdf',
      'word-zu-tabelle',
      'tabelle-zu-text',
      'projekt-zu-tabelle',
      'tabelle-zu-projekt',
      'konvertiere',
    ]) {
      expect(ids).toContain(id);
    }
    expect(CONVERTERS.find((w) => w.id === 'konvertiere')?.modul).toBe('drehscheibe');
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('LV → Tabelle: Positionsarten (0047)', () => {
  const p = (key: string, oz: string, extra: Record<string, unknown> = {}) =>
    ({
      key,
      oz,
      title: '01',
      unit: 'm²',
      source: { shortText: key, longText: '', quantity: 10 },
      unitPrice: 5,
      contributions: [],
      skipped: [],
      formula: '',
      overrides: {},
      unlocked: {},
      conflicts: {},
      changes: {},
      flags: {},
      ...extra,
    }) as Parameters<typeof lvToTable>[2][number];
  const title = [{ key: '01', name: 'Wände' }];

  it('adds a kind column only where a kind is there, and leaves an AB without quantity', () => {
    const plain = ok(lvToTable('x', title, [p('a', '1.01.0010')]));
    expect(plain.spalten.map((s) => s.key)).toEqual(LV_COLUMNS.map((s) => s.key));
    const r = lvToTable('x', title, [
      p('ab', '1.01.0005', { kind: 'ausfuehrungsbeschreibung', unit: '', unitPrice: null }),
      p('a', '1.01.0010', { executionAs: 'ab' }),
      p('z', '1.01.0020', { kind: 'zulage', addOnTo: 'a' }),
    ]);
    const t = ok(r);
    expect(t.spalten.at(-1)?.key).toBe('positionsart');
    expect(t.zeilen[0]).toMatchObject({ menge: null, einheit: null, ep: null, gp: null });
    expect(t.zeilen[1]?.positionsart).toBe('Ausführung wie AB 1.01.0005');
    expect(t.zeilen[2]?.positionsart).toBe('Zulageposition · Zulage zu 1.01.0010');
    expect(r.bericht.some((m) => m.text.includes('ohne Menge'))).toBe(false);
  });
});
