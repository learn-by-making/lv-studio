import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeXlsx } from '@lv-studio/datei';
import { readXlsx } from '@lv-studio/import';
import { detectTemplate } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  requirementFromKeyFigure,
  datasheetFromPdf,
  datasheetFromText,
  datasheetFromXlsx,
  applyWeights,
  type CandidateWithValues,
  type CandidateValue,
  type Criterion,
  readKeyFigures,
  criteriaFromKeyFigures,
  criteriaFromReferenceProduct,
  criteriaForNeutralText,
  referenceProductsFromExcel,
  referenceProductChoice,
  matrixFromXlsx,
  matrixFromRows,
  matrixSheets,
  matrixPrint,
  matrixXlsx,
  neutralise,
  type ProductMatrix,
  productMatrix,
  type CandidateSource,
  RESEARCH_FORMAT,
  RESEARCH_SCHEMA,
  ranking,
  readResearch,
  searchLinks,
  conversion,
  compare,
} from './index.js';

const B = join(import.meta.dirname, '..', '..', '..', 'beispiele', 'atelierhaus-glashuette');
const SCHEMA = join(import.meta.dirname, '..', 'schema');
const RESEARCH = '07_Recherche_Bodenbelag_Glashuette.json';

const source = (kind: CandidateSource['art'] = 'datenblatt'): CandidateSource => ({
  art: kind,
  datei: 'blatt.pdf',
  blatt: null,
  seite: 1,
  zeile: 3,
  url: null,
  fundstelle: 'x',
  datum: '2026-10-20',
});

function value(
  feature: string,
  w: string,
  unit: string | null = null,
  kind: CandidateSource['art'] = 'datenblatt',
): CandidateValue {
  const n = w.match(/\d+(?:,\d+)?/g);
  return {
    merkmal: feature,
    wert: unit ? `${w} ${unit}` : w,
    zahl: n && n.length === 1 ? Number(n[0]!.replace(',', '.')) : null,
    einheit: unit,
    quelle: source(kind),
    bestaetigt: false,
  };
}

function candidate(id: string, values: CandidateValue[]): CandidateWithValues {
  return {
    kandidat: { id, hersteller: `H ${id}`, produkt: `P ${id}`, quelle: 'Test', url: null },
    werte: values,
  };
}

const THICKNESS: Criterion = {
  id: 'dicke',
  merkmal: 'Dicke',
  anforderung: { art: 'zahl', wert: 3, einheit: 'mm', richtung: 'mindestens' },
  pflicht: true,
  gewicht: null,
  herkunft: 'planer',
  fundstelle: null,
};
const SLIP: Criterion = {
  id: 'rutsch',
  merkmal: 'Rutschhemmung',
  anforderung: { art: 'klasse', klasse: 'R10' },
  pflicht: true,
  gewicht: null,
  herkunft: 'planer',
  fundstelle: null,
};
const GLOSS: Criterion = {
  id: 'glanz',
  merkmal: 'Glanzgrad',
  anforderung: { art: 'werteliste', werte: ['matt', 'stumpfmatt'] },
  pflicht: false,
  gewicht: null,
  herkunft: 'planer',
  fundstelle: null,
};

/* ---------- comparing ---------- */

