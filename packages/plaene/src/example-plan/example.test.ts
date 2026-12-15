import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dimensionNumbers } from '../tool/example.js';
import { columnTable } from '../tool/columns.js';
import { markingFileMismatch, readMarkingFile, writeMarkingFile } from '../tool/marking-file.js';
import { markupRows } from '../tool/markup.js';
import { groupSums } from '../tool/sums.js';
import { readToolFile, toolFileName, toolLegend, writeToolFile } from '../tool/toolbox.js';
import { planView } from '../view/content.js';
import { fieldRunsOfModel, proposeNames } from '../tool/page-names.js';
import { EXAMPLE_MARKINGS_NAME, EXAMPLE_NAME_FIELDS, EXAMPLE_PAGE_NAME, EXAMPLE_PDF_NAME, EXAMPLE_SET_NAME, exampleMarkingFile, examplePdf, exampleToolSet } from './example.js';
import { CHAINS, metres, ROOMS, roomArea, roomPerimeter, stampArea, stampPerimeter } from './sheet.js';

const FOLDER = join(import.meta.dirname, '..', '..', '..', '..', 'beispiele', 'pdf-werkzeug');
const PDF = join(FOLDER, EXAMPLE_PDF_NAME);
const MARKINGS = join(FOLDER, EXAMPLE_MARKINGS_NAME);
const TOOLS = join(FOLDER, toolFileName(EXAMPLE_SET_NAME));

const rowsOf = () => {
  const { state } = exampleMarkingFile();
  const rows = new Map(markupRows(state.markups, state.calibrations, state.regions).map((r) => [r.id, r]));
  return (id: string) => rows.get(id) as NonNullable<ReturnType<typeof rows.get>>;
};
const room = (nr: string) => ROOMS.find((r) => r.nr === nr) as (typeof ROOMS)[number];

