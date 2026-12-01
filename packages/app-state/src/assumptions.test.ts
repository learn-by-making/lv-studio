import { quantityOf } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { assumptionUnitWarning, assumptionsRegister, assumptionCalculate, assumptionSet } from './assumptions.js';
import { useStore } from './store.js';

const st = () => useStore.getState();
const input = {
  verhaeltnis: 0.012,
  verhaeltnisEinheit: 'St/m²',
  herkunft: 'Median aus 4 Büro-Projekten, Spanne 0,009–0,016',
  bezug: 850,
  bezugText: 'm² NGF',
  aufrunden: true,
  liefert: 'TGA',
  bis: '15.11.2026',
};

beforeEach(async () => {
  st().newProject();
  await st().startDemo();
});

describe('Annahme aus Mengenverhältnis und Annahmen-Register', () => {
  it('rechnet mit Rechenweg in Worten, rundet auf ganze Stück auf, nennt wer liefert und bis wann', () => {
    expect(assumptionCalculate(input, 'St')).toEqual({
      menge: 11,
      grund: 'Annahme: 0,012 St/m² (Median aus 4 Büro-Projekten, Spanne 0,009–0,016) × 850 m² NGF = 10,2 → 11 St · liefert: TGA · bis: 15.11.2026',
    });
  });

  it('warnt, wenn das Verhältnis eine andere Einheit ergibt als die Position', () => {
    expect(assumptionUnitWarning(input, 'm²')).toBe('Das Verhältnis ergibt St, die Position rechnet in m².');
    expect(assumptionUnitWarning(input, 'Stk')).toBeNull();
  });

  it('ohne Verhältnis oder Bezug keine Menge — nie 0', () => {
    expect(assumptionCalculate({ ...input, bezug: 0 }, 'St')).toBeNull();
    expect(assumptionCalculate({ ...input, verhaeltnis: Number.NaN }, 'St')).toBeNull();
  });

  it('setzt die Annahme als Handwert mit Grund; das Register zeigt sie offen, nach dem Zurücksetzen abgelöst', () => {
    const p = st().project?.positions.find((x) => !x.manual);
    if (!p) throw new Error('keine Position');
    const r = assumptionSet(p, input);
    expect(r.ok).toBe(true);
    const created = st().project?.positions.find((x) => x.key === p.key);
    expect(created && quantityOf(created)).toBe(11);
    expect(created?.overrides.quantity?.reason.startsWith('Annahme:')).toBe(true);
    let reg = assumptionsRegister(st().project);
    expect(reg).toHaveLength(1);
    expect(reg[0]).toMatchObject({ oz: p.oz, menge: 11, liefert: 'TGA', bis: '15.11.2026', stand: 'offen' });
    st().resetValue(p.key, 'quantity');
    reg = assumptionsRegister(st().project);
    expect(reg[0]?.stand).toBe('abgelöst');
  });
});
