import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Lv } from '@lv-studio/core';
import { readZipStored } from '@lv-studio/datei';
import { importGaeb } from '@lv-studio/gaeb';
import { quantityMissing } from '@lv-studio/lv-model';
import { csvToTable, type ConvertedTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  currentEntries,
  insertFromLibrary,
  LIBRARY_FORMAT,
  type Library,
  libraryAsXlsx,
  readLibrary,
  writeLibrary,
  versions,
  importGaebLibrary,
  importTableLibrary,
  emptyLibrary,
  QUANTITY_FROM_LIBRARY,
  type ProductCheckResult,
  searchTerms,
} from './index.js';

const AT = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const readOne = (...parts: string[]) => readFileSync(join(AT, ...parts), 'utf8');
const PAINTER = '02_Buero-Standard-LV_Maler.X81';
const FLOOR = '03_Fremd-LV_Bodenbelag_Glashuette.X81';
const NORDTOR = '01_LV_Trockenbau_Nordtor.X83';
const painter = () => readOne('atelierhaus-glashuette', PAINTER);
const floor = () => readOne('atelierhaus-glashuette', FLOOR);

/** Stand-in for the Produkte Spur's name finder (wired by the app later). */
const checkOne: ProductCheckResult = (text) => ({
  namen: [
    'Belagsmanufaktur Weber & Sohn',
    'Weberflex',
    'Teppichwerk Hallig',
    'Farbwerk Nordlicht',
  ].filter((n) => text.includes(n)),
});

function withPainter(): Library {
  return importGaebLibrary(emptyLibrary(), painter(), PAINTER, {
    gewerk: 'Maler',
    datum: '2026-10-22',
    tags: ['Innenausbau', 'Büro-Standard'],
  }).bibliothek;
}

