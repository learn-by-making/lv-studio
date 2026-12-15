import { TOP_LEVEL_DEFAULT_NAME } from '@lv-studio/lv-model';
import type { PositionProposal } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';
import { generateInto } from './merge.js';

/** NE1.4: the level-1 Gliederungspunkt of a generated LV is named after its Gewerk (the Vergabeeinheit). */

const proposal: PositionProposal = {
  key: 'm:a',
  titleKey: '01',
  titleName: 'Malerarbeiten',
  positionNumber: '0010',
  unit: 'm²',
  shortText: 'Anstrich',
  longText: 'Anstrich Wand',
  quantity: 10,
  unitPrice: null,
  contributions: [],
  skipped: [],
  formula: 'f',
};
const result = { titles: [{ key: '01', name: 'Malerarbeiten' }], proposals: [proposal], warnings: [] };

describe('the name of the level-1 Gliederungspunkt', () => {
  it('is the Gewerk’s when the run knows it', () => {
    expect(generateInto(result, { moduleKey: 'm', topName: 'Bodenbelag' }).titles).toEqual([
      { key: '1', name: 'Bodenbelag' },
      { key: '1.01', name: 'Malerarbeiten' },
    ]);
  });

  it('is the placeholder without a Gewerk, or with an empty one', () => {
    for (const topName of [undefined, null, '  ']) {
      expect(generateInto(result, { moduleKey: 'm', ...(topName === undefined ? {} : { topName }) }).titles[0]).toEqual({ key: '1', name: TOP_LEVEL_DEFAULT_NAME });
    }
  });
});
