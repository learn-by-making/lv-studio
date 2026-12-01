import { describe, expect, it } from 'vitest';
import {
  readDimensions,
  readMaterials,
  ANCILLARY_SERVICE_LISTS,
  type AncillaryServiceList,
  findPlaceholders,
  checkContingencyAlternative,
  checkUnitQuantityKind,
  checkShortLongMaterial,
  checkShortLongNumber,
  checkLongTextPrice,
  checkAncillaryServices,
  checkPlaceholders,
  checkAddOnWithoutBase,
  qualityCheck,
  defaultQualityRules,
  textCheck,
} from './index.js';
import { demoLv, GLASHUETTE, NORDTOR, pos, line } from './test-helpers.js';

describe('Maße lesen', () => {
  it('liest deutsche Zahlen mit Einheit', () => {
    const m = readDimensions('Linoleum 2,5 mm, Fläche 1.234,5 m², Spachtel 3.0 mm');
    expect(m.map((x) => [x.zahl, x.einheit])).toEqual([
      [2.5, 'mm'],
      [1234.5, 'm²'],
      [3, 'mm'],
    ]);
  });

  it('liest keine Zahl ohne Einheit und keine Einheit im Wort', () => {
    expect(readDimensions('Weberflex Atelier 3.0, Farbe Kiesel 214')).toEqual([]);
    expect(readDimensions('CW 75 Ständer, 3 Monate')).toEqual([]);
  });
});

describe('Kurztext gegen Langtext', () => {
  it('meldet 2,5 mm gegen 3,0 mm als auffällig, mit beiden Werten', () => {
    const p = pos('01.0010', 'Linoleum 2,5 mm', 'Linoleumbelag 3,0 mm, vollflächig verklebt.');
    const [b, ...rest] = checkShortLongNumber([p]);
    expect(rest).toEqual([]);
    expect(b?.severity).toBe('auffaellig');
    expect(b?.text).toContain('2,5 mm');
    expect(b?.evidence.find((e) => e.label.startsWith('Werte'))?.value).toBe('3,0 mm');
  });

  it('rechnet Längen um: 25 mm im Kurztext und 2,5 cm im Langtext sind gleich', () => {
    expect(checkShortLongNumber([pos('01.0010', 'Belag 25 mm', 'Dicke 2,5 cm.')])).toEqual([]);
  });

  it('Glashütte 1.01.0030: „3,0 mm" nur im Kurztext ist ein Hinweis, „3.0" im Namen kein Maß', () => {
    const lv = demoLv(GLASHUETTE);
    const b = checkShortLongNumber(lv.positions);
    expect(b).toHaveLength(1);
    expect(b[0]?.at.oz).toBe('1.01.0030');
    expect(b[0]?.severity).toBe('hinweis');
  });

  it('Nordtor 1.01.0010: 100 mm gegen 12,5 mm, die Wandhöhe 3,50 m ist keine Gegenstimme', () => {
    const lv = demoLv(NORDTOR);
    const b = checkShortLongNumber(lv.positions).find((x) => x.at.oz === '1.01.0010');
    expect(b?.severity).toBe('auffaellig');
    expect(b?.text).toBe('1.01.0010: Kurztext nennt 100 mm, Langtext 12,5 mm');
  });

  it('meldet verschiedene Materialien in Kurz- und Langtext als auffällig', () => {
    const [b] = checkShortLongMaterial([pos('01.0010', 'Linoleumbelag', 'Kautschukbelag 3 mm.')]);
    expect(b?.severity).toBe('auffaellig');
    expect(b?.text).toContain('„Linoleum"');
    expect(b?.text).toContain('„Kautschuk"');
  });

  it('Glashütte 1.01.0070: „Kautschuk" nur im Kurztext der Treppenstufe', () => {
    const b = checkShortLongMaterial(demoLv(GLASHUETTE).positions);
    expect(b.map((x) => [x.at.positionKey, x.severity])).toEqual([['import:1.01.0070', 'hinweis']]);
  });

  it('ein kürzeres Materialwort im längeren ist dieselbe Nennung', () => {
    expect(readMaterials('Handlauf Edelstahl')).toEqual(['Edelstahl']);
    expect(readMaterials('Edelstahl und Stahlzarge').sort()).toEqual(['Edelstahl', 'Stahl']);
  });
});

