import { describe, expect, it } from 'vitest';
import { exampleRuleSets, readRuleSet, writeRuleSet } from './rule-set.js';

describe('Regelsatz JSON', () => {
  it('round-trips the shipped examples', () => {
    for (const set of exampleRuleSets()) {
      const back = readRuleSet(writeRuleSet(set));
      expect(back.probleme).toEqual([]);
      expect(back.regelsatz).toEqual(set);
    }
  });

  it('every shipped set is vorbelegt, no value confirmed, door thresholds empty', () => {
    const text = JSON.stringify(exampleRuleSets());
    expect(text).not.toContain('"confirmed":true');
    for (const set of exampleRuleSets()) expect(set.herkunft).toBe('vorbelegt');
    const dimensions = exampleRuleSets()
      .flatMap((s) => s.regeln)
      .find((r) => r.parameter.vorlage === 'lichte');
    expect(dimensions?.parameter).toMatchObject({
      minBreite: { value: null },
      minHoehe: { value: null },
    });
    expect(text).not.toMatch(/DIN 18040/);
  });

  it('confirmation does not travel: an imported threshold arrives unconfirmed', () => {
    const [set] = exampleRuleSets();
    const text = writeRuleSet(set as never).replace(
      '"confirmed": false',
      '"confirmed": true',
    );
    expect(text).toContain('"confirmed": true');
    const back = readRuleSet(text);
    expect(JSON.stringify(back.regelsatz)).not.toContain('"confirmed":true');
  });

  it('reports what it could not take over, and keeps the rest', () => {
    const back = readRuleSet(
      JSON.stringify({
        format: 'lvstudio-regelsatz/1',
        name: 'Büro',
        regeln: [
          { id: 'a', titel: 'A', schwere: 'kritisch', parameter: { vorlage: 'kollision' } },
          { id: 'b', titel: 'B', schwere: 'hoch', parameter: { vorlage: 'raum' } },
          { id: 'b', titel: 'B2', schwere: 'gering', parameter: { vorlage: 'raum' } },
          { titel: 'ohne id', schwere: 'gering', parameter: { vorlage: 'raum' } },
          {
            id: 'c',
            titel: 'C',
            schwere: 'gering',
            parameter: { vorlage: 'eigenschaft', feld: 'attr:Name' },
          },
        ],
      }),
    );
    expect(back.regelsatz?.regeln.map((r) => [r.id, r.schwere, r.aktiv])).toEqual([
      ['b', 'mittel', true],
    ]);
    expect(back.probleme).toHaveLength(5);
    expect(back.probleme[0]).toContain('kollision');
    expect(back.regelsatz?.herkunft).toBe('eigene');
  });

  it('refuses another format and broken JSON', () => {
    expect(readRuleSet('{').regelsatz).toBeNull();
    expect(readRuleSet('{"format":"gbn-rules/1"}').probleme[0]).toContain('Unbekanntes Format');
  });
});
