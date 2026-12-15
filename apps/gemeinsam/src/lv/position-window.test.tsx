// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { PositionWindow } from './position-window.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.positionWindow;

beforeEach(async () => {
  await useStore.getState().startDemo();
});
afterEach(() => {
  cleanup();
  useStore.setState({ priceDetermination: {} });
});

describe('„Sperren“ in the Positionsfenster', () => {
  it('names each field in German, in the table and on its button — never empty, never „undefined“', () => {
    const p = useStore.getState().project?.positions.find((x) => !x.manual);
    if (!p) throw new Error('keine Position');
    render(
      <DesignFrame value={BARE}>
        <PositionWindow p={p} onClose={() => {}} onEdit={() => {}} onReset={() => {}} />
      </DesignFrame>,
    );
    const part = document.querySelector('[data-pf-teil="sperren"]') as HTMLElement;
    const names = [...part.querySelectorAll('tr[data-oz] td:first-child')].map((c) => c.textContent);
    expect(names).toEqual(['Kurztext', 'Langtext', 'Menge']);
    const labels = [...part.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? '');
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) expect(label).toMatch(/^(Kurztext|Langtext|Menge) /);
  });
});

describe('the price record in the Positionsfenster (0063)', () => {
  it('says it is the planner’s own and never exported, shows candidates, and takes a note', () => {
    const p = useStore.getState().project?.positions[0];
    if (!p) throw new Error('keine Position');
    useStore.setState({
      priceDetermination: {
        [p.key]: [
          {
            am: '2026-10-31T10:00:00.000Z',
            art: 'schaetzpreis',
            ep: 42,
            text: 'Median von 2 Kandidaten',
            spanne: { min: 40, median: 42, max: 44 },
            kandidaten: [
              { kurztext: 'Zementestrich CT-C25', ep: 40, quelle: 'Preisdatenbank · Kita Sonnenhof · Muster', datum: '2025-03-01', art: 'text', aehnlichkeit: 0.82 },
              { kurztext: 'Zementestrich', ep: 44, quelle: 'Preisdatenbank · Lindenhof · Beispiel', datum: null, art: 'oz', aehnlichkeit: 1 },
            ],
          },
        ],
      },
    });
    render(
      <DesignFrame value={BARE}>
        <PositionWindow p={p} onClose={() => {}} onEdit={() => {}} onReset={() => {}} />
      </DesignFrame>,
    );
    const part = document.querySelector('[data-pf-teil="preisermittlung"]') as HTMLElement;
    // „nie exportiert“ is the tooltip of „Notiz festhalten“, no sentence on the surface (NF8).
    expect(part.textContent).not.toContain(t.pricingTip);
    expect(part.querySelector(`[title="${t.pricingTip}"]`)).toBeTruthy();
    expect(part.textContent).toContain('Preisdatenbank · Kita Sonnenhof · Muster');
    expect(part.textContent).toContain(t.priceHitText(82));
    expect(part.textContent).toContain(t.priceHitOz);
    fireEvent.change(screen.getByLabelText(t.priceNote), { target: { value: 'Rücksprache mit Herrn Muster' } });
    fireEvent.click(screen.getByRole('button', { name: t.holdPriceNote }));
    expect(useStore.getState().priceDetermination[p.key]?.at(-1)).toMatchObject({ art: 'notiz', text: 'Rücksprache mit Herrn Muster' });
  });
});
