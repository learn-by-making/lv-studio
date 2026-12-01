import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sheetToTable, type ConvertedTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  type CostCalculation,
  costGroupLevel,
  costGroupParents,
  readCostGroups,
  costGroupBelow,
  costCalculationFromFile,
  readCostCalculation,
} from './index.js';

const EXAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const file = (name: string) => new Uint8Array(readFileSync(join(EXAMPLES, name)));

function table(lines: string[][], name = 'KB'): ConvertedTable {
  const r = sheetToTable(lines, name, { kopfzeile: 0 });
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis;
}

async function reading(name: string): Promise<CostCalculation> {
  const r = await costCalculationFromFile(file(name), name);
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis;
}

describe('KG numbers', () => {
  it('reads three-digit groups in several spellings', () => {
    expect(readCostGroups(300).kg).toBe('300');
    expect(readCostGroups('KG 352').kg).toBe('352');
    expect(readCostGroups('352 Deckenbeläge')).toEqual({ kg: '352', rest: 'Deckenbeläge', unklar: false });
    expect(readCostGroups('35').unklar).toBe(true);
    expect(readCostGroups('').kg).toBeNull();
  });

  it('derives level and parent from the digits only', () => {
    expect(costGroupLevel('300')).toBe(1);
    expect(costGroupLevel('350')).toBe(2);
    expect(costGroupLevel('352')).toBe(3);
    expect(costGroupParents('352')).toBe('350');
    expect(costGroupParents('350')).toBe('300');
    expect(costGroupParents('300')).toBeNull();
    expect(costGroupBelow('352', '300')).toBe(true);
    expect(costGroupBelow('352', '340')).toBe(false);
  });
});

describe('Kostenberechnung Kranhafen (demo file)', () => {
  it('reads KG 300/400 with Gewerke, the stand and stated sums that hold', async () => {
    const kb = await reading('kulturspeicher-kranhafen/05_Kostenberechnung_Kranhafen.xlsx');
    expect(kb.stand).toBe('12.10.2026');
    expect(kb.zeilen.filter((z) => z.art === 'kosten')).toHaveLength(22);
    const g300 = kb.gruppen.find((g) => g.kg === '300');
    expect(g300?.angegeben).toBe(4112870);
    expect(g300?.berechnet).toBe(4112870);
    expect(kb.gruppen.find((g) => g.kg === '400')?.berechnet).toBe(3211000);
    expect(kb.gesamt).toEqual({ angegeben: 7323870, berechnet: 7323870, ohneBetrag: 0 });
    expect(kb.befunde).toEqual([]);
    expect(kb.gewerke.find((g) => g.gewerk === 'Trockenbau')?.summe).toBe(254800);
  });

  it('ships no KG names: the file names none, so the groups stay unnamed', async () => {
    const kb = await reading('kulturspeicher-kranhafen/05_Kostenberechnung_Kranhafen.xlsx');
    expect(kb.gruppen.map((g) => g.name)).toEqual([null, null]);
  });
});

describe('Kostenberechnung Weidengrund (demo file)', () => {
  it('reads Lose with KG 300/400/500 and checks the total', async () => {
    const kb = await reading('grundschule-weidengrund/05_Kostenberechnung_Lose_Weidengrund.xlsx');
    expect(kb.stand).toBe('01.10.2026');
    expect(kb.gewerke).toHaveLength(15);
    expect(kb.gewerke.find((g) => g.gewerk === 'Rohbau')?.lose).toEqual(['01']);
    expect(kb.gruppen.map((g) => [g.kg, g.berechnet])).toEqual([
      ['300', 8185000],
      ['400', 2975000],
      ['500', 610000],
    ]);
    expect(kb.gesamt.angegeben).toBe(11770000);
    expect(kb.gesamt.berechnet).toBe(11770000);
    expect(kb.befunde).toEqual([]);
  });

  it('does not check a „davon" line and says so', async () => {
    const kb = await reading('grundschule-weidengrund/05_Kostenberechnung_Lose_Weidengrund.xlsx');
    expect(kb.nichtGeprueft).toHaveLength(1);
    expect(kb.nichtGeprueft[0]?.was).toContain('davon Lose unter 1 Mio');
  });
});

