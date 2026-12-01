import { beforeAll, describe, expect, it } from 'vitest';
import { planView } from '../view/content.js';
import type { PageModel } from '../view/types.js';
import { floorPlanPdf } from '../test-data/floor-plan.js';
import { areaComparison } from './comparison.js';
import { measurementTables, rowFromMeasurement, rowsFromCount } from './measurement.js';
import {
  type PlanLabel,
  type PlanArea,
  readLabels,
  type PlanRoom,
  titleBlock,
  roomsFromLabels,
  DEFAULT_LABEL_RULES,
} from './labels.js';
import {
  confirmCalibration,
  type Calibration,
  calibrateScale,
  calibrateTwoPoints,
  calibrationFromTitleBlock,
  compareCalibration,
} from './calibration.js';
import { measureArea, measureLength } from './measure.js';
import { nameSymbol, symbolGroups, symbolCandidates, countPerRoom } from './symbols.js';

let m: PageModel;
let b: PlanLabel[];
let areas: PlanArea[];
let rooms: PlanRoom[];
let cal: Calibration;
const messages: string[] = [];
const PLAN_SOURCE = '07_Grundriss_EG_Vektor.pdf, Seite 1';

/** Path ids in the fixture, in drawing order. */
const PATH = {
  aussenwand: 1,
  cafe: 3,
  flur: 4,
  kueche: 5,
  technik: 6,
  tuer: 7,
  stuetze: 9,
  leiste: 21,
};

beforeAll(async () => {
  const r = await planView(floorPlanPdf());
  if (!r.ok) throw new Error(r.fehler);
  m = r.ergebnis;
  const l = readLabels(m);
  b = l.beschriftungen;
  areas = l.flaechen;
  messages.push(...l.bericht.map((x) => x.text));
  const rr = roomsFromLabels(b, areas);
  rooms = rr.raeume;
  messages.push(...rr.bericht.map((x) => x.text));
  const bar = m.pfade[PATH.leiste - 1]?.teilpfade[0];
  const k = calibrateTwoPoints(
    m,
    bar?.start ?? { x: 0, y: 0 },
    bar?.segmente[0]?.bis ?? { x: 0, y: 0 },
    5,
  );
  if (!k.ok) throw new Error(k.fehler);
  cal = k.ergebnis;
});

describe('Kalibrierung', () => {
  it('ohne Kalibrierung keine Menge', () => {
    const f = measureArea(m, { pfad: PATH.cafe }, null);
    expect(f).toMatchObject({ ok: false, grund: 'Keine Kalibrierung: ohne Maßstab keine Menge.' });
  });

  it('an der Maßstabsleiste (5,00 m) ergibt 1:100', () => {
    expect(cal.massstab).toBeCloseTo(100, 4);
    expect(cal.satz).toBe('Maßstab 1:100 (kalibriert an 5,00 m)');
    expect(cal.quelle).toBe('planer');
  });

  it('erklärter Maßstab 1:100 mit Seiteneinheit stimmt mit der Leiste überein', () => {
    const k = calibrateScale(m, 100);
    expect(k.ok && k.ergebnis.satz).toBe('Maßstab 1:100 (vom Planer angegeben)');
    if (!k.ok) return;
    expect(Math.abs(compareCalibration(cal, k.ergebnis).abweichungProzent)).toBeLessThan(
      1e-4,
    );
  });

  it('Plankopf-Maßstab ist ein Vorschlag, erst nach Bestätigung messbar', () => {
    const { vorschlag: proposal } = calibrationFromTitleBlock(m, b);
    expect(proposal).toMatchObject({ massstab: 100, quelle: 'plankopf', bestaetigt: false });
    expect(proposal?.satz).toBe('Maßstab 1:100 (aus Plankopf gelesen, zu bestätigen)');
    const previousValue = measureArea(m, { pfad: PATH.cafe }, proposal);
    expect(previousValue.ok === false && previousValue.grund).toContain('noch nicht bestätigt');
    const confirmed = confirmCalibration(proposal as Calibration);
    const afterwards = measureArea(m, { pfad: PATH.cafe }, confirmed);
    expect(afterwards.ok && afterwards.formel).toBe(
      'Fläche aus Pfad 3, Seite 1, Maßstab 1:100 (aus Plankopf gelesen, vom Planer bestätigt)',
    );
  });

  it('weist zusammenfallende Punkte und fehlende Strecke ab', () => {
    expect(calibrateTwoPoints(m, { x: 1, y: 1 }, { x: 1, y: 1 }, 5).ok).toBe(false);
    expect(calibrateTwoPoints(m, { x: 1, y: 1 }, { x: 2, y: 1 }, 0).ok).toBe(false);
    expect(calibrateScale(m, Number.NaN).ok).toBe(false);
  });
});