describe('vergleichen', () => {
  const number = (w: string, e: string | null) => ({ wert: w, zahl: null, einheit: e });

  it('2,5 mm against a minimum of 3 mm is not met, with the numbers', () => {
    const v = compare(THICKNESS.anforderung, number('2,5', 'mm'));
    expect(v.urteil).toBe('nicht-erfuellt');
    expect(v.grund).toBe('2,5 mm < 3 mm (Mindestwert)');
  });

  it('converts units of one dimension: 0,3 cm meets 3 mm', () => {
    expect(compare(THICKNESS.anforderung, number('0,3', 'cm')).urteil).toBe('erfuellt');
    expect(conversion('cm', 'mm')).toBe(10);
  });

  it('an incomparable or missing unit is unklar, never „nicht erfüllt"', () => {
    expect(compare(THICKNESS.anforderung, number('3', 'dB')).urteil).toBe('unklar');
    expect(compare(THICKNESS.anforderung, number('3', null)).urteil).toBe('unklar');
    expect(compare(THICKNESS.anforderung, number('dick', 'mm')).urteil).toBe('unklar');
  });

  it('a maximum: „unter 0,10 mm" meets höchstens 0,10 mm; 0,12 mm does not', () => {
    const a = { art: 'zahl' as const, wert: 0.1, einheit: 'mm', richtung: 'hoechstens' as const };
    expect(compare(a, number('unter 0,10', 'mm')).urteil).toBe('erfuellt');
    expect(compare(a, number('0,12', 'mm')).urteil).toBe('nicht-erfuellt');
  });

  it('a bound in the wrong direction is unklar („unter 5 mm" against a minimum)', () => {
    expect(compare(THICKNESS.anforderung, number('unter 5', 'mm')).urteil).toBe('unklar');
  });

  it('without a direction only equality is judged', () => {
    const a = { art: 'zahl' as const, wert: 3, einheit: 'mm', richtung: null };
    expect(compare(a, number('3,0', 'mm')).urteil).toBe('erfuellt');
    expect(compare(a, number('3,2', 'mm')).urteil).toBe('unklar');
  });

  it("classes: equal is met; different without the planner's order is unklar", () => {
    expect(compare(SLIP.anforderung, number('R10', null)).urteil).toBe('erfuellt');
    const v = compare(SLIP.anforderung, number('R11', null));
    expect(v.urteil).toBe('unklar');
    expect(v.grund).toContain('keine Reihenfolge');
  });

  it("classes with the planner's order: R11 > R10 met, R9 not", () => {
    const order = ['R9', 'R10', 'R11', 'R12', 'R13'];
    expect(compare(SLIP.anforderung, number('R11', null), order).urteil).toBe('erfuellt');
    expect(compare(SLIP.anforderung, number('R9', null), order).urteil).toBe(
      'nicht-erfuellt',
    );
    expect(compare(SLIP.anforderung, number('R8', null), order).urteil).toBe('unklar');
  });

  it('Bfl-s1 against Cfl-s1 is unklar while no order ships', () => {
    const v = compare({ art: 'klasse', klasse: 'Cfl-s1' }, number('Bfl-s1', null));
    expect(v.urteil).toBe('unklar');
  });

  it('value list and free text', () => {
    expect(compare(GLOSS.anforderung, number('Stumpfmatt', null)).urteil).toBe('erfuellt');
    expect(compare(GLOSS.anforderung, number('glänzend', null)).urteil).toBe('nicht-erfuellt');
    expect(compare({ art: 'text', text: 'PVC-frei' }, number('ja', null)).urteil).toBe(
      'erfuellt',
    );
    expect(compare({ art: 'text', text: 'Silikat' }, number('Kaliwasserglas', null)).urteil).toBe(
      'unklar',
    );
  });
});

/* ---------- the matrix ---------- */

