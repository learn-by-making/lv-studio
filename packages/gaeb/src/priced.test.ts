import type { Position, Title } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { checkGaebStructure } from './check.js';
import { exportGaeb } from './export.js';
import { importGaeb } from './import.js';
import { exportGaebPriced, type GaebParty } from './priced.js';

const pos = (oz: string, quantity: number | null, unit: string, unitPrice: number | null): Position => ({
  key: `k:${oz}`,
  oz,
  title: oz.split('.').slice(0, -1).join('.'),
  unit,
  source: { shortText: `Kurztext ${oz}`, longText: `Langtext ${oz}`, quantity: quantity ?? 0 },
  unitPrice,
  contributions: [],
  skipped: [],
  formula: '',
  overrides: {},
  unlocked: {},
  conflicts: {},
  changes: {},
  flags: {},
  ...(quantity === null ? { quantityMissing: true } : {}),
});

const TITLES: Title[] = [
  { key: '1', name: 'Ausbau' },
  { key: '1.01', name: 'Bodenbeläge' },
  { key: '1.02', name: 'Sockel' },
];
const LV = [pos('1.01.0010', 120.5, 'm²', 41.2), pos('1.01.0020', null, 'St', 38), pos('1.02.0010', 80, 'm', null)];
const P: GaebParty = { address: { name: 'Firma (fiktiv)', street: 'Weg 1', postCode: '12345', city: 'Stadt' }, countryType: 'EEA' };
const x84 = () => exportGaebPriced(LV, TITLES, { phase: '84', version: '3.3', projectName: 'Test', bidder: P, date: '2026-11-08' });
const x86 = () =>
  exportGaebPriced(LV, TITLES, { phase: '86', version: '3.3', projectName: 'Test', owner: P, contractor: P, site: { address: P.address }, date: '2026-11-08' });

describe('exportGaebPriced (X84, X86)', () => {
  it('writes X84 with prices and totals, no unit and no text; missing price and quantity stay missing', () => {
    const r = x84();
    expect(checkGaebStructure(r.xml).errors).toEqual([]);
    expect(r.xml).toContain('<Item RNoPart="0010" ID="I3"><Qty>120.500</Qty><UP>41.20</UP><IT>4964.60</IT></Item>');
    expect(r.xml).toContain('<Item RNoPart="0020" ID="I4"><UP>38.00</UP></Item>');
    expect(r.xml).toContain('<Item RNoPart="0010" ID="I6"><Qty>80.000</Qty></Item>');
    expect(r.xml).toContain('<Totals><Total>4964.60</Total></Totals>');
    expect(r.xml).not.toMatch(/<QU>|<OutlineText>|<LblTx>|<LblBoQ>/);
    expect(r.warnings.join(' ')).toMatch(/ohne Einheitspreis.*1\.02\.0010/);
    expect(r.warnings.join(' ')).toMatch(/ohne Menge.*1\.01\.0020/);
  });

  it('writes X86 with OWN, CTR, CnstSite and the X83 items plus prices; it reads back like X82', () => {
    const r = x86();
    expect(checkGaebStructure(r.xml).errors).toEqual([]);
    expect(r.xml).toMatch(/<OWN>.*<\/OWN>\n<CTR>.*<\/CTR>\n<CnstSite>/);
    const back = importGaeb(r.xml.replace(/DA86/g, 'DA82').replace('<DP>86</DP>', '<DP>82</DP>'), 'a.X82');
    expect(back.positions.map((p) => [p.oz, p.unit, p.source.shortText, p.unitPrice])).toEqual(
      LV.map((p) => [p.oz, p.unit, p.source.shortText, p.unitPrice]),
    );
    expect(back.missingQuantity).toEqual(['import:1.01.0020']);
  });
});

describe('checkGaebStructure', () => {
  it('finds what the XSD would refuse in the parts our writers use', () => {
    const errors = (xml: string) => checkGaebStructure(xml).errors.join(' | ');
    expect(errors(x84().xml.replace('<UP>41.20</UP>', '<QU>m²</QU><UP>41.20</UP>'))).toMatch(/QU gibt es in X84 nicht/);
    expect(errors(x84().xml.replace('<Totals><Total>4964.60</Total></Totals>', ''))).toMatch(/Totals fehlt/);
    expect(errors(x86().xml.replace(/<CnstSite>.*<\/CnstSite>/, ''))).toMatch(/CnstSite fehlt/);
    expect(errors(x86().xml.replace('ID="I4"', 'ID="I3"'))).toMatch(/ID I3 doppelt/);
    const x83 = exportGaeb(LV, TITLES, { projectName: 'Test', phase: '83', version: '3.3', date: '2026-11-08' }).xml;
    expect(errors(x83)).toBe('');
    expect(errors(x83.replace('<QU>m²</QU>', '<QU>m²·Wo</QU>'))).toMatch(/länger als 4/);
    expect(errors(x83.replace('<QU>m²</QU>', '<QU>m²</QU><UP>1.00</UP>'))).toMatch(/Preis in X83/);
    expect(errors(x83.replace('<p><span>Kurztext 1.01.0010</span></p>', 'Kurztext'))).toMatch(/Text ohne <p>/);
    expect(errors(x83.replace('<VersDate>2021-05</VersDate>', '<VersDate>2013-10</VersDate>'))).toMatch(/VersDate/);
    // The Fachdokumentation's rule beside the XSD: no Qty without QtyTBD or LumpSumItem.
    expect(checkGaebStructure(x83).ruleNotes).toEqual([expect.stringMatching(/^Item 1\.01\.0020: ohne Qty/)]);
  });
});
