import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import { sheetToTable, tableToCsv, tableToXlsx } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  comparisonTable,
  type CostCalculation,
  costGroupTable,
  costCheck,
  costCalculationFromFile,
  readCostCalculation,
  type Lv,
  type CostLvPosition,
  lvFromImport,
  withoutCostGroupTable,
  matchingTrades,
  defaultRules,
  assign,
  proposeAssignment,
  summaryPerTrade,
} from './index.js';

const EXAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');

function kb(lines: string[][]): CostCalculation {
  const r = sheetToTable([['KG', 'Bezeichnung', 'Gewerk', 'Betrag netto [€]'], ...lines], 'KB', {
    kopfzeile: 0,
  });
  if (!r.ok) throw new Error(r.fehler);
  return readCostCalculation(r.ergebnis);
}

let n = 0;
function pos(part: Partial<CostLvPosition>): CostLvPosition {
  n += 1;
  return {
    key: `p${n}`,
    oz: `1.01.${String(n * 10).padStart(4, '0')}`,
    kurztext: 'Position',
    einheit: 'm²',
    menge: 10,
    ep: 10,
    titel: '01',
    titelName: 'Titel',
    ...part,
  };
}

const KB = () =>
  kb([
    ['352', 'Beläge', 'Bodenbelag', '1000'],
    ['345', 'Innenwandbekleidungen', 'Maler', '500'],
    ['342', 'Trockenbauwände', 'Trockenbau', '2000'],
  ]);

describe('Zuordnung', () => {
  it('resolves position field before position, title and LV entries; planner before proposal', () => {
    const lv: Lv = {
      name: 'LV Boden',
      gewerk: null,
      positionen: [pos({ key: 'a', kg: '352' }), pos({ key: 'b' }), pos({ key: 'c', titel: '02' })],
    };
    const z = assign(
      [lv],
      [
        {
          ebene: 'lv',
          lv: 'LV Boden',
          schluessel: '',
          kg: '350',
          gewerk: 'Bodenbelag',
          herkunft: 'vorschlag',
        },
        {
          ebene: 'titel',
          lv: 'LV Boden',
          schluessel: '01',
          kg: '352',
          gewerk: null,
          herkunft: 'vorschlag',
        },
        {
          ebene: 'titel',
          lv: 'LV Boden',
          schluessel: '01',
          kg: '353',
          gewerk: null,
          herkunft: 'planer',
        },
        {
          ebene: 'position',
          lv: 'LV Boden',
          schluessel: 'a',
          kg: '999',
          gewerk: null,
          herkunft: 'planer',
        },
      ],
    );
    const [a, b, c] = z.positionen;
    expect(a?.kg).toBe('352');
    expect(a?.kgAus?.ebene).toBe('feld');
    expect(b?.kg).toBe('353');
    expect(b?.kgAus).toEqual({ ebene: 'titel', herkunft: 'planer' });
    expect(c?.kg).toBe('350');
    expect(c?.kgAus).toEqual({ ebene: 'lv', herkunft: 'vorschlag' });
    expect(b?.gewerk).toBe('Bodenbelag');
  });

  it('lists positions without KG and never books them anywhere', () => {
    const lv: Lv = { name: 'X', gewerk: null, positionen: [pos({ oz: '1.01.0010' })] };
    const z = assign([lv], []);
    expect(z.ohneKg.map((p) => p.position.oz)).toEqual(['1.01.0010']);
    const a = costCheck(KB(), z);
    expect(a.kg.every((r) => r.lv.positionen === 0)).toBe(true);
    expect(a.ohneKg).toHaveLength(1);
  });

  it('reports assigned KG and Gewerke the KB does not know', () => {
    const lv: Lv = { name: 'X', gewerk: null, positionen: [pos({ kg: '361', gewerk: 'Dach' })] };
    const z = assign([lv], [], KB());
    expect(z.bericht.map((m) => m.text).join(' ')).toMatch(/361.*„Dach“/s);
  });

  it('matches Gewerk names by words and word starts, and leaves ambiguity to the planner', () => {
    const kbNames = ['Trockenbau', 'Elektro', 'Elektro Schwachstrom', 'Heizung, Lüftung, Sanitär'];
    expect(matchingTrades('Trockenbauarbeiten', kbNames)).toEqual(['Trockenbau']);
    expect(matchingTrades('Elektro', kbNames)).toEqual(['Elektro']);
    expect(matchingTrades('Sanitär', kbNames)).toEqual(['Heizung, Lüftung, Sanitär']);
    expect(matchingTrades('Elektroarbeiten', kbNames)).toEqual([
      'Elektro',
      'Elektro Schwachstrom',
    ]);
    expect(matchingTrades('Gerüst', kbNames)).toEqual([]);
  });

  it('proposes per LV by Gewerk name, marked „Vorschlag", with the KG when the Gewerk has one', () => {
    const lvs: Lv[] = [
      { name: 'LV Trockenbauarbeiten', gewerk: 'Trockenbauarbeiten', positionen: [pos({})] },
      {
        name: 'LV Ausbau',
        gewerk: null,
        positionen: [
          pos({ titel: '01', titelName: 'Malerarbeiten' }),
          pos({ titel: '02', titelName: 'Sonstiges' }),
        ],
      },
    ];
    const v = proposeAssignment(lvs, KB());
    expect(v.eintraege).toHaveLength(2);
    expect(v.eintraege[0]).toMatchObject({
      ebene: 'lv',
      kg: '342',
      gewerk: 'Trockenbau',
      herkunft: 'vorschlag',
    });
    expect(v.eintraege[0]?.grund).toContain('Vorschlag');
    expect(v.eintraege[1]).toMatchObject({
      ebene: 'titel',
      schluessel: '01',
      gewerk: 'Maler',
      kg: '345',
    });
  });

  it('leaves the KG open when the Gewerk spans several groups', () => {
    const k = kb([
      ['352', 'Beläge', 'Bodenbelag', '1000'],
      ['325', 'Beläge Bodenplatte', 'Bodenbelag', '500'],
    ]);
    const v = proposeAssignment(
      [{ name: 'Bodenbelag', gewerk: 'Bodenbelag', positionen: [] }],
      k,
    );
    expect(v.eintraege[0]?.kg).toBeNull();
    expect(v.eintraege[0]?.grund).toContain('KG offen');
  });
});

