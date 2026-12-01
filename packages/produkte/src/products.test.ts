import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import type { Position } from '@lv-studio/lv-model';
import { sheetToTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  knownFrom,
  manufacturerTextFromFile,
  manufacturerTextsFromTable,
  readManufacturerText,
  readKeyFigures,
  criteriaOf,
  referenceProductsFromExcel,
  referenceProductsFromRows,
  MESSAGE_EQUIVALENT_MISSING,
  MESSAGE_WITHOUT_CRITERIA,
  findNames,
  neutralise,
  productCheck,
} from './index.js';

const B = join(import.meta.dirname, '..', '..', '..', 'beispiele', 'atelierhaus-glashuette');

/**
 * The demo files open with a note to testers („Alle Namen frei erfunden …");
 * that paragraph is not manufacturer text and is cut off here, the way a
 * planner would paste only the data sheet.
 */
function manufacturerText(inputFile: string): string {
  const raw = readFileSync(join(B, inputFile), 'utf8').replace(/\r\n?/g, '\n');
  return raw
    .split(/\n\s*\n/)
    .slice(1)
    .join('\n\n');
}
const SILICATE = '04_Herstellertext_Farbwerk-Nordlicht_Silikatfarbe.txt';
const RUBBER = '04_Herstellertext_Weber-und-Sohn_Kautschuk.txt';
const ENTRANCE_MAT = '04_Herstellertext_Teppichwerk-Hallig_Sauberlauf.txt';

const referenceProducts = () =>
  referenceProductsFromExcel(new Uint8Array(readFileSync(join(B, '06_Leitfabrikate_Glashuette.xlsx'))));