describe('produktmatrix', () => {
  const m = () =>
    productMatrix(
      [THICKNESS, SLIP, GLOSS],
      [
        candidate('a', [value('Dicke', '3,0', 'mm'), value('Rutschhemmung', 'R10')]),
        candidate('b', [value('Dicke', '2,5', 'mm')]),
      ],
    );

  it('a missing value is unklar with „kein Wert gefunden", never „nicht erfüllt"', () => {
    const z = m().zellen[1]![1]!;
    expect(z).toMatchObject({
      urteil: 'unklar',
      wert: null,
      quelle: null,
      grund: 'kein Wert gefunden',
    });
  });

  it('a cell carries value, source (file, page, line) and date', () => {
    const z = m().zellen[0]![0]!;
    expect(z.urteil).toBe('erfuellt');
    expect(z.wert).toBe('3,0 mm');
    expect(z.quelle).toMatchObject({
      art: 'datenblatt',
      datei: 'blatt.pdf',
      seite: 1,
      zeile: 3,
      datum: '2026-10-20',
    });
    expect(z.bestaetigt).toBe(false);
  });

  it('summary per product counts Pflicht met / unklar, no winner', () => {
    const s = m().zusammenfassung;
    expect(s[0]).toMatchObject({
      pflicht: 2,
      pflichtErfuellt: 2,
      pflichtUnklar: 0,
      wunsch: 1,
      wunschErfuellt: 0,
    });
    expect(s[1]).toMatchObject({ pflichtErfuellt: 0, pflichtNichtErfuellt: 1, pflichtUnklar: 1 });
    expect(s[0]!.text).toContain('Pflicht erfüllt 2/2');
    expect(Object.keys(m())).not.toContain('sieger');
  });

  it('two sources that disagree are reported as unklar, not merged', () => {
    const r = productMatrix(
      [THICKNESS],
      [candidate('a', [value('Dicke', '3,0', 'mm'), value('Dicke', '2,0', 'mm', 'ki-vorschlag')])],
    );
    const z = r.zellen[0]![0]!;
    expect(z.urteil).toBe('unklar');
    expect(z.grund).toContain('Quellen widersprechen sich');
    expect(z.weitere).toHaveLength(1);
  });

  it('a confirmed value outranks unconfirmed ones', () => {
    const best = { ...value('Dicke', '3,0', 'mm'), bestaetigt: true };
    const r = productMatrix(
      [THICKNESS],
      [candidate('a', [value('Dicke', '2,0', 'mm', 'ki-vorschlag'), best])],
    );
    expect(r.zellen[0]![0]).toMatchObject({ urteil: 'erfuellt', bestaetigt: true });
  });

  it('the planner confirms, types a value or decides — per cell', () => {
    const r = productMatrix([THICKNESS, SLIP], [candidate('b', [value('Dicke', '2,5', 'mm')])], {
      planer: [
        { kriteriumId: 'dicke', kandidatId: 'b', datum: '2026-10-22', wert: '3,5', einheit: 'mm' },
        { kriteriumId: 'rutsch', kandidatId: 'b', datum: '2026-10-22', urteil: 'erfuellt' },
      ],
    });
    expect(r.zellen[0]![0]).toMatchObject({ urteil: 'erfuellt', wert: '3,5', bestaetigt: true });
    expect(r.zellen[0]![0]!.quelle?.art).toBe('planer');
    expect(r.zellen[1]![0]).toMatchObject({ urteil: 'erfuellt', vomPlaner: true });
    expect(r.zellen[1]![0]!.grund).toContain('berechnet: unklar');
  });

  it('class orders come from the options, and their absence is reported', () => {
    const without = productMatrix([SLIP], [candidate('a', [value('Rutschhemmung', 'R11')])]);
    expect(without.zellen[0]![0]!.urteil).toBe('unklar');
    expect(without.meldungen.some((x) => x.text.includes('keine Reihenfolge'))).toBe(true);
    const withPart = productMatrix([SLIP], [candidate('a', [value('Rutschhemmung', 'R11')])], {
      klassenordnungen: { Rutschhemmung: ['R9', 'R10', 'R11'] },
    });
    expect(withPart.zellen[0]![0]!.urteil).toBe('erfuellt');
  });
});

describe('rangfolge', () => {
  const k = [THICKNESS, SLIP];
  const c = [
    candidate('a', [value('Dicke', '3', 'mm')]),
    candidate('b', [value('Rutschhemmung', 'R10')]),
    candidate('c', [value('Dicke', '2', 'mm')]),
  ];

  it('no weights, no ranking', () => {
    const r = ranking(productMatrix(k, c));
    expect(r.angewendet).toBe(false);
    expect(r.plaetze).toEqual([]);
    expect(r.ohneGewicht).toEqual(['dicke', 'rutsch']);
  });

  it("ranks only by the planner's weights; ties share a place; unmet Pflicht flagged", () => {
    const r = ranking(productMatrix(applyWeights(k, { dicke: 2, rutsch: 2 }), c));
    expect(r.angewendet).toBe(true);
    expect(r.plaetze.map((p) => [p.kandidatId, p.rang])).toEqual([
      ['a', 1],
      ['b', 1],
      ['c', 3],
    ]);
    expect(r.plaetze.find((p) => p.kandidatId === 'c')).toMatchObject({
      pflichtVerfehlt: true,
      offen: 2,
    });
    expect(r.plaetze[0]!.punkteUnbestaetigt).toBe(2);
  });
});