describe('Kostenabgleich', () => {
  const assignment = (positionList: CostLvPosition[]) =>
    assign([{ name: 'LV', gewerk: null, positionen: positionList }], []);

  it('compares per KG through the hierarchy and per Gewerk', () => {
    const a = costCheck(
      KB(),
      assignment([
        pos({ kg: '352', gewerk: 'Bodenbelag', menge: 100, ep: 10.5 }), // 1050
        pos({ kg: '342', gewerk: 'Trockenbau', menge: 100, ep: 20 }), // 2000
      ]),
    );
    const k352 = a.kg.find((z) => z.schluessel === '352');
    expect(k352).toMatchObject({ kb: 1000, differenz: 50, differenzProzent: 5, status: 'im-band' });
    const k300 = a.kg.find((z) => z.schluessel === '300');
    expect(k300?.lv.summe).toBe(3050);
    expect(k300?.kb).toBe(3500);
    expect(a.gewerke.find((z) => z.schluessel === 'Trockenbau')?.status).toBe('im-band');
  });

  it('flags „auffällig" outside the vorbelegt band, with evidence', () => {
    const a = costCheck(
      KB(),
      assignment([pos({ kg: '352', gewerk: 'Bodenbelag', menge: 100, ep: 12 })]),
    );
    const z = a.gewerke.find((r) => r.schluessel === 'Bodenbelag');
    expect(z?.status).toBe('auffaellig');
    expect(z?.differenzProzent).toBe(20);
    const b = a.befunde.find((x) => x.ort === 'gewerk:Bodenbelag');
    expect(b?.schwere).toBe('auffaellig');
    expect(b?.belege.find((x) => x.label === 'Toleranz')?.value).toBe(
      '10 % (default)',
    );
    expect(b?.belege.length).toBeGreaterThan(0);
  });

  it('never prices a position without EP as 0: the sum is marked incomplete and not judged', () => {
    const a = costCheck(
      KB(),
      assignment([
        pos({ kg: '352', gewerk: 'Bodenbelag', menge: 50, ep: 10 }),
        pos({ kg: '352', gewerk: 'Bodenbelag', menge: 50, ep: null }),
      ]),
    );
    const z = a.gewerke.find((r) => r.schluessel === 'Bodenbelag');
    expect(z?.lv).toMatchObject({ summe: 500, ohnePreis: 1, vollstaendig: false });
    expect(z?.status).toBe('nicht-geprueft');
    expect(z?.grund).toBe('1 ohne Preis — Summe unvollständig');
    expect(a.befunde.find((b) => b.ort === 'gewerk:Bodenbelag')).toBeUndefined();
  });

  it('is still „auffällig" when the incomplete sum is already above the band', () => {
    const a = costCheck(
      KB(),
      assignment([
        pos({ kg: '352', gewerk: 'Bodenbelag', menge: 100, ep: 15 }),
        pos({ kg: '352', gewerk: 'Bodenbelag', menge: null, ep: 10 }),
      ]),
    );
    const z = a.gewerke.find((r) => r.schluessel === 'Bodenbelag');
    expect(z?.status).toBe('auffaellig');
    expect(z?.grund).toContain('1 ohne Menge');
  });

  it('applies no band when the planner cleared it, and says so', () => {
    const rules = defaultRules();
    rules.toleranzProzent.value = null;
    const a = costCheck(
      KB(),
      assignment([pos({ kg: '352', gewerk: 'Bodenbelag', menge: 100, ep: 50 })]),
      rules,
    );
    expect(a.befunde).toEqual([]);
    expect(a.nichtGeprueft.some((x) => x.grund.includes('Toleranz nicht gesetzt'))).toBe(true);
  });

  it('counts positions that sit on a proposal', () => {
    const lv: Lv = {
      name: 'Trockenbau',
      gewerk: 'Trockenbau',
      positionen: [pos({ menge: 100, ep: 30 })],
    };
    const k = KB();
    const v = proposeAssignment([lv], k);
    const a = costCheck(k, assign([lv], v.eintraege, k));
    const z = a.gewerke.find((r) => r.schluessel === 'Trockenbau');
    expect(z?.lv.vorschlag).toBe(1);
    expect(z?.status).toBe('auffaellig'); // 3000 vs 2000
    expect(a.befunde.find((b) => b.ort === 'gewerk:Trockenbau')?.belege.at(-1)?.value).toContain(
      'nur per Vorschlag',
    );
  });

  it('demo: Nordtor offer (X84 read as priced LV) against the Kranhafen Trockenbau line', async () => {
    const xml = readFileSync(
      join(EXAMPLES, 'feuerwache-nordtor/02_Angebot_Hanseklar_Trockenbau_Nordtor.X84'),
      'utf8',
    )
      .replace('DA84', 'DA82')
      .replace('<DP>84</DP>', '<DP>82</DP>');
    const lv = lvFromImport(importGaeb(xml, 'Angebot.X82'), 'Trockenbauarbeiten');
    const r = await costCalculationFromFile(
      new Uint8Array(
        readFileSync(
          join(EXAMPLES, 'kulturspeicher-kranhafen/05_Kostenberechnung_Kranhafen.xlsx'),
        ),
      ),
      'kb.xlsx',
    );
    if (!r.ok) throw new Error(r.fehler);
    const v = proposeAssignment([lv], r.ergebnis);
    const a = costCheck(r.ergebnis, assign([lv], v.eintraege, r.ergebnis));
    const z = a.gewerke.find((x) => x.schluessel === 'Trockenbau');
    expect(z?.lv.summe).toBe(172_704.91);
    expect(z?.kb).toBe(254_800);
    expect(z?.differenzProzent).toBe(-32.22);
    expect(z?.status).toBe('auffaellig');
    const sentence = summaryPerTrade(a).find((s) => s.startsWith('Trockenbau'));
    expect(sentence).toContain('15 Position(en) nur per Vorschlag zugeordnet');
    expect(sentence).toContain('auffällig');
  });
});