describe('Flächen und Längen', () => {
  it('Café: 108,00 m² nach Gauß an den exakten Ecken, mit Formel in Worten', () => {
    const f = measureArea(m, { pfad: PATH.cafe }, cal);
    if (!f.ok) throw new Error(f.grund);
    expect(f.wert).toBeCloseTo(108, 4);
    expect(f.naeherung).toBe(false);
    expect(f.formel).toBe('Fläche aus Pfad 3, Seite 1, Maßstab 1:100 (kalibriert an 5,00 m)');
  });

  it('Flur als L-Polygon: 67,125 m²; Küche und Technik je 45,00 m²', () => {
    const corridor = measureArea(m, { pfad: PATH.flur }, cal);
    expect(corridor.ok && corridor.wert).toBeCloseTo(67.125, 4);
    for (const p of [PATH.kueche, PATH.technik]) {
      const f = measureArea(m, { pfad: p }, cal);
      expect(f.ok && f.wert).toBeCloseTo(45, 4);
    }
  });

  it('Kurve: „Kurve, Fläche nicht exakt" — nur mit angenommener Toleranz angenähert', () => {
    const without = measureArea(m, { pfad: PATH.stuetze }, cal);
    expect(without.ok === false && without.grund).toBe(
      'Pfad 9: Kurve, Fläche nicht exakt — nicht gemessen.',
    );
    const withPart = measureArea(m, { pfad: PATH.stuetze }, cal, {
      abflachen: { toleranzMeter: 0.001 },
    });
    if (!withPart.ok) throw new Error(withPart.grund);
    expect(withPart.naeherung).toBe(true);
    expect(Math.abs(withPart.wert - Math.PI * 0.04)).toBeLessThan(0.002);
    expect(withPart.formel).toContain('Kurven angenähert, Toleranz 0,1 cm (vom Planer angenommen)');
  });

  it('ein offener Pfad hat keine Fläche; mehrere Teilpfade verlangen eine Wahl', () => {
    const isOpen = measureArea(m, { pfad: 2 }, cal);
    expect(isOpen.ok === false && isOpen.grund).toContain('nicht geschlossen');
    const moreCount = measureArea(m, { pfad: PATH.aussenwand }, cal);
    expect(moreCount.ok === false && moreCount.grund).toContain('4 Teilpfaden');
  });

  it('Längen: Maßstabsleiste 5,00 m, Außenwand 73,00 m, Türanschlag nur angenähert', () => {
    const bar = measureLength(m, { pfad: PATH.leiste }, cal);
    expect(bar.ok && bar.wert).toBeCloseTo(5, 6);
    const wall = measureLength(m, { pfad: PATH.aussenwand }, cal);
    expect(wall.ok && wall.wert).toBeCloseTo(73, 4);
    expect(wall.ok && wall.formel).toBe(
      'Länge aus Pfad 1 (4 Teilpfade), Seite 1, Maßstab 1:100 (kalibriert an 5,00 m)',
    );
    const door = measureLength(m, { pfad: PATH.tuer }, cal);
    expect(door.ok === false && door.grund).toContain('Kurve, Länge nicht exakt');
    const sheet = measureLength(m, { pfad: PATH.tuer, teilpfad: 1 }, cal);
    expect(sheet.ok && sheet.wert).toBeCloseTo(1, 6);
  });

  it('eine Kalibrierung gilt nur für ihre Seite', () => {
    const f = measureArea({ ...m, seite: 2 }, { pfad: PATH.cafe }, cal);
    expect(f.ok === false && f.grund).toContain('gilt für Seite 1');
  });
});