describe('Kurztextlänge', () => {
  it('ist ohne hinterlegte Grenze nicht geprüft und sagt warum', () => {
    expect(defaultQualityRules().kurztextMaxLaenge.value).toBeNull();
    const r = textCheck([pos('01.0010', 'x'.repeat(200), '')]);
    expect(r.ran).not.toContain('kurztextLaenge');
    expect(r.notRun.find((n) => n.check === 'kurztextLaenge')?.grund).toContain('GAEB');
  });

  it('meldet mit Grenze und nennt die Fundstelle', () => {
    const rule = {
      ...defaultQualityRules().kurztextMaxLaenge,
      value: 20,
      source: 'eigene' as const,
      reference: 'Büro-Handbuch',
      edition: '2026-01',
    };
    const r = textCheck([pos('01.0010', 'Ein sehr langer Kurztext über 20', '')], {
      regeln: { kurztextMaxLaenge: rule },
    });
    const b = r.befunde.find((x) => x.check === 'kurztextLaenge');
    expect(b?.evidence.find((e) => e.label === 'Fundstelle')?.value).toBe('Büro-Handbuch, 2026-01');
  });
});

describe('Platzhalter', () => {
  it('findet [[…]], XX, x,xx und ???', () => {
    const kinds = findPlaceholders('Farbe [[RAL]], Dicke XX mm, Preis x,xx €, Hersteller ???').map(
      (f) => f.art,
    );
    expect(kinds).toEqual(['Doppelklammer', 'XX', 'x,xx', '???']);
  });

  it('XXL und Wörter mit XX sind keine Platzhalter', () => {
    expect(findPlaceholders('Fliese XXL-Format, Typ AXXB')).toEqual([]);
  });

  it('„nach Wahl des AG" nur ohne Auswahl', () => {
    expect(findPlaceholders('Farbton nach Wahl des AG.').map((f) => f.art)).toEqual([
      'Wahl ohne Auswahl',
    ]);
    expect(findPlaceholders('Farbton nach Wahl des AG: weiß, grau.')).toEqual([]);
    expect(findPlaceholders('Farbton weiß oder grau nach Wahl des Auftraggebers.')).toEqual([]);
  });

  it('der Befund nennt Wort und Satz', () => {
    const [b] = checkPlaceholders([pos('01.0010', 'Anstrich', 'Farbton [[RAL]] matt.')]);
    expect(b?.evidence[0]?.value).toBe('„[[RAL]]" in „Farbton [[RAL]] matt"');
  });
});

describe('Einheit gegen Mengenart (aus den Zahlen)', () => {
  it('m² aus gezählten Türen ist auffällig', () => {
    const p = pos('01.0010', 'Türzarge', '', {
      contributions: [line('T1', 1, false, 'tuer'), line('T2', 1, false, 'tuer')],
    });
    const [b] = checkUnitQuantityKind([p]);
    expect(b?.text).toContain('gezählt');
    expect(b?.evidence.find((e) => e.label === 'Geometrie in den Zeilen')?.value).toBe('keine');
  });

  it('Stück mit Bruchteilen ist auffällig, m² mit Raumgeometrie nicht', () => {
    const st = pos('01.0020', 'Revisionsklappe', '', {
      unit: 'St',
      contributions: [line('R1', 2.5, true)],
    });
    const m2 = pos('01.0030', 'Boden', '', { contributions: [line('R1', 20, true)] });
    expect(checkUnitQuantityKind([st, m2]).map((b) => b.at.oz)).toEqual(['01.0020']);
  });

  it('eine importierte Position ohne Zeilen wird nicht beurteilt', () => {
    expect(checkUnitQuantityKind(demoLv(NORDTOR).positions)).toEqual([]);
  });
});

