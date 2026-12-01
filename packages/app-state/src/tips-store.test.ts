// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { TIPS_EMPTY, TIPS_KEY, tipsStateRead, useTips } from './tips-store.js';

describe('the tips state in the browser storage (format step)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('reads the names stored before the format step and the new ones; a new name wins', () => {
    const old = JSON.stringify({ aus: true, modulAus: ['m3'], gesehen: ['ansicht:lv'] });
    expect(tipsStateRead(old)).toEqual({ off: true, modulesOff: ['m3'], seen: ['ansicht:lv'] });
    const now = JSON.stringify({ off: false, modulesOff: ['m4'], seen: [] });
    expect(tipsStateRead(now)).toEqual({ off: false, modulesOff: ['m4'], seen: [] });
    const both = JSON.stringify({ aus: true, off: false, modulAus: ['alt'], modulesOff: ['neu'] });
    expect(tipsStateRead(both)).toEqual({ off: false, modulesOff: ['neu'], seen: [] });
    expect(tipsStateRead('kein json')).toEqual(TIPS_EMPTY);
  });

  it('an old entry under the same key loads, and the next change stores only the new names', () => {
    localStorage.setItem(TIPS_KEY, JSON.stringify({ aus: false, modulAus: ['m3'], gesehen: ['a'] }));
    useTips.getState().load(null);
    expect(useTips.getState()).toMatchObject({ off: false, modulesOff: ['m3'], seen: ['a'] });
    useTips.getState().viewSeen('b');
    expect(JSON.parse(localStorage.getItem(TIPS_KEY) ?? '{}')).toEqual({ off: false, modulesOff: ['m3'], seen: ['a', 'b'] });
    useTips.getState().moduleSwitch('m3', true);
    expect(JSON.parse(localStorage.getItem(TIPS_KEY) ?? '{}')).not.toHaveProperty('modulAus');
  });
});