describe('Beispiel des PDF-Werkzeugs: Grundriss Erdgeschoss Familienzentrum Am Kiesweg', () => {
  it('die drei Dateien in beispiele/pdf-werkzeug sind genau das, was der Generator schreibt', () => {
    const pdf = examplePdf();
    const markings = writeMarkingFile(exampleMarkingFile());
    const tools = writeToolFile(exampleToolSet());
    // PLAENE_FIXTURE_SCHREIBEN=1 npx vitest run packages/plaene/src/example-plan/example.test.ts
    if (process.env.PLAENE_FIXTURE_SCHREIBEN === '1') {
      mkdirSync(FOLDER, { recursive: true });
      writeFileSync(PDF, pdf);
      writeFileSync(MARKINGS, markings);
      writeFileSync(TOOLS, tools);
    }
    expect(Buffer.from(readFileSync(PDF)).equals(Buffer.from(pdf))).toBe(true);
    expect(readFileSync(MARKINGS, 'utf8')).toBe(markings);
    expect(readFileSync(TOOLS, 'utf8')).toBe(tools);
    // the generator is pure: a second call writes the same bytes
    expect(Buffer.from(examplePdf()).equals(Buffer.from(pdf))).toBe(true);
  });

  it('die PDF ist eine lesbare Vektorseite A2: Plan, Detail A, Plankopf mit Indextabelle, nichts ungelesen', async () => {
    const r = await planView(examplePdf(), 1);
    if (!r.ok) throw new Error(r.fehler);
    const page = r.ergebnis;
    expect([Math.round(page.breite), Math.round(page.hoehe)]).toEqual([1684, 1191]);
    expect(page.bericht).toEqual([]);
    expect(page.nichtAusgewertet).toEqual({});
    const texts = page.texte.map((t) => t.text);
    for (const t of ['0.04 Gruppenraum', 'Grundriss Erdgeschoss', 'Detail A · Schwelle Haupteingang T 0.01', '5 · Ausführungsplanung', '1:50 / 1:20', 'A-5-GR-EG-001', 'Änderung', 'Index', '±0,00 OKFF', '–0,12 OKRF', 'WD 30/30', 'UK +2,40', '18 Stg', '17,2/28,0', 'Alle Maße sind am Bau zu prüfen.', 'Maße in m und cm, Höhen in m.']) {
      expect(texts).toContain(t);
    }
    // every text came out in its characters: umlauts, ², ±, ·, × and the dash, no replacement
    expect(texts.join('')).not.toMatch(/[?�]/);
    expect(texts).toContain('A2 · 594 × 420 mm');
    // every run has its width (the font carries its widths)
    expect(page.texte.every((t) => t.breite !== null)).toBe(true);
    // line widths: the cut outline 0,50 mm, the hatch 0,13 mm; dashed lines above the cut, dash-dot axes
    const mm = (w: number) => Math.round((w / 72) * 25.4 * 100) / 100;
    const widths = new Set(page.pfade.filter((p) => p.strich).map((p) => mm(p.linienbreite)));
    for (const w of [0.5, 0.35, 0.25, 0.18, 0.13]) expect(widths).toContain(w);
    expect(page.pfade.some((p) => p.strichelung && p.strichelung.length === 4)).toBe(true);
    expect(page.pfade.some((p) => p.strichelung && p.strichelung.length === 2)).toBe(true);
    // door swings are arcs
    expect(page.pfade.some((p) => p.teilpfade.some((t) => t.segmente.some((s) => s.art === 'kurve')))).toBe(true);
  });

  it('die Maßketten gehen auf: je Seite drei Ketten, Öffnungen und Wände ergeben das Gesamtmaß', () => {
    examplePdf();
    const sum = (name: string) => Math.round((CHAINS.find((c) => c.name === name)?.segments ?? []).reduce((a, b) => a + b, 0) * 1000) / 1000;
    for (const [side, length] of [
      ['S', 12.24],
      ['N', 12.24],
      ['W', 9.74],
      ['E', 9.74],
    ] as [string, number][]) {
      expect(sum(`${side}1`)).toBe(length);
      expect(sum(`${side}2`)).toBe(length);
      expect(sum(`${side}3`)).toBe(Math.round((length + 0.32) * 1000) / 1000);
    }
    // the detail's chains: 20 + 16 + 24 + 10 + 1,50; 10 + 25 + 12
    expect(sum('Detail h')).toBe(2.2);
    expect(sum('Detail v')).toBe(0.47);
  });

  it('die Maßzahlen lesen sich als Meter mit Komma, Zentimeter darunter, der halbe Zentimeter hochgestellt', async () => {
    const r = await planView(examplePdf(), 1);
    if (!r.ok) throw new Error(r.fehler);
    const values = new Set(dimensionNumbers(r.ergebnis.texte).map((n) => Math.round(n.wert * 1000) / 1000));
    // 88⁵ and 2,13⁵ at the inner doors, 1,13⁵ the entrance, 11⁵ the light walls, 12,24 overall, 24 the outer wall
    for (const v of [0.885, 2.135, 1.135, 0.115, 12.24, 0.24, 1.01, 2.26]) expect(values).toContain(v);
    // no figure in millimetres, no decimal point
    expect(r.ergebnis.texte.some((t) => /^\d+\.\d+$/.test(t.text))).toBe(false);
  });

  it('jeder Raumstempel rechnet aus seinem Polygon, mit zwei Nachkommastellen', async () => {
    const r = await planView(examplePdf(), 1);
    if (!r.ok) throw new Error(r.fehler);
    const texts = r.ergebnis.texte.map((t) => t.text);
    expect(ROOMS.map((x) => [x.nr, metres(roomArea(x)), metres(roomPerimeter(x))])).toEqual([
      ['0.01', '5,05', '9,04'],
      ['0.02', '20,30', '21,79'],
      ['0.03', '15,08', '16,04'],
      ['0.04', '28,06', '22,29'],
      ['0.05', '18,09', '17,04'],
      ['0.06', '6,30', '10,04'],
      ['0.07', '9,44', '12,54'],
    ]);
    for (const x of ROOMS) {
      expect(texts).toContain(stampArea(x));
      expect(texts).toContain(stampPerimeter(x));
    }
  });

  it('jeder Messpunkt einer Fläche, Länge und eines Umfangs liegt auf einer gezeichneten Ecke', async () => {
    const r = await planView(examplePdf(), 1);
    if (!r.ok) throw new Error(r.fehler);
    const vertices = r.ergebnis.pfade.filter((p) => p.strich).flatMap((p) => p.teilpfade.flatMap((t) => [t.start, ...t.segmente.map((s) => s.bis)]));
    const drawn = (q: { x: number; y: number }) => vertices.some((v) => Math.abs(v.x - q.x) < 1e-3 && Math.abs(v.y - q.y) < 1e-3);
    const { state } = exampleMarkingFile();
    const measured = state.markups.filter((m) => ['flaeche', 'umfang', 'strecke', 'radius', 'durchmesser'].includes(m.art) && m.id !== 'm10');
    for (const m of measured) {
      for (const q of [...m.punkte, ...(m.abzuege ?? []).flatMap((a) => a.punkte)]) expect(drawn(q), `${m.id} ${q.x} ${q.y}`).toBe(true);
    }
  });

  it('die Markierungsdatei geht unverändert durch Schreiben und Lesen und gehört zur PDF', () => {
    const file = exampleMarkingFile();
    const text = writeMarkingFile(file);
    const read = readMarkingFile(text);
    if (!read.ok) throw new Error(read.reason);
    expect(read.file.state.markups).toEqual(file.state.markups);
    expect(read.file.state.columns).toEqual(file.state.columns);
    expect(read.file.state.regions).toEqual(file.state.regions);
    expect(read.file.state.pageNames).toEqual(file.state.pageNames);
    expect(read.file.state.nameFields).toEqual(file.state.nameFields);
    expect([...read.file.state.calibrations.values()]).toEqual([...file.state.calibrations.values()]);
    expect(writeMarkingFile(read.file)).toBe(text);
    expect(markingFileMismatch(read.file, EXAMPLE_PDF_NAME, 1)).toEqual([]);
    // the fields of version 3 are used; a height on a Länge and on a Fläche, and no „depth“ (there is none)
    expect(file.state.markups.filter((m) => m.hoehe !== undefined).map((m) => m.art)).toEqual(['strecke', 'flaeche']);
    expect(text).not.toContain('"depth"');
    for (const field of ['"deductions"', '"height"', '"quantity"', '"columns"', '"values"', '"colour"', '"line"', '"tool"', '"fromTools"', '"regions"', '"umfang"', '"radius"', '"durchmesser"', '"übermessen"', '"zaehlen"', '"wolke"', '"stempel"']) {
      expect(text).toContain(field);
    }
    // PF: no LV-Position, no Status set, no „Verschnitt“; the file still writes the two fields as it always did
    expect(file.state.markups.some((m) => m.oz !== undefined || m.status !== undefined)).toBe(false);
    expect(text).not.toContain('Verschnitt');
    expect(text).not.toMatch(/"oz": "[^"]/);
  });

  it('jede Messung hat ihren Wert, die über die Grenze von Detail A gezogene keinen, mit Grund', () => {
    const row = rowsOf();
    // Fläche of 0.04 with the shaft „abziehen“ and the column „übermessen“
    expect(row('m1').brutto).toBeCloseTo(28.61135, 3);
    expect(row('m1').abzug).toBeCloseTo(0.5476, 3);
    expect(row('m1').abzuege.map((a) => [a.modus, a.problem])).toEqual([
      ['abziehen', null],
      ['übermessen', null],
    ]);
    expect(row('m1').wert).toBeCloseTo(28.06375, 3);
    expect(row('m1').formel).toContain('28,61 m² − 1 Abzug (0,55 m²) = 28,06 m²; übermessen, nicht abgezogen: Abzug 2 (0,09 m²)');
    expect(row('m2').wert).toBeCloseTo(15.0801, 3);
    // Länge with a height, counted as Wandfläche; Fläche with a height, counted as Volumen
    expect([row('m3').menge, row('m3').einheit, row('m3').grundmass?.wert]).toEqual(['wandflaeche', 'm²', expect.closeTo(5.01, 3)]);
    expect(row('m3').wert).toBeCloseTo(13.7775, 3);
    expect([row('m4').menge, row('m4').einheit]).toEqual(['volumen', 'm³']);
    expect(row('m4').wert).toBeCloseTo(0.98021, 3);
    expect(row('m4').formel).toMatch(/^Volumen: 15,08 m² × 0,065 m = 0,98 m³; Fläche: /);
    // Umfang, Radius (the WC door's swing), Durchmesser (the round table), count of the inner doors
    expect(row('m5').wert).toBeCloseTo(16.04, 3);
    expect(row('m6').wert).toBeCloseTo(1.01, 3);
    expect(row('m7').wert).toBeCloseTo(1.2, 3);
    expect([row('m8').wert, row('m8').einheit]).toEqual([6, 'St']);
    // the region 1:20 holds the mat; the formula names it
    expect(row('m9').wert).toBeCloseTo(1.5, 3);
    expect(row('m9').formel).toContain('Ausschnitt „Detail A“, Maßstab 1:20');
    // the one row without a value, on purpose
    expect(row('m10').wert).toBeNull();
    expect(row('m10').grund).toBe('Die Punkte liegen in verschiedenen Maßstäben (Ausschnitt „Detail A“ und Seite 1 außerhalb der Ausschnitte); ohne einen gemeinsamen Maßstab keine Menge.');
    for (const id of ['m1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9']) expect(row(id).grund).toBeNull();
  });

  it('das Werkzeug misst, was der Plan sagt: Nettofläche von 0.04 und Umfang von 0.03 wie im Raumstempel', () => {
    const row = rowsOf();
    expect(metres(row('m1').wert as number)).toBe('28,06');
    expect(`A = ${metres(row('m1').wert as number)} m²`).toBe(stampArea(room('0.04')));
    expect(`A = ${metres(row('m2').wert as number)} m²`).toBe(stampArea(room('0.03')));
    expect(`U = ${metres(row('m5').wert as number)} m`).toBe(stampPerimeter(room('0.03')));
    // the wall's length is the clear size the plan writes for it (5,01)
    expect(metres(row('m3').grundmass?.wert as number)).toBe('5,01');
  });

  it('die eigene Spalte „Belag“ hat ihre Werte; eine Markierung ohne Wert hat keinen', () => {
    const { state } = exampleMarkingFile();
    const rows = markupRows(state.markups, state.calibrations, state.regions);
    const table = columnTable(rows, state.columns ?? []);
    const cells = (id: string) => table[rows.findIndex((r) => r.id === id)] ?? [];
    expect(state.columns?.map((c) => c.name)).toEqual(['Belag']);
    expect(cells('m1').map((c) => c.wert)).toEqual(['Linoleum']);
    expect(cells('m2').map((c) => c.wert)).toEqual(['Linoleum']);
    expect(cells('m4').map((c) => c.wert)).toEqual([null]);
  });

  it('Summen je Betreff: je Betreff und Einheit eine Summe, Radius und Durchmesser nicht summiert, die Zeile ohne Wert abseits', () => {
    const { state } = exampleMarkingFile();
    const sums = groupSums(markupRows(state.markups, state.calibrations, state.regions), 'betreff');
    expect(sums.map((g) => [g.name, g.einheit, g.messungen, g.ohneWert])).toEqual([
      ['Innentür', 'St', 1, 0],
      ['Linoleum', 'm²', 2, 0],
      ['Sauberlaufmatte', 'm', 2, 1],
      ['Sockelleiste', 'm', 1, 0],
      ['Wandanstrich', 'm²', 1, 0],
      ['Zementestrich', 'm³', 1, 0],
    ]);
    expect(sums.map((g) => g.menge)).toEqual([6, expect.closeTo(43.1439, 3), expect.closeTo(1.5, 3), expect.closeTo(16.04, 3), expect.closeTo(13.7775, 3), expect.closeTo(0.9802, 3)]);
    expect(sums[2]?.formel).toContain('1 Messung ohne Wert nicht mitgezählt');
  });

  it('der Seitenname steht im Plankopf: die Felder des Beispiels lesen ihn aus der PDF (PW11)', async () => {
    const r = await planView(examplePdf(), 1);
    if (!r.ok) throw new Error(r.fehler);
    const [x0, y0, x1, y1] = r.ergebnis.sichtbar;
    const rows = proposeNames([{ seite: 1, box: { x0, y0, x1, y1 }, runs: fieldRunsOfModel(r.ergebnis) }], EXAMPLE_NAME_FIELDS);
    expect(rows?.map((x) => [x.plannummer, x.titel, x.index, x.name, x.problem])).toEqual([[EXAMPLE_PAGE_NAME.plannummer, EXAMPLE_PAGE_NAME.titel, EXAMPLE_PAGE_NAME.index, EXAMPLE_PAGE_NAME.name, null]]);
    expect(exampleMarkingFile().state.pageNames).toEqual([EXAMPLE_PAGE_NAME]);
  });

  it('die Legende füllt sich aus den zwei Werkzeugen, und der Werkzeugsatz liest sich wieder', () => {
    const { state } = exampleMarkingFile();
    expect(toolLegend(state.markups, state.calibrations, 1, state.regions).map((e) => [e.name, e.farbe, e.linie, e.markierungen, e.text])).toEqual([
      ['Linoleum', 'blau', 'gestrichelt', 2, 'Linoleum · 43,14 m²'],
      ['Wandanstrich', 'rot', 'gepunktet', 1, 'Wandanstrich · 13,78 m²'],
    ]);
    const set = exampleToolSet();
    const read = readToolFile(writeToolFile(set));
    if (!read.ok) throw new Error(read.reason);
    expect(read.set).toEqual(set);
    expect(set.werkzeuge.map((w) => [w.name, w.art, w.oz, w.farbe, w.linie, w.werte])).toEqual([
      ['Linoleum', 'flaeche', undefined, 'blau', 'gestrichelt', [{ spalte: 'Belag', wert: 'Linoleum' }]],
      ['Wandanstrich', 'strecke', undefined, 'rot', 'gepunktet', undefined],
    ]);
  });
});

