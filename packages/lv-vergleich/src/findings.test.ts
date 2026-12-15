import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import { describe, expect, it } from 'vitest';
import { type ComparedLv, compareLv, comparisonFindings, standardThresholds } from './index.js';

const B = join(import.meta.dirname, '..', '..', '..', 'beispiele', 'atelierhaus-glashuette');

function lv(file: string, name: string): ComparedLv {
  const imp = importGaeb(readFileSync(join(B, file), 'utf8'), file);
  return {
    name,
    titles: imp.titles,
    positions: imp.positions,
    missingQuantity: imp.missingQuantity,
  };
}

describe('the Befunde of an LV comparison', () => {
  it('one per pair that differs and one per differing Gliederungspunkt, each with its OZ and evidence', () => {
    const c = compareLv(
      lv('02_Eigenes-Standard-LV_Maler.X81', 'Büro-LV Maler'),
      lv('03_Fremd-LV_Bodenbelag_Glashuette.X81', 'Fremd-LV Bodenbelag'),
      standardThresholds(),
    );
    const f = comparisonFindings(c);
    const differing = c.pairs.filter((p) => p.status !== 'gleich').length;
    expect(f.filter((x) => x.status !== 'gliederung')).toHaveLength(differing);
    expect(f.filter((x) => x.status === 'gliederung')).toHaveLength(c.titles.length);
    for (const x of f) {
      expect(x.severity).toBe('hinweis');
      expect(x.text).not.toBe('');
      expect(x.evidence.length).toBeGreaterThan(0);
    }
    const onlyLeft = f.find((x) => x.status === 'nurLinks');
    expect(onlyLeft?.hint).toBe('Steht nur in „Büro-LV Maler“.');
  });

  it('two equal LVs give no Befund', () => {
    const a = lv('02_Eigenes-Standard-LV_Maler.X81', 'A');
    expect(comparisonFindings(compareLv(a, { ...a, name: 'B' }, standardThresholds()))).toEqual([]);
  });
});
