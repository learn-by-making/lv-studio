import { describe, expect, it } from 'vitest';
import {
  DEFAULT_INPUT_NAME_PATTERN,
  INPUT_NAME_MAX,
  inputFileName,
  inputNamePatternProblem,
  splitFileName,
} from './input-name.js';

const parts = {
  fileName: 'Raumbuch Lindenhöf EG.XLSX',
  loadedAt: '2026-11-19T09:30:00',
  version: 3,
  kind: 'Raumliste',
  trade: 'Bodenbeläge',
  project: 'Bürohaus Lindenhof',
};

describe('names of loaded files', () => {
  it('default: the loading day and the file’s own name, the original extension kept', () => {
    expect(DEFAULT_INPUT_NAME_PATTERN).toBe('{datum}_{name}');
    expect(inputFileName(DEFAULT_INPUT_NAME_PATTERN, parts)).toEqual({
      name: '2026-11-19_Raumbuch_Lindenhoef_EG.xlsx',
      stem: '2026-11-19_Raumbuch_Lindenhoef_EG',
      ext: 'xlsx',
    });
  });

  it('{datum} is the content date when the planner gave one (answer 2)', () => {
    const r = inputFileName('{datum}_{name}', { ...parts, contentDate: '2026-10-14' });
    expect(r).toMatchObject({ name: '2026-10-14_Raumbuch_Lindenhoef_EG.xlsx' });
    // An unreadable content date is not a date: the loading day stands.
    expect(inputFileName('{datum}', { ...parts, contentDate: 'irgendwann' })).toMatchObject({ name: '2026-11-19.xlsx' });
  });

  it('fills every placeholder, in the planner’s words', () => {
    expect(inputFileName('{projekt}_{gewerk}_{art}_V{version}_{datum}', parts)).toMatchObject({
      name: 'Buerohaus_Lindenhof_Bodenbelaege_Raumliste_V3_2026-11-19.xlsx',
    });
    // Placeholders are read case-blind and with spaces, as for result files.
    expect(inputFileName('{ Name }', parts)).toMatchObject({ name: 'Raumbuch_Lindenhoef_EG.xlsx' });
  });

  it('an empty placeholder drops out with one separator beside it', () => {
    const r = inputFileName('{datum}_{gewerk}_{name}_{version}', { ...parts, trade: '', version: null });
    expect(r).toMatchObject({ name: '2026-11-19_Raumbuch_Lindenhoef_EG.xlsx' });
    expect(inputFileName('{gewerk}', { ...parts, trade: null })).toEqual({ reason: 'Das Muster ergibt keinen Namen.' });
  });

  it('refuses an unknown placeholder or an open bracket, with its reason', () => {
    expect(inputNamePatternProblem('{datum}_{spur}')).toContain('{spur}');
    expect(inputNamePatternProblem('{datum}_{name')).toContain('Klammer');
    expect(inputNamePatternProblem('  ')).toBe('Das Muster ist leer.');
    expect(inputNamePatternProblem(DEFAULT_INPUT_NAME_PATTERN)).toBeNull();
    expect(inputFileName('{baustein}', parts)).toMatchObject({ reason: expect.stringContaining('{baustein}') });
  });

  it('keeps a file without extension readable, and stays within INPUT_NAME_MAX', () => {
    expect(splitFileName('C:\\Daten\\Raumbuch.v2.csv')).toEqual({ stem: 'Raumbuch.v2', ext: 'csv' });
    expect(splitFileName('README')).toEqual({ stem: 'README', ext: '' });
    expect(inputFileName('{name}', { ...parts, fileName: 'README' })).toMatchObject({ name: 'README.dat' });
    const long = inputFileName('{name}', { ...parts, fileName: `${'Sehr langer Name '.repeat(12)}.pdf` });
    expect('name' in long && long.name.length).toBeLessThanOrEqual(INPUT_NAME_MAX);
    expect('name' in long && long.name.endsWith('.pdf')).toBe(true);
  });

  it('takes a Date for the loading time, read in local time', () => {
    expect(inputFileName('{datum}', { ...parts, loadedAt: new Date(2026, 10, 19, 23, 50) })).toMatchObject({
      name: '2026-11-19.xlsx',
    });
  });
});