function position(oz: string, shortText: string, longText: string): Position {
  return {
    key: `test:${oz}`,
    oz,
    title: oz.split('.')[1] ?? '01',
    unit: 'm²',
    source: { shortText, longText, quantity: 1 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
  };
}

describe('Kennwerte', () => {
  it('reads what is written, with unit and the words it came from', () => {
    const kw = readKeyFigures(
      'Gesamtdicke 2,5 mm, Rutschhemmung R10, Brandverhalten Bfl-s1, Emissionsklasse EC1 PLUS, Abriebgruppe T, Format 50 x 50 cm',
    );
    const by = Object.fromEntries(kw.map((k) => [k.merkmal, k]));
    expect(by.Dicke).toMatchObject({
      wert: '2,5 mm',
      zahl: 2.5,
      einheit: 'mm',
      fundstelle: 'Gesamtdicke 2,5 mm',
    });
    expect(by.Rutschhemmung?.wert).toBe('R10');
    expect(by.Brandverhalten?.wert).toBe('Bfl-s1');
    expect(by.Emissionsklasse?.wert).toBe('EC1 PLUS');
    expect(by.Abriebgruppe?.wert).toBe('T');
    expect(by.Format).toMatchObject({ wert: '50 x 50 cm', einheit: 'cm' });
  });

  it('does not invent: a bare number gets no unit, colour is no criterion', () => {
    const kw = readKeyFigures('Spachtelmasse bis 3, Farbe Anthrazit.');
    expect(kw.map((k) => k.merkmal)).toEqual(['Farbe']);
    expect(criteriaOf(kw)).toEqual([]);
  });
});

describe('Herstellertext importieren', () => {
  it('Silikatfarbe: name by ®, manufacturer by „Hersteller:", many properties', () => {
    const h = readManufacturerText(manufacturerText(SILICATE), SILICATE);
    expect(h.produkte).toContain('NORDLICHT MINERAL MATT');
    expect(h.hersteller).toEqual(['Farbwerk Nordlicht GmbH']);
    const features = h.kennwerte.map((k) => k.merkmal);
    expect(features).toEqual(
      expect.arrayContaining([
        'Glanzgrad',
        'Nassabriebklasse',
        'Deckvermögen',
        'Bindemittel',
        'Verbrauch',
      ]),
    );
    expect(h.kennwerte.find((k) => k.merkmal === 'Nassabriebklasse')?.wert).toBe('2');
    // What nothing understood is kept, not dropped.
    expect(h.rest).toContain('Eigenschaften laut Datenblatt:');
  });

  it('Kautschuk: headline name, Kennwerte with units', () => {
    const h = readManufacturerText(manufacturerText(RUBBER));
    expect(h.namen.find((n) => n.name === 'Weberflex Atelier 3.0')?.grund).toContain('Überschrift');
    expect(h.hersteller).toEqual(['Belagsmanufaktur Weber & Sohn KG']);
    const by = Object.fromEntries(h.kennwerte.map((k) => [k.merkmal, k.wert]));
    expect(by).toMatchObject({
      Dicke: '3,0 mm',
      Breite: '1,22 m',
      Brandverhalten: 'Cfl-s1',
      Rutschhemmung: 'R9',
      Eindruckverhalten: 'unter 0,10 mm',
      Trittschallverbesserung: '6 dB',
    });
  });

  it('reads a .txt file in Windows-1252 too', () => {
    const bytes = new Uint8Array(
      [...'Gesamtdicke 3,0 mm, h'].map((c) => c.charCodeAt(0)).concat([0xf6, 0x68, 0x65]),
    );
    const h = manufacturerTextFromFile(bytes, 'alt.txt');
    expect(h.text.endsWith('höhe')).toBe(true);
    expect(h.kennwerte[0]?.wert).toBe('3,0 mm');
  });

  it('table rows: the product column is the name, other columns properties with the heading unit', () => {
    const t = sheetToTable(
      [
        ['Hersteller', 'Produkt', 'Dicke [mm]', 'Rutschhemmung'],
        ['Teppichwerk Hallig', 'Kaltstart 22', '12', 'R10'],
      ],
      'Katalog',
    );
    if (!t.ok) throw new Error(t.fehler);
    const [h] = manufacturerTextsFromTable(t.ergebnis);
    expect(h?.hersteller).toEqual(['Teppichwerk Hallig']);
    expect(h?.produkte).toEqual(['Kaltstart 22']);
    expect(h?.kennwerte.map((k) => k.wert)).toEqual(['12 mm', 'R10']);
  });
});

describe('Neutralisieren', () => {
  it('Silikatfarbe: names out, criteria in, every removal reported', () => {
    const n = neutralise(manufacturerText(SILICATE));
    expect(n.text).not.toMatch(/nordlicht/i);
    expect(n.text).toContain('Nassabriebklasse 2');
    expect(n.text).toContain('Glanzgrad: stumpfmatt');
    expect(n.text).toContain('Untergrund mit Tiefgrund vorbehandeln.');
    expect(n.text).toContain(
      'Ausschreibungstext: Farbton Fjord 1012, liefern und zweimal auftragen.',
    );
    expect(n.namen.every((x) => !x.nennen)).toBe(true);
    expect(n.meldungen.filter((m) => m.art === 'verworfen').length).toBe(n.namen.length);
    expect(n.meldungen.some((m) => m.text.startsWith(MESSAGE_WITHOUT_CRITERIA))).toBe(false);
  });

  it('Kautschuk: „Weberfix" is found by the maker\'s stem; a ticked name gets the office phrase once', () => {
    const text = manufacturerText(RUBBER);
    const n = neutralise(text, {
      nennen: ['Weberflex Atelier 3.0'],
      gleichwertig: 'oder gleichwertiger Art',
    });
    expect(n.namen.find((x) => x.name === 'Weberfix')?.grund).toContain('Wortstamm');
    expect(n.text).not.toContain('Weberfix');
    expect(n.text).not.toContain('Weber & Sohn');
    expect(n.text.match(/oder gleichwertiger Art/g)).toHaveLength(1);
    expect(n.text).toContain('Weberflex Atelier 3.0, oder gleichwertiger Art');
    expect(n.text).toContain('Rutschhemmung R9');
    // Never twice: running it on its own result adds nothing.
    const again = neutralise(n.text, {
      nennen: ['Weberflex Atelier 3.0'],
      gleichwertig: 'oder gleichwertiger Art',
    });
    expect(again.text.match(/oder gleichwertiger Art/g)).toHaveLength(1);
  });

  it('a ticked name with no phrase in the project is reported, no wording invented', () => {
    const n = neutralise(manufacturerText(RUBBER), { nennen: ['Weberflex Atelier 3.0'] });
    expect(n.text).not.toMatch(/gleichwertig/i);
    expect(n.text).toContain('Weberflex Atelier 3.0');
    expect(n.meldungen.find((m) => m.text.startsWith(MESSAGE_EQUIVALENT_MISSING))?.art).toBe(
      'unklar',
    );
  });

  it("Sauberlauf: names removed, nothing left to describe it — reported, with the list's offer", () => {
    const { liste: list } = referenceProducts();
    const n = neutralise(manufacturerText(ENTRANCE_MAT), { leitfabrikate: list });
    expect(n.text).not.toMatch(/Kaltstart|Hallig/);
    expect(n.text).toContain('Sauberlaufmatte im Aluminiumrahmen');
    const message = n.meldungen.find((m) => m.text.startsWith(MESSAGE_WITHOUT_CRITERIA));
    expect(message?.text).toContain('Kaltstart 22');
  });

  it('„Typ" and „Bauart" are properties, not brand triggers', () => {
    const finds = findNames('Tür Typ T30-1 RS, Bauart Holz, Fabrikat Muster Türen.');
    expect(finds.map((f) => f.name)).toEqual(['Muster Türen']);
    expect(neutralise('Tür Typ T30-1 RS, Bauart Holz, Fabrikat Muster Türen.').text).toBe(
      'Tür Typ T30-1 RS, Bauart Holz.',
    );
  });
});

describe('Leitfabrikat-Liste', () => {
  it('reads 06 into a typed list and reports the row without criteria', () => {
    const { liste: list, meldungen: messages } = referenceProducts();
    expect(list).toHaveLength(6);
    expect(list[2]).toMatchObject({
      gewerk: 'Bodenbelag',
      oz: '01.0030',
      hersteller: 'Belagsmanufaktur Weber & Sohn',
      produkt: 'Weberflex Atelier 3.0',
      nennen: true,
      kriterien: ['Kautschuk 3,0 mm', 'Cfl-s1', 'R9', 'Eindruck unter 0,10 mm', 'PVC-frei'],
    });
    const without = messages.filter((m) => m.text.includes('keine Kriterien'));
    expect(without).toHaveLength(1);
    expect(without[0]?.text).toContain('Kaltstart 22');
    expect(without[0]?.zeile).toBe(10);
  });

  it('a property column without a field becomes a Kennwert under its heading', () => {
    const { liste: list } = referenceProductsFromRows([
      ['Bauteil', 'Hersteller', 'Dicke [mm]'],
      ['Boden', 'Muster Werk', '2,5'],
    ]);
    expect(list[0]?.kennwerte[0]).toMatchObject({ merkmal: 'Dicke', wert: '2,5 mm' });
  });
});

describe('Produktcheck', () => {
  const foreign = () =>
    importGaeb(readFileSync(join(B, '03_Fremd-LV_Bodenbelag_Glashuette.X81'), 'utf8'), '03')
      .positions;

  it('Fremd-LV: names without equivalence phrase, a name not in the list, list says „nein"', () => {
    const { liste: list } = referenceProducts();
    const r = productCheck(foreign(), { leitfabrikate: list });
    const without = r.befunde.filter((b) => b.check === 'nameOhneGleichwertig').map((b) => b.at.oz);
    expect(without).toEqual(['1.01.0030', '1.01.0060', '1.01.0070', '1.01.0070', '1.03.0020']);
    const foreignName = r.befunde.find((b) => b.check === 'nameNichtInListe');
    expect(foreignName?.evidence).toContainEqual({
      label: 'Nicht in der Liste',
      value: '„Weberflex Stufe Kontrast"',
    });
    expect(r.befunde.filter((b) => b.check === 'listeSagtNichtNennen').map((b) => b.at.oz)).toEqual(
      ['1.01.0070', '1.03.0020'],
    );
    for (const b of r.befunde) {
      expect(b.evidence.length).toBeGreaterThan(0);
      expect(b.severity).not.toBe('fehler');
      expect(b.text).not.toMatch(/falsch/i);
    }
    expect(r.notRun).toEqual([]);
  });

  it('„oder gleichwertig" without criteria; the office phrase is what is looked for', () => {
    const ps = [
      position(
        '1.01.0010',
        'Kautschukbelag',
        'Kautschukbelag, Fabrikat Muster Werk, oder gleichwertig.',
      ),
      position('1.01.0020', 'Kautschukbelag', 'Fabrikat Muster Werk o.glw., Dicke 3,0 mm, R9.'),
    ];
    const r = productCheck(ps);
    expect(r.befunde.map((b) => `${b.check} ${b.at.oz}`)).toEqual([
      'gleichwertigOhneKriterien 1.01.0010',
      'nameOhneGleichwertig 1.01.0020',
    ]);
    const withOffice = productCheck(ps, { gleichwertig: 'o.glw.' });
    expect(withOffice.befunde.map((b) => `${b.check} ${b.at.oz}`)).toEqual([
      'nameOhneGleichwertig 1.01.0010',
    ]);
  });

  it('without a list the list checks are „nicht geprüft", not „nichts gefunden"', () => {
    const r = productCheck(foreign());
    expect(r.ran).not.toContain('nameNichtInListe');
    expect(r.notRun.map((n) => n.check)).toEqual(['nameNichtInListe', 'listeSagtNichtNennen']);
  });

  it('never changes a position', () => {
    const ps = foreign();
    const before = JSON.stringify(ps);
    productCheck(ps, { leitfabrikate: referenceProducts().liste });
    expect(JSON.stringify(ps)).toBe(before);
  });

  it('names known from the list are found in a position even without a trigger word', () => {
    const { liste: list } = referenceProducts();
    const r = productCheck(
      [position('1.02.0030', 'Anstrich', 'Zweimal NORDLICHT MINERAL MATT, weiß.')],
      {
        leitfabrikate: list,
      },
    );
    expect(r.befunde.map((b) => b.check)).toEqual(['nameOhneGleichwertig', 'listeSagtNichtNennen']);
    expect(knownFrom(list).produkte).toContain('Kaltstart 22');
  });
});