describe('Gleicher Langtext, anderer Preis', () => {
  const long = 'Untergrund anschleifen, absaugen und vollflächig grundieren, inkl. Nebenarbeiten.';

  it('meldet verschiedene Preise derselben Einheit mit beiden Preisen', () => {
    const b = checkLongTextPrice(
      [
        pos('01.0010', 'A', long, { unitPrice: 4.2 }),
        pos('02.0010', 'B', long, { unitPrice: 5.1 }),
      ],
      defaultQualityRules(),
    );
    expect(b).toHaveLength(1);
    expect(b[0]?.evidence.map((e) => e.value)).toContain('4,20 €');
  });

  it('gleicher Preis, andere Einheit oder ohne Preis: kein Befund', () => {
    const r = defaultQualityRules();
    expect(
      checkLongTextPrice(
        [
          pos('01.0010', 'A', long, { unitPrice: 4.2 }),
          pos('02.0010', 'B', long, { unitPrice: 4.2 }),
        ],
        r,
      ),
    ).toEqual([]);
    expect(
      checkLongTextPrice(
        [
          pos('01.0010', 'A', long, { unitPrice: 4.2 }),
          pos('02.0010', 'B', long, { unit: 'm', unitPrice: 5 }),
        ],
        r,
      ),
    ).toEqual([]);
    expect(
      checkLongTextPrice(
        [pos('01.0010', 'A', long, { unitPrice: 4.2 }), pos('02.0010', 'B', long)],
        r,
      ),
    ).toEqual([]);
  });

  it('kurze Langtexte wie „wie vor" werden nicht verglichen', () => {
    expect(
      checkLongTextPrice(
        [
          pos('01.0010', 'A', 'wie vor', { unitPrice: 1 }),
          pos('01.0020', 'B', 'wie vor', { unitPrice: 2 }),
        ],
        defaultQualityRules(),
      ),
    ).toEqual([]);
  });
});

describe('Zulage ohne Grundposition', () => {
  it('Nordtor 1.01.0050 nennt 01.0010 und 01.0020 — beide da, kein Befund', () => {
    expect(checkAddOnWithoutBase(demoLv(NORDTOR).positions)).toEqual([]);
  });

  it('eine genannte OZ, die fehlt, ist auffällig', () => {
    const lv = demoLv(NORDTOR).positions.filter((p) => p.oz !== '1.01.0020');
    const [b] = checkAddOnWithoutBase(lv);
    expect(b?.at.oz).toBe('1.01.0050');
    expect(b?.evidence.find((e) => e.label === 'Nicht gefunden')?.value).toBe('01.0020');
  });

  it('Positionsart Zulage allein im Titel ist auffällig, mit Grundposition nicht', () => {
    const z = pos('02.0010', 'Mehrpreis Feuchtraum', 'Für imprägnierte Platten.', {
      kind: 'zulage',
    });
    expect(checkAddOnWithoutBase([z])[0]?.text).toContain('ohne Grundposition im Titel');
    expect(checkAddOnWithoutBase([z, pos('02.0020', 'Wand', 'Ständerwand.')])).toEqual([]);
  });
});

describe('Bedarfs- und Wahlpositionen', () => {
  it('Wahl ohne Gruppe ist auffällig, Bedarf ohne Wort ein Hinweis, mit Wort nichts', () => {
    const b = checkContingencyAlternative([
      pos('01.0010', 'Alternative Platte', 'Wahlweise.', { kind: 'wahl' }),
      pos('01.0020', 'Stundenlohn', 'Nur auf Anordnung.', { kind: 'bedarf' }),
      pos('01.0030', 'Stundenlohn', 'Bedarfsposition, nur auf Anordnung.', { kind: 'bedarf' }),
      pos('01.0040', 'Platte Variante', 'Wahlposition.', { kind: 'wahl', alternativeGroup: 'A' }),
    ]);
    expect(b.map((x) => [x.at.oz, x.severity])).toEqual([
      ['01.0010', 'auffaellig'],
      ['01.0020', 'hinweis'],
    ]);
  });
});

describe('Schalter', () => {
  it('eine leere Regel schaltet ab und steht in notRun, nicht in ran', () => {
    const outOf = { ...defaultQualityRules().platzhalter, value: null };
    const r = textCheck([pos('01.0010', 'XX', '')], { regeln: { platzhalter: outOf } });
    expect(r.befunde.filter((b) => b.check === 'platzhalter')).toEqual([]);
    expect(r.ran).not.toContain('platzhalter');
    expect(r.notRun.map((n) => n.check)).toContain('platzhalter');
  });
});