describe('Vorlagenbibliothek — Import aus GAEB', () => {
  it('reads the office LV as one entry with titles, positions and its source', () => {
    const r = importGaebLibrary(emptyLibrary(), painter(), PAINTER, {
      gewerk: 'Maler',
      datum: '2026-10-22',
    });
    expect(r.neu).toHaveLength(1);
    const e = r.neu[0]!;
    expect(e.art).toBe('lv');
    expect(e.fassung).toBe(1);
    expect(e.id).toBe(`${e.stamm}@1`);
    expect(e.titel).toBe('Büro-Standard Maler (Vorlage)');
    expect(e.quelle).toMatchObject({ datei: PAINTER, datum: '2026-10-22' });
    expect(e.quelle.pruefsumme).toMatch(/^[0-9a-f]{8}$/);
    if (e.inhalt.art !== 'lv') throw new Error('lv erwartet');
    expect(e.inhalt.titel.map((t) => t.name)).toEqual([
      'Vorarbeiten',
      'Wandflächen',
      'Deckenflächen',
      'Stundenlohnarbeiten',
    ]);
    expect(e.inhalt.positionen).toHaveLength(12);
    expect(e.inhalt.positionen[0]).toMatchObject({
      oz: '1.01.0010',
      kurztext: 'Untergrund prüfen',
      einheit: 'm²',
    });
    // The template has no quantities, so nothing is reported as dropped.
    expect(r.meldungen.some((m) => m.includes('Mengen'))).toBe(false);
  });

  it('drops quantities of a foreign LV and says how many', () => {
    const r = importGaebLibrary(emptyLibrary(), floor(), FLOOR, {
      gewerk: 'Bodenbelag',
      datum: '2026-10-22',
    });
    expect(r.meldungen.find((m) => m.includes('Mengen'))).toMatch(
      /^03_.*: \d+ Mengen und 0 Einheitspreise nicht übernommen/,
    );
    if (r.neu[0]!.inhalt.art !== 'lv') throw new Error('lv erwartet');
    expect(JSON.stringify(r.neu[0]!.inhalt)).not.toContain('412.6');
  });

  it('flags product names through the caller’s check and leaves the text unchanged', () => {
    const r = importGaebLibrary(emptyLibrary(), floor(), FLOOR, {
      gewerk: 'Bodenbelag',
      datum: '2026-10-22',
      pruefeProdukte: checkOne,
    });
    const e = r.neu[0]!;
    expect(e.produktPruefung).toBe('geprueft');
    const spots = e.produktHinweise.map((h) => h.stelle);
    expect(spots).toContain('1.01.0030');
    expect(e.produktHinweise.find((h) => h.stelle === '1.01.0030')?.namen).toEqual([
      'Belagsmanufaktur Weber & Sohn',
      'Weberflex',
    ]);
    if (e.inhalt.art !== 'lv') throw new Error('lv erwartet');
    expect(e.inhalt.positionen.find((p) => p.oz === '1.01.0030')?.langtext).toContain(
      'Weberflex Atelier 3.0',
    );
    expect(r.meldungen.some((m) => m.includes('markiert, nicht entfernt'))).toBe(true);
  });

  it('without a check only flags the visible suspicion and says it was not checked', () => {
    const r = importGaebLibrary(emptyLibrary(), floor(), FLOOR, {
      gewerk: 'Bodenbelag',
      datum: '2026-10-22',
    });
    const e = r.neu[0]!;
    expect(e.produktPruefung).toBe('nurVerdacht');
    expect(e.produktHinweise.every((h) => h.art === 'verdacht')).toBe(true);
    expect(e.produktHinweise.some((h) => h.namen.some((n) => n.includes('Fabrikat')))).toBe(true);
    // „Weberflex Stufe Kontrast" has no heading word: the suspicion misses it, which is why a check is wired later.
    expect(e.produktHinweise.some((h) => h.namen.some((n) => n.includes('Stufe Kontrast')))).toBe(
      false,
    );
  });

  it('the same file twice is no new Fassung', () => {
    const library = withPainter();
    const r = importGaebLibrary(library, painter(), PAINTER, { gewerk: 'Maler', datum: '2026-10-23' });
    expect(r.neu).toHaveLength(0);
    expect(r.bibliothek.eintraege).toHaveLength(1);
    expect(r.meldungen[0]).toMatch(/unverändert .*keine neue Fassung/);
  });

  it('a changed file of the same source is Fassung 2, and Fassung 1 is kept', () => {
    const library = withPainter();
    const changed = painter().replace('Untergrund prüfen', 'Untergrund prüfen und dokumentieren');
    const r = importGaebLibrary(library, changed, PAINTER, { gewerk: 'Maler', datum: '2026-11-02' });
    expect(r.neu[0]!.fassung).toBe(2);
    expect(r.bibliothek.eintraege).toHaveLength(2);
    expect(r.meldungen[0]).toMatch(/neue Fassung 2 .*Fassung 1 bleibt erhalten/);
    expect(currentEntries(r.bibliothek).map((e) => e.fassung)).toEqual([2]);
    expect(versions(r.bibliothek, r.neu[0]!.id).map((e) => e.quelle.datum)).toEqual([
      '2026-10-22',
      '2026-11-02',
    ]);
  });

  it('imports single positions as entries, tagged with their title', () => {
    const r = importGaebLibrary(emptyLibrary(), painter(), PAINTER, {
      gewerk: 'Maler',
      datum: '2026-10-22',
      als: 'position',
    });
    expect(r.neu).toHaveLength(12);
    const silicate = r.neu.find((e) => e.titel === 'Silikatanstrich Wand')!;
    expect(silicate.art).toBe('position');
    expect(silicate.tags).toContain('Wandflächen');
  });

  it('a duplicate OZ in single-position mode is two entries, not two Fassungen', () => {
    const r = importGaebLibrary(emptyLibrary(), floor(), FLOOR, {
      gewerk: 'Bodenbelag',
      datum: '2026-10-22',
      als: 'position',
    });
    expect(r.neu).toHaveLength(8);
    expect(r.neu.every((e) => e.fassung === 1)).toBe(true);
    expect(r.meldungen.some((m) => m.includes('1.01.0070 doppelt'))).toBe(true);
  });
});

