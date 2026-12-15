import type { PositionProposal, ProposalResult } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';
import { combineTitles, mergeResults } from './merge-results.js';

const proposal = (key: string, titleKey: string, quantity: number): PositionProposal => ({
  key,
  titleKey,
  titleName: '',
  positionNumber: '0010',
  unit: 'St',
  shortText: key,
  longText: '',
  quantity,
  unitPrice: null,
  contributions: [],
  skipped: [],
  formula: '',
});

const result = (titles: [string, string][], proposals: PositionProposal[]): ProposalResult => ({
  titles: titles.map(([key, name]) => ({ key, name })),
  proposals,
  warnings: [],
});

describe('mergeResults: several generators into one LV (NB1.1)', () => {
  const areas = result(
    [
      ['01', 'Estricharbeiten'],
      ['02', 'Putzarbeiten'],
    ],
    [proposal('flaechen:screed', '01', 12.5), proposal('flaechen:plaster', '02', 30)],
  );
  const doors = result([['01', 'Türen']], [proposal('list2lv:01:a', '01', 3)]);

  it('gives a title whose key another name holds the next free key, its positions with it', () => {
    const { titles, proposals } = combineTitles([areas, doors]);
    expect(titles).toEqual([
      { key: '01', name: 'Estricharbeiten' },
      { key: '02', name: 'Putzarbeiten' },
      { key: '03', name: 'Türen' },
    ]);
    expect(proposals.find((p) => p.key === 'list2lv:01:a')?.titleKey).toBe('03');
    expect(proposals.find((p) => p.key === 'flaechen:screed')?.titleKey).toBe('01');
  });

  it('keeps one title for the same key and the same name', () => {
    const again = result([['01', 'Estricharbeiten']], [proposal('other:x', '01', 1)]);
    const { titles, proposals } = combineTitles([areas, again]);
    expect(titles.map((t) => t.key)).toEqual(['01', '02']);
    expect(proposals.find((p) => p.key === 'other:x')?.titleKey).toBe('01');
  });

  it('changes no quantity and no position key', () => {
    const merged = mergeResults([areas, doors], 'lv');
    // The generators' titles go into the level-1 Gliederungspunkt of their lot (gbn/23).
    expect(merged.titles.map((t) => `${t.key} ${t.name}`)).toEqual([
      '1 Ausbau – Flächengewerke',
      '1.01 Estricharbeiten',
      '1.02 Putzarbeiten',
      '1.03 Türen',
    ]);
    const door = merged.positions.find((p) => p.key === 'list2lv:01:a');
    expect(door?.title).toBe('1.03');
    expect(door?.source.quantity).toBe(3);
    expect(merged.positions.find((p) => p.key === 'flaechen:screed')?.source.quantity).toBe(12.5);
  });
});
