import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type CostCalculation,
  costGroupColumnTable,
  costGroupSumTable,
  proposeCostGroups,
  costCalculationFromFile,
  assignCostGroups,
  type Lv,
  type CostLvPosition,
  emptyIfcCostGroupTable,
} from './index.js';

const EXAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');

async function kb(name: string): Promise<CostCalculation> {
  const r = await costCalculationFromFile(
    new Uint8Array(readFileSync(join(EXAMPLES, name))),
    name,
  );
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis;
}
const kranhafen = () => kb('kulturspeicher-kranhafen/05_Kostenberechnung_Kranhafen.xlsx');
const weidengrund = () => kb('grundschule-weidengrund/05_Kostenberechnung_Lose_Weidengrund.xlsx');

function pos(
  key: string,
  shortText: string,
  quantity: number | null,
  ep: number | null,
  title: [string, string] | null = ['01', 'Allgemein'],
): CostLvPosition {
  return {
    key,
    oz: `${title?.[0] ?? '00'}.${key}`,
    kurztext: shortText,
    einheit: 'm²',
    menge: quantity,
    ep,
    titel: title?.[0] ?? null,
    titelName: title?.[1] ?? null,
  };
}

function lv(name: string, positionList: CostLvPosition[], trade: string | null = name): Lv {
  return { name, gewerk: trade, positionen: positionList };
}

