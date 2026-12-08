// @vitest-environment jsdom
/**
 * Kennwerte and Preisauffächerung as shared parts: they draw what the engine computed, missing stays
 * missing, status carries a word, and the one thing they write is the planner's lead position.
 */
import { useStore } from '@lv-studio/app-state';
import {
  keyFigureComparison,
  readCostCalculation,
  type Lv,
  type CostLvPosition,
  priceFan,
  type PriceApproach,
  assign,
} from '@lv-studio/kosten';
import { sheetToTable } from '@lv-studio/wandler';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { KeyFigureTable, PriceFanTable } from './costs.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const pos = (key: string, part: Partial<CostLvPosition>): CostLvPosition => ({
  key,
  oz: key,
  kurztext: key,
  einheit: 'm²',
  menge: 100,
  ep: 10,
  titel: '01',
  titelName: 'Boden',
  kg: '352',
  ...part,
});
const lv = (...positions: CostLvPosition[]): Lv => ({ name: 'LV', gewerk: 'Bodenbelag', positionen: positions });

function keyFigures() {
  const t = sheetToTable(
    [
      ['KG', 'Bezeichnung', 'Menge', 'Einheit', 'Betrag netto [€]'],
      ['352', 'Beläge', '100', 'm²', '8000'],
    ],
    'KB',
    { kopfzeile: 0 },
  );
  if (!t.ok) throw new Error(t.fehler);
  const l = lv(
    pos('belag', { menge: 150, ep: 60 }),
    pos('grund', { menge: 140, ep: 5 }),
    pos('sockel', { menge: 60, ep: null, einheit: 'm' }),
  );
  return keyFigureComparison(readCostCalculation(t.ergebnis), assign([l], []));
}

const approach = (source: string, ep: number): PriceApproach => ({
  oz: null,
  kurztext: 'Linoleum 2,5 mm',
  einheit: 'm²',
  ep,
  quelle: source,
  datum: null,
});

function set(part: {
  keyFigures?: ReturnType<typeof keyFigures>;
  fanOut?: ReturnType<typeof priceFan>;
}) {
  useStore.setState((s) => ({
    moduleResults: {
      ...s.moduleResults,
      kostenabgleiche: part.keyFigures
        ? [{ kind: 'kostenabgleich', kennwerte: part.keyFigures } as never]
        : [],
      schaetzpreise: part.fanOut
        ? [{ kind: 'schaetzpreise', auffaecherung: part.fanOut } as never]
        : [],
    },
  }));
}

afterEach(() => {
  cleanup();
  set({});
});

describe('KennwertTabelle', () => {
  it('says what to wire when the comparison has not run', () => {
    render(
      <DesignFrame value={BARE}>
        <KeyFigureTable />
      </DesignFrame>,
    );
    expect(document.body.textContent).toContain(TEXTS.costs.keyFigures.notRun);
  });

  it('shows quantity, Kennwert and amount side by side; a missing price leaves the split empty', () => {
    set({ keyFigures: keyFigures() });
    render(
      <DesignFrame value={BARE}>
        <KeyFigureTable />
      </DesignFrame>,
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('100 → 150 (+50,00 %)');
    expect(text).toContain(TEXTS.costs.keyFigures.columns.quantityEffect);
    // the skirting has no price: no Kennwert, no split, said in words — never 0
    expect(text).toContain('1 ohne Preis');
    expect(text).not.toContain('+0,00 €');
    // the breakdown names the lead position and the planner may choose another
    expect(text).toContain('belag · Leitposition');
    expect(screen.queryByRole('combobox', { name: 'Leitposition für KG 352' })).toBeNull(); // no block in the workflow
  });

  it('writes the chosen lead position into the block config', () => {
    act(() => useStore.getState().addBlockToWorkflow('kostenabgleich'));
    set({ keyFigures: keyFigures() });
    render(
      <DesignFrame value={BARE}>
        <KeyFigureTable />
      </DesignFrame>,
    );
    fireEvent.change(screen.getByRole('combobox', { name: 'Leitposition für KG 352' }), {
      target: { value: 'grund' },
    });
    const block = useStore
      .getState()
      .workflow.blocks.find((b) => b.definition === 'kostenabgleich');
    expect(block?.config.leitpositionen).toEqual({ '352': 'grund' });
  });

  it('merkt die Leitposition einer KG als eigene Vergleichsregel (Stichwort) im Baustein', () => {
    act(() => useStore.getState().addBlockToWorkflow('kostenabgleich'));
    set({ keyFigures: keyFigures() });
    render(
      <DesignFrame value={BARE}>
        <KeyFigureTable />
      </DesignFrame>,
    );
    expect(screen.getByText(/Noch keine eigene Vergleichsregel/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Stichwort der Leitposition für KG 352'), { target: { value: 'Estrich' } });
    fireEvent.click(screen.getByRole('button', { name: 'für KG 352 als eigene Vergleichsregel merken' }));
    const block = useStore.getState().workflow.blocks.find((x) => x.definition === 'kostenabgleich');
    expect(block?.config.eigeneVergleichsregeln).toEqual([{ kg: '352', leitWort: 'Estrich' }]);
  });
});

describe('PreisauffaecherungTabelle', () => {
  it('one column per source, outliers and an own EP far off carry a word, the filter keeps only those', () => {
    const a = priceFan(
      [
        lv(
          pos('p1', { kurztext: 'Linoleum 2,5 mm', ep: 80 }),
          pos('p2', { kurztext: 'Sockelleiste Holz', einheit: 'm', ep: 9 }),
        ),
      ],
      [
        approach('Projekt A', 40),
        approach('Projekt B', 42),
        approach('Projekt C', 41),
        approach('Projekt D', 90),
      ],
    );
    set({ fanOut: a });
    render(
      <DesignFrame value={BARE}>
        <PriceFanTable />
      </DesignFrame>,
    );
    const header = [...document.querySelectorAll('th')].map((th) => th.textContent);
    expect(header).toEqual(expect.arrayContaining(['Projekt A', 'Projekt D']));
    const text = document.body.textContent ?? '';
    expect(text).toContain(`▲ ${TEXTS.costs.fanOut.outlier}`);
    expect(text).toContain(`· ${TEXTS.costs.fanOut.notable}`);
    expect(text).toContain(TEXTS.costs.fanOut.layer['keine-referenz']);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(document.body.textContent).not.toContain('Sockelleiste Holz');
  });
});