describe('Nebenleistungen', () => {
  const list: AncillaryServiceList = {
    gewerk: 'Trockenbau',
    quelle: { reference: '', clause: '', edition: '' },
    themen: [
      { thema: 'Schutz angrenzender Bauteile', stichwoerter: ['abdecken', 'Abdeckung'] },
      { thema: 'Anordnung', stichwoerter: ['Anordnung'] },
    ],
  };

  it('hat in den Default-Einstellungen keine Liste und sagt „nicht geprüft: keine Liste"', () => {
    expect(ANCILLARY_SERVICE_LISTS).toEqual([]);
    expect(checkAncillaryServices([], undefined).nichtGeprueft).toBe('nicht geprüft: keine Liste');
    expect(checkAncillaryServices([], { listen: ANCILLARY_SERVICE_LISTS }).nichtGeprueft).toBe(
      'nicht geprüft: keine Liste',
    );
  });

  it('meldet ein Thema ohne Stichworttreffer als Hinweis, mit den gesuchten Wörtern', () => {
    const r = checkAncillaryServices(demoLv(NORDTOR).positions, {
      listen: [list],
      gewerk: 'trockenbau',
    });
    expect(r.nichtGeprueft).toBeNull();
    expect(r.befunde.map((b) => b.text)).toEqual([
      'Thema „Schutz angrenzender Bauteile" in keinem Text erwähnt',
    ]);
    expect(r.befunde[0]?.evidence.find((e) => e.label === 'Liste nach')?.value).toBe(
      'nicht angegeben',
    );
  });

  it('Vorbemerkungen zählen mit; ein fremdes Gewerk ist nicht geprüft', () => {
    const withPart = checkAncillaryServices([], {
      listen: [list],
      zusatztexte: ['Bauteile abdecken. Nur auf Anordnung.'],
    });
    expect(withPart.befunde).toEqual([]);
    expect(checkAncillaryServices([], { listen: [list], gewerk: 'Maler' }).nichtGeprueft).toContain(
      'Maler',
    );
  });
});

describe('Qualitätsprüfung als ein Bericht', () => {
  it('Glashütte: Struktur, Produkt und Text in einer Liste, Belege nie leer', () => {
    const lv = demoLv(GLASHUETTE);
    const r = qualityCheck({ positions: lv.positions, titles: lv.titles });
    const sources = new Set(r.befunde.map((b) => b.quelle));
    expect([...sources].sort()).toEqual(['produkt', 'struktur', 'text']);
    expect(r.befunde.some((b) => b.check === 'ozDoppelt')).toBe(true);
    expect(r.befunde.some((b) => b.check === 'nameOhneGleichwertig')).toBe(true);
    for (const b of r.befunde) expect(b.evidence.length).toBeGreaterThan(0);
  });

  it('ran und notRun sind getrennt und nennen ihre Quelle', () => {
    const lv = demoLv(NORDTOR);
    const r = qualityCheck({ positions: lv.positions, titles: lv.titles });
    const ran = new Set(r.ran.map((x) => `${x.quelle}:${x.check}`));
    for (const n of r.notRun) expect(ran.has(`${n.quelle}:${n.check}`)).toBe(false);
    expect(r.notRun.find((n) => n.check === 'nebenleistungFehlt')?.grund).toBe(
      'nicht geprüft: keine Liste',
    );
    expect(r.notRun.find((n) => n.check === 'normUnbekannt')?.quelle).toBe('norm');
    expect(r.zusammenfassung).toMatch(/Prüfungen nicht ausgeführt$/);
  });

  it('ändert nichts an den Positionen und sagt nie „falsch"', () => {
    const lv = demoLv(GLASHUETTE);
    const previous = JSON.stringify(lv.positions);
    const r = qualityCheck({ positions: lv.positions, titles: lv.titles });
    expect(JSON.stringify(lv.positions)).toBe(previous);
    for (const b of r.befunde) expect(`${b.text} ${b.hint}`).not.toMatch(/\bfalsch\b/i);
  });
});