describe('Markierungsdatei: alle Fassungen', () => {
  const calibration = { page: 1, kind: 'massstab', metresPerUnit: (0.0254 / 72) * 100, scale: 100, source: 'planer', confirmed: true, sentence: 'Maßstab 1:100 (vom Planer angegeben)' };
  const length = { id: 'm1', page: 1, kind: 'strecke', points: [[0, 0], [283.4646, 0]], subject: 'Sockelleiste', note: '', layer: '', status: 'offen', oz: '01.04.0010', room: '0.04' };

  it('liest Fassung 1 mit einer Messung', () => {
    const r = readMarkingFile(JSON.stringify({ format: 'lvstudio-markierungen', version: 1, pdf: { name: 'Plan.pdf', pages: 1 }, calibrations: [calibration], markings: [length], comments: [] }));
    if (!r.ok) throw new Error(r.reason);
    expect(markupRows(r.file.state.markups, r.file.state.calibrations)[0]?.wert).toBeCloseTo(10, 3);
  });

  it('liest Fassung 2 mit einer Messung und einem Kommentar', () => {
    const note = { id: 'k1', number: 1, kind: 'notiz', page: 1, point: [50, 700], title: 'Frage', text: 'Sockel auch im Flur?', initials: 'JA', date: '2026-12-08', status: 'offen', replies: [] };
    const r = readMarkingFile(JSON.stringify({ format: 'lvstudio-markierungen', version: 2, pdf: { name: 'Plan.pdf', pages: 1 }, calibrations: [calibration], markings: [length], comments: [note] }));
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.comments.map((c) => c.text)).toEqual(['Sockel auch im Flur?']);
    expect(markupRows(r.file.state.markups, r.file.state.calibrations)[0]?.wert).toBeCloseTo(10, 3);
  });

  it('liest das Beispiel (geschrieben in Fassung 4, jedes Feld aus Fassung 3 darin), und als Fassung 3 ohne den Seitennamen dasselbe', () => {
    const text = readFileSync(MARKINGS, 'utf8');
    expect(JSON.parse(text)).toMatchObject({ format: 'lvstudio-markierungen', version: 4 });
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.markups).toHaveLength(13);
    expect(r.file.state.regions).toHaveLength(1);
    expect(r.file.state.columns).toHaveLength(1);
    expect(r.file.state.pageNames).toEqual([EXAMPLE_PAGE_NAME]);
    // of version 4 only the page's name and its fields (PW11): without them a reader of version 3 got the same, with them it refuses
    const { pageNames: _, nameFields: __, ...rest } = JSON.parse(text);
    const three = readMarkingFile(JSON.stringify({ ...rest, version: 3 }));
    if (!three.ok) throw new Error(three.reason);
    const { pageNames: ___, nameFields: ____, ...state } = r.file.state;
    expect(three.file.state).toEqual(state);
    expect(readMarkingFile(JSON.stringify({ ...JSON.parse(text), version: 3 })).ok).toBe(false);
  });

  // every field `FIELD_SINCE` gives version 4: a comparison by points, `fromPdf` on a marking and a comment, page names, name fields, redactions,
  // and the fields of session 3 that came without a new version: `fromSymbolSearch` on a count, `fromRoomDetection` on an area, `recognisedText`,
  // `fromRecognition` on a comment that quotes
  const note = { id: 'k1', number: 1, kind: 'notiz', page: 1, point: [50, 700], title: 'Frage', text: 'Bitte prüfen', initials: 'K. S.', date: '2026-12-07', status: 'offen', replies: [] };
  const count = { id: 'm2', page: 1, kind: 'zaehlen', points: [[10, 10], [20, 20]], subject: 'Innentür', note: '', layer: '', status: 'offen', oz: '', room: '' };
  const area = { id: 'm3', page: 1, kind: 'flaeche', points: [[0, 0], [283.4646, 0], [283.4646, 283.4646], [0, 283.4646]], subject: 'Büro', note: '', layer: '', status: 'offen', oz: '', room: '0.04' };
  const quote = { id: 'k2', number: 2, kind: 'hervorheben', page: 2, quote: 'Büro 15,08', rects: [[50, 768, 140, 782]], title: '', text: '', initials: '', date: '2026-12-10', status: 'offen', replies: [] };
  const fromSymbolSearch = [true, false];
  const fromRoomDetection = { gap: 1.2, onPaper: false, bridged: [0.885], arcs: false, byHand: true };
  const fourOnly = {
    comparisons: [{ id: 'v1', page: 1, document: 'Plan Index a.pdf', otherPage: 1, open: 'neu', alignment: { a: 1, b: 0, e: 2, f: -3 }, by: 'punkte', pairs: [{ here: [0, 0], other: [-2, 3] }, { here: [100, 0], other: [98, 3] }] }],
    pageNames: [{ page: 2, name: 'A-102 Grundriss OG · Index a', number: 'A-102', title: 'Grundriss OG', index: 'a' }, { page: 1, name: 'A-101 Grundriss EG', number: 'A-101', title: 'Grundriss EG' }],
    nameFields: { page: 1, box: [0, 0, 1190, 842], number: [1000, 40, 1180, 60], title: [1000, 60, 1180, 80], index: [1000, 80, 1180, 100] },
    redactions: [{ id: 's1', page: 2, rect: [300, 120, 100, 100] }],
    recognisedText: [{ page: 2, lines: 1, turn: 90, dpi: 200, engine: 'Texterkennung 7.0.0, deu', date: '2026-12-10', words: [{ text: 'Büro', rect: [50, 768, 90, 782], confidence: 91, line: 0, checked: true }, { text: '15,08', rect: [95, 768, 140, 782], confidence: 64, line: 0 }] }],
  };
  const full = {
    format: 'lvstudio-markierungen',
    version: 4,
    pdf: { name: 'Plan.pdf', pages: 2 },
    calibrations: [calibration],
    markings: [{ ...length, fromPdf: '20R' }, { ...count, fromSymbolSearch }, { ...area, fromRoomDetection }],
    comments: [{ ...note, fromPdf: '21R' }, { ...quote, fromRecognition: true }],
    ...fourOnly,
  };

  it('liest eine volle Fassung 4 und schreibt sie wieder gleich', () => {
    const r = readMarkingFile(JSON.stringify(full));
    if (!r.ok) throw new Error(r.reason);
    const { state } = r.file;
    expect(state.markups[0]?.ausPdf).toBe('20R');
    expect(state.comments[0]?.ausPdf).toBe('21R');
    expect(state.comparisons).toEqual([{ id: 'v1', seite: 1, dokument: 'Plan Index a.pdf', andereSeite: 1, offen: 'neu', ausrichtung: { a: 1, b: 0, e: 2, f: -3 }, wie: 'punkte', paare: [{ hier: { x: 0, y: 0 }, dort: { x: -2, y: 3 } }, { hier: { x: 100, y: 0 }, dort: { x: 98, y: 3 } }] }]);
    // the names by page, whatever their order in the file
    expect(state.pageNames).toEqual([
      { seite: 1, name: 'A-101 Grundriss EG', plannummer: 'A-101', titel: 'Grundriss EG' },
      { seite: 2, name: 'A-102 Grundriss OG · Index a', plannummer: 'A-102', titel: 'Grundriss OG', index: 'a' },
    ]);
    expect(state.nameFields).toEqual({ seite: 1, box: { x0: 0, y0: 0, x1: 1190, y1: 842 }, plannummer: { x0: 1000, y0: 40, x1: 1180, y1: 60 }, titel: { x0: 1000, y0: 60, x1: 1180, y1: 80 }, index: { x0: 1000, y0: 80, x1: 1180, y1: 100 } });
    // a redaction is a plain rectangle, its corners in order
    expect(state.redactions).toEqual([{ id: 's1', seite: 2, rechteck: { x0: 100, y0: 100, x1: 300, y1: 120 } }]);
    // session 3: confirmed count marks, a room from „Raum per Klick“ moved by hand, recognised words, a quote from them
    expect(state.markups[1]?.ausSymbolsuche).toEqual([true, false]);
    expect(state.markups[2]?.ausRaumerkennung).toEqual({ luecke: 1.2, aufPapier: false, ueberbrueckt: [0.885], bogen: false, vonHand: true });
    expect(state.recognised).toEqual([
      {
        seite: 2,
        zeilen: 1,
        drehung: 90,
        dpi: 200,
        verfahren: 'Texterkennung 7.0.0, deu',
        datum: '2026-12-10',
        woerter: [
          { text: 'Büro', rechteck: { x0: 50, y0: 768, x1: 90, y1: 782 }, sicherheit: 91, zeile: 0, geprueft: true },
          { text: '15,08', rechteck: { x0: 95, y0: 768, x1: 140, y1: 782 }, sicherheit: 64, zeile: 0 },
        ],
      },
    ]);
    expect(state.comments[1]?.ausErkennung).toBe(true);
    const written = writeMarkingFile(r.file);
    for (const key of ['fromSymbolSearch', 'fromRoomDetection', 'recognisedText', 'fromRecognition', ...Object.keys(fourOnly)]) expect(written).toContain(`"${key}"`);
    const again = readMarkingFile(written);
    if (!again.ok) throw new Error(again.reason);
    expect(again.file).toEqual(r.file);
    // and written again: the same text
    expect(writeMarkingFile(again.file)).toBe(written);
  });

  it('jedes Feld der Fassung 4 in einer Datei der Fassung 3 weist er mit einem Satz ab; ohne sie liest er sie', () => {
    const three: Record<string, unknown> = { ...full, version: 3, markings: [length], comments: [note] };
    for (const key of Object.keys(fourOnly)) delete three[key];
    expect(readMarkingFile(JSON.stringify(three)).ok).toBe(true);
    const refused = (extra: Record<string, unknown>) => {
      const r = readMarkingFile(JSON.stringify({ ...three, ...extra }));
      return r.ok ? 'gelesen' : r.reason;
    };
    for (const [key, value] of Object.entries(fourOnly)) expect(refused({ [key]: value })).toBe(`Die Datei: „${key}“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.`);
    expect(refused({ markings: [{ ...length, fromPdf: '20R' }] })).toBe('Markierung 1: „fromPdf“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.');
    expect(refused({ comments: [{ ...note, fromPdf: '21R' }] })).toBe('Kommentar 1: „fromPdf“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.');
    expect(refused({ markings: [{ ...count, fromSymbolSearch }] })).toBe('Markierung 1: „fromSymbolSearch“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.');
    expect(refused({ markings: [{ ...area, fromRoomDetection }] })).toBe('Markierung 1: „fromRoomDetection“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.');
    expect(refused({ comments: [{ ...quote, fromRecognition: true }] })).toBe('Kommentar 1: „fromRecognition“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.');
    // without the field the same entries are read in version 3
    expect(refused({ markings: [count, area], comments: [quote] })).toBe('gelesen');
  });
});
