import { describe, expect, it } from 'vitest';
import { switchCondition, availableColumns } from './editor.js';
import { BLOCK_FORMAT, type OwnBlock } from './format.js';

describe('Editor-Formulare (Stapel): Spaltenauswahl und Vergleich umstellen', () => {
  it('verfuegbareSpalten: Felder der Zuordnung, dann abgeleitete Spalten', () => {
    const b: OwnBlock = {
      format: BLOCK_FORMAT,
      id: 'test.x',
      name: 'x',
      beschreibung: '',
      autor: '',
      version: '1.0.0',
      eingaenge: ['list'],
      ausgaenge: ['positions'],
      teile: [
        {
          art: 'spalten',
          felder: [
            { feld: 'flaeche', ueberschriften: ['Fläche'] },
            { feld: 'typ', ueberschriften: [] },
          ],
        },
        {
          art: 'faktor',
          spalte: 'flaeche',
          ziel: 'volumen',
          einheit: 'm³',
          faktor: { label: 'Dicke', value: null, unit: 'm', source: 'planer', confirmed: false },
        },
      ],
    };
    expect(availableColumns(b)).toEqual(['flaeche', 'typ', 'volumen']);
  });

  it('bedingungUmstellen behält Spalte und passenden Wert, erfindet keine Grenze', () => {
    expect(switchCondition({ spalte: 'a', op: 'gleich', wert: 3 }, 'zwischen')).toEqual({
      spalte: 'a',
      op: 'zwischen',
      von: 3,
      bis: null,
    });
    expect(switchCondition({ spalte: 'a', op: 'gleich', wert: 'Holz' }, 'enthaelt')).toEqual({
      spalte: 'a',
      op: 'enthaelt',
      wert: 'Holz',
    });
    expect(switchCondition({ spalte: 'a', op: 'zwischen', von: 1, bis: 2 }, 'fehlt')).toEqual({
      spalte: 'a',
      op: 'fehlt',
    });
    expect(switchCondition({ spalte: 'a', op: 'fehlt' }, 'gleich')).toEqual({
      spalte: 'a',
      op: 'gleich',
      wert: '',
    });
  });
});
