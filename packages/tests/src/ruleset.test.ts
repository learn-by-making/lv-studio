import {
  applyRuleSet,
  LEGACY_RULESET_MARKER,
  parseRuleSet,
  RULESET_MARKER,
  RULESET_VERSION,
  RuleSetError,
  ruleSetFileName,
  ruleSetSummary,
  serialiseRuleSet,
  toRuleSet,
} from '@lv-studio/core';
import { defaultRules } from '@lv-studio/flaechen';
import { describe, expect, it } from 'vitest';

/**
 * A rule set that travels between offices.
 *
 * growbyneed cannot ship the ATV figures — the texts are paid DIN documents,
 * and filling them in from memory is the one shortcut this project refuses. So
 * the office that checked them once can hand the result on, and what travels
 * is **numbers and citations**: a single threshold is a fact, the sentence a
 * standard uses to state it is a work, and there is no field for the latter.
 */

const NOW = '2026-10-06T12:00:00.000Z';

function officeSet() {
  const rules = defaultRules();
  const verified = {
    ...rules,
    plasterMinOpening: {
      ...rules.plasterMinOpening,
      value: 2.5,
      source: 'atv' as const,
      clause: 'Abschnitt 5.1.2',
      edition: '2019-09',
      confirmed: true,
    },
    floorFixtureMinArea: {
      ...rules.floorFixtureMinArea,
      value: 0.05,
      source: 'atv' as const,
      clause: 'Abschnitt 5.2',
      edition: '2019-09',
      confirmed: true,
    },
  };
  return toRuleSet(verified, { name: 'Bürostandard Beispiel 2026', createdAt: NOW });
}

describe('what a rule set carries', () => {
  const file = officeSet();

  it('carries the citation, including the edition', () => {
    const entry = file.entries.find((e) => e.key === 'plasterMinOpening');
    expect(entry).toMatchObject({
      value: 2.5,
      source: 'atv',
      reference: 'DIN 18350',
      clause: 'Abschnitt 5.1.2',
      edition: '2019-09',
    });
  });

  it('keeps no record of who checked a value and when', () => {
    // Confirming is already a deliberate act in the rules step and the project
    // is saved like anything else. A second ledger for the same decision is
    // bookkeeping nobody asked to keep — what belongs to the number is the
    // standard, the clause and the edition, not a person.
    for (const entry of file.entries) {
      expect(Object.keys(entry)).not.toContain('author');
      expect(Object.keys(entry)).not.toContain('verifiedAt');
    }
    expect(Object.keys(file.meta)).not.toContain('author');
  });

  it('has no field for the wording of a clause, anywhere', () => {
    // The guard that matters legally and is easiest to erode: a value is a
    // fact, the sentence stating it is a work. The absence is the safeguard.
    const serialised = serialiseRuleSet(file);
    const keys = new Set<string>();
    JSON.parse(serialised, function (key) {
      if (key !== '') keys.add(key);
      return (this as Record<string, unknown>)[key];
    });
    for (const forbidden of ['text', 'wortlaut', 'wording', 'normtext', 'body']) {
      expect([...keys].map((k) => k.toLowerCase())).not.toContain(forbidden);
    }
  });

  it('carries no labels, so an import cannot rename a rule', () => {
    // The key is the identity; the receiving module supplies the words.
    for (const entry of file.entries) {
      expect(Object.keys(entry)).not.toContain('label');
    }
  });

  it('keeps a deliberately empty value empty rather than dropping it', () => {
    const entry = file.entries.find((e) => e.key === 'paintFixtureMinArea');
    expect(entry?.value).toBeNull();
  });

  it('sorts by key, so two exports of the same values are the same file', () => {
    const again = officeSet();
    expect(serialiseRuleSet(again)).toBe(serialiseRuleSet(file));
  });
});

describe('reading a rule set', () => {
  it('round-trips', () => {
    const file = officeSet();
    expect(parseRuleSet(serialiseRuleSet(file))).toEqual(file);
  });

  it('refuses a file that is not one of ours', () => {
    expect(() => parseRuleSet('{"meta":{},"entries":[]}')).toThrow(RuleSetError);
    expect(() => parseRuleSet('{"meta":{},"entries":[]}')).toThrow(/kein LV-Studio-Regelsatz/);
  });

  it('writes the LV-Studio marker', () => {
    const text = serialiseRuleSet(officeSet());
    expect(JSON.parse(text).meta.marker).toBe('lv-studio-Regelsatz');
    expect(RULESET_MARKER).toBe('lv-studio-Regelsatz');
    expect(text).not.toContain(LEGACY_RULESET_MARKER);
  });

  it('still reads a set written with the old growbyneed marker, and reads it as ours', () => {
    const file = officeSet();
    const old = serialiseRuleSet(file).replace(RULESET_MARKER, 'growbyneed-Regelsatz');
    expect(old).toContain('"growbyneed-Regelsatz"');
    expect(parseRuleSet(old)).toEqual(file);
  });

  it('refuses a version it does not know, instead of guessing', () => {
    const wrong = serialiseRuleSet(officeSet()).replace(RULESET_VERSION, 'gbn-regelsatz/99');
    expect(() => parseRuleSet(wrong)).toThrow(/gbn-regelsatz\/99 ist unbekannt/);
  });

  it('refuses a value that is neither a number nor empty', () => {
    const broken = serialiseRuleSet(officeSet()).replace('"value": 2.5', '"value": "zwei fünfzig"');
    expect(() => parseRuleSet(broken)).toThrow(/keine Zahl und nicht leer/);
  });

  it('says so when the file is not JSON at all', () => {
    expect(() => parseRuleSet('Regelsatz, aber als Word-Datei')).toThrow(/kein lesbares JSON/);
  });
});

