// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { useStack, useStore } from '@lv-studio/app-state';
import type { Agreement } from '@lv-studio/abrechnung';
import type { BidComparison } from '@lv-studio/rueckimport';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConstructionCostTracking, ConstructionAgreement, AwardContract } from './construction.js';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

/** Auftragsdatum and a withdrawn Auftrag in the shared Vergabe and Abrechnung parts. */

const t = TEXTS.construction;
const MIRROR = { bieter: ['Hanseklar Trockenbau'], zeilen: [{ oz: '01.0010', kurztext: 'Wandanstrich', einheit: 'm2', menge: 120, eps: [4.5] }] } as unknown as BidComparison;
const AGREEMENT: Agreement = { quelle: 'Hanseklar Trockenbau (aus der Vergabe Maler · Vergabe)', auftragnehmer: 'Hanseklar Trockenbau', datum: null, art: 'preisspiegel', vergabe: 'maler/vergabe', positionen: [{ oz: '01.0010', kurztext: 'Wandanstrich', einheit: 'm2', menge: 120, ep: 4.5 }] };

beforeEach(() => {
  useStore.getState().newProject();
  useStore.setState({ moduleResults: { ...useStore.getState().moduleResults, preisspiegel: [MIRROR] }, contract: null });
});
afterEach(() => {
  cleanup();
  useStack.setState({ stack: null, activeTrack: null });
});

const show = (part: React.ReactNode) => render(<DesignFrame value={BARE}>{part}</DesignFrame>);

describe('Vergabe: Auftragsdatum', () => {
  it('an empty date stays empty on the Auftrag and is said so; a date entered is shown', async () => {
    show(<AwardContract />);
    fireEvent.click(screen.getByText(t.contractSet));
    await new Promise((r) => setTimeout(r, 0));
    expect(useStore.getState().contract?.datum).toBeNull();
    expect(screen.getByText(new RegExp(t.withoutContractDate))).toBeTruthy();
    fireEvent.change(screen.getByLabelText(t.contractDate), { target: { value: '2026-11-04' } });
    fireEvent.click(screen.getByText(t.setContractDate));
    await new Promise((r) => setTimeout(r, 0));
    expect(useStore.getState().contract?.datum).toBe('2026-11-04');
    expect(screen.getByText(new RegExp(t.contractFrom('04.11.2026')))).toBeTruthy();
  });
});

describe('Abrechnung: withdrawn Auftrag', () => {
  it('the contract line and the cost tracking say that the Vergabe withdrew it', () => {
    useStore.setState({ construction: { ...useStore.getState().construction, vertrag: AGREEMENT } });
    useStack.setState({
      stack: { name: 'P', trades: [{ id: 'maler', name: 'Maler' }], tracks: [{ id: 'maler/vergabe', phase: 'vergabe', trade: 'maler', name: 'Vergabe', content: { workState: {} } }, { id: 'maler/bau', phase: 'bau', trade: 'maler', name: 'Abrechnung' }] } as never,
      activeTrack: 'maler/bau',
    });
    const { container } = show(
      <>
        <ConstructionAgreement />
        <ConstructionCostTracking />
      </>,
    );
    // The state in words; what the Abrechnung goes on with is its tooltip (NF8).
    const withdrawn = container.querySelector('[data-bau-vertrag] [data-auftrag-zurueckgenommen]') as HTMLElement;
    expect(withdrawn.textContent).toMatch(/Auftrag in der Vergabe .* zurückgenommen/);
    expect(withdrawn.title).toBe(t.undoneTip(AGREEMENT.auftragnehmer));
    expect(container.textContent).toContain(t.undoneShort);
    expect(container.textContent).toContain(t.withoutContractDate);
  });
});