describe('Beschriftungen nach Regeln', () => {
  const kindValue = (text: string) => b.find((x) => x.text === text);

  it('erkennt Raumstempel, Fläche, Höhe, Belag', () => {
    expect(kindValue('0.10 Küche')).toMatchObject({
      art: 'raum',
      werte: { nummer: '0.10', name: 'Küche' },
    });
    expect(kindValue('NGF 104,50 m²')).toMatchObject({
      art: 'flaeche',
      zahl: 104.5,
      werte: { kennung: 'NGF' },
    });
    expect(kindValue('LH 4,60')).toMatchObject({ art: 'hoehe', zahl: 4.6 });
    expect(kindValue('BB: Fliesen')).toMatchObject({ art: 'bodenbelag', werte: { wert: 'Fliesen' } });
  });

  it('erkennt Tür- und Fensterkennzeichen, Maße, Achsen', () => {
    expect(kindValue('T0.11 T30')).toMatchObject({
      art: 'tuer',
      werte: { nummer: 'T0.11', klasse: 'T30' },
    });
    expect(kindValue('F0.31')).toMatchObject({ art: 'fenster' });
    expect(kindValue('12,00')).toMatchObject({ art: 'mass', zahl: 12 });
    expect(kindValue('9,00')).toMatchObject({ art: 'mass' });
    expect(kindValue('7')).toMatchObject({ art: 'achse', werte: { achse: '7' } });
  });

  it('ein Text ohne passende Regel bleibt Text', () => {
    expect(kindValue('Maßstabsleiste 5 m')?.art).toBe('text');
    expect(kindValue('Grundriss EG, Ausschnitt Ost')?.art).toBe('text');
  });

  it('liest den Plankopf', () => {
    const { kopf: header } = titleBlock(b);
    expect(header).toEqual({
      plannummer: 'GR_EG_A_101',
      index: 'c',
      massstab: 100,
      datum: '19.10.2026',
      planverfasser: 'Büro Muster Architekten',
    });
  });

  it('ordnet Stempel dem Raumumriss zu und meldet, was in keiner Fläche liegt', () => {
    expect(kindValue('0.03 Café')?.flaeche).toEqual({ pfad: PATH.cafe, teilpfad: 1 });
    expect(kindValue('T0.11 T30')?.flaeche).toEqual({ pfad: PATH.technik, teilpfad: 1 });
    expect(kindValue('T0.10')?.flaeche).toBeNull();
    expect(
      messages.some((t) => t.startsWith('„T0.10" (Text 23) liegt in keiner geschlossenen Fläche')),
    ).toBe(true);
    expect(
      messages.some((t) => t.includes('Raumstempel ohne Raumumriss: „0.02 Veranstaltungssaal"')),
    ).toBe(true);
  });

  it('bildet vier Räume mit Stempelwerten', () => {
    expect(rooms.map((r) => `${r.nummer} ${r.name}`)).toEqual([
      '0.03 Café',
      '0.13 Flur',
      '0.10 Küche',
      '0.11 Technik',
    ]);
    const plantRoom = rooms.find((r) => r.nummer === '0.11');
    expect(plantRoom).toMatchObject({
      stempelFlaeche: { kennung: 'NGF', wert: 45 },
      hoehe: 4.6,
      belag: 'Estrich',
      tueren: ['T0.11'],
    });
    expect(rooms.find((r) => r.nummer === '0.03')?.fenster).toEqual(['F0.31']);
  });

  it('eigene Regeln ersetzen die vorbelegten; ein ungültiges Muster wird gemeldet', () => {
    const rules = [
      {
        ...DEFAULT_LABEL_RULES[0]!,
        id: 'buero-raum',
        muster: '^(?<nummer>0\\.1\\d) (?<name>.+)$',
        quelle: 'eigene' as const,
      },
      { ...DEFAULT_LABEL_RULES[1]!, id: 'kaputt', muster: '(' },
    ];
    const l = readLabels(m, { regeln: rules });
    expect(l.beschriftungen.filter((x) => x.art === 'raum').map((x) => x.text)).toEqual([
      '0.10 Küche',
      '0.11 Technik',
      '0.13 Flur',
    ]);
    expect(l.beschriftungen.find((x) => x.text === '0.03 Café')?.art).toBe('text');
    expect(l.bericht[0]?.text).toContain('Regel „kaputt" nicht angewendet');
  });
});