describe('applying a rule set', () => {
  it('takes the values over, and reports what changed', () => {
    const { rules, report } = applyRuleSet(defaultRules(), officeSet());
    expect(rules.floorFixtureMinArea.value).toBe(0.05);
    expect(report.applied.find((entry) => entry.key === 'floorFixtureMinArea')).toEqual({
      key: 'floorFixtureMinArea',
      before: null,
      after: 0.05,
    });
  });

  it('brings the citation with it', () => {
    const { rules } = applyRuleSet(defaultRules(), officeSet());
    expect(rules.plasterMinOpening.clause).toBe('Abschnitt 5.1.2');
    expect(rules.plasterMinOpening.edition).toBe('2019-09');
    expect(rules.plasterMinOpening.source).toBe('atv');
  });

  it('does not bring the confirmation with it', () => {
    // The sending office stood behind the number for their projects. This
    // planner has to say so for theirs — a confirmation that travelled would
    // be somebody else's signature on this project.
    const { rules } = applyRuleSet(defaultRules(), officeSet());
    expect(rules.plasterMinOpening.confirmed).toBe(false);
  });

  it('marks a hand-typed value as coming from the office, not from this planner', () => {
    const file = officeSet();
    const typed = {
      ...file,
      entries: file.entries.map((entry) =>
        entry.key === 'tileHeight' ? { ...entry, source: 'planer' as const } : entry,
      ),
    };
    const { rules } = applyRuleSet(defaultRules(), typed);
    expect(rules.tileHeight.source).toBe('eigene');
  });

  it('refuses an entry whose unit differs, rather than moving a threshold', () => {
    // „0,10 m²" and „0,10 m" are different rules. A set written against
    // another module version must not silently change the dimension.
    const file = officeSet();
    const wrongUnit = {
      ...file,
      entries: file.entries.map((entry) =>
        entry.key === 'tileMinOpening' ? { ...entry, unit: 'm je Öffnung', value: 9 } : entry,
      ),
    };
    const { rules, report } = applyRuleSet(defaultRules(), wrongUnit);
    expect(rules.tileMinOpening.value).toBe(defaultRules().tileMinOpening.value);
    expect(report.unitMismatch).toEqual([
      { key: 'tileMinOpening', ours: 'm² je Öffnung', theirs: 'm je Öffnung' },
    ]);
  });

  it('names a rule it does not know instead of dropping it quietly', () => {
    const file = officeSet();
    const extra = {
      ...file,
      entries: [
        ...file.entries,
        {
          key: 'trockenbauMinOpening',
          value: 0.4,
          unit: 'm²',
          source: 'atv' as const,
          confirmed: true,
        },
      ],
    };
    const { report } = applyRuleSet(defaultRules(), extra);
    expect(report.unknown).toEqual(['trockenbauMinOpening']);
  });

  it('leaves a rule the set does not mention alone', () => {
    // Silence is not „clear it": an incomplete set must not quietly disable a
    // deduction that was there.
    const file = officeSet();
    const partial = {
      ...file,
      entries: file.entries.filter((entry) => entry.key === 'plasterMinOpening'),
    };
    const { rules, report } = applyRuleSet(defaultRules(), partial);
    expect(rules.tileHeight.value).toBe(defaultRules().tileHeight.value);
    expect(report.missing).toContain('tileHeight');
    expect(report.missing).not.toContain('plasterMinOpening');
  });
});

describe('the summary and the file name', () => {
  it('counts every outcome, so nothing is silently dropped', () => {
    const { report } = applyRuleSet(defaultRules(), officeSet());
    expect(ruleSetSummary(report)).toContain('Werte übernommen');
  });

  it('names the file after the date and the set', () => {
    expect(ruleSetFileName('Bürostandard 2026', new Date(NOW))).toBe(
      '2026-10-06_Regelsatz_Bürostandard_2026.json',
    );
  });
});
