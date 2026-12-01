import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  detailsFromFeatures,
  type ComponentDetails,
  type CostGroupRule,
  checkCostGroupCases,
  costGroupForComponent,
  costGroupForPosition,
  readCostGroupRules,
  writeCostGroupRules,
} from './kg-rules.js';
import { proposeCostGroups } from './cost-groups.js';

const EXAMPLE = readFileSync(
  fileURLToPath(
    new NodeURL(
      '../../../beispiele/KG-Regeln_Beispiel_bauablauf-4d.kgregeln.json',
      import.meta.url,
    ),
  ),
  'utf-8',
);

const wall = (outside: boolean | null, loadBearing: boolean | null, id = 'W'): ComponentDetails => ({
  elementId: id,
  ifcKlasse: 'IFCWALL',
  predefinedType: null,
  aussen: outside,
  tragend: loadBearing,
});

const RULES: CostGroupRule[] = [
  { ifcKlasse: 'IfcWall', kg: '340' },
  { ifcKlasse: 'IfcWall', aussen: true, tragend: true, kg: '331' },
  { ifcKlasse: 'IfcWall', aussen: false, kg: '342' },
];

describe('KG rules with conditions (0054)', () => {
  it('the most specific fitting rule wins', () => {
    expect(costGroupForComponent(RULES, wall(true, true))).toMatchObject({ stand: 'treffer', kg: '331' });
    expect(costGroupForComponent(RULES, wall(false, true))).toMatchObject({ stand: 'treffer', kg: '342' });
  });

  it('a missing fact is unklar, never „no" — and blocks the less specific rule', () => {
    const r = costGroupForComponent(RULES, wall(null, true));
    expect(r).toMatchObject({ stand: 'unklar', fehlt: ['außen/innen'] });
    expect(r.text).toMatch(/außen\/innen fehlt im Modell/);
  });

  it('falls back to the class rule when a specific one contradicts a known fact', () => {
    expect(costGroupForComponent(RULES, wall(true, false))).toMatchObject({ stand: 'treffer', kg: '340' });
  });

  it('two equally specific fitting rules with different KGs give none', () => {
    const r = costGroupForComponent(
      [
        { ifcKlasse: 'IfcWall', aussen: true, kg: '331' },
        { ifcKlasse: 'IfcWall', tragend: true, kg: '341' },
      ],
      wall(true, true),
    );
    expect(r.stand).toBe('widerspruch');
  });

  it('a position gets a KG only when every component gives the same one', () => {
    const p = (components: ComponentDetails[]) => ({ lv: 'LV', position: 'p', bauteile: components });
    expect(costGroupForPosition(RULES, p([wall(true, true, 'a'), wall(true, true, 'b')]))).toMatchObject(
      { stand: 'treffer', kg: '331' },
    );
    const mixed = costGroupForPosition(RULES, p([wall(true, true, 'a'), wall(false, false, 'b')]));
    expect(mixed).toMatchObject({ stand: 'offen' });
    expect(mixed.text).toBe('2 Bauteil(e): 1× KG 331, 1× KG 342');
  });

  it('reads facts from the merkmale of a row (an outside tool’s file)', () => {
    expect(
      detailsFromFeatures('G1', {
        IfcKlasse: 'IfcPlate',
        PredefinedType: 'curtain_panel',
        IsExternal: 'ja',
      }),
    ).toEqual({
      elementId: 'G1',
      ifcKlasse: 'IfcPlate',
      predefinedType: 'CURTAIN_PANEL',
      aussen: true,
      tragend: null,
    });
    expect(detailsFromFeatures('G2', { System: 'Zuluft' })).toBeNull();
  });

  it('kgVorschlagen proposes from components and reports the open ones', () => {
    const v = proposeCostGroups({
      lvs: [],
      ifcTabelle: RULES,
      bauteile: [
        { lv: 'LV', position: 'aw', bauteile: [wall(true, true)] },
        { lv: 'LV', position: 'x', bauteile: [wall(null, null)] },
      ],
    });
    expect(v.eintraege.map((e) => [e.schluessel, e.kg])).toEqual([['aw', '331']]);
    expect(v.bauteilOffen.map((o) => o.position)).toEqual(['x']);
  });
});

describe('the example rule file (bauablauf-4d)', () => {
  const r = readCostGroupRules(EXAMPLE);
  if (!r.ok) throw new Error(r.grund);

  it('is marked as an example and reads without refused rows', () => {
    expect(r.datei.beispiel).toBe(true);
    expect(r.verworfen).toEqual([]);
    expect(r.datei.regeln.map((x) => x.kg)).toContain('474');
  });

  it('passes its own shared test cases', () => {
    expect(checkCostGroupCases(r.datei)).toEqual([]);
  });

  it('round-trips as the office’s own file, no longer marked as an example', () => {
    const back = readCostGroupRules(writeCostGroupRules(r.datei.regeln, 'Büro Muster'));
    expect(back.ok && back.datei).toMatchObject({ beispiel: false, regeln: r.datei.regeln });
  });

  it('names a row that is no rule and keeps the rest', () => {
    const broken = readCostGroupRules(
      JSON.stringify({
        format: 'lvstudio-kg-regeln/1',
        regeln: [
          { ifcKlasse: 'IfcWall', kg: '33' },
          { ifcKlasse: 'IfcSlab', kg: '351' },
        ],
      }),
    );
    expect(broken.ok && broken.verworfen).toEqual([
      'Regel 1 (IfcWall): „33“ ist keine dreistellige KG',
    ]);
    expect(broken.ok && broken.datei.regeln).toHaveLength(1);
  });
});
