import { applyRuleSet, parseRuleSet, serialiseRuleSet, toRuleSet } from '@lv-studio/core';
import { aiProvenanceText, aiPaths } from '@lv-studio/lv-model';
import type { ConfirmableValue } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';

/**
 * ValueSource „ki" (decisions 0013, 0038): a value an AI proposed and a
 * person took in says so — in the project and in a rule set that travels.
 */
describe('ValueSource ki', () => {
  const ki: ConfirmableValue = {
    label: 'Öffnungen übermessen bis',
    value: 0.5,
    unit: 'm²',
    source: 'ki',
    confirmed: false,
    ki: { path: 'ki-lokal', model: 'llama3.2', at: '2026-10-22T09:00:00.000Z' },
  };

  it('travels as „ki" through a rule set, never laundered into „buero"', () => {
    const datei = parseRuleSet(
      serialiseRuleSet(toRuleSet({ schwelle: ki }, { name: 'Test', createdAt: 'x' })),
    );
    expect(datei.entries[0]?.source).toBe('ki');
    const { rules } = applyRuleSet({ schwelle: { ...ki, source: 'vorbelegt', value: 0.1 } }, datei);
    expect(rules.schwelle?.source).toBe('ki');
    // Confirmation does not travel, for an AI value as for any other.
    expect(rules.schwelle?.confirmed).toBe(false);
  });

  it('names path and model in words, and says when the model is unknown rather than guessing', () => {
    expect(aiPaths).toEqual(['ki-winzig', 'ki-lokal', 'claude-mcp', 'langdock']);
    expect(aiProvenanceText({ path: 'claude-mcp', model: '' })).toBe(
      'Claude über MCP (Modell unbekannt)',
    );
    expect(aiProvenanceText({ path: 'ki-lokal', model: 'qwen2.5:7b' })).toBe(
      'KI lokal (qwen2.5:7b)',
    );
  });
});
