import { generateInto, nextHistoryId, quantityBreakdownCsv, setOverride } from '@lv-studio/core';
import {
  DEMO_MAPPING,
  DEMO_PROJECT_NAME,
  defaultPrices,
  defaultRules,
  defaultTemplates,
  demoTableV1,
  generate,
  parseRooms,
} from '@lv-studio/flaechen';
import { exportGaeb, gaebFileName, importGaeb } from '@lv-studio/gaeb';
import { netTotal, parseDe, quantityOf, round2 } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * Golden tests for the exports: demo room list → LV → GAEB X83/X81/X82 and back.
 *
 * These check structure, totals and the round trip. Schema validity is checked
 * against the official GAEB XSD 3.3 (2021-05) outside the test run — the XSD is
 * not in the repository (docs/was-geprueft-ist.md); the golden files below are
 * the output that check passed (X81 against `GAEB_DA_XML_81_3.3_2021-05.xsd`). No AVA has read them yet.
 */

const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const result = generate({
  rooms,
  rules: defaultRules(),
  prices: defaultPrices(),
  templates: defaultTemplates(),
});
const lv = generateInto(result, { moduleKey: 'flaechen' });

const baseOptions = {
  projectName: DEMO_PROJECT_NAME,
  version: '3.3' as const,
  date: '2026-10-28',
};

