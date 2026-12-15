import { afterEach, describe, expect, it } from 'vitest';
import { REDACTION_RELEASED, redactionReleased, setRedactionReleasedForTests } from './release.js';

afterEach(() => setRedactionReleasedForTests(null));

describe('the release switch of „Schwärzen“', () => {
  it('is OFF in this edition: the maintainer has not released the redaction yet', () => {
    // The maintainer's decision changes this value (and only this): flipping it to `true` is a deliberate, visible act,
    // and this line changes with it. See `release.ts` for what else flipping it involves (the guide's two lines, the changelog).
    expect(REDACTION_RELEASED).toBe(false);
    expect(redactionReleased()).toBe(false);
  });

  it('tests switch it on (and off) explicitly; `null` goes back to the constant', () => {
    setRedactionReleasedForTests(true);
    expect(redactionReleased()).toBe(true);
    setRedactionReleasedForTests(false);
    expect(redactionReleased()).toBe(false);
    setRedactionReleasedForTests(null);
    expect(redactionReleased()).toBe(REDACTION_RELEASED);
  });
});