describe('Vorlagenbibliothek — Suche', () => {
  const library = () =>
    importGaebLibrary(withPainter(), floor(), FLOOR, {
      gewerk: 'Bodenbelag',
      datum: '2026-10-22',
      tags: ['Fremd-LV'],
    }).bibliothek;

  it('finds by word start in positions, title weighted higher', () => {
    const t = searchTerms(library(), { text: 'silikat' });
    expect(t.map((x) => x.eintrag.gewerk)).toEqual(['Maler']);
    expect(t[0]!.fundstellen).toContain('1.02.0030');
  });

  it('every word must match; Gewerk and tags filter', () => {
    expect(searchTerms(library(), { text: 'kautschuk silikat' })).toHaveLength(0);
    expect(searchTerms(library(), { text: 'untergrund' })).toHaveLength(2);
    expect(
      searchTerms(library(), { text: 'untergrund', gewerk: 'bodenbelag' }).map((t) => t.eintrag.gewerk),
    ).toEqual(['Bodenbelag']);
    expect(searchTerms(library(), { tags: ['büro-standard'] }).map((t) => t.eintrag.gewerk)).toEqual([
      'Maler',
    ]);
    expect(searchTerms(library(), { art: 'textbaustein' })).toHaveLength(0);
  });

  it('finds old Fassungen only when asked', () => {
    const b = importGaebLibrary(library(), painter().replace('Risse schließen', 'Risse verpressen'), PAINTER, {
      gewerk: 'Maler',
      datum: '2026-11-02',
    }).bibliothek;
    expect(searchTerms(b, { text: 'schließen' })).toHaveLength(0);
    expect(
      searchTerms(b, { text: 'schließen', alleFassungen: true }).map((t) => t.eintrag.fassung),
    ).toEqual([1]);
  });
});

describe('Vorlagenbibliothek — Import aus Tabellen', () => {
  const blocks: ConvertedTable = {
    name: 'Textbausteine Büro',
    spalten: [
      { key: 'titel', label: 'Titel' },
      { key: 'text', label: 'Text' },
      { key: 'gewerk', label: 'Gewerk' },
      { key: 'tags', label: 'Tags' },
    ],
    zeilen: [
      {
        titel: 'Farbton',
        text: 'Farbton [[Farbton nach Bemusterung]], matt.',
        gewerk: 'Maler',
        tags: 'Farbe; Bemusterung',
      },
      { titel: 'Leer', text: null, gewerk: null, tags: null },
      {
        titel: 'Belag',
        text: 'Belag Fabrikat Teppichwerk Hallig oder gleichwertig.',
        gewerk: null,
        tags: null,
      },
    ],
    hinweise: [],
  };

  it('reads text blocks row by row and names rows it left out', () => {
    const r = importTableLibrary(emptyLibrary(), blocks, {
      inhalt: 'textbaustein',
      datei: 'Textbausteine.xlsx',
      gewerk: 'Allgemein',
      datum: '2026-10-22',
    });
    expect(r.neu.map((e) => e.titel)).toEqual(['Farbton', 'Belag']);
    expect(r.neu[0]!.tags).toEqual(['Farbe', 'Bemusterung']);
    expect(r.neu[0]!.gewerk).toBe('Maler');
    expect(r.neu[1]!.gewerk).toBe('Allgemein');
    expect(r.meldungen.some((m) => m.includes('Zeile 2: ohne Titel oder Text'))).toBe(true);
    expect(r.neu[1]!.produktHinweise[0]!.art).toBe('verdacht');
  });

  it('reads an LV table through wandler and does not take quantities', () => {
    const csv =
      'OZ;Titelpfad;Kurztext;Langtext;Menge;Einheit\n01.0010;Wände;Grundierung;Tiefgrund auftragen;120;m²\n01.0020;Wände;;ohne Kurztext;5;m²\n02.0010;Decken;Deckenanstrich;matt;80;m²\n';
    const t = csvToTable(new TextEncoder().encode(csv), 'Maler-Tabelle', {
      zahlenErkennen: false,
    });
    if (!t.ok) throw new Error(t.fehler);
    const r = importTableLibrary(emptyLibrary(), t.ergebnis, {
      inhalt: 'lv',
      datei: 'Maler-Tabelle.csv',
      gewerk: 'Maler',
      datum: '2026-10-22',
    });
    const e = r.neu[0]!;
    if (e.inhalt.art !== 'lv') throw new Error('lv erwartet');
    expect(e.inhalt.positionen.map((p) => p.oz)).toEqual(['01.0010', '02.0010']);
    expect(e.inhalt.titel).toEqual([
      { key: '01', name: 'Wände' },
      { key: '02', name: 'Decken' },
    ]);
    expect(r.meldungen.some((m) => m.includes('Mengen- und Preisspalten nicht übernommen'))).toBe(
      true,
    );
    expect(r.meldungen.some((m) => m.includes('ohne Kurztext'))).toBe(true);
  });

  it('refuses a text-block table without Titel/Text columns', () => {
    const r = importTableLibrary(
      emptyLibrary(),
      { name: 'x', spalten: [{ key: 'a', label: 'A' }], zeilen: [{ a: '1' }], hinweise: [] },
      { inhalt: 'textbaustein', datei: 'x.csv', gewerk: 'Maler', datum: '2026-10-22' },
    );
    expect(r.neu).toHaveLength(0);
    expect(r.meldungen[0]).toMatch(/Spalten „Titel" und „Text" nicht gefunden/);
  });
});

