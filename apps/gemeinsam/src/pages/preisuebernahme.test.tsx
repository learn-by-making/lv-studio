// @vitest-environment jsdom
/**
 * The page of „In Preisdatenbank übernehmen“ by the rule (NE8.5): the step Übernehmen, what arrived and the
 * price level left with the one button that writes, right every price that would go in with its origin.
 */
import { EMPTY_MODULE_RESULTS, useStore } from '@lv-studio/app-state';
import { fromLv } from '@lv-studio/preisdatenbank';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { SharedPage } from '../pages.js';
import { TEXTS } from '../texts.js';

const VERGABE = { projekt: 'Kita Erfunden', los: null, gewerk: 'Bodenbelag' };

function load(run: boolean): void {
  const intake = fromLv(
    {
      name: 'Bodenbelag',
      bieter: null,
      zeilen: [
        {
          oz: '1.01.0010',
          kurztext: 'Untergrund grundieren',
          langtext: null,
          einheit: 'm²',
          menge: 120,
          ep: 3.4,
          herkunft: 'von Hand: Schätzpreis',
        },
        {
          oz: '1.01.0020',
          kurztext: 'Linoleum verlegen',
          langtext: null,
          einheit: 'm²',
          menge: 110,
          ep: null,
          herkunft: '',
        },
      ],
    },
    { vergabe: VERGABE, preisstand: null, jetzt: '2026-12-10T09:00:00.000Z' },
  );
  useStore.setState({
    workflow: {
      id: 'w',
      name: 'w',
      blocks: [{ id: 'pdu', definition: 'preisdatenbank-uebernehmen', config: {} }],
      connections: [],
    },
    runReport: null,
    moduleResults: {
      ...EMPTY_MODULE_RESULTS,
      preisuebernahmen: run
        ? [
            {
              kind: 'preisuebernahme',
              block: 'pdu',
              vergabe: VERGABE,
              aufnahmen: [intake],
              vorschau: { doppelt: {}, preise: 1, ohneDatum: [intake.quelle.datei] },
            },
          ]
        : [],
    },
  });
}

function page(): void {
  render(
    <DesignFrame value={BARE}>
      <SharedPage
        id="preisdatenbank-uebernehmen"
        title=""
        table={{} as never}
        toLv={() => undefined}
        block="pdu"
      />
    </DesignFrame>,
  );
}

beforeEach(() => resetBlockSteps());
afterEach(() => cleanup());

describe('the page of „In Preisdatenbank übernehmen“', () => {
  it('shows every price that would go in with where it came from, the missing price level said', () => {
    load(true);
    page();
    expect(
      [...document.querySelectorAll('[data-block-step]')].map((x) =>
        x.getAttribute('data-block-step'),
      ),
    ).toEqual(['Übernehmen']);
    const left = document.querySelector('[data-block-step-half="1"]');
    expect(left?.querySelector('[data-block-arrived="pdu"]')).toBeTruthy();
    expect(left?.querySelector('[data-pdb-preisstand]')).toBeTruthy();
    expect(left?.querySelector('[data-pdb-uebernehmen]')).toBeTruthy();
    expect(left?.textContent).toContain('Preisstand fehlt');
    const right = document.querySelector('[data-block-step-half="2"] [data-pdb-aufnahmen]');
    expect(right?.textContent).toContain('von Hand: Schätzpreis');
    expect(right?.textContent).toContain('1 ohne Preis oder Einheit ausgelassen');
  });

  it('before a run it says so in a word, what to connect in its tooltip, and nothing can be written (NF8)', () => {
    load(false);
    page();
    expect(document.querySelector('[data-pdb-uebernehmen]')).toBeNull();
    const left = document.querySelector('[data-block-step-half="1"]') as HTMLElement;
    expect(left.textContent).toContain(TEXTS.priceDatabase.notRun);
    expect(left.textContent).not.toContain('ein LV oder den Ausgang');
    expect(left.querySelector(`[title="${TEXTS.priceDatabase.notRunAnyTip}"]`)?.textContent).toBe(TEXTS.priceDatabase.notRun);
  });
});