describe('GAEB X83 export', () => {
  const x83 = exportGaeb(lv.positions, lv.titles, { ...baseOptions, phase: '83' });

  it('declares the DA83 namespace and the exchange phase', () => {
    expect(x83.xml).toContain('xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"');
    expect(x83.xml).toContain('<DP>83</DP>');
    expect(x83.xml).toContain('<ProgSystem>LV-Studio</ProgSystem>');
  });

  it('writes one BoQCtgy per Gliederungspunkt (its own part of the key) and one Item per position', () => {
    for (const title of lv.titles) {
      expect(x83.xml).toMatch(
        new RegExp(
          `<BoQCtgy RNoPart="${title.key.split('.').at(-1)}" ID="C\\d+"><LblTx><p><span>${title.name}</span></p></LblTx>`,
        ),
      );
    }
    const items = x83.xml.match(/<Item RNoPart=/g) ?? [];
    expect(items).toHaveLength(lv.positions.length);
  });

  it('carries no prices', () => {
    expect(x83.xml).not.toContain('<UP>');
  });

  it('writes quantities with three decimals, as GAEB expects', () => {
    expect(x83.xml).toMatch(/<Qty>\d+\.\d{3}<\/Qty>/);
  });

  it('keeps the quantity of every position', () => {
    const quantities = [...x83.xml.matchAll(/<Qty>([\d.]+)<\/Qty>/g)].map((m) => Number(m[1]));
    expect(quantities).toEqual(lv.positions.map((p) => round2(quantityOf(p))));
  });

  it('is well-formed XML', () => {
    // Re-reading with the importer's parser would hide a structural error, so
    // check the tag balance directly.
    const open = (x83.xml.match(/<(?!\?|\/)[A-Za-z]/g) ?? []).length;
    const close = (x83.xml.match(/<\/[A-Za-z]/g) ?? []).length;
    const selfClosing = (x83.xml.match(/\/>/g) ?? []).length;
    expect(open - selfClosing).toBe(close);
  });

  it('writes what the schema requires: VersDate, Date, unique IDs, LblBoQ, one BoQBkdn per level', () => {
    expect(x83.xml).toContain(
      '<GAEBInfo><Version>3.3</Version><VersDate>2021-05</VersDate><Date>2026-10-28</Date>',
    );
    expect(x83.xml).toContain(`<LblBoQ>${DEMO_PROJECT_NAME}</LblBoQ><OutlCompl>AllTxt</OutlCompl>`);
    expect(x83.xml.match(/<BoQBkdn>/g)).toHaveLength(3);
    const ids = [...x83.xml.matchAll(/ ID="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(x83.xml).not.toMatch(/<LblTx>[^<]/);
  });

  it('cuts a name longer than 20 characters for BoQInfo/Name and says so', () => {
    const lang = exportGaeb(lv.positions, lv.titles, {
      ...baseOptions,
      projectName: 'Bürohaus Lindenhof, 2. Bauabschnitt',
      phase: '83',
    });
    expect(lang.xml).toContain('<Name>Bürohaus Lindenhof, </Name>');
    expect(lang.xml).toContain('<LblBoQ>Bürohaus Lindenhof, 2. Bauabschnitt</LblBoQ>');
    expect(lang.warnings.join(' ')).toMatch(/mehr als 20 Zeichen/);
    expect(importGaeb(lang.xml, 'x.X83').projectName).toBe('Bürohaus Lindenhof, 2. Bauabschnitt');
  });

  it('writes a missing quantity as no <Qty> at all, never as 0, and reports it', () => {
    const [erste, ...rest] = lv.positions as [(typeof lv.positions)[number]];
    const ohne = exportGaeb([{ ...erste, quantityMissing: true }, ...rest], lv.titles, {
      ...baseOptions,
      phase: '83',
    });
    expect(ohne.xml.match(/<Qty>/g)).toHaveLength(lv.positions.length - 1);
    expect(ohne.warnings.join(' ')).toMatch(/ohne Menge werden ohne <Qty> exportiert/);
  });

  it('names the file after the project', () => {
    expect(gaebFileName(DEMO_PROJECT_NAME, '83')).toBe('Bürohaus_Lindenhof_LV.X83');
  });

  it('matches the stored golden file', () => {
    expect(x83.xml).toMatchSnapshot();
  });
});

describe('GAEB X81 export (Leistungsbeschreibung)', () => {
  const x81 = exportGaeb(lv.positions, lv.titles, { ...baseOptions, phase: '81' });
  const x83 = exportGaeb(lv.positions, lv.titles, { ...baseOptions, phase: '83' });

  it('declares the DA81 namespace and DP 81', () => {
    expect(x81.xml).toContain('xmlns="http://www.gaeb.de/GAEB_DA_XML/DA81/3.3"');
    expect(x81.xml).toContain('<DP>81</DP>');
  });

  it('carries no prices, even where the LV has them', () => {
    expect(lv.positions.some((p) => p.unitPrice != null)).toBe(true);
    expect(x81.xml).not.toContain('<UP>');
    expect(x81.xml).not.toContain('<IT>');
  });

  it('is the X83 file apart from namespace and DP — one code path, no copy', () => {
    expect(x81.xml.replace('/DA81/', '/DA83/').replace('<DP>81</DP>', '<DP>83</DP>')).toBe(x83.xml);
    expect(x81.warnings).toEqual(x83.warnings);
  });

  it('names the file .X81', () => {
    expect(gaebFileName(DEMO_PROJECT_NAME, '81')).toBe('Bürohaus_Lindenhof_LV.X81');
  });

  it('reads back like an X83: phase 81, every position, no prices', () => {
    const back = importGaeb(x81.xml, 'Lindenhof_LV.X81');
    expect(back.phase).toBe('81');
    expect(back.positions).toHaveLength(lv.positions.length);
    expect(back.positions.every((p) => p.unitPrice === null)).toBe(true);
    expect(back.positions.map((p) => p.oz)).toEqual(lv.positions.map((p) => p.oz));
  });

  it('matches the stored golden file', () => {
    expect(x81.xml).toMatchSnapshot();
  });
});

describe('GAEB X82 export', () => {
  const x82 = exportGaeb(lv.positions, lv.titles, { ...baseOptions, phase: '82' });

  it('declares DA82 and carries unit prices', () => {
    expect(x82.xml).toContain('/DA82/3.3');
    expect(x82.xml).toContain('<DP>82</DP>');
    expect(x82.xml).toContain('<UP>28.50</UP>');
  });

  it('omits the price where there is none instead of writing 0,00', () => {
    const priceless = lv.positions.filter((p) => p.unitPrice == null);
    const prices = (x82.xml.match(/<UP>/g) ?? []).length;
    expect(prices).toBe(lv.positions.length - priceless.length);
  });

  it('sums to the LV net total', () => {
    const items = [
      ...x82.xml.matchAll(/<Qty>([\d.]+)<\/Qty><QU>[^<]*<\/QU>(<UP>([\d.]+)<\/UP>)?/g),
    ];
    const total = round2(
      items.reduce((sum, m) => sum + (m[3] ? Number(m[1]) * Number(m[3]) : 0), 0),
    );
    // Item-level rounding differs from the LV's per-position rounding by cents.
    expect(Math.abs(total - netTotal(lv.positions))).toBeLessThan(0.5);
  });

  it('matches the stored golden file', () => {
    expect(x82.xml).toMatchSnapshot();
  });
});

describe('export reflects manual values', () => {
  it('writes the manual quantity, not the generated one', () => {
    const target = lv.positions.find((p) => p.key === 'flaechen:carpet');
    if (!target) throw new Error('fixture missing');
    const { position } = setOverride(
      target,
      'quantity',
      123.45,
      'Aufmaß',
      '2026-10-10T09:00:00.000Z',
      nextHistoryId([]),
    );
    const positions = lv.positions.map((p) => (p.key === target.key ? position : p));
    const xml = exportGaeb(positions, lv.titles, { ...baseOptions, phase: '83' }).xml;
    expect(xml).toContain('<Qty>123.450</Qty>');
  });
});

describe('export skips removed positions', () => {
  it('leaves an "entfallen" position out of the file but keeps it in the LV', () => {
    const positions = lv.positions.map((p, i) =>
      i === 0 ? { ...p, flags: { isRemoved: true } } : p,
    );
    const out = exportGaeb(positions, lv.titles, { ...baseOptions, phase: '83' });
    expect(out.positionCount).toBe(lv.positions.length - 1);
    expect(out.xml).not.toContain(positions[0]!.source.shortText);
  });
});

describe('source references', () => {
  it('appends the contributing rooms to the long text when asked', () => {
    const xml = exportGaeb(lv.positions, lv.titles, {
      ...baseOptions,
      phase: '83',
      includeSourceReferences: true,
    }).xml;
    expect(xml).toContain('Quelle: Räume 0.01');
  });
});

describe('GAEB round trip', () => {
  const x82 = exportGaeb(lv.positions, lv.titles, { ...baseOptions, phase: '82' });
  const back = importGaeb(x82.xml, 'Lindenhof_LV.X82');

  it('reads back the phase, the titles and every position', () => {
    expect(back.phase).toBe('82');
    expect(back.titles.map((t) => t.key)).toEqual(lv.titles.map((t) => t.key));
    expect(back.positions).toHaveLength(lv.positions.length);
  });

  it('preserves OZ, quantity, unit, price and texts', () => {
    for (const [i, position] of back.positions.entries()) {
      const original = lv.positions[i]!;
      expect(position.oz).toBe(original.oz);
      expect(position.unit).toBe(original.unit);
      expect(position.source.quantity).toBeCloseTo(quantityOf(original), 2);
      expect(position.unitPrice).toBe(original.unitPrice);
      expect(position.source.shortText).toBe(original.source.shortText);
    }
  });

  it('marks imported positions as manual, since they have no traceable source', () => {
    expect(back.positions.every((p) => p.manual === true)).toBe(true);
    expect(back.positions.every((p) => p.contributions.length === 0)).toBe(true);
  });

  it('refuses a phase it does not support', () => {
    const x84 = x82.xml.replace('DA82', 'DA84').replace('<DP>82</DP>', '<DP>84</DP>');
    expect(() => importGaeb(x84, 'x.x84')).toThrow(/Nur X81, X82 und X83/);
  });

  it('reads an X81 that carries prices without them (the 81 schema allows <UP>)', () => {
    const x81 = x82.xml.replace('DA82', 'DA81').replace('<DP>82</DP>', '<DP>81</DP>');
    const gelesen = importGaeb(x81, 'x.X81');
    expect(gelesen.phase).toBe('81');
    expect(gelesen.positions.every((p) => p.unitPrice === null)).toBe(true);
  });

  it('refuses a file without positions', () => {
    expect(() => importGaeb('<GAEB><Award><DP>83</DP><BoQ/></Award></GAEB>', 'x.x83')).toThrow(
      /keine Positionen/,
    );
  });

  it('reads an item text that is nested the way other AVA systems write it', () => {
    const nested = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3">
 <GAEBInfo><Version>3.3</Version></GAEBInfo>
 <PrjInfo><NamePrj>Sporthalle Nord</NamePrj></PrjInfo>
 <Award><DP>83</DP><BoQ><BoQBody>
  <BoQCtgy RNoPart="02"><LblTx>Putzarbeiten</LblTx><BoQBody><Itemlist>
   <Item RNoPart="0010"><Qty>412.500</Qty><QU>m²</QU>
    <Description><CompleteText>
     <OutlineText><OutlTxt><TextOutlTxt><p><span>Kalkzementputz Wand, Q2</span></p></TextOutlTxt></OutlTxt></OutlineText>
     <DetailTxt><Text><p><span>Einlagiger Kalkzementputz, Q2.</span></p></Text></DetailTxt>
    </CompleteText></Description>
   </Item>
  </Itemlist></BoQBody></BoQCtgy>
 </BoQBody></BoQ></Award>
</GAEB>`;
    const imported = importGaeb(nested, 'Sporthalle_Nord_LV.X83');
    expect(imported.projectName).toBe('Sporthalle Nord');
    // No category around the title: the OZ has no lot, and none is made up (gbn/23, KA4.2).
    expect(imported.positions[0]?.oz).toBe('02.0010');
    expect(imported.positions[0]?.title).toBe('02');
  });

  it('takes the lot from the outer category, so a lot-6 LV keeps its OZ', () => {
    const los6 = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.2">
 <Award><DP>83</DP><BoQ><BoQBody>
  <BoQCtgy RNoPart="6"><LblTx>Lüftungsarbeiten</LblTx><BoQBody>
   <BoQCtgy RNoPart="01"><LblTx>Luftverteilung</LblTx><BoQBody><Itemlist>
    <Item RNoPart="0010"><Qty>616.000</Qty><QU>m</QU>
     <Description><OutlineText><OutlTxt><TextOutlTxt><p><span>Luftkanal 800 x 400 mm</span></p></TextOutlTxt></OutlTxt></OutlineText></Description>
    </Item>
   </Itemlist></BoQBody></BoQCtgy>
  </BoQBody></BoQCtgy>
 </BoQBody></BoQ></Award>
</GAEB>`;
    const imported = importGaeb(los6, 'Buerohaus_Los6_Lueftung_LV.X83');
    expect(imported.positions.map((p) => p.oz)).toEqual(['6.01.0010']);
    // What was the lot is the level-1 Gliederungspunkt, with the name the file gives it.
    expect(imported.titles).toEqual([
      { key: '6', name: 'Lüftungsarbeiten' },
      { key: '6.01', name: 'Luftverteilung' },
    ]);
  });

  it('round-trips an LV of lot 2 with its OZ unchanged', () => {
    const to2 = (key: string) => key.replace(/^1(\.|$)/, '2$1');
    const los2 = lv.positions.map((p) => ({ ...p, oz: to2(p.oz), title: to2(p.title) }));
    const titles2 = lv.titles.map((t) => ({ ...t, key: to2(t.key) }));
    const xml = exportGaeb(los2, titles2, { ...baseOptions, phase: '83' }).xml;
    const zurueck = importGaeb(xml, 'Lindenhof_Los2_LV.X83');
    expect(zurueck.positions.map((p) => p.oz)).toEqual(los2.map((p) => p.oz));
  });

  it('nested the way other AVA systems write it, keeps the text', () => {
    const nested = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3">
 <Award><DP>83</DP><BoQ><BoQBody>
  <BoQCtgy RNoPart="02"><LblTx>Putzarbeiten</LblTx><BoQBody><Itemlist>
   <Item RNoPart="0010"><Qty>412.500</Qty><QU>m²</QU>
    <Description><CompleteText>
     <OutlineText><OutlTxt><TextOutlTxt><p><span>Kalkzementputz Wand, Q2</span></p></TextOutlTxt></OutlTxt></OutlineText>
    </CompleteText></Description>
   </Item>
  </Itemlist></BoQBody></BoQCtgy>
 </BoQBody></BoQ></Award>
</GAEB>`;
    const imported = importGaeb(nested, 'Sporthalle_Nord_LV.X83');
    expect(imported.positions[0]).toMatchObject({
      oz: '02.0010',
      unit: 'm²',
      source: { shortText: 'Kalkzementputz Wand, Q2', quantity: 412.5 },
    });
  });
});

describe('quantity breakdown CSV', () => {
  const csv = quantityBreakdownCsv(lv.positions);

  it('starts with a BOM and a semicolon header, so German Excel opens it', () => {
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv.replace(/^﻿/, '').split('\r\n')[0]).toBe(
      'OZ;Kurztext;Raum/Tür;Bezug;Bezeichnung;Geschoss;Rechenweg;Basis;Abzug;Menge;Einheit',
    );
  });

  it('has one row per contributing room plus a sum row per position', () => {
    const rows = csv.trimEnd().split('\r\n').slice(1);
    const contributions = lv.positions.reduce((n, p) => n + p.contributions.length, 0);
    expect(rows).toHaveLength(contributions + lv.positions.length);
  });

  it('adds up to the position quantity', () => {
    const rows = csv.trimEnd().split('\r\n').slice(1);
    const carpet = lv.positions.find((p) => p.key === 'flaechen:carpet')!;
    const carpetRows = rows.filter((r) => r.startsWith(`${carpet.oz};`) && !r.includes('— Summe'));
    // Column 9; the `Bezug` column says whether the row is about a room or a
    // door.
    const sum = round2(carpetRows.reduce((s, r) => s + (parseDe(r.split(';')[9] ?? '') ?? 0), 0));
    expect(sum).toBe(quantityOf(carpet));
  });

  it('says what each row is about, so rooms and doors cannot be confused', () => {
    const rows = csv.trimEnd().split('\r\n').slice(1);
    const subjects = new Set(rows.map((row) => row.split(';')[3]));
    expect(subjects).toContain('Raum');
  });

  it('has no component columns for a room list, and adds them when a row names one (gbn/13)', () => {
    expect(csv.split('\r\n')[0]).not.toMatch(/Bauteil-ID/);
    const [erste, ...rest] = lv.positions;
    const c = erste!.contributions[0]!;
    const mit = quantityBreakdownCsv([
      { ...erste!, contributions: [{ ...c, elementId: 'GUID-1', section: 'BA2' }] },
      ...rest,
    ]);
    const [kopf, zeile] = mit.replace(/^﻿/, '').split('\r\n');
    expect(kopf).toMatch(/;Bauteil-ID;Bauabschnitt$/);
    expect(zeile).toMatch(/;GUID-1;BA2$/);
  });

  it('quotes a field that contains a semicolon', () => {
    expect(csv).not.toMatch(/;[^";\r\n]*;[^";\r\n]*;.*Öffnungen über 2,50 m²[^"]/);
  });
});
