import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RESULT_NAME_PATTERN,
  RESULT_NAME_MAX,
  resultFileName,
  type ResultNameParts,
  resultNamePatternProblem,
  uniqueResultNames,
} from './result-name.js';

const parts: ResultNameParts = {
  date: '2026-11-08',
  project: 'Bürohaus Lindenhof',
  track: 'Bodenbelag',
  block: 'LV zusammenstellen',
  kind: 'LV',
  ext: 'x83',
};

const nameOf = (pattern: string, more: Partial<ResultNameParts> = {}) => {
  const r = resultFileName(pattern, { ...parts, ...more });
  if ('reason' in r) throw new Error(r.reason);
  return r.name;
};

describe('resultFileName', () => {
  it('fills the default pattern, ASCII only, umlauts transcribed', () => {
    expect(nameOf(DEFAULT_RESULT_NAME_PATTERN)).toBe('2026-11-08_Buerohaus_Lindenhof_Bodenbelag_LV_zusammenstellen_LV.x83');
    expect(nameOf(DEFAULT_RESULT_NAME_PATTERN, { block: 'Räume prüfen', kind: 'Größen' })).toMatch(/^[\x20-\x7e]+$/);
    expect(nameOf(DEFAULT_RESULT_NAME_PATTERN, { block: 'Räume', kind: 'Fußböden' })).toContain('Raeume_Fussboeden');
  });

  it('takes a date as a day', () => {
    expect(nameOf('{datum}', { date: new Date(2026, 10, 8, 23, 30) })).toBe('2026-11-08.x83');
  });

  it('drops an empty placeholder with one separator', () => {
    expect(nameOf(DEFAULT_RESULT_NAME_PATTERN, { project: '' })).toBe('2026-11-08_Bodenbelag_LV_zusammenstellen_LV.x83');
    expect(nameOf(DEFAULT_RESULT_NAME_PATTERN, { kind: '' })).toBe('2026-11-08_Buerohaus_Lindenhof_Bodenbelag_LV_zusammenstellen.x83');
    expect(nameOf(DEFAULT_RESULT_NAME_PATTERN, { date: '' })).toBe('Buerohaus_Lindenhof_Bodenbelag_LV_zusammenstellen_LV.x83');
    // A literal that is more than a separator stays.
    expect(nameOf('LV-{projekt}', { project: '' })).toBe('LV.x83');
  });

  it('refuses an unknown placeholder and an open brace', () => {
    const r = resultFileName('{datum}_{gewerk}', parts);
    expect('reason' in r && r.reason).toContain('{gewerk}');
    expect(resultNamePatternProblem('{datum')).toContain('Klammer');
    expect(resultNamePatternProblem('')).toContain('leer');
    expect(resultNamePatternProblem(DEFAULT_RESULT_NAME_PATTERN)).toBeNull();
    expect('reason' in resultFileName('{art}', { ...parts, kind: '' })).toBe(true);
  });

  it('keeps the name within one path segment, extension included', () => {
    const long = nameOf(DEFAULT_RESULT_NAME_PATTERN, { project: 'Ein sehr langer Projektname '.repeat(6) });
    expect(long.length).toBeLessThanOrEqual(RESULT_NAME_MAX);
    expect(long.endsWith('.x83')).toBe(true);
  });

  it('makes names unique with -2, -3, without regard to case', () => {
    expect(uniqueResultNames(['a.xlsx', 'A.xlsx', 'a.xlsx', 'b.txt'])).toEqual(['a.xlsx', 'A-2.xlsx', 'a-3.xlsx', 'b.txt']);
  });
});
