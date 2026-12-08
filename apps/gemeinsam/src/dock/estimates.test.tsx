// @vitest-environment jsdom
import {
  type EstimatedPricesPayload,
  lvPreview,
  type Preview,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import type { Position } from '@lv-studio/lv-model';
import { blockWithId, type RunReport, type Workflow } from '@lv-studio/workflow';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import {
  EstimateConfirm,
  EstimateCount,
  EstimateExportHint,
  EstimatePrice,
  useMainEstimate,
} from './estimates.js';
import { LvPreview } from './file-preview.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

/** Schätzpreise bestätigen: several at once, all, take back; the mark in the LV. */
const t = TEXTS.estimates;
const T = '2026-11-08T10:00:00.000Z';

const pos = (key: string, unitPrice: number | null): Position =>
  ({
    key,
    oz: `01.${key}`,
    title: '01',
    unit: 'm²',
    source: { shortText: `Position ${key}`, quantity: 10 },
    unitPrice,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
  }) as unknown as Position;

const workflow: Workflow = {
  id: 'w',
  name: 'Bodenbelag',
  blocks: [
    {
      id: 'wf-lv',
      definition: 'workflow',
      label: 'LV zusammenstellen',
      config: {
        workflow: {
          id: 'i',
          name: 'LV zusammenstellen',
          blocks: [
            {
              id: 'sch',
              definition: 'schaetzpreise',
              label: 'Schätzpreise für Lücken',
              config: {},
            },
            { id: 'lv', definition: 'lv', config: { main: true } },
          ],
          connections: [{ from: 'sch', to: 'lv', fromPort: 'prices', toPort: 'prices' }],
        },
      },
    },
  ],
  connections: [],
};

const proposal = (positionKey: string, vorschlag: number | null) => ({
  positionKey,
  lv: 'LV',
  oz: `01.${positionKey}`,
  kurztext: `Position ${positionKey}`,
  einheit: 'm²',
  kandidaten: [],
  min: vorschlag,
  median: vorschlag,
  max: vorschlag,
  vorschlag,
  grund: vorschlag === null ? 'kein Ansatz' : 'ein Ansatz',
  hinweise: [],
});

const payload: EstimatedPricesPayload = {
  kind: 'schaetzpreise',
  block: 'sch',
  vorschlaege: [proposal('a', 12.5), proposal('b', 4), proposal('c', null), proposal('d', 7)],
  ansaetze: 3,
  bericht: [],
};

const positions = [pos('a', 12.5), pos('b', 4), pos('c', null), pos('d', 7)];
const fill = (k: string, p: number) => ({
  positionKey: k,
  oz: `01.${k}`,
  unitPrice: p,
  source: 'Schätzpreis',
  estimate: 'sch',
});
const report: RunReport = {
  ran: ['wf-lv/sch', 'wf-lv/lv'],
  skipped: [],
  cyclic: false,
  outputs: new Map<string, Record<string, unknown[]>>([
    ['wf-lv/sch', { prices: [payload] }],
    [
      'wf-lv/lv',
      {
        lv: [{ titles: [], positions, priceFills: [fill('a', 12.5), fill('b', 4), fill('d', 7)] }],
      },
    ],
  ]),
};

const draw = (part: React.ReactNode) => render(<DesignFrame value={BARE}>{part}</DesignFrame>);
const confirmations = () =>
  blockWithId(useStore.getState().workflow, 'sch')?.block.priceConfirmations ?? {};

function Price({ k }: { k: string }) {
  const mark = useMainEstimate(k);
  return (
    <span data-testid={`ep-${k}`}>
      <EstimatePrice value={k} mark={mark} />
    </span>
  );
}

beforeEach(() => {
  useStack.setState({ who: 'a. muster', now: () => T });
  useStore.setState({
    workflow,
    runReport: report,
    project: { ...(useStore.getState().project ?? ({} as never)), positions } as never,
  });
});
afterEach(cleanup);

describe('Schätzpreise bestätigen on the SCH page', () => {
  it('a click and an Umschalt-Klick select a range, „Auswahl bestätigen“ confirms it, who and when kept', () => {
    draw(<EstimateConfirm block="wf-lv/sch" />);
    fireEvent.click(screen.getByRole('checkbox', { name: t.selectRow('01.a') }));
    fireEvent.click(screen.getByRole('checkbox', { name: t.selectRow('01.d') }), {
      shiftKey: true,
    });
    // c has no proposal: nothing to select, the range skips it.
    expect(screen.queryByRole('checkbox', { name: t.selectRow('01.c') })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: t.confirmSelection(3) }));
    expect(Object.keys(confirmations()).sort()).toEqual(['a', 'b', 'd']);
    expect(confirmations().a).toEqual({ unitPrice: 12.5, at: T, by: 'a. muster' });
    expect(
      screen.getAllByText(
        t.confirmedBy(
          'a. muster',
          new Date(T).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }),
        ),
        { exact: false },
      ),
    ).toHaveLength(3);
  });

  it('a click on a row selects it like its box; Umschalt-Klick on a row selects the range', () => {
    draw(<EstimateConfirm block="wf-lv/sch" />);
    const cell = (oz: string) => screen.getByText(oz, { selector: 'td, td *' });
    fireEvent.click(cell('01.a'));
    expect((screen.getByRole('checkbox', { name: t.selectRow('01.a') }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(cell('01.d'), { shiftKey: true });
    expect(screen.getByRole('button', { name: t.confirmSelection(3) })).toBeTruthy();
    fireEvent.click(cell('01.a'));
    expect((screen.getByRole('checkbox', { name: t.selectRow('01.a') }) as HTMLInputElement).checked).toBe(false);
  });

  it('„alle n bestätigen“ counts the open ones and confirms them; „alle auswählen“ and „zurücknehmen“ take it back', () => {
    draw(<EstimateConfirm block="wf-lv/sch" />);
    fireEvent.click(screen.getByRole('button', { name: t.confirmAll(3) }));
    expect(Object.keys(confirmations()).sort()).toEqual(['a', 'b', 'd']);
    fireEvent.click(screen.getByRole('checkbox', { name: t.selectAll }));
    fireEvent.click(screen.getByRole('button', { name: t.revokeSelection(3) }));
    expect(confirmations()).toEqual({});
    expect(useStore.getState().dirty).toBe(true);
  });

  it('the tick ☐ of a row confirms that row, ☑ takes it back', () => {
    draw(<EstimateConfirm block="wf-lv/sch" />);
    fireEvent.click(screen.getByRole('button', { name: t.tickConfirm('01.b') }));
    expect(Object.keys(confirmations())).toEqual(['b']);
    fireEvent.click(screen.getByRole('button', { name: t.tickRevoke('01.b') }));
    expect(confirmations()).toEqual({});
  });
});

describe('the mark in the LV', () => {
  it('an unconfirmed Schätzpreis is italic with its words; confirmed it says „geschätzt ✓“; the foot and the export count', () => {
    draw(
      <>
        <Price k="a" />
        <Price k="c" />
        <EstimateCount />
        <EstimateExportHint />
        <EstimateConfirm block="wf-lv/sch" />
      </>,
    );
    const a = screen.getByTestId('ep-a');
    expect(a.querySelector('i[data-estimate-price="open"]')).not.toBeNull();
    expect(within(a).getByText(t.open)).toBeTruthy();
    expect(screen.getByTestId('ep-c').textContent).toBe('c');
    expect(screen.getByText(t.openCount(3))).toBeTruthy();
    expect(screen.getByText(t.exportHint(3))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t.tickConfirm('01.a') }));
    expect(within(screen.getByTestId('ep-a')).getByText(t.confirmed)).toBeTruthy();
    expect(screen.getByTestId('ep-a').querySelector('i[data-estimate-price]')).toBeNull();
    expect(screen.getByText(t.openCount(2))).toBeTruthy();
  });

  it('a part LV preview marks its Schätzpreise', () => {
    const marks = new Map([
      [
        'a',
        {
          positionKey: 'a',
          unitPrice: 12.5,
          block: 'sch',
          blockName: 'SCH',
          state: 'open' as const,
        },
      ],
    ]);
    draw(
      <LvPreview
        preview={lvPreview('Teil', [], positions) as Extract<Preview, { kind: 'lv' }>}
        estimates={marks}
      />,
    );
    expect(screen.getAllByText(t.open)).toHaveLength(1);
  });
});
