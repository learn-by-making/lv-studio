import { describe, expect, it } from 'vitest';
import { readBlock, execute } from './index.js';

describe('Kurztext aus leeren Platzhaltern', () => {
  it('meldet eine Position, deren Kurztext ganz entfallen ist', () => {
    const parsed = readBlock(
      JSON.stringify({
        format: 'lvstudio-baustein/1',
        id: 'test.kurz-leer',
        name: 'Kurztext leer',
        beschreibung: 'Test',
        autor: 'T',
        version: '1.0.0',
        eingaenge: ['list'],
        ausgaenge: ['positions'],
        teile: [
          {
            art: 'spalten',
            felder: [
              { feld: 'typ', ueberschriften: ['Typ'] },
              { feld: 'uw', ueberschriften: ['Uw'] },
            ],
          },
          {
            art: 'vorlage',
            kurztext: 'Fenster {typ}, Uw {uw}',
            langtext: '',
            einheit: 'Stk',
            menge: { art: 'anzahl' },
          },
        ],
      }),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const run = execute(parsed.block, [
      {
        name: 't',
        spalten: [
          { key: 'Typ', label: 'Typ' },
          { key: 'Uw', label: 'Uw' },
        ],
        zeilen: [{ Typ: 'F1', Uw: null }],
        hinweise: [],
      } as never,
    ]);
    const all = JSON.stringify(run);
    expect(all).toContain('Position ohne Kurztext');
  });
});
