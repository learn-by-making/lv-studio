import { DEFAULT_RESULT_NAME_PATTERN } from '@lv-studio/ablage';
import { parse, serialize } from '@lv-studio/stapel';
import { describe, expect, it } from 'vitest';
import { fileNamePatternFor, useFileNames } from './file-names.js';
import { useStack } from './stack-store.js';

describe('file name pattern levels', () => {
  it('takes projekt over eigene over default', () => {
    expect(fileNamePatternFor(null, null)).toEqual({ pattern: DEFAULT_RESULT_NAME_PATTERN, level: 'default' });
    expect(fileNamePatternFor(null, '{datum}_{art}')).toEqual({ pattern: '{datum}_{art}', level: 'eigene' });
    expect(fileNamePatternFor({ fileNamePattern: '{projekt}_{art}' }, '{datum}_{art}')).toEqual({ pattern: '{projekt}_{art}', level: 'projekt' });
  });

  it('falls back past an unusable stored pattern and says why', () => {
    const r = fileNamePatternFor({ fileNamePattern: '{gewerk}' }, null);
    expect(r.level).toBe('default');
    expect(r.problem).toContain('{gewerk}');
  });

  it('refuses an unknown placeholder and stores a good one', () => {
    expect(useFileNames.getState().setOwn('{farbe}')).toContain('{farbe}');
    expect(useFileNames.getState().setOwn('{datum}_{baustein}')).toBeNull();
    expect(useFileNames.getState().own).toBe('{datum}_{baustein}');
    expect(useFileNames.getState().setOwn(null)).toBeNull();
    expect(useFileNames.getState().own).toBeNull();
  });

  it('keeps the project pattern in the stack', () => {
    useStack.getState().newProject('leer', 'Lindenhof', ['Bodenbelag']);
    expect(useFileNames.getState().setProject('{projekt}_{art}')).toBeNull();
    expect(useStack.getState().stack?.fileNamePattern).toBe('{projekt}_{art}');
    // It travels with the project file and comes back as written.
    const back = parse(serialize(useStack.getState().stack as NonNullable<ReturnType<typeof useStack.getState>['stack']>));
    expect(back.fileNamePattern).toBe('{projekt}_{art}');
    expect(useFileNames.getState().setProject(null)).toBeNull();
    expect(useStack.getState().stack?.fileNamePattern).toBeUndefined();
  });
});
