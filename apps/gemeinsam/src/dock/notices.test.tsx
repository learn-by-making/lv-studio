// @vitest-environment jsdom
/**
 * „Hinweise“: the button says „! n Hinweise“ with the sign and the number, the word alone
 * without notices; the list under it names each notice by its kind; a notice with a place leads there
 * through `navigate` and closes the list; Escape closes it.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import {
  loadExample,
  type NavTarget,
  projectNoticesNow,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { setNavigator } from './frame.js';
import { Notices, type NoticesWords } from './notices.js';
import { BARE } from '../controls/test-design.js';

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name))
    FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const count = (n: number | undefined) => (n === undefined ? '' : `${n} `);
const WORDS: NoticesWords = {
  button: 'Hinweise',
  count: (n) => `${n} ${n === 1 ? 'Hinweis' : 'Hinweise'}`,
  sign: '!',
  tip: (n) => `${n} Hinweise zeigen`,
  none: 'Keine Hinweise.',
  kind: {
    nichtGelaufen: () => 'Fehler beheben',
    konflikt: (n) => `${count(n)}Konflikte entscheiden`,
    regeln: (n) => `${count(n)}Regeln bestätigen`,
    pruefen: (n) => `${count(n)}Meldungen klären`,
    befunde: (n) => `${count(n)}Befunde prüfen`,
    checkpoint: () => 'Prüfpunkt bestätigen',
    pruefmarken: (n) => `${count(n)}Prüfmarken erledigen`,
    nichtAktuell: (n) => `${count(n)}Bausteine aktualisieren`,
    ordner: () => 'Projektordner abgleichen',
  },
  more: (n) => `und ${n} weitere`,
  open: 'öffnen',
  missingHead: 'Fehlende Werte',
  missing: {
    mengen: (n) => `${n} Mengen`,
    preise: (n) => `${n} Einheitspreise`,
    vorlagen: (n) => `${n} Einträge ohne Positionsvorlage`,
    sonstige: (n) => `${n} weitere`,
  },
};

const button = () => document.querySelector('[data-notices-button]') as HTMLButtonElement;
const draw = () =>
  render(
    <DesignFrame value={BARE}>
      <Notices words={WORDS} />
      <p data-outside="">draußen</p>
    </DesignFrame>,
  );

let went: NavTarget[] = [];
let unregister: () => void = () => undefined;

beforeEach(() => {
  localStorage.clear();
  went = [];
  unregister = setNavigator((t) => {
    went.push(t);
  });
});
afterEach(() => {
  unregister();
  cleanup();
});

describe('without a project', () => {
  it('the word alone; the list says „Keine Hinweise.“', () => {
    useStore.setState({ project: null });
    useStack.setState({ stack: null });
    draw();
    expect(button().textContent).toBe('Hinweise');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(document.querySelector('[data-notices]')?.hasAttribute('data-notices-empty')).toBe(true);
    act(() => void fireEvent.click(button(), { detail: 1 }));
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-notices-list]')?.textContent).toBe('Keine Hinweise.');
    expect(document.querySelector('[data-notices-list]')?.getAttribute('data-opened-by')).toBe(
      'pointer',
    );
  });
});

describe('with Lindenhof', () => {
  beforeEach(async () => {
    await loadExample('lindenhof', FILES);
  });

  it('„! n Hinweise“: the sign and the number of tasks together; the list holds one item per task, named by its kind', () => {
    const notices = projectNoticesNow().tasks;
    expect(notices.length).toBeGreaterThan(0);
    draw();
    const n = notices.length;
    expect(button().textContent).toBe(`!${n} ${n === 1 ? 'Hinweis' : 'Hinweise'}`);
    expect(button().querySelector('[data-notices-sign]')?.getAttribute('aria-hidden')).toBe('true');
    // opened from the keyboard: no motion
    act(() => void fireEvent.click(button(), { detail: 0 }));
    expect(document.querySelector('[data-notices-list]')?.getAttribute('data-opened-by')).toBe(
      'key',
    );
    const items = [...document.querySelectorAll('[data-notice]')];
    expect(items.length).toBe(n);
    expect(items.map((i) => i.getAttribute('data-kind'))).toEqual(notices.map((x) => x.kind));
    for (const i of items) expect(i.querySelector('[data-notice-kind]')?.textContent).toBeTruthy();
  });

  it('a click on a notice with a place goes through navigate and closes the list', () => {
    const notices = projectNoticesNow().tasks;
    const k = notices.findIndex((x) => x.target);
    expect(k).toBeGreaterThanOrEqual(0);
    draw();
    act(() => void fireEvent.click(button(), { detail: 1 }));
    const item = document.querySelectorAll('[data-notice]')[k] as HTMLElement;
    act(() => void fireEvent.click(item.querySelector('button') as HTMLButtonElement));
    expect(went).toEqual([notices[k]?.target]);
    expect(document.querySelector('[data-notices-list]')).toBeNull();
  });

  it('Escape and a click outside close the list; Escape gives the focus back', () => {
    draw();
    act(() => void fireEvent.click(button(), { detail: 1 }));
    act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(document.querySelector('[data-notices-list]')).toBeNull();
    expect(document.activeElement).toBe(button());
    act(() => void fireEvent.click(button(), { detail: 1 }));
    act(() => void fireEvent.mouseDown(document.querySelector('[data-outside]') as HTMLElement));
    expect(document.querySelector('[data-notices-list]')).toBeNull();
  });

  it('missing values are their own section, named once and not counted; plain information is no notice', () => {
    const { tasks, missing } = projectNoticesNow();
    // Lindenhof: 5 quantities and 4 prices missing, 18 entries without a position template.
    expect(missing.map((m) => [m.kind, m.count])).toEqual([
      ['mengen', 5],
      ['preise', 4],
      ['vorlagen', 18],
    ]);
    const lines = tasks.flatMap((t) => t.lines ?? []);
    expect(lines.some((l) => / erkannt$/.test(l))).toBe(false);
    expect(lines.some((l) => /Menge 0|Menge offen|ohne Einheitspreis|keine Positionsvorlage/.test(l))).toBe(false);
    draw();
    const n = tasks.length;
    expect(button().textContent).toBe(`!${n} ${n === 1 ? 'Hinweis' : 'Hinweise'}`);
    act(() => void fireEvent.click(button(), { detail: 1 }));
    const section = document.querySelector('[data-notices-list] [data-notices-missing]') as HTMLElement;
    expect(section.querySelector('[data-notices-missing-head]')?.textContent).toBe('Fehlende Werte');
    expect([...section.querySelectorAll('[data-missing]')].map((x) => x.textContent)).toEqual(['5 Mengen', '4 Einheitspreise', '18 Einträge ohne Positionsvorlage']);
    expect(document.querySelectorAll('[data-notices-list] [data-notice]').length).toBe(n);
    act(() => void fireEvent.click(section.querySelector('[data-missing="" ] button') as HTMLButtonElement));
    expect(went[0]).toEqual(missing[0]?.target);
  });

  it('„Regeln bestätigen“ leads to the block and is gone once the rules are confirmed', () => {
    const rules = projectNoticesNow().tasks.find((t) => t.kind === 'regeln');
    expect(rules).toMatchObject({ text: 'Flächengewerke', target: { kind: 'workflow', station: 'flaechengewerke' } });
    expect(rules?.count).toBeGreaterThan(0);
    useStore.getState().confirmAllRules();
    expect(projectNoticesNow().tasks.some((t) => t.kind === 'regeln')).toBe(false);
  });

  it('the Qualitätsprüfung no longer calls a missing quantity „Menge 0“', () => {
    const quality = projectNoticesNow().tasks.find((t) => t.id.endsWith('/lv-qualitaet'));
    expect(quality?.lines?.some((l) => l.startsWith('Menge 0'))).toBe(false);
  });
});