describe('Symbole', () => {
  it('gruppiert Wiederholungen nach Form, auch gedreht, und benennt nichts', () => {
    const k = symbolCandidates(m);
    const g = symbolGroups(k);
    expect(g.every((x) => x.name === null)).toBe(true);
    const ba = g.find((x) => x.bloecke.includes('BA'));
    expect(ba).toMatchObject({ anzahl: 3, kandidaten: ['B1', 'B2', 'B3'], bloecke: ['BA'] });
    expect(g.find((x) => x.bloecke.includes('RO'))?.anzahl).toBe(2);
    // circles of any size are one shape (scale-invariant): the column and the two axis heads
    expect(g.find((x) => x.kandidaten.includes(`P${PATH.stuetze}`))?.kandidaten).toEqual([
      'P9',
      'P24',
      'P25',
    ]);
    expect(g.find((x) => x.kandidaten.includes(`P${PATH.tuer}`))?.kandidaten).toEqual(['P7', 'P8']);
  });

  it('der Planer benennt eine Instanz, gezählt wird je Raum', () => {
    const k = symbolCandidates(m);
    const { gruppe: group } = nameSymbol(symbolGroups(k), 'B3', 'Bodenablauf');
    const z = countPerRoom(group!, k, rooms);
    expect(z.zeilen.map((x) => [x.raumnummer, x.anzahl])).toEqual([
      ['0.10', 2],
      ['0.11', 1],
    ]);
    const ro = nameSymbol(symbolGroups(k), 'B4', 'Revisionsöffnung').gruppe!;
    expect(countPerRoom(ro, k, rooms).zeilen.map((x) => [x.raumnummer, x.anzahl])).toEqual([
      ['0.11', 1],
      ['0.13', 1],
    ]);
  });

  it('eine unbenannte Gruppe wird nicht gezählt; ein leerer Name nicht angenommen', () => {
    const k = symbolCandidates(m);
    const g = symbolGroups(k);
    expect(countPerRoom(g[0]!, k, rooms).zeilen).toHaveLength(0);
    expect(nameSymbol(g, 'B1', '  ').grund).toBe('Ein Symbolname fehlt.');
    expect(nameSymbol(g, 'X9', 'Steckdose').grund).toContain('keiner Symbolgruppe');
  });

  it('Symbole außerhalb jedes Raums stehen in einer eigenen Zeile', () => {
    const k = symbolCandidates(m);
    const circles = symbolGroups(k).find((x) => x.kandidaten.includes(`P${PATH.stuetze}`))!;
    const z = countPerRoom({ ...circles, name: 'Kreis' }, k, rooms);
    expect(z.zeilen.map((x) => [x.raumnummer, x.anzahl])).toEqual([
      ['0.03', 1],
      [null, 2],
    ]);
    expect(z.bericht.some((x) => x.text.includes('in keinem oder mehreren Räumen'))).toBe(true);
  });
});