/* ---------- criteria from what is there ---------- */

describe('Kriterien ableiten', () => {
  it('from Kennwerte: class, number without direction, „unter" read as maximum; colour left out', () => {
    const ks = criteriaFromKeyFigures(
      readKeyFigures(
        'Gesamtdicke 3,0 mm, Rutschhemmung R9, Eindruckverhalten unter 0,10 mm, Farbe Kiesel 214, PVC-frei',
      ),
    );
    const by = Object.fromEntries(ks.map((k) => [k.merkmal, k.anforderung]));
    expect(by.Dicke).toEqual({ art: 'zahl', wert: 3, einheit: 'mm', richtung: null });
    expect(by.Rutschhemmung).toEqual({ art: 'klasse', klasse: 'R9' });
    expect(by.Eindruckverhalten).toMatchObject({ richtung: 'hoechstens', wert: 0.1 });
    expect(by['PVC-frei']).toEqual({ art: 'text', text: 'PVC-frei' });
    expect(by.Farbe).toBeUndefined();
    expect(ks.every((k) => k.pflicht && k.gewicht === null)).toBe(true);
  });

  it('Nassabriebklasse and Deckvermögen are classes, not numbers', () => {
    const [n, d] = readKeyFigures('Nassabriebklasse 2, Deckvermögen Klasse 1');
    expect(requirementFromKeyFigure(n!)).toEqual({ art: 'klasse', klasse: '2' });
    expect(requirementFromKeyFigure(d!)).toEqual({ art: 'klasse', klasse: '1' });
  });

  it('from the Leitfabrikat list: read where possible, free text otherwise, with the row', () => {
    const list = referenceProductsFromExcel(
      new Uint8Array(readFileSync(join(B, '06_Leitfabrikate_Glashuette.xlsx'))),
    );
    const weberflex = list.liste.find((l) => l.produkt === 'Weberflex Atelier 3.0')!;
    const ks = criteriaFromReferenceProduct(weberflex);
    expect(ks.map((k) => k.merkmal)).toEqual([
      'Kautschuk 3,0 mm',
      'Brandverhalten',
      'Rutschhemmung',
      'Eindruckverhalten',
      'PVC-frei',
    ]);
    expect(ks[0]!.anforderung.art).toBe('text');
    expect(ks[1]!.fundstelle).toContain('Zeile 8');
    const coldStart = list.liste.find((l) => l.produkt === 'Kaltstart 22')!;
    expect(criteriaFromReferenceProduct(coldStart)).toEqual([]);
  });
});

/* ---------- Datenblätter ---------- */

