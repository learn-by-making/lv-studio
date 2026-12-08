import { expect, it } from 'vitest';
import { PAGES } from '../pages.js';
import { SURFACES } from './index.js';

// The type of `page` catches a wrong id at compile time; this test also catches a cast or an
// `any` that slips past it, because a page that does not exist opens nothing for the planner.
it("every surface's page is a page in PAGES", () => {
  const ids = new Set(PAGES.map((p) => p.id));
  const withPage = Object.values(SURFACES).filter((s) => s.page !== undefined);
  expect(withPage.length).toBeGreaterThan(0);
  expect(
    withPage.filter((s) => !ids.has(s.page as string)).map((s) => `${s.id} -> ${s.page}`),
  ).toEqual([]);
});
