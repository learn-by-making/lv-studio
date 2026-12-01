import { describe, expect, it } from 'vitest';
import { checklist } from './checklist.js';

describe('Prüfliste: Konflikte aus der Rückmeldung der AVA', () => {
  it('zählt eine Abweichung der AVA zu einem Wert von Hand als offenen Konflikt', () => {
    const list = checklist({
      positionen: [],
      phase: 'X83',
      synchron: {
        zeilen: [
          { oz: '03.0020', status: 'konflikt' },
          { oz: '01.0010', status: 'uebernommen' },
        ],
      },
    });
    const k = list.punkte.find((x) => x.id === 'konflikte');
    expect(k?.zustand).toBe('auffaellig');
    expect(k?.text).toContain('03.0020');
    expect(k?.text).toContain('aus der Rückmeldung der AVA');
  });
});
