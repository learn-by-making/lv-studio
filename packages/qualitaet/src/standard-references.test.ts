import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  normaliseOutput,
  STANDARD_LIST_EMPTY,
  type StandardEntry,
  standardSources,
  standardKey,
  standardReferenceFromList,
  insertStandardReference,
  readStandardReferences,
  checkStandardReferences,
  writeStandardReference,
  qualityCheck,
} from './index.js';
import { pos } from './test-helpers.js';

// Numbers and editions below are invented shapes, not real standards.
describe('Normverweise lesen', () => {
  it('liest Präfix, Nummer, Teil und Ausgabe', () => {
    const v = readStandardReferences(
      'nach DIN 4711:2019-07, DIN EN 12345-1:2018-05 und DIN EN ISO 6789-2 sowie DIN ISO 555 Teil 3',
    );
    expect(v.map(standardKey)).toEqual([
      'DIN 4711',
      'DIN EN 12345-1',
      'DIN EN ISO 6789-2',
      'DIN ISO 555-3',
    ]);
    expect(v.map((x) => x.ausgabe)).toEqual(['2019-07', '2018-05', null, null]);
  });

  it('ATV, VDI mit Blatt und VOB', () => {
    const v = readStandardReferences(
      'gemäß ATV DIN 18999, VDI 9999 Blatt 2 (Ausgabe 09/2017), VOB/B 2016 und VOB Teil C',
    );
    expect(v.map(standardKey)).toEqual(['DIN 18999', 'VDI 9999-2', 'VOB/B', 'VOB/C']);
    expect(v[0]?.atv).toBe(true);
    expect(v.map((x) => x.ausgabe)).toEqual([null, '2017-09', '2016', null]);
  });

  it('normalisiert Ausgaben und lässt Unlesbares leer', () => {
    expect(normaliseOutput('Mai 2019')).toBe('2019-05');
    expect(normaliseOutput('3.2020')).toBe('2020-03');
    expect(normaliseOutput('2021')).toBe('2021');
    expect(normaliseOutput('neueste')).toBeNull();
    expect(readStandardReferences('DIN 4711, Ausgabe Mai 2019')[0]?.ausgabe).toBe('2019-05');
  });

  it('„DIN-Norm" und „DINA4" sind keine Verweise', () => {
    expect(readStandardReferences('nach einschlägiger DIN-Norm, Format DINA4')).toEqual([]);
  });
});

describe('Normverweise prüfen', () => {
  const list: StandardEntry[] = [
    { norm: 'DIN 4711', ausgabeGueltig: '2020-01' },
    { norm: 'DIN EN 12345', ausgabeGueltig: '2018-05' },
    { norm: 'DIN 1000', ausgabeGueltig: '2015', ersetztDurch: 'DIN 1001' },
    { norm: 'DIN 2000', ausgabeGueltig: '2019-06' },
  ];

  it('ohne Liste: kein Befund, die Listenprüfungen sind nicht geprüft; ein Verweis ohne Ausgabe ist kein Befund (KB4)', () => {
    expect(STANDARD_LIST_EMPTY).toEqual([]);
    const r = checkStandardReferences(standardSources([pos('01.0010', 'Wand', 'Ebenheit nach DIN 4711.')]));
    expect(r.verweise.map((v) => v.ausgabe)).toEqual([null]);
    expect(r.befunde).toEqual([]);
    expect(r.ran).toEqual([]);
    expect(r.notRun.map((n) => n.grund)).toEqual(
      Array(4).fill('nicht geprüft: keine eigene Normenliste'),
    );
  });

  it('mit Liste: älter, neuer, ersetzt, unbekannt — Teil ohne Listeneintrag trifft den Stamm', () => {
    const p = pos(
      '01.0010',
      'Wand',
      'DIN 4711:2018-03; DIN EN 12345-2:2019-01; DIN 1000:2015; DIN 7777:2020-01',
    );
    const r = checkStandardReferences(standardSources([p]), { liste: list });
    const kindWord = Object.fromEntries(r.befunde.map((b) => [b.check, b]));
    expect(kindWord.normAusgabeAelter?.severity).toBe('auffaellig');
    expect(kindWord.normAusgabeAelter?.text).toContain('2018-03');
    expect(kindWord.normAusgabeNeuer?.text).toContain('DIN EN 12345-2');
    expect(kindWord.normErsetzt?.text).toContain('DIN 1001');
    expect(kindWord.normUnbekannt?.text).toContain('DIN 7777');
    for (const b of r.befunde) expect(b.evidence.length).toBeGreaterThan(0);
  });

  it('gleiches Jahr, eine Seite ohne Monat: kein Urteil', () => {
    const r = checkStandardReferences(standardSources([pos('01.0010', 'x', 'DIN 2000:2019')]), { liste: list });
    expect(r.befunde).toEqual([]);
  });

  it('Vorbemerkungen werden mitgeprüft und als Text benannt', () => {
    const r = qualityCheck({
      positions: [],
      normen: { liste: list, weitereTexte: [{ name: 'Vorbemerkungen', text: 'Es gilt die VOB/B.' }] },
    });
    const b = r.befunde.find((x) => x.check === 'normUnbekannt');
    expect(b?.at.positionKey).toBe('text:Vorbemerkungen');
    expect(b?.text).toBe('Vorbemerkungen: VOB/B nicht in der eigenen Normenliste');
    // Without its edition it is no finding of its own (KB4).
    expect(r.befunde.map((x) => x.check)).toEqual(['normUnbekannt']);
  });
});