function pdfBytes(contents: string[]): Uint8Array {
  const n = contents.length;
  const font = 3 + 2 * n;
  const kids = contents.map((_, i) => `${3 + 2 * i} 0 R`).join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`,
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${4 + 2 * i} 0 R >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    ]),
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let text = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(text.length);
    text += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = text.length;
  text += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) text += `${String(o).padStart(10, '0')} 00000 n \n`;
  text += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(text, (c) => c.charCodeAt(0) & 0xff);
}

describe('Datenblätter einlesen', () => {
  it('text: each value with its line, unconfirmed', () => {
    const r = datasheetFromText(
      'Kautschukbelag\nGesamtdicke 2,5 mm\nRutschhemmung R10\nFarbe Grau',
      {
        datei: 'kranich.txt',
        datum: '2026-10-21',
      },
    );
    expect(r.werte.map((w) => [w.merkmal, w.wert, w.quelle.zeile])).toEqual([
      ['Dicke', '2,5 mm', 2],
      ['Rutschhemmung', 'R10', 3],
    ]);
    expect(r.werte[0]!.quelle).toMatchObject({
      art: 'datenblatt',
      datei: 'kranich.txt',
      datum: '2026-10-21',
    });
    expect(r.werte.every((w) => !w.bestaetigt)).toBe(true);
  });

  it('PDF: values with page and line, through leselv', async () => {
    const r = await datasheetFromPdf(
      pdfBytes([
        'BT /F1 10 Tf 1 0 0 1 56 700 Tm (Technische Daten) Tj 1 0 0 1 56 680 Tm (Gesamtdicke 3,0 mm) Tj ET',
        'BT /F1 10 Tf 1 0 0 1 56 700 Tm (Normen) Tj 1 0 0 1 56 680 Tm (Brandverhalten Cfl-s1) Tj ET',
      ]),
      { datei: 'elbtal.pdf' },
    );
    expect(r.werte.map((w) => [w.merkmal, w.quelle.seite, w.quelle.zeile])).toEqual([
      ['Dicke', 1, 2],
      ['Brandverhalten', 2, 2],
    ]);
  });

  it('PDF that is not one: refused with a reason, no values', async () => {
    const r = await datasheetFromPdf(new TextEncoder().encode('kein pdf'), { datei: 'x.pdf' });
    expect(r.werte).toEqual([]);
    expect(r.meldungen[0]!.art).toBe('verworfen');
  });

  it('XLSX: two-cell rows as „Merkmal: Wert", with sheet and row', () => {
    const bytes = writeXlsx([
      {
        name: 'Daten',
        zeilen: [['Technische Daten'], [], ['Rutschhemmung', 'R11'], ['Dicke', '2,0 mm']],
        kopfzeile: false,
      },
    ]);
    const r = datasheetFromXlsx(bytes, { datei: 'sund.xlsx' });
    expect(r.werte.map((w) => [w.merkmal, w.wert, w.quelle.blatt, w.quelle.zeile])).toEqual([
      ['Rutschhemmung', 'R11', 'Daten', 3],
      ['Dicke', '2,0 mm', 'Daten', 4],
    ]);
  });
});

/* ---------- Recherche ---------- */

describe('Recherche Weg A — Links', () => {
  it('without an office template: queries only, url null, and the note says the app opens nothing', () => {
    const r = searchLinks([THICKNESS, SLIP], null, { suchbegriff: 'Kautschukbelag' });
    expect(r.links[0]).toMatchObject({
      anfrage: 'Kautschukbelag Dicke mindestens 3 mm R10 Datenblatt',
      url: null,
    });
    expect(r.links).toHaveLength(3);
    expect(r.hinweis).toContain('nur Text');
    expect(r.hinweis).toContain('Keine Suchadresse');
  });

  it('with a template: encoded URLs as plain strings', () => {
    const r = searchLinks(
      [SLIP],
      { hersteller: 'Gummiwerk Elbtal', produkt: 'Elbtal Studio 3' },
      {
        vorlage: 'https://suche.example/?q={q}',
      },
    );
    expect(r.links[0]!.url).toBe(
      'https://suche.example/?q=Gummiwerk%20Elbtal%20Elbtal%20Studio%203%20Datenblatt',
    );
    expect(typeof r.links[1]!.url).toBe('string');
  });
});

describe('Recherche Weg B — lvstudio-recherche/1', () => {
  const inputFile = () => readResearch(readFileSync(join(B, RESEARCH), 'utf8'), RESEARCH);

  it('reads the demo file: 3 candidates, sources „Recherche (extern)" and one „KI-Vorschlag", all unconfirmed', () => {
    const r = inputFile();
    if (!r.ok) throw new Error(r.fehler);
    expect(r.kandidaten).toHaveLength(3);
    const all = r.kandidaten.flatMap((c) => c.werte);
    expect(all.filter((w) => w.quelle.art === 'ki-vorschlag')).toHaveLength(1);
    expect(all.filter((w) => w.quelle.art === 'recherche-extern')).toHaveLength(all.length - 1);
    expect(all.every((w) => !w.bestaetigt && w.quelle.url?.startsWith('https://'))).toBe(true);
    expect(all[0]).toMatchObject({ wert: '3,0 mm', zahl: 3, einheit: 'mm' });
    expect(all[0]!.quelle.datum).toBe('2026-10-20');
  });

  it('a file written by an AI makes every value a KI-Vorschlag (the shipped example)', () => {
    const r = readResearch(
      readFileSync(join(SCHEMA, 'beispiel.lvstudio-recherche.json'), 'utf8'),
    );
    if (!r.ok) throw new Error(r.fehler);
    expect(r.kandidaten[0]!.werte.every((w) => w.quelle.art === 'ki-vorschlag')).toBe(true);
  });

  it('refuses another format and broken JSON; drops a value without Fundstelle by name', () => {
    expect(readResearch('{').ok).toBe(false);
    expect(readResearch({ format: 'x/1' }).ok).toBe(false);
    const r = readResearch({
      format: RESEARCH_FORMAT,
      erstellt: '2026-10-22',
      erstelltVon: { art: 'person' },
      kandidaten: [
        {
          hersteller: 'H',
          produkt: 'P',
          url: 'https://h.example',
          abgerufen: '2026-10-22',
          werte: [
            { merkmal: 'Dicke', wert: '3', einheit: 'mm', fundstelle: '' },
            { merkmal: 'Rutschhemmung', wert: 'R9', einheit: null, fundstelle: 'S. 1' },
          ],
        },
        {
          hersteller: 'Ohne URL',
          produkt: 'Q',
          url: 'ftp://x',
          abgerufen: '2026-10-22',
          werte: [],
        },
      ],
    });
    if (!r.ok) throw new Error(r.fehler);
    expect(r.kandidaten).toHaveLength(1);
    expect(r.kandidaten[0]!.werte).toHaveLength(1);
    expect(r.meldungen.some((m) => m.text.includes('keine Fundstelle'))).toBe(true);
    expect(r.meldungen.some((m) => m.text.includes('url'))).toBe(true);
  });

  it("the shipped JSON Schema file is the code's schema plus the $schema line", () => {
    const file = JSON.parse(readFileSync(join(SCHEMA, 'lvstudio-recherche-1.schema.json'), 'utf8'));
    const { $schema, ...rest } = file;
    expect($schema).toBe('https://json-schema.org/draft/2020-12/schema');
    expect(rest).toEqual(JSON.parse(JSON.stringify(RESEARCH_SCHEMA)));
  });

  it("the demo file keeps to the schema's required fields", () => {
    const raw = JSON.parse(readFileSync(join(B, RESEARCH), 'utf8'));
    for (const f of RESEARCH_SCHEMA.required) expect(raw).toHaveProperty(f);
    const req = RESEARCH_SCHEMA.properties.kandidaten.items.properties.werte.items.required;
    for (const c of raw.kandidaten)
      for (const w of c.werte) for (const f of req) expect(w).toHaveProperty(f);
  });
});

/* ---------- the demo end to end ---------- */

function demoMatrix(options = {}): ProductMatrix {
  const list = referenceProductsFromExcel(
    new Uint8Array(readFileSync(join(B, '06_Leitfabrikate_Glashuette.xlsx'))),
  );
  const weberflex = list.liste.find((l) => l.produkt === 'Weberflex Atelier 3.0')!;
  const r = readResearch(readFileSync(join(B, RESEARCH), 'utf8'), RESEARCH);
  if (!r.ok) throw new Error(r.fehler);
  return productMatrix(criteriaFromReferenceProduct(weberflex), r.kandidaten, options);
}

describe('Atelierhaus: Leitfabrikat-Kriterien × Recherche', () => {
  it('the missing PVC-frei value of Kranich is unklar; its 0,12 mm Eindruck is „nicht erfüllt"', () => {
    const m = demoMatrix();
    const j = m.kandidaten.findIndex((c) => c.hersteller === 'Bodenwerk Kranich');
    const line = (feature: string) =>
      m.zellen[m.kriterien.findIndex((k) => k.merkmal === feature)]![j]!;
    expect(line('PVC-frei')).toMatchObject({ urteil: 'unklar', grund: 'kein Wert gefunden' });
    expect(line('Eindruckverhalten')).toMatchObject({ urteil: 'nicht-erfuellt' });
    expect(line('Brandverhalten').urteil).toBe('unklar');
  });

  it('the KI value stays visible as „KI-Vorschlag" and unconfirmed in its cell', () => {
    const m = demoMatrix();
    const j = m.kandidaten.findIndex((c) => c.hersteller === 'Belagwerk Sundhagen');
    const z = m.zellen[m.kriterien.findIndex((k) => k.merkmal === 'PVC-frei')]![j]!;
    expect(z).toMatchObject({ urteil: 'erfuellt', bestaetigt: false });
    expect(z.quelle?.art).toBe('ki-vorschlag');
    expect(m.zusammenfassung[j]!.text).toContain('unbestätigt');
  });

  it('R10 for R9 becomes „erfüllt" only with the planner\'s order', () => {
    const j = 0;
    const i = (m: ProductMatrix) => m.kriterien.findIndex((k) => k.merkmal === 'Rutschhemmung');
    const without = demoMatrix();
    expect(without.zellen[i(without)]![j]!.urteil).toBe('unklar');
    const withPart = demoMatrix({ klassenordnungen: { Rutschhemmung: ['R9', 'R10', 'R11'] } });
    expect(withPart.zellen[i(withPart)]![j]!.urteil).toBe('erfuellt');
  });
});

/* ---------- choice → neutral text ---------- */

describe('Wahl und Neutraltext', () => {
  it('criteria lines for the neutral text: Pflicht only, as „Merkmal: Anforderung"', () => {
    const m = productMatrix([THICKNESS, SLIP, GLOSS], []);
    expect(criteriaForNeutralText(m)).toEqual(['Dicke: mindestens 3 mm', 'Rutschhemmung: R10']);
    expect(criteriaForNeutralText(m, { Rutschhemmung: ['R9', 'R10'] })[1]).toBe(
      'Rutschhemmung: R10 oder besser',
    );
  });

  it('the choice feeds neutralisieren: names removed unless ticked, matrix criteria offered', () => {
    const m = demoMatrix();
    const choice = referenceProductChoice(m, m.kandidaten[2]!.id)!;
    expect(choice.neutralOptionen.nennen).toEqual([]);
    const text =
      'Kautschukbelag Sundflor Kautschuk 3.2 von Belagwerk Sundhagen, vollflächig verklebt.';
    const n = neutralise(text, choice.neutralOptionen);
    expect(n.text).not.toContain('Sundflor');
    expect(n.text).not.toContain('Sundhagen');
    expect(n.namen.flatMap((x) => x.listenKriterien)).toContain('Rutschhemmung: R9');
  });

  it('naming the chosen product is a separate tick; unmet or unclear Pflicht is reported', () => {
    const m = demoMatrix();
    const kranich = m.kandidaten.find((c) => c.hersteller === 'Bodenwerk Kranich')!;
    const choice = referenceProductChoice(m, kranich.id, { nennen: true })!;
    expect(choice.neutralOptionen.nennen).toEqual(['Kranich Flex 2,5']);
    expect(choice.leitfabrikat.nennen).toBe(true);
    expect(choice.meldungen.some((x) => x.text.includes('nicht erfüllt'))).toBe(true);
    expect(referenceProductChoice(m, 'gibt-es-nicht')).toBeNull();
  });
});

/* ---------- export, print, back in ---------- */

describe('Export', () => {
  it('XLSX carries the marker and comes back with weights, values, verdicts and confirmations', () => {
    const m = demoMatrix();
    const bytes = matrixXlsx(m, 'Boden Ateliers');
    const sheets = readXlsx(bytes).sheets;
    expect(sheets.map((s) => s.name)).toEqual(['Boden Ateliers', 'Kandidaten', 'Quellen']);
    const rows = sheets[0]!.rows.map((r) => [...r]);
    expect(detectTemplate(rows)?.art).toBe('produktmatrix');

    // The planner fills it in: a weight, a value, a verdict, a confirmation.
    const header = rows[2]!;
    const kid = m.kandidaten[1]!.id;
    const rowSlip = rows.findIndex((r) => r[1] === 'Rutschhemmung');
    rows[rowSlip]![header.indexOf('Gewicht')] = '2';
    rows[rowSlip]![header.indexOf(`${kid} · Urteil`)] = 'nicht erfüllt';
    const rowPvc = rows.findIndex((r) => r[1] === 'PVC-frei');
    rows[rowPvc]![header.indexOf(`${kid} · Wert`)] = 'ja';
    rows[rowPvc]![header.indexOf(`${m.kandidaten[2]!.id} · bestätigt`)] = 'ja';

    const back = matrixFromRows(m, rows, '2026-10-22')!;
    expect(back.gewichte).toEqual({ 'rutschhemmung-r9': 2 });
    expect(back.planer).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kandidatId: kid, urteil: 'nicht-erfuellt' }),
        expect.objectContaining({ kandidatId: kid, wert: 'ja' }),
        expect.objectContaining({ kandidatId: m.kandidaten[2]!.id, bestaetigt: true }),
      ]),
    );
    const fresh = productMatrix(applyWeights(m.kriterien, back.gewichte), [], {});
    expect(fresh.kriterien.find((k) => k.id === 'rutschhemmung-r9')!.gewicht).toBe(2);
  });

  it('an unchanged returned file yields no entries; a file without the marker is not read', () => {
    const m = demoMatrix();
    const back = matrixFromXlsx(m, matrixXlsx(m), '2026-10-22')!;
    expect(back.planer).toEqual([]);
    expect(back.gewichte).toEqual({});
    expect(matrixFromRows(m, [['ID', 'Merkmal']], '2026-10-22')).toBeNull();
  });

  it('a cleared value is reported, not read as „nein"', () => {
    const m = demoMatrix();
    const rows = matrixSheets(m)[0]!.zeilen.map((r) =>
      r.map((c) => (c == null ? '' : String(c))),
    );
    const header = rows[2]!;
    const z = rows.findIndex((r) => r[1] === 'Rutschhemmung');
    rows[z]![header.indexOf(`${m.kandidaten[0]!.id} · Wert`)] = '';
    const back = matrixFromRows(m, rows, '2026-10-22')!;
    expect(back.planer).toEqual([]);
    expect(back.meldungen.some((x) => x.text.includes('kein „nein"'))).toBe(true);
  });

  it('print model: status as words, sources as footnotes, the legend says unklar is not „nein"', () => {
    const d = matrixPrint(demoMatrix(), 'Boden Ateliers');
    expect(d.kopf.slice(0, 4)).toEqual(['Merkmal', 'Anforderung', 'Pflicht', 'Gewicht']);
    expect(d.kopf).toContain('Belagwerk Sundhagen Sundflor Kautschuk 3.2');
    const cells = d.zeilen.flatMap((z) => z.zellen);
    expect(cells.some((c) => c.urteil === 'unklar' && c.wert === '—' && c.fussnote === null)).toBe(
      true,
    );
    expect(cells.some((c) => c.urteil === 'erfüllt (unbestätigt)')).toBe(true);
    expect(d.quellen[0]).toMatch(/^\[1\] Recherche \(extern\) 07_Recherche/);
    expect(d.quellen.some((q) => q.includes('KI-Vorschlag'))).toBe(true);
    expect(d.legende).toContain('nicht „nein"');
    expect(d.zusammenfassung).toHaveLength(3);
  });
});
