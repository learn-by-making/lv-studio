// @vitest-environment jsdom
/** The order of the Projekt-Browser: „nach VE“ at the first start (NF6b); a stored choice stays. */
import { afterEach, expect, it } from 'vitest';
import { BROWSER_ORDER_KEY, rememberedBrowserOrder } from './frame-state.js';

afterEach(() => localStorage.clear());

it('„nach VE“ at the first start, the stored choice after that', () => {
  localStorage.clear();
  expect(rememberedBrowserOrder()).toBe('ve');
  localStorage.setItem(BROWSER_ORDER_KEY, 'ava');
  expect(rememberedBrowserOrder()).toBe('ava');
  localStorage.setItem(BROWSER_ORDER_KEY, 've');
  expect(rememberedBrowserOrder()).toBe('ve');
});
