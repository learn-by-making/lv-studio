import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { stationsFile } from './store.js';
import { fieldsOfProject, lvWithFields, textNotes } from './text-notes.js';

/** NE12.4: what the writers say about the texts, and the fields resolved at the time of writing (fictional). */
function pos(key: string, oz: string, short: string, longText: string, extra: Partial<Position> = {}): Position {
  return {
    key,
    oz,
    title: '1.01',
    unit: 'm²',
    source: { shortText: short, longText, quantity: 10 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    ...extra,
  };
}

const project = { name: 'Kita (fiktiv)', info: { bauvorhaben: 'Kita Am Weiher (fiktiv)' } };
const lv = {
  titles: [{ key: '1', name: 'Kita' }, { key: '1.01', name: 'Boden' }],
  positions: [
    pos('a', '1.01.0010', 'Linoleum', 'Linoleum, verklebt (fiktiv).'),
    pos('h', '1.01.0015', 'Hinweis', '{{ul}}{{b}}Zufahrt{{/b}} für {{Feld:bauvorhaben}}\n{{ul}}AG: {{Feld:auftraggeber}}', { kind: 'text' }),
  ],
  outlineTexts: [{ id: 't1', slot: 0, text: '{{ol}}Erste Zeile\nVorab für {{Feld:bauvorhaben}}' }],
};

describe('the texts a writer writes (NE12.4)', () => {
  it('resolves every field to the project value now and says the missing ones and what a format simplifies', () => {
    const fields = fieldsOfProject(project);
    const filled = lvWithFields(lv, fields);
    expect(filled.positions[1]?.source.longText).toBe('{{ul}}{{b}}Zufahrt{{/b}} für Kita Am Weiher (fiktiv)\n{{ul}}AG: [Auftraggeber fehlt]');
    expect(filled.outlineTexts?.[0]?.text).toBe('{{ol}}Erste Zeile\nVorab für Kita Am Weiher (fiktiv)');
    expect(textNotes(lv, fields, 'all')).toEqual(['Ein Feld hat im Projekt keinen Wert und steht als „[… fehlt]“ im Text: Auftraggeber.']);
    expect(textNotes(lv, fields, 'none')[1]).toContain('als einfacher Text');
    expect(textNotes(lv, fields, 'gaeb')[1]).toContain('Kurztext der GAEB-Datei');
  });

  it('the Export-Station writes the values and says it; a plain LV says nothing', () => {
    const stamp = new Date(2026, 11, 10);
    const o = { version: '3.3' as const, sourceRefs: false, pdfPrices: false, pdfVat: 19, stamp, summenRegel: undefined as never };
    const gaeb = stationsFile(lv, project, { ...o, format: 'x83' });
    if ('blocked' in gaeb) throw new Error('blocked');
    expect(String(gaeb.content)).toContain('Kita Am Weiher (fiktiv)');
    expect(String(gaeb.content)).not.toContain('{{');
    expect(gaeb.note).toContain('Auftraggeber');
    const plain = stationsFile({ titles: lv.titles, positions: [lv.positions[0] as Position] }, project, { ...o, format: 'x83' });
    if ('blocked' in plain) throw new Error('blocked');
    expect(plain.note).not.toContain('fehlt');
  });
});