describe('Ausgabe', () => {
  it('writes KG, Abgleich and ohne-KG tables that convert to XLSX and CSV with empty cells for missing values', () => {
    const k = KB();
    const a = costCheck(
      k,
      assign(
        [
          {
            name: 'LV',
            gewerk: null,
            positionen: [pos({ kg: '352', gewerk: 'Bodenbelag', ep: null }), pos({})],
          },
        ],
        [],
      ),
    );
    const tables = [
      costGroupTable(k),
      comparisonTable(a, 'kg'),
      comparisonTable(a, 'gewerk'),
      withoutCostGroupTable(a),
    ];
    const x = tableToXlsx(tables);
    expect(x.ok).toBe(true);
    const csv = tableToCsv(comparisonTable(a, 'gewerk'));
    if (!csv.ok) throw new Error(csv.fehler);
    const line = csv.ergebnis.text.split(/\r?\n/).find((l) => l.startsWith('Bodenbelag'));
    expect(line).toContain('nicht geprüft');
    expect(line).toContain('1 ohne Preis');
    // LV sum 0 € from zero priced positions is shown, the KB amount too; nothing invented.
    expect(withoutCostGroupTable(a).zeilen).toHaveLength(1);
  });

  it('summarises per Gewerk in one sentence each', () => {
    const k = KB();
    const a = costCheck(
      k,
      assign(
        [
          {
            name: 'LV',
            gewerk: null,
            positionen: [pos({ kg: '345', gewerk: 'Maler', menge: 10, ep: 50 })],
          },
        ],
        [],
      ),
    );
    const s = summaryPerTrade(a);
    expect(s).toHaveLength(3);
    expect(s.find((x) => x.startsWith('Maler'))).toBe(
      'Maler: Kostenberechnung 500,00 €, LV 500,00 € aus 1 Position(en), Differenz 0,00 € (0,00 %) — im Band (innerhalb ±10 %).',
    );
    expect(s.find((x) => x.startsWith('Trockenbau'))).toContain('keine LV-Position zugeordnet');
  });
});
