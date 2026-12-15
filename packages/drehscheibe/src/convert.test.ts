import { readFileSync } from 'node:fs';
import { parseProject } from '@lv-studio/core';
import { readZip } from '@lv-studio/datei';
import { importGaeb } from '@lv-studio/gaeb';
import { emptyProject } from '@lv-studio/lv-model';
import { type ConvertedTable, tableToXlsx } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import { readFileContent } from './convert.js';
import {
  FILE_FORMATS,
  type FileFormat,
  formatFromFileName,
  CONVERSIONS,
  convertFile,
  OCR_HINT,
  pdfToTable,
  projectToTable,
  tableToProject,
} from './index.js';

const example = (path: string) => new URL(`../../../beispiele/${path}`, import.meta.url);
const bytes = (path: string) => new Uint8Array(readFileSync(example(path)));
const text = (path: string) => readFileSync(example(path), 'utf8');

const X83 = 'feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83';
const X84 = 'feuerwache-nordtor/02_Angebot_Hanseklar_Trockenbau_Nordtor.X84';
const DATE = new Date(2026, 9, 22, 12);

function ok<T>(result: { ok: true; ergebnis: T } | { ok: false; fehler: string }): T {
  if (!result.ok) throw new Error(result.fehler);
  return result.ergebnis;
}

function inputFile(path: string) {
  return { name: path.split('/').pop() as string, inhalt: bytes(path) };
}

/** A minimal PDF that shows one image and has no text: a scan. */
function scanPdf(): Uint8Array {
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
  const b = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i += 1) b[i] = out.charCodeAt(i) & 255;
  return b;
}

describe('KONVERTIERUNGEN — the matrix', () => {
  it('has an entry for every pair, each either available with a chain or refused with a reason', () => {
    let available = 0;
    for (const from of FILE_FORMATS) {
      for (const to of FILE_FORMATS) {
        const k = CONVERSIONS[from][to];
        expect(k.von).toBe(from);
        expect(k.nach).toBe(to);
        if (k.verfuegbar) {
          available += 1;
          expect(k.kette).toHaveLength(2);
        } else expect(k.grund.length).toBeGreaterThan(10);
      }
    }
    // 7 readable × 7 writable − 5 same-format (GAEB → GAEB stays) − 2 IFC pairs
    expect(available).toBe(42);
  });

  it('refuses text as source, IFC as target, IFC → GAEB and same → same, but allows GAEB → GAEB', () => {
    expect(CONVERSIONS.txt.xlsx.verfuegbar).toBe(false);
    expect(CONVERSIONS.xlsx.ifc.verfuegbar).toBe(false);
    expect(CONVERSIONS.ifc.gaeb.verfuegbar).toBe(false);
    expect(CONVERSIONS.pdf.pdf.verfuegbar).toBe(false);
    const g = CONVERSIONS.gaeb.gaeb;
    expect(g.verfuegbar && g.bedingung).toContain('ungeprüften Exporter');
    const e = CONVERSIONS.xlsx.gaeb;
    expect(e.verfuegbar && e.bedingung).toContain('nur für LV-Tabellen');
  });

  it('knows formats by file name', () => {
    const cases: [string, FileFormat | null][] = [
      ['a.X83', 'gaeb'],
      ['b.xlsx', 'xlsx'],
      ['c.gbn', 'json'],
      ['d.docx', 'docx'],
      ['e.doc', null],
    ];
    for (const [n, f] of cases) expect(formatFromFileName(n)).toBe(f);
  });
});