describe('Abgleich Stempel ↔ Umriss ↔ Raumbuch', () => {
  it('meldet das Café mit allen drei Werten, ändert nichts', () => {
    const roomBook = {
      name: 'Raumbuch 03_Raumbuch_Kranhafen.xlsx',
      flaechen: new Map([
        ['0.03', 104.5],
        ['0.10', 45],
        ['0.11', 45],
        ['0.13', 67.13],
        ['0.01', 108],
      ]),
    };
    const a = areaComparison(m, rooms, cal, [roomBook]);
    expect(a.befunde).toHaveLength(1);
    expect(a.befunde[0]?.raumnummer).toBe('0.03');
    expect(a.befunde[0]?.text).toBe(
      '0.03 Café: Flächenangaben weichen voneinander ab (auffällig): Raumstempel (NGF) 104,50 m², gemessen am Umriss 108,00 m², Raumbuch 03_Raumbuch_Kranhafen.xlsx 104,50 m².',
    );
    expect(a.zeilen.find((z) => z.raumnummer === '0.13')?.stimmig).toBe(true);
    expect(a.abdeckung).toEqual([
      'Raumbuch 03_Raumbuch_Kranhafen.xlsx: 1 Räume, die diese Planseite nicht zeigt — nicht verglichen.',
    ]);
    expect(a.toleranz.quelle).toBe('vorbelegt');
    expect(rooms.find((r) => r.nummer === '0.03')?.stempelFlaeche?.wert).toBe(104.5);
  });

  it('ohne Kalibrierung wird nur Stempel gegen Raumbuch verglichen und der Grund genannt', () => {
    const a = areaComparison(m, rooms, null);
    expect(a.zeilen.every((z) => z.gemessen === null)).toBe(true);
    expect(a.zeilen[0]?.gemessenGrund).toContain('Keine Kalibrierung');
    expect(a.befunde).toHaveLength(0);
  });
});

describe('Aufmaßliste für Listen → LV', () => {
  it('eine Tabelle je Einheit, jede Zeile mit Formel', () => {
    const cafe = measureArea(m, { pfad: PATH.cafe }, cal);
    const bar = measureLength(m, { pfad: PATH.leiste }, cal);
    if (!cafe.ok || !bar.ok) throw new Error('Messung');
    const k = symbolCandidates(m);
    const ba = nameSymbol(symbolGroups(k), 'B1', 'Bodenablauf').gruppe!;
    const lines = [
      rowFromMeasurement(cafe, 'Bodenbelag Linoleum', PLAN_SOURCE, { nummer: '0.03', name: 'Café' }),
      rowFromMeasurement(bar, 'Kontrollstrecke', PLAN_SOURCE),
      ...rowsFromCount(countPerRoom(ba, k, rooms).zeilen, PLAN_SOURCE, 1),
    ];
    const t = measurementTables(lines, '07_Grundriss_EG_Vektor.pdf');
    expect(t.map((x) => x.einheit)).toEqual(['m²', 'm', 'Stk']);
    expect(t[0]?.table.header).toEqual([
      'Nr',
      'Bezeichnung',
      'Raumnummer',
      'Raumname',
      'Fläche [m²]',
      'Formel',
      'Quelle',
    ]);
    expect(t[0]?.table.rows[0]).toEqual([
      '1',
      'Bodenbelag Linoleum',
      '0.03',
      'Café',
      '108,00',
      'Fläche aus Pfad 3, Seite 1, Maßstab 1:100 (kalibriert an 5,00 m)',
      PLAN_SOURCE,
    ]);
    expect(t[1]?.table.rows[0]?.[4]).toBe('5,000');
    expect(t[2]?.table.rows.map((r) => [r[2], r[4]])).toEqual([
      ['0.10', '2'],
      ['0.11', '1'],
    ]);
    expect(t[2]?.table.rows[0]?.[5]).toBe(
      '2 × Bodenablauf gezählt (gleiche Form), Seite 1, in Raum 0.10: B1, B2',
    );
    expect(t[2]?.note).toBe('2 × Anzahl aus 07_Grundriss_EG_Vektor.pdf (Mengen aus PDF-Plan)');
  });
});