describe('Vorlagenbibliothek — Datei', () => {
  it('writes and reads back the library file', () => {
    const library = withPainter();
    const text = writeLibrary(library, '2026-10-22T10:00:00');
    expect(text).toContain(`"format": "${LIBRARY_FORMAT}"`);
    const r = readLibrary(text);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.bibliothek).toEqual(library);
    expect(r.geschrieben).toBe('2026-10-22T10:00:00');
  });

  it('refuses a newer format with a message, and reads nothing', () => {
    const r = readLibrary(JSON.stringify({ format: 'lvstudio-bibliothek/2', eintraege: [] }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.fehler).toMatch(/neuere Format lvstudio-bibliothek\/2.*neueren LV-Studio-Version/);
  });

  it('refuses a file without marker and a file with a broken entry, naming every reason', () => {
    expect(readLibrary('{"eintraege": []}')).toMatchObject({ ok: false });
    expect(readLibrary('kein json')).toMatchObject({ ok: false });
    const library = withPainter();
    const broken = JSON.parse(writeLibrary(library, 'x'));
    broken.eintraege[0].fassung = 0;
    broken.eintraege[0].inhalt.positionen[3].art = 'besonders';
    const r = readLibrary(JSON.stringify(broken));
    if (r.ok) throw new Error('hätte abgelehnt werden müssen');
    expect(r.gruende).toEqual([
      'Eintrag 1: Fassung ungültig.',
      'Eintrag 1, Position 4: Positionsart unbekannt.',
    ]);
  });

  it('writes an XLSX overview with every entry and its positions', () => {
    const bytes = libraryAsXlsx(withPainter());
    const files = readZipStored(bytes);
    const texts = new TextDecoder().decode(files['xl/sharedStrings.xml']!);
    expect(texts).toContain('Büro-Standard Maler (Vorlage)');
    expect(texts).toContain('Silikatanstrich Wand');
    expect(texts).toContain('nicht geprüft');
    expect(Object.keys(files).filter((k) => k.startsWith('xl/worksheets/'))).toHaveLength(2);
  });
});

