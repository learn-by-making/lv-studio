// @vitest-environment jsdom
/**
 * The frame's words for „Hinweise“ (the agreed words): every
 * task kind has its word, each names a task; „Fehlende Werte“ is one section under the tasks and is not
 * counted at the button.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, MISSING_ORDER, NOTICE_ORDER, projectNoticesNow } from '@lv-studio/app-state';
import { Notices } from '@lv-studio/gemeinsam/dock';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { NOTICES_WORDS } from './strings.js';

const ROOT = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

beforeEach(async () => {
  localStorage.clear();
  await loadExample('lindenhof', FILES);
});
afterEach(cleanup);

it('every task kind has its word and names a task; the retired kinds are not asked for', () => {
  for (const kind of NOTICE_ORDER) expect(NOTICES_WORDS.kind[kind], kind).toBeTypeOf('function');
  expect(NOTICES_WORDS.kind.regeln?.(10)).toBe('10 Regeln bestätigen');
  expect(NOTICES_WORDS.kind.konflikt(2)).toBe('2 Konflikte entscheiden');
  expect(NOTICES_WORDS.kind.pruefmarken(1)).toBe('1 Prüfmarke erledigen');
  expect(NOTICES_WORDS.kind.nichtAktuell(3)).toBe('↻ 3 Bausteine aktualisieren');
  expect(NOTICES_WORDS.kind.nichtGeprueft).toBeUndefined();
  expect(NOTICES_WORDS.kind.version).toBeUndefined();
  for (const kind of MISSING_ORDER) expect(NOTICES_WORDS.missing?.[kind], kind).toBeTypeOf('function');
});

it('„Fehlende Werte“: one section under the tasks with one line per kind; the button counts only the tasks', () => {
  const { tasks, missing } = projectNoticesNow();
  expect(missing.length).toBeGreaterThan(0);
  render(<Notices words={NOTICES_WORDS} />);
  const button = document.querySelector('[data-notices-button]') as HTMLElement;
  expect(button.textContent).toContain(NOTICES_WORDS.count(tasks.length));
  act(() => void fireEvent.click(button, { detail: 1 }));
  const section = document.querySelector('[data-notices-list] [data-notices-missing]') as HTMLElement;
  expect(section.querySelector('[data-notices-missing-head]')?.textContent).toBe('Fehlende Werte');
  expect(section.querySelectorAll('[data-missing]')).toHaveLength(missing.length);
  const mengen = missing.find((m) => m.kind === 'mengen');
  if (mengen) expect(section.querySelector('[data-missing][data-kind="mengen"]')?.textContent).toBe(`${mengen.count} ${mengen.count === 1 ? 'Menge' : 'Mengen'}`);
  // no other heading or sentence in the section
  expect(section.querySelectorAll('p')).toHaveLength(1);
});
