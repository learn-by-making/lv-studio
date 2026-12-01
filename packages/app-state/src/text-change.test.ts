import { describe, expect, it } from 'vitest';
import { textChange } from './text-change.js';

describe('textAendern', () => {
  it('fügt „oder gleichwertig" hinter jede DIN-Angabe, nie doppelt', () => {
    const text = 'Abdichtung nach DIN 18534-3, Prüfung nach DIN EN ISO 13788 oder gleichwertig.';
    const r = textChange(text, { search: '', pattern: 'din', insert: 'oder gleichwertig', where: 'dahinter' });
    expect(r.hit).toBe(2);
    expect(r.alreadyThere).toBe(1);
    expect(r.created).toBe('Abdichtung nach DIN 18534-3 oder gleichwertig, Prüfung nach DIN EN ISO 13788 oder gleichwertig.');
    expect(textChange(r.created, { search: '', pattern: 'din', insert: 'oder gleichwertig', where: 'dahinter' }).created).toBe(r.created);
  });

  it('ersetzt wörtlich, auch Zeichen, die in einem Muster etwas bedeuten', () => {
    const r = textChange('Fuge (5 mm) und Fuge (5 mm)', { search: '(5 mm)', insert: '(8 mm)', where: 'ersetzen' });
    expect(r).toEqual({ created: 'Fuge (8 mm) und Fuge (8 mm)', hit: 2, alreadyThere: 0 });
  });

  it('davor, und ohne Suchtext oder ohne Einfügung ändert sich nichts', () => {
    expect(textChange('Putz MG II', { search: 'MG II', insert: 'Kalkzement', where: 'davor' }).created).toBe('Putz Kalkzement MG II');
    expect(textChange('Putz', { search: '', insert: 'x', where: 'dahinter' }).hit).toBe(0);
    expect(textChange('Putz', { search: 'Putz', insert: '  ', where: 'dahinter' }).created).toBe('Putz');
  });
});