describe('hierarchy and sums', () => {
  const header = ['KG', 'Bezeichnung', 'Gewerk', 'Betrag netto [€]'];

  it('builds 300 → 350 → 352 and takes names only from the file', () => {
    const kb = readCostCalculation(
      table([
        header,
        ['300', 'Bauwerk laut Büro', '', '1000'],
        ['352', 'Bodenbeläge Büro', 'Bodenbelag', '600'],
        ['353', '', 'Maler', '400'],
      ]),
    );
    const k350 = kb.gruppen.find((g) => g.kg === '350');
    expect(k350?.abgeleitet).toBe(true);
    expect(k350?.name).toBeNull();
    expect(k350?.berechnet).toBe(1000);
    const k300 = kb.gruppen.find((g) => g.kg === '300');
    expect(k300?.name).toBe('Bauwerk laut Büro');
    expect(k300?.angegeben).toBe(1000);
    expect(kb.zeilen.find((z) => z.kg === '300')?.art).toBe('gruppe');
    expect(kb.befunde).toEqual([]);
  });

  it('reports a parent whose stated sum differs, with both numbers, and corrects nothing', () => {
    const kb = readCostCalculation(
      table([
        header,
        ['350', 'Decken', '', '1200'],
        ['352', 'Beläge', 'Bodenbelag', '600'],
        ['353', 'Bekleidungen', 'Maler', '400'],
      ]),
    );
    expect(kb.gruppen.find((g) => g.kg === '350')?.angegeben).toBe(1200);
    expect(kb.befunde).toHaveLength(1);
    const b = kb.befunde[0];
    expect(b?.schwere).toBe('fehler');
    expect(b?.ort).toBe('kg:350');
    expect(b?.belege.map((x) => x.value)).toEqual(['1.200,00 €', '1.000,00 €', '200,00 €']);
  });

  it('checks each level against its children’s stated sums, not twice', () => {
    const kb = readCostCalculation(
      table([
        header,
        ['300', 'Bauwerk', '', '1500'],
        ['350', 'Decken', '', '1200'],
        ['352', 'Beläge', 'Bodenbelag', '600'],
        ['353', 'Bekleidungen', 'Maler', '400'],
        ['330', 'Wände', 'Rohbau', '300'],
      ]),
    );
    // 350 is wrong (1200 vs 1000); 300 = 1200 + 300 holds against what 350 states.
    expect(kb.befunde.map((b) => b.ort)).toEqual(['kg:350']);
  });

  it('keeps a row without amount empty and does not check the sum above it', () => {
    const kb = readCostCalculation(
      table([
        header,
        ['350', 'Decken', '', '1000'],
        ['352', 'Beläge', 'Bodenbelag', '600'],
        ['353', 'Bekleidungen', 'Maler', ''],
      ]),
    );
    expect(kb.zeilen.find((z) => z.kg === '353')?.betrag).toBeNull();
    expect(kb.befunde).toEqual([]);
    expect(kb.nichtGeprueft[0]?.grund).toContain('1 Zeile(n) darunter ohne Betrag');
    expect(kb.gewerke.find((g) => g.gewerk === 'Maler')?.ohneBetrag).toBe(1);
  });

  it('reads „Summe KG 300" rows and a total naming its groups', () => {
    const kb = readCostCalculation(
      table([
        header,
        ['300', 'Rohbau', 'Rohbau', '100'],
        ['300', 'Ausbau', 'Maler', '50'],
        ['', 'Summe KG 300', '', '150'],
        ['400', 'Elektro', 'Elektro', '70'],
        ['', 'Summe KG 300 + 400', '', '230'],
      ]),
    );
    expect(kb.gruppen.find((g) => g.kg === '300')?.angegeben).toBe(150);
    expect(kb.befunde).toHaveLength(1);
    expect(kb.befunde[0]?.text).toContain('Gesamtsumme');
    expect(kb.befunde[0]?.belege[1]?.value).toBe('220,00 €');
  });

  it('flags Menge × EP that does not give the amount', () => {
    const kb = readCostCalculation(
      table([
        ['KG', 'Bezeichnung', 'Menge', 'Einheit', 'EP', 'Betrag'],
        ['300', 'Estrich', '100', 'm²', '40', '4100'],
      ]),
    );
    expect(kb.befunde[0]?.ort).toBe('zeile:2');
    expect(kb.befunde[0]?.belege[0]?.value).toContain('4.000,00 €');
  });

  it('accepts heading synonyms and reports unused columns', () => {
    const kb = readCostCalculation(
      table([
        ['Kostengruppe', 'Beschreibung', 'Leistungsbereich', 'Kosten netto', 'Anmerkung'],
        ['352', 'Linoleum', 'Bodenbelag', '1.234,50', 'x'],
      ]),
    );
    expect(kb.spalten).toMatchObject({
      kg: 'kostengruppe',
      bezeichnung: 'beschreibung',
      gewerk: 'leistungsbereich',
      betrag: 'kosten_netto',
    });
    expect(kb.zeilen[0]?.betrag).toBe(1234.5);
    expect(kb.bericht.some((m) => m.text.includes('„Anmerkung“'))).toBe(true);
  });

  it('keeps a cost row with an unreadable KG, without a group, and reports it', () => {
    const kb = readCostCalculation(
      table([header, ['3x', 'Sonstiges', 'Rohbau', '10'], ['300', 'Rohbau', 'Rohbau', '5']]),
    );
    expect(kb.ohneKg).toEqual([2]);
    expect(kb.gesamt.berechnet).toBe(15);
    expect(kb.bericht.some((m) => m.text.includes('keine dreistellige Kostengruppe'))).toBe(true);
  });

  it('reads a CSV the same way', async () => {
    const csv =
      'KG;Bezeichnung;Gewerk;Betrag netto [€]\n352;Beläge;Bodenbelag;600,00\n353;Maler;Maler;400\n';
    const r = await costCalculationFromFile(new TextEncoder().encode(csv), 'kb.csv');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.ergebnis.gruppen.find((g) => g.kg === '350')?.berechnet).toBe(1000);
  });
});
