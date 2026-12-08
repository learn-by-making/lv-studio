import { describe, expect, it } from 'vitest';
import { examplesOffered } from './examples.js';

describe('examplesOffered: only what the build bundled', () => {
  it('offers an example only when its files are in the map', () => {
    const onlyLindenhof = { 'lindenhof/01_Raumliste.xlsx': 'AA==' };
    expect(examplesOffered(onlyLindenhof, false).map((b) => b.id)).toEqual(['lindenhof']);
    expect(examplesOffered({}, false)).toEqual([]);
  });

  it('in the Beta only those not marked beta: false, even when their files are there', () => {
    const all = {
      'kita-lerchenbuehl/a.csv': 'AA==',
      'lindenhof/a.xlsx': 'AA==',
      'kulturspeicher-kranhafen/a.ifc': 'AA==',
      'feuerwache-nordtor/a.X83': 'AA==',
    };
    // KA3: Kita Lerchenbühl is the Beta's example; Lindenhof stays for the full build.
    expect(examplesOffered(all, true).map((b) => b.id)).toEqual(['lerchenbuehl']);
    expect(examplesOffered(all, false).map((b) => b.id)).toEqual(['lerchenbuehl', 'lindenhof', 'kranhafen', 'nordtor']);
  });
});