describe('Kostengruppen DIN 276', () => {
  it('ships an empty IfcClass → KG table and no KG names', async () => {
    expect(emptyIfcCostGroupTable()).toEqual([]);
    const r = assignCostGroups({
      lvs: [lv('Trockenbau', [pos('0010', 'Ständerwand', 10, 50)])],
      ifcKlassen: [{ lv: 'Trockenbau', position: '0010', ifcKlasse: 'IfcWall' }],
      ifcTabelle: emptyIfcCostGroupTable(),
    });
    expect(r.ohneKg).toHaveLength(1);
    expect(
      r.bericht.some((m) => m.text.includes('Zuordnungstabelle IFC-Klasse → KG ist leer')),
    ).toBe(true);
    // Names only from the KB file — Kranhafen names none.
    const withKb = assignCostGroups({
      lvs: [lv('Trockenbau', [pos('0010', 'Ständerwand', 10, 50)])],
      kb: await kranhafen(),
    });
    expect(withKb.spalte[0]).toMatchObject({ kg: '300', kgName: null });
    expect(withKb.summen.every((z) => z.name === null)).toBe(true);
  });

  it('Kranhafen: the Gewerk ↔ KG table of the Kostenberechnung proposes per LV', async () => {
    const r = assignCostGroups({
      lvs: [
        lv('Trockenbau', [pos('0010', 'Ständerwand', 100, 55)]),
        lv('Sanitär', [pos('0010', 'WC-Anlage', 4, 900)]),
        lv('Bühnentechnik', [pos('0010', 'Obermaschinerie', 1, null)]),
      ],
      kb: await kranhafen(),
    });
    expect(r.spalte.map((z) => [z.lv, z.kg, z.herkunft, z.ebene, z.quellen.join()])).toEqual([
      ['Trockenbau', '300', 'vorschlag', 'lv', 'kostenberechnung'],
      ['Sanitär', '400', 'vorschlag', 'lv', 'kostenberechnung'],
      ['Bühnentechnik', '400', 'vorschlag', 'lv', 'kostenberechnung'],
    ]);
    const k400 = r.summen.find((z) => z.kg === '400');
    expect(k400?.direkt).toMatchObject({ summe: 3600, positionen: 2, ohnePreis: 1, vorschlag: 2 });
    expect(k400?.direkt.vollstaendig).toBe(false);
  });

  it('Kranhafen: „Elektro“ hits the equal name alone, not „Elektro Schwachstrom“', async () => {
    const r = assignCostGroups({
      lvs: [lv('Elektro', [pos('0010', 'Leitung', 100, 5)])],
      kb: await kranhafen(),
    });
    expect(r.zuordnung.positionen[0]).toMatchObject({ kg: '400', gewerk: 'Elektro' });
    expect(r.vorschlaege.mehrdeutig).toEqual([]);
  });

  it('Weidengrund: Außenanlagen → 500, a Gewerk named by Los title fits by title', async () => {
    const r = assignCostGroups({
      lvs: [
        lv('Außenanlagen', [pos('0010', 'Pflaster', 300, 60)]),
        lv(
          'LV Haustechnik',
          [
            pos('0010', 'Heizkörper', 40, 300, ['02', 'Heizung, Lüftung, Sanitär']),
            pos('0020', 'Unterverteilung', 2, 4000, ['03', 'Elektro']),
          ],
          null,
        ),
      ],
      kb: await weidengrund(),
    });
    expect(r.spalte.map((z) => [z.positionKey, z.kg, z.ebene])).toEqual([
      ['0010', '500', 'lv'],
      ['0010', '400', 'titel'],
      ['0020', '400', 'titel'],
    ]);
    expect(r.summen.find((z) => z.kg === '400')?.direkt.summe).toBe(20000);
    expect(r.summen.find((z) => z.kg === '500')?.direkt.summe).toBe(18000);
  });

  it('BIM class through the planner’s table: exact class only, invalid rows reported', () => {
    const r = proposeCostGroups({
      lvs: [
        lv('Rohbau', [
          pos('0010', 'Außenwand', 50, null),
          pos('0020', 'Wand Standardfall', 20, null),
          pos('0030', 'Decke', 80, null),
        ]),
      ],
      ifcKlassen: [
        { lv: 'Rohbau', position: '0010', ifcKlasse: 'IfcWall' },
        { lv: 'Rohbau', position: '0020', ifcKlasse: 'IfcWallStandardCase' },
        { lv: 'Rohbau', position: '0030', ifcKlasse: 'IFCSLAB' },
      ],
      ifcTabelle: [
        { ifcKlasse: 'IFCWALL', kg: '331' },
        { ifcKlasse: 'IfcSlab', kg: '35' },
      ],
    });
    expect(r.eintraege.map((e) => [e.schluessel, e.kg, e.quellen.join()])).toEqual([
      ['0010', '331', 'bim-klasse'],
    ]);
    expect(r.ohneKlassenTreffer.sort()).toEqual(['IFCSLAB', 'IFCWALLSTANDARDCASE']);
    expect(r.ungueltig[0]).toContain('„35“ ist keine dreistellige KG');
  });

  it('keywords of the planner: on position texts and title names, word-start match', () => {
    const r = assignCostGroups({
      lvs: [
        lv('Fassade', [
          pos('0010', 'Gerüstvorhaltung', 1000, 2, ['00', 'Übergeordnete Positionen']),
          pos('0020', 'Klinkerriemchen', 400, 90, ['01', 'Fassade']),
        ]),
      ],
      stichworte: [
        { stichwort: 'Gerüst', kg: '391', ebene: 'position' },
        { stichwort: 'Fassade', kg: 'KG 335', ebene: 'titel' },
      ],
    });
    expect(r.spalte.map((z) => [z.kg, z.ebene, z.quellen.join()])).toEqual([
      ['391', 'position', 'stichwort'],
      ['335', 'titel', 'stichwort'],
    ]);
    const k300 = r.summen.find((z) => z.kg === '300');
    expect(k300?.direkt.positionen).toBe(0);
    expect(k300?.gesamt).toMatchObject({ summe: 38000, positionen: 2 });
    expect(r.summen.map((z) => z.kg)).toEqual(['300', '330', '335', '390', '391']);
  });

  it('two sources that disagree on one position give no KG; both are reported', () => {
    const r = assignCostGroups({
      lvs: [lv('Rohbau', [pos('0010', 'Außenwand Mauerwerk', 50, 100)])],
      ifcKlassen: [{ lv: 'Rohbau', position: '0010', ifcKlasse: 'IfcWall' }],
      ifcTabelle: [{ ifcKlasse: 'IfcWall', kg: '331' }],
      stichworte: [{ stichwort: 'Außenwand', kg: '330' }],
    });
    expect(r.ohneKg).toHaveLength(1);
    expect(r.vorschlaege.widersprueche[0]?.vorschlaege.map((v) => v.kg)).toEqual(['331', '330']);
    expect(r.bericht.some((m) => m.text.includes('widersprechen sich'))).toBe(true);
  });

  it('two sources that agree merge into one proposal with both sources', () => {
    const r = assignCostGroups({
      lvs: [lv('Rohbau', [pos('0010', 'Außenwand Mauerwerk', 50, 100)])],
      ifcKlassen: [{ lv: 'Rohbau', position: '0010', ifcKlasse: 'IfcWall' }],
      ifcTabelle: [{ ifcKlasse: 'IfcWall', kg: '331' }],
      stichworte: [{ stichwort: 'Außenwand', kg: '331' }],
    });
    expect(r.spalte[0]).toMatchObject({ kg: '331', quellen: ['bim-klasse', 'stichwort'] });
  });

  it('a position proposal beats the KB’s LV proposal; the planner beats both', async () => {
    const r = assignCostGroups({
      lvs: [
        lv('Trockenbau', [
          pos('0010', 'Ständerwand', 100, 55),
          pos('0020', 'Stundenlohnarbeiten Helfer', 10, null),
        ]),
      ],
      kb: await kranhafen(),
      stichworte: [{ stichwort: 'Ständerwand', kg: '342' }],
      tabelle: [
        {
          ebene: 'position',
          lv: 'Trockenbau',
          schluessel: '0010',
          kg: '345',
          gewerk: null,
          herkunft: 'planer',
        },
      ],
    });
    expect(r.spalte.map((z) => [z.positionKey, z.kg, z.herkunft])).toEqual([
      ['0010', '345', 'planer'],
      ['0020', '300', 'vorschlag'],
    ]);
    // Gewerk still from the KB proposal on LV level.
    expect(r.zuordnung.positionen.every((z) => z.gewerk === 'Trockenbau')).toBe(true);
  });

  it('positions without KG are listed and booked nowhere; tables keep empty cells empty', () => {
    const r = assignCostGroups({
      lvs: [lv('Maler', [pos('0010', 'Wandanstrich', 500, 8), pos('0020', 'Sonstiges', null, 5)])],
      stichworte: [{ stichwort: 'Anstrich', kg: '345' }],
    });
    // „Wandanstrich“ does not start with „Anstrich“: word-start match only.
    expect(r.ohneKg.map((z) => z.position.key)).toEqual(['0010', '0020']);
    expect(r.bericht.some((m) => m.text.includes('2 Position(en) ohne Kostengruppe'))).toBe(true);
    const column = costGroupColumnTable(r);
    expect(column.zeilen[1]).toMatchObject({ kg: null, herkunft: null, quelle: null });
    // GP is Menge × EP; without a quantity it stays empty, never 0.
    expect(column.zeilen[0]).toMatchObject({ oz: '01.0010', gp: 4000 });
    expect(column.zeilen[1]?.gp).toBeNull();
    const sums = costGroupSumTable(r);
    expect(sums.zeilen).toEqual([]);
    expect(sums.hinweise[0]).toBe('2 Position(en) ohne KG — in keiner Summe.');
  });

  it('sums say when a quantity or price is missing, never price it as 0', () => {
    const r = assignCostGroups({
      lvs: [
        lv('Maler', [pos('0010', 'Anstrich Wand', 500, 8), pos('0020', 'Anstrich Decke', null, 5)]),
      ],
      stichworte: [{ stichwort: 'Anstrich', kg: '345' }],
    });
    const t = costGroupSumTable(r);
    const z345 = t.zeilen.find((z) => z.kg === '345');
    expect(z345).toMatchObject({ direkt: 4000, gesamt: 4000, positionen: 2 });
    expect(z345?.luecken).toBe('1 ohne Menge — Summe unvollständig');
  });
});