describe('Normverweise schreiben', () => {
  it('vorbelegtes Muster: Nummer-Teil:Ausgabe, fehlendes Segment entfällt und wird gemeldet', () => {
    expect(
      writeStandardReference({ art: 'DIN EN', nummer: '12345', teil: '1', ausgabe: '2018-05' }).text,
    ).toBe('DIN EN 12345-1:2018-05');
    const without = writeStandardReference({ art: 'DIN', nummer: '4711' });
    expect(without).toEqual({ text: 'DIN 4711', fehlt: ['teil', 'ausgabe'] });
  });

  it('Muster des Büros', () => {
    const m = '{norm}[ Teil {teil}][ (Ausgabe {ausgabe})]';
    expect(
      writeStandardReference({ art: 'DIN', nummer: '4711', teil: '2', ausgabe: '2020-01' }, m).text,
    ).toBe('DIN 4711 Teil 2 (Ausgabe 2020-01)');
    expect(writeStandardReference({ art: 'VOB', nummer: 'B', ausgabe: '2016' }, m).text).toBe(
      'VOB/B (Ausgabe 2016)',
    );
  });

  it('aus der Liste mit gültiger Ausgabe und Warnung bei ersetzt', () => {
    expect(standardReferenceFromList({ norm: 'DIN 4711', ausgabeGueltig: '01/2020' })?.text).toBe(
      'DIN 4711:2020-01',
    );
    expect(
      standardReferenceFromList({ norm: 'DIN 1000', ausgabeGueltig: '2015', ersetztDurch: 'DIN 1001' })
        ?.warnung,
    ).toBe('laut eigener Normenliste ersetzt durch DIN 1001');
    expect(standardReferenceFromList({ norm: 'Hausnorm', ausgabeGueltig: null })).toBeNull();
  });

  it('einfügen setzt Leerzeichen nur, wo sie fehlen', () => {
    expect(insertStandardReference('Ebenheit nach.', 13, 'DIN 4711')).toBe('Ebenheit nach DIN 4711.');
    expect(insertStandardReference('nach ', 5, 'DIN 4711')).toBe('nach DIN 4711');
  });

  it('kennt keine Normtitel und keinen Wortlaut', () => {
    const source = readFileSync(join(import.meta.dirname, 'standard-references.ts'), 'utf8');
    expect(source).not.toMatch(/\b(titel|wortlaut|title)\s*[?]?:/i);
  });
});