describe('Vorlagenbibliothek — Übernahme ins LV', () => {
  const nordtor = (): Lv => {
    const imp = importGaeb(readOne('feuerwache-nordtor', NORDTOR), NORDTOR);
    return { titles: imp.titles, positions: imp.positions };
  };

  it('inserts through lvedit with provenance, missing quantity and no price', () => {
    const library = withPainter();
    const id = library.eintraege[0]!.id;
    const r = insertFromLibrary(
      nordtor(),
      library,
      id,
      { title: '03' },
      { ozs: ['1.02.0030', '1.02.0050'] },
    );
    if (!r.ok) throw new Error(r.grund);
    expect(r.keys).toHaveLength(2);
    const fresh = r.lv.positions.filter((p) => r.keys.includes(p.key));
    expect(fresh.map((p) => p.source.shortText)).toEqual([
      'Silikatanstrich Wand',
      'Zulage Farbton kräftig',
    ]);
    expect(fresh[0]!.formula).toBe(
      'aus Bibliothek Büro-Standard Maler (Vorlage) 1.02.0030, Fassung 1',
    );
    expect(fresh[0]!.skipped).toEqual([QUANTITY_FROM_LIBRARY]);
    expect(fresh.every((p) => quantityMissing(p) && p.unitPrice === null && p.manual)).toBe(true);
    expect(fresh.every((p) => p.oz.startsWith('1.03.'))).toBe(true);
    expect(r.text).toMatch(
      /^2 Positionen aus Bibliothek Büro-Standard Maler \(Vorlage\), Fassung 1 eingefügt: 1\.03\./,
    );
  });

  it('passes flagged product names on as warnings without changing the text', () => {
    const library = importGaebLibrary(emptyLibrary(), floor(), FLOOR, {
      gewerk: 'Bodenbelag',
      datum: '2026-10-22',
      pruefeProdukte: checkOne,
    }).bibliothek;
    const r = insertFromLibrary(
      nordtor(),
      library,
      library.eintraege[0]!.id,
      { title: '01' },
      { ozs: ['01.0030'] },
    );
    if (!r.ok) throw new Error(r.grund);
    expect(r.warnungen[0]).toMatch(
      /^1\.01\.0030 Kautschukbelag 3,0 mm: Produktname Belagsmanufaktur Weber & Sohn, Weberflex — nicht entfernt/,
    );
    expect(r.lv.positions.find((p) => p.key === r.keys[0])?.source.longText).toContain('Weberflex');
  });

  it('refuses an OZ the entry does not have, and an ambiguous one', () => {
    const library = withPainter();
    expect(
      insertFromLibrary(
        nordtor(),
        library,
        library.eintraege[0]!.id,
        { title: '01' },
        { ozs: ['9.99.9990'] },
      ),
    ).toMatchObject({ ok: false });
    const floor2 = importGaebLibrary(emptyLibrary(), floor(), FLOOR, {
      gewerk: 'Bodenbelag',
      datum: '2026-10-22',
    }).bibliothek;
    const r = insertFromLibrary(
      nordtor(),
      floor2,
      floor2.eintraege[0]!.id,
      { title: '01' },
      { ozs: ['1.01.0070'] },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.grund).toMatch(/2-mal/);
  });

  it('a text block becomes a Hinweistext, and an open Stoppstelle is a warning', () => {
    const library = importTableLibrary(
      emptyLibrary(),
      {
        name: 'T',
        spalten: [
          { key: 'titel', label: 'Titel' },
          { key: 'text', label: 'Text' },
        ],
        zeilen: [{ titel: 'Farbton', text: 'Farbtöne\nFarbton [[Farbton]] nach Bemusterung.' }],
        hinweise: [],
      },
      { inhalt: 'textbaustein', datei: 'T.xlsx', gewerk: 'Maler', datum: '2026-10-22' },
    ).bibliothek;
    const r = insertFromLibrary(nordtor(), library, library.eintraege[0]!.id, { title: '02' });
    if (!r.ok) throw new Error(r.grund);
    const p = r.lv.positions.find((x) => x.key === r.keys[0])!;
    expect(p.kind).toBe('text');
    expect(p.formula).toBe('aus Bibliothek Farbton, Fassung 1');
    expect(r.warnungen).toEqual(['Textbaustein „Farbton": 1 Stoppstelle(n) offen.']);
  });
});