describe('konvertiere — chains through Tabelle and LV', () => {
  it('a GAEB file cut off before its end tag is refused, nothing read from it', async () => {
    const whole = text(X83);
    const cut = whole.slice(0, Math.floor(whole.length * 0.6));
    const r = await readFileContent('gaeb', { name: 'LV_abgeschnitten.X83', inhalt: cut });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toBe('LV_abgeschnitten.X83 ist unvollständig oder beschädigt: das XML endet nicht mit </GAEB>. Nichts gelesen.');
    // the whole file still reads
    expect((await readFileContent('gaeb', { name: 'LV.X83', inhalt: whole })).ok).toBe(true);
  });

  it('a refused pair is refused before anything is read', async () => {
    const r = await convertFile('txt', 'xlsx', { name: 'x.txt', inhalt: 'kaputt' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toContain('Text hat keine Spalten');
  });

  it('GAEB → Excel → GAEB gives the same positions; reports are tagged with their step', async () => {
    const r = await convertFile('gaeb', 'xlsx', inputFile(X83));
    const xlsx = ok(r);
    expect(xlsx.kette).toEqual(['GAEB → Tabelle', 'Tabelle → Excel']);
    expect(r.bericht.every((m) => m.schritt !== undefined)).toBe(true);
    expect(r.bericht.some((m) => m.schritt === 'GAEB → Tabelle')).toBe(true);
    const backwards = ok(
      await convertFile('xlsx', 'gaeb', {
        name: 'LV.xlsx',
        inhalt: xlsx.datei?.inhalt as Uint8Array,
      }),
    );
    const a = importGaeb(text(X83), 'a.X83').positions;
    const b = importGaeb(backwards.datei?.inhalt as string, 'b.X83').positions;
    expect(b.map((p) => [p.oz, p.source.shortText, p.source.quantity, p.unit])).toEqual(
      a.map((p) => [p.oz, p.source.shortText, p.source.quantity, p.unit]),
    );
  });

  it('GAEB → PDF prints the LV and is read back through its marker without guessing', async () => {
    const pdf = ok(await convertFile('gaeb', 'pdf', inputFile(X83), { datum: DATE }));
    expect(pdf.kette).toEqual(['GAEB → Tabelle', 'LV → PDF']);
    expect(pdf.datei?.mime).toBe('application/pdf');
    const backwards = await pdfToTable(pdf.datei?.inhalt as Uint8Array, 'LV.pdf');
    expect(ok(backwards).zeilen).toEqual(pdf.tabelle.zeilen);
    expect(backwards.bericht.some((m) => m.text.includes('Eigene Tabellen-PDF erkannt'))).toBe(true);
  });

  it('a PDF needs the date passed in; it is never read from the clock', async () => {
    const r = await convertFile('gaeb', 'pdf', inputFile(X83));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toContain('Datum');
  });

  it('GAEB → Word and → Text say they are not GAEB; → CSV is German', async () => {
    const word = ok(await convertFile('gaeb', 'docx', inputFile(X83)));
    const xml = new TextDecoder().decode(
      (await readZip(word.datei?.inhalt as Uint8Array))['word/document.xml'],
    );
    expect(xml).toContain('Kein GAEB');
    expect(xml).toContain('Metallständerwand 100 mm');
    const txt = ok(await convertFile('gaeb', 'txt', inputFile(X83)));
    expect(String(txt.datei?.inhalt)).toContain('Kein GAEB');
    const csv = ok(await convertFile('gaeb', 'csv', inputFile(X83)));
    expect(String(csv.datei?.inhalt)).toContain('286,4');
  });

  it('X84 is read through the return reader with prices, X81 like X83 without, X85 is refused', async () => {
    const r = await convertFile('gaeb', 'csv', inputFile(X84));
    const t = ok(r).tabelle;
    expect(t.zeilen[0]).toMatchObject({ ep: 58.5, gp: 16754.4 });
    expect(r.bericht.some((m) => m.text.includes('Titelbezeichnungen'))).toBe(true);
    const x81 = text(X83).replace('<DP>83</DP>', '<DP>81</DP>').replace('DA83', 'DA81');
    const a = ok(await convertFile('gaeb', 'csv', { name: 'a.X81', inhalt: x81 }));
    expect(String(a.datei?.inhalt)).toContain('286,4');
    const x85 = text(X83).replace('<DP>83</DP>', '<DP>85</DP>');
    const f = await convertFile('gaeb', 'xlsx', { name: 'a.X85', inhalt: x85 });
    expect(f.ok).toBe(false);
    if (!f.ok) expect(f.fehler).toContain('X85 wird nicht gelesen');
  });

  it('GAEB → GAEB rewrites the phase: X84 with prices to X83 says the prices are not in the file', async () => {
    const r = await convertFile('gaeb', 'gaeb', inputFile(X84), { phase: '83' });
    const g = ok(r);
    expect(String(g.datei?.inhalt)).toContain('DA83');
    expect(
      r.bericht.some((m) => m.art === 'verworfen' && m.text.includes('X83 trägt keine Preise')),
    ).toBe(true);
    expect(r.bericht.some((m) => m.text.includes('in einem AVA-Programm ohne Fehler eingelesen'))).toBe(true);
  });

  it('Excel ⇄ CSV with a sheet choice', async () => {
    const a: ConvertedTable = {
      name: 'A',
      spalten: [{ key: 'x', label: 'X' }],
      zeilen: [{ x: 'a1' }],
      hinweise: [],
    };
    const b: ConvertedTable = {
      name: 'B',
      spalten: [{ key: 'y', label: 'Y', einheit: 'm' }],
      zeilen: [{ y: 1.25 }, { y: 2 }],
      hinweise: [],
    };
    const xlsx = ok(tableToXlsx([a, b])).bytes;
    const r = await convertFile('xlsx', 'csv', { name: 'zwei.xlsx', inhalt: xlsx }, { blatt: 'B' });
    expect(String(ok(r).datei?.inhalt)).toContain('Y [m]');
    expect(String(ok(r).datei?.inhalt)).toContain('1,25');
    expect(r.bericht.some((m) => m.text.includes('Weitere Blätter nicht übernommen: „A“'))).toBe(
      true,
    );
    const backwards = ok(
      await convertFile('csv', 'xlsx', { name: 'B.csv', inhalt: ok(r).datei?.inhalt as string }),
    );
    expect(backwards.tabelle.zeilen).toEqual([{ y: 1.25 }, { y: 2 }]);
  });

  it('JSON (LV-Studio project) ⇄ Excel keeps the LV, and the project file reads back', async () => {
    const xlsx = ok(await convertFile('gaeb', 'xlsx', inputFile(X83)));
    const json = await convertFile(
      'xlsx',
      'json',
      { name: 'LV.xlsx', inhalt: xlsx.datei?.inhalt as Uint8Array },
      { datum: DATE },
    );
    const projectText = ok(json).datei?.inhalt as string;
    const project = parseProject(projectText);
    expect(project.positions).toHaveLength(15);
    expect(project.log[0]?.text).toContain('15 Positionen');
    expect(project.positions[0]?.formula).toContain('aus Tabelle');
    const again = ok(await convertFile('json', 'xlsx', { name: 'LV.gbn', inhalt: projectText }));
    expect(again.tabelle.zeilen.map((z) => [z.oz, z.menge])).toEqual(
      xlsx.tabelle.zeilen.map((z) => [z.oz, z.menge]),
    );
  });

  it('a project position whose quantity is missing stays empty in Excel and is not printed as 0', async () => {
    const t = ok(tableToProject(ok(await convertFile('gaeb', 'xlsx', inputFile(X83))).tabelle));
    const p = JSON.parse(t.text);
    p.positions[0].quantityMissing = true;
    const projectText = JSON.stringify(p);
    expect(ok(projectToTable(projectText)).zeilen[0]?.menge).toBeNull();
    const pdf = await convertFile(
      'json',
      'pdf',
      { name: 'p.gbn', inhalt: projectText },
      { datum: DATE },
    );
    expect(ok(pdf).kette).toEqual(['Projekt → Tabelle', 'Tabelle → PDF']);
    expect(pdf.bericht.some((m) => m.text.includes('würde 0,00 drucken'))).toBe(true);
  });

  it('an empty project is refused for nothing, a broken one with core’s reason', async () => {
    const empty = JSON.stringify(emptyProject('Leer'));
    expect(ok(projectToTable(empty)).zeilen).toEqual([]);
    const r = await convertFile('json', 'xlsx', { name: 'x.gbn', inhalt: '{"name":"x"}' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toContain('schemaVersion');
  });

  it('a table that is not an LV: GAEB refused with the missing columns, PDF and Word as plain tables', async () => {
    const list = { name: 'Raumliste.csv', inhalt: bytes('Raumliste_Lindenhof.csv') };
    const g = await convertFile('csv', 'gaeb', list);
    expect(g.ok).toBe(false);
    if (!g.ok) expect(g.fehler).toContain('Spalte(n) nicht gefunden');
    const pdf = await convertFile('csv', 'pdf', list, { datum: DATE });
    expect(ok(pdf).kette).toEqual(['CSV → Tabelle', 'Tabelle → PDF']);
    const word = await convertFile('csv', 'docx', list);
    expect(ok(word).kette).toEqual(['CSV → Tabelle', 'Tabelle → Word']);
    const backwards = await convertFile('docx', 'csv', {
      name: 'R.docx',
      inhalt: ok(word).datei?.inhalt as Uint8Array,
    });
    expect(ok(backwards).tabelle.zeilen.length).toBe(ok(pdf).tabelle.zeilen.length);
  });

  it('IFC → Excel writes every table as a sheet; IFC → CSV the rooms; IFC → GAEB is refused', async () => {
    const ifc = { name: 'Modell.ifc', inhalt: text('lindenhof/04_Lindenhof_Stand-2026-10-01.ifc') };
    const x = ok(await convertFile('ifc', 'xlsx', ifc));
    const files = await readZip(x.datei?.inhalt as Uint8Array);
    expect(
      Object.keys(files).filter((n) => n.startsWith('xl/worksheets/')).length,
    ).toBeGreaterThan(1);
    const csv = ok(await convertFile('ifc', 'csv', ifc));
    expect(String(csv.datei?.inhalt)).toContain('GlobalId');
    expect((await convertFile('ifc', 'gaeb', ifc)).ok).toBe(false);
  });

  it('IFC → Excel reads the model completely: structure, types and „Alle Werte“ as sheets', async () => {
    const ifc = { name: 'Modell.ifc', inhalt: text('kulturspeicher-kranhafen/02_Kranhafen_Modell_Stand-2026-10-19.ifc') };
    const x = ok(await convertFile('ifc', 'xlsx', ifc));
    expect(x.tabellen.map((t) => t.name)).toEqual([
      'Räume',
      'IfcWindow',
      'IfcDoor',
      'IfcWall',
      'IfcSlab',
      'IfcBeam',
      'IfcProject',
      'IfcSite',
      'IfcBuilding',
      'IfcBuildingStorey',
      'Alle Werte',
    ]);
    const files = await readZip(x.datei?.inhalt as Uint8Array);
    const workbook = new TextDecoder().decode(files['xl/workbook.xml']);
    expect(workbook).toContain('name="Alle Werte"');
    expect(workbook).toContain('name="IfcBuildingStorey"');
    // Exact numbers, not two decimals: the sheet carries the number as the model has it.
    const doors = x.tabellen.find((t) => t.name === 'IfcDoor') as ConvertedTable;
    expect(doors.zeilen.some((row) => row['attr:OverallWidth'] === 1.01)).toBe(true);
  });

  it('IFC to one table: the exact class wins over a longer name, „Alle Werte“ can be chosen', async () => {
    const ifc = { name: 'Modell.ifc', inhalt: text('Modell_Sonnenhof_Ausschnitt.ifc') };
    const doors = ok(await convertFile('ifc', 'csv', ifc, { ifcTabelle: 'IfcDoor' }));
    expect(doors.tabelle.name).toBe('IfcDoor');
    expect(doors.tabelle.zeilen).toHaveLength(5);
    const all = ok(await convertFile('ifc', 'tabelle', ifc, { ifcTabelle: 'Alle Werte' }));
    expect(all.tabelle.spalten.map((c) => c.label)).toContain('Wert laut Datei');
  });

  it('a scanned PDF is refused: „Rasterbild, kein Text — OCR nicht eingebaut"', async () => {
    const r = await convertFile('pdf', 'xlsx', { name: 'scan.pdf', inhalt: scanPdf() });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toContain(OCR_HINT);
  });

  it('PDF → GAEB: an AVA-style printed LV becomes an X82 in two tagged steps', async () => {
    const r = await convertFile('pdf', 'gaeb', inputFile('LV_Lindenhof_bepreist.pdf'));
    const g = ok(r);
    expect(g.kette).toEqual(['PDF → Tabelle', 'LV-Tabelle → GAEB']);
    expect(String(g.datei?.inhalt)).toContain('DA82');
    expect(importGaeb(String(g.datei?.inhalt), 'x.X82').positions).toHaveLength(12);
    expect(new Set(r.bericht.map((m) => m.schritt))).toEqual(
      new Set(['PDF → Tabelle', 'LV-Tabelle → GAEB']),
    );
  });

  it('a table on the wire (von „tabelle") goes straight to the writer', async () => {
    const t: ConvertedTable = {
      name: 'Kurz',
      spalten: [{ key: 'a', label: 'A' }],
      zeilen: [{ a: 'x' }],
      hinweise: [],
    };
    const r = ok(await convertFile('tabelle', 'txt', { tabelle: t }));
    expect(r.kette).toEqual(['Tabelle → Text']);
    expect(String(r.datei?.inhalt)).toBe('A\r\nx');
  });
});

describe('WANDLER entries of the hub', () => {
  it('point at functions exported by @lv-studio/drehscheibe', async () => {
    const { CONVERTERS } = await import('@lv-studio/wandler');
    const hub = (await import('./index.js')) as unknown as Record<string, unknown>;
    const entries = CONVERTERS.filter((w) => w.modul === 'drehscheibe');
    expect(entries.length).toBeGreaterThan(3);
    for (const e of entries) expect(typeof hub[e.funktion], e.funktion).toBe('function');
  });
});
